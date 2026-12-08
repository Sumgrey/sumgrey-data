import crypto from 'crypto';

import {AppContext} from '@gravity-ui/nodekit';

import {queryPrimary, queryReplica} from '../../db';
import {SgDataSource, SgDataSourceColumn} from '../../db/models/new/sg-data-source';
import Utils from '../../utils';

import {deleteUploadTable} from './uploads';

// Connections to files and spreadsheets (Sumgrey Data). The web server reads the files, fills
// the tables of the uploads database and keeps here where every sheet comes from. The routes are
// private: the web server checks the user before calling them.

const DEFAULT_TENANT_ID = 'common';
const LOCK_MINUTES = 10;
const PURGE_AFTER_DAYS = 7;

export const SOURCE_KINDS = ['file', 'gsheets', 'onedrive', 'url'] as const;
export const SOURCE_SCHEDULES = ['manual', 'hourly', 'daily'] as const;
export const SOURCE_STATUSES = ['ok', 'syncing', 'error'] as const;

export type DataSourceSheet = {
    key: string;
    name: string;
    table: string;
    columns: Array<{name: string; type: string; decimalComma?: boolean}>;
    rows: number;
    updatedAt: string;
    warning?: string | null;
    datasetId?: string | null;
};

export type DataSource = {
    sourceId: string;
    workbookId: string;
    connectionId: string | null;
    kind: string;
    title: string;
    location: Record<string, unknown>;
    sheets: DataSourceSheet[];
    schedule: string;
    status: string;
    lastError: string | null;
    lastSyncAt: string | null;
    nextSyncAt: string | null;
    deletedAt: string | null;
    createdBy: string;
    updatedBy: string;
    createdAt: string;
    updatedAt: string;
};

export type DataSourcePatch = Partial<
    Pick<
        DataSource,
        | 'connectionId'
        | 'title'
        | 'location'
        | 'sheets'
        | 'schedule'
        | 'status'
        | 'lastError'
        | 'lastSyncAt'
        | 'nextSyncAt'
        | 'updatedBy'
    >
> & {unlock?: boolean};

function getTenantId(ctx: AppContext) {
    const info = ctx.get('info') as {tenantId?: string} | undefined;
    return info?.tenantId || DEFAULT_TENANT_ID;
}

function toDataSource(row: SgDataSource): DataSource {
    return {
        sourceId: row.sourceId,
        workbookId: row.workbookId,
        connectionId: row.connectionId,
        kind: row.kind,
        title: row.title,
        location: row.location ?? {},
        sheets: (row.sheets ?? []) as unknown as DataSourceSheet[],
        schedule: row.schedule,
        status: row.status,
        lastError: row.lastError,
        lastSyncAt: row.lastSyncAt,
        nextSyncAt: row.nextSyncAt,
        deletedAt: row.deletedAt,
        createdBy: row.createdBy,
        updatedBy: row.updatedBy,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}

// jsonb columns: arrays must go as JSON text, or the driver sends a PostgreSQL array
function toJson(value: unknown) {
    return JSON.stringify(value) as unknown as Record<string, unknown>;
}

export async function createDataSource(
    {ctx}: {ctx: AppContext},
    args: Pick<
        DataSource,
        'workbookId' | 'connectionId' | 'kind' | 'title' | 'location' | 'sheets' | 'schedule'
    > & {nextSyncAt: string | null; userId: string},
): Promise<DataSource> {
    const now = new Date().toISOString();

    const row = await queryPrimary(SgDataSource)
        .insert({
            [SgDataSourceColumn.SourceId]: crypto.randomUUID(),
            [SgDataSourceColumn.TenantId]: getTenantId(ctx),
            [SgDataSourceColumn.WorkbookId]: args.workbookId,
            [SgDataSourceColumn.ConnectionId]: args.connectionId,
            [SgDataSourceColumn.Kind]: args.kind,
            [SgDataSourceColumn.Title]: args.title,
            [SgDataSourceColumn.Location]: toJson(args.location),
            [SgDataSourceColumn.Sheets]: toJson(args.sheets) as unknown as Array<
                Record<string, unknown>
            >,
            [SgDataSourceColumn.Schedule]: args.schedule,
            [SgDataSourceColumn.Status]: 'ok',
            [SgDataSourceColumn.LastSyncAt]: now,
            [SgDataSourceColumn.NextSyncAt]: args.nextSyncAt,
            [SgDataSourceColumn.CreatedBy]: args.userId,
            [SgDataSourceColumn.UpdatedBy]: args.userId,
            [SgDataSourceColumn.CreatedAt]: now,
            [SgDataSourceColumn.UpdatedAt]: now,
        })
        .returning('*')
        .timeout(SgDataSource.DEFAULT_QUERY_TIMEOUT);

    ctx.log('SG_DATA_SOURCE_CREATED', {sourceId: row.sourceId, kind: row.kind});

    return toDataSource(row);
}

export async function getDataSource(
    {ctx}: {ctx: AppContext},
    {sourceId}: {sourceId: string},
): Promise<DataSource | null> {
    const row = await queryPrimary(SgDataSource)
        .where({
            [SgDataSourceColumn.SourceId]: sourceId,
            [SgDataSourceColumn.TenantId]: getTenantId(ctx),
        })
        .first()
        .timeout(SgDataSource.DEFAULT_QUERY_TIMEOUT);

    return row ? toDataSource(row) : null;
}

export async function updateDataSource(
    {ctx}: {ctx: AppContext},
    {sourceId, patch}: {sourceId: string; patch: DataSourcePatch},
): Promise<DataSource | null> {
    const {unlock, ...fields} = patch;
    const values: Record<string, unknown> = {
        ...fields,
        [SgDataSourceColumn.UpdatedAt]: new Date().toISOString(),
    };

    if (fields.location) {
        values[SgDataSourceColumn.Location] = toJson(fields.location);
    }
    if (fields.sheets) {
        values[SgDataSourceColumn.Sheets] = toJson(fields.sheets);
    }
    if (unlock) {
        values[SgDataSourceColumn.LockedUntil] = null;
    }

    const row = await queryPrimary(SgDataSource)
        .where({
            [SgDataSourceColumn.SourceId]: sourceId,
            [SgDataSourceColumn.TenantId]: getTenantId(ctx),
        })
        .patch(values)
        .returning('*')
        .first()
        .timeout(SgDataSource.DEFAULT_QUERY_TIMEOUT);

    return row ? toDataSource(row as unknown as SgDataSource) : null;
}

// Takes the sources whose refresh is due and locks them for a while, so that a second process
// (or a slow refresh) never works on the same source at the same time.
export async function claimDueDataSources(
    {ctx}: {ctx: AppContext},
    {limit}: {limit: number},
): Promise<DataSource[]> {
    const result = await SgDataSource.primary.raw(
        `UPDATE sg_data_sources
         SET status = 'syncing',
             locked_until = NOW() + INTERVAL '${LOCK_MINUTES} minutes',
             updated_at = NOW()
         WHERE source_id IN (
             SELECT source_id FROM sg_data_sources
             WHERE deleted_at IS NULL
               AND next_sync_at IS NOT NULL
               AND next_sync_at <= NOW()
               AND (locked_until IS NULL OR locked_until < NOW())
             ORDER BY next_sync_at
             LIMIT ?
             FOR UPDATE SKIP LOCKED
         )
         RETURNING source_id AS sid`,
        [Math.max(1, Math.min(limit, 10))],
    );

    // aliases without underscores: the result rows are the same with or without the case mappers
    const ids = (result.rows as Array<{sid: string}>).map((row) => row.sid);
    if (!ids.length) {
        return [];
    }

    const rows = await queryPrimary(SgDataSource)
        .whereIn(SgDataSourceColumn.SourceId, ids)
        .timeout(SgDataSource.DEFAULT_QUERY_TIMEOUT);

    ctx.log('SG_DATA_SOURCES_CLAIMED', {count: rows.length});

    return rows.map(toDataSource);
}

// Marks the connection of a source in the metadata of its entry (saved and published revision),
// so that lists can show its icon and copies of a workbook keep pointing at the same source. The
// revision is changed in place: no new version of the connection is created.
export async function tagConnection(
    {ctx}: {ctx: AppContext},
    {connectionId, sourceId, kind}: {connectionId: string; sourceId: string; kind: string},
) {
    const entryId = Utils.decodeId(connectionId);

    await SgDataSource.primary.raw(
        `UPDATE revisions
         SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('sgSource', ?::text, 'sgSourceId', ?::text)
         WHERE rev_id IN (
             SELECT saved_id FROM entries WHERE entry_id = ? AND saved_id IS NOT NULL
             UNION
             SELECT published_id FROM entries WHERE entry_id = ? AND published_id IS NOT NULL
         )`,
        [kind, sourceId, entryId, entryId],
    );

    ctx.log('SG_DATA_SOURCE_CONNECTION_TAGGED', {sourceId});
}

// Connections that still use the source: the original one and the copies of its workbook.
export async function findLiveConnections(
    {ctx: _ctx}: {ctx: AppContext},
    {sourceId}: {sourceId: string},
): Promise<Array<{connectionId: string; workbookId: string | null}>> {
    const result = await SgDataSource.replica.raw(
        `SELECT e.entry_id AS eid, e.workbook_id AS wid
         FROM entries e
         JOIN revisions r ON r.rev_id = e.saved_id
         WHERE e.scope = 'connection'
           AND e.is_deleted = FALSE
           AND r.meta ->> 'sgSourceId' = ?
         ORDER BY e.created_at`,
        [sourceId],
    );

    return (result.rows as Array<{eid: string; wid: string | null}>).map((row) => ({
        connectionId: Utils.encodeId(row.eid),
        workbookId: row.wid ? Utils.encodeId(row.wid) : null,
    }));
}

export async function markDataSourceDeleted(
    {ctx}: {ctx: AppContext},
    {sourceId}: {sourceId: string},
) {
    await queryPrimary(SgDataSource)
        .where({[SgDataSourceColumn.SourceId]: sourceId})
        .patch({
            [SgDataSourceColumn.DeletedAt]: new Date().toISOString(),
            [SgDataSourceColumn.NextSyncAt]: null,
            [SgDataSourceColumn.LockedUntil]: null,
        })
        .timeout(SgDataSource.DEFAULT_QUERY_TIMEOUT);

    ctx.log('SG_DATA_SOURCE_DELETED', {sourceId});
}

// Removes the tables of the sources whose connections were deleted some days ago.
export async function purgeDeletedDataSources({ctx}: {ctx: AppContext}) {
    const rows = await queryReplica(SgDataSource)
        .whereNotNull(SgDataSourceColumn.DeletedAt)
        .where(
            SgDataSourceColumn.DeletedAt,
            '<',
            new Date(Date.now() - PURGE_AFTER_DAYS * 24 * 3600 * 1000).toISOString(),
        )
        .limit(20)
        .timeout(SgDataSource.DEFAULT_QUERY_TIMEOUT);

    for (const row of rows) {
        const sheets = (row.sheets ?? []) as unknown as DataSourceSheet[];
        for (const sheet of sheets) {
            await deleteUploadTable(ctx, {table: sheet.table});
        }
        await queryPrimary(SgDataSource)
            .where({[SgDataSourceColumn.SourceId]: row.sourceId})
            .delete()
            .timeout(SgDataSource.DEFAULT_QUERY_TIMEOUT);
    }

    if (rows.length) {
        ctx.log('SG_DATA_SOURCES_PURGED', {count: rows.length});
    }

    return {purged: rows.length};
}

// A table that belongs to a source is removed only with its source.
export async function isTableOfDataSource(table: string) {
    const result = await SgDataSource.replica.raw(
        `SELECT 1 FROM sg_data_sources
         WHERE deleted_at IS NULL AND sheets @> ?::jsonb
         LIMIT 1`,
        [JSON.stringify([{table}])],
    );

    return result.rows.length > 0;
}
