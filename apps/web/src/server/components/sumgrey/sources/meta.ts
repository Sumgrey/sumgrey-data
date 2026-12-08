import type {Request, Response} from '@gravity-ui/expresskit';
import type {AppContext} from '@gravity-ui/nodekit';

import type {CellValue, ColumnType} from '../../../../shared/modules/sumgrey/table-file';
import type {
    DataSourceInfo,
    SourceKind,
    SourceLocation,
    SourceSchedule,
    SourceSheet,
    SourceStatus,
} from '../../../../shared/types/sumgrey-sources';
import {callMetaPrivate, callMetaSystem} from '../common';
import type {UploadsConnection} from '../datasets';
import {toFieldTitle, toStoredColumnName} from '../datasets';

// Calls to the meta service for the connections to files and spreadsheets, the same on behalf of
// a user (in a request) and for the background refresh.

type MetaCall = {method?: string; path: string; body?: unknown};

export type Meta = {
    call: <T>(call: MetaCall) => Promise<T>;
    ctx: AppContext;
};

export function metaForRequest(req: Request, res: Response): Meta {
    return {call: (call) => callMetaPrivate(req, res, call), ctx: req.ctx};
}

export function metaForSystem(ctx: AppContext): Meta {
    return {call: (call) => callMetaSystem(ctx, call), ctx};
}

const ROWS_PER_CALL = 5000;

export async function createTable(
    meta: Meta,
    {title, columns}: {title: string; columns: Array<{name: string; type: ColumnType}>},
) {
    const result = await meta.call<{
        table: string;
        columns: Array<{name: string; type: ColumnType}>;
    }>({
        method: 'POST',
        path: '/private/sumgrey/uploads/tables',
        body: {
            title: title.slice(0, 200) || 'datos',
            columns: columns.map((column) => ({
                name: toStoredColumnName(column.name),
                type: column.type,
            })),
        },
    });

    return {
        table: result.table,
        columns: result.columns.map((column) => ({...column, name: toFieldTitle(column.name)})),
    };
}

export async function appendRows(meta: Meta, table: string, rows: CellValue[][]) {
    for (let start = 0; start < rows.length; start += ROWS_PER_CALL) {
        await meta.call({
            method: 'POST',
            path: `/private/sumgrey/uploads/tables/${encodeURIComponent(table)}/rows`,
            body: {rows: rows.slice(start, start + ROWS_PER_CALL)},
        });
    }
}

export async function dropTable(meta: Meta, table: string) {
    await meta.call({
        method: 'DELETE',
        path: `/private/sumgrey/uploads/tables/${encodeURIComponent(table)}`,
    });
}

export async function replaceTable(meta: Meta, target: string, staging: string) {
    await meta.call({
        method: 'POST',
        path: `/private/sumgrey/uploads/tables/${encodeURIComponent(target)}/replace`,
        body: {staging},
    });
}

export function getUploadsConnection(meta: Meta) {
    return meta.call<UploadsConnection>({path: '/private/sumgrey/uploads/connection'});
}

export function createSource(
    meta: Meta,
    body: {
        workbookId: string;
        connectionId: string | null;
        kind: SourceKind;
        title: string;
        location: SourceLocation;
        sheets: SourceSheet[];
        schedule: SourceSchedule;
        nextSyncAt: string | null;
        userId: string;
    },
) {
    return meta.call<DataSourceInfo>({method: 'POST', path: '/private/sumgrey/sources', body});
}

export async function getSource(meta: Meta, sourceId: string) {
    try {
        return await meta.call<DataSourceInfo>({
            path: `/private/sumgrey/sources/${encodeURIComponent(sourceId)}`,
        });
    } catch (error) {
        if (
            (error as {status?: number}).status === 404 ||
            (error as {status?: number}).status === 400
        ) {
            return null;
        }
        throw error;
    }
}

export type SourcePatch = Partial<{
    connectionId: string | null;
    title: string;
    location: SourceLocation;
    sheets: SourceSheet[];
    schedule: SourceSchedule;
    status: SourceStatus;
    lastError: string | null;
    lastSyncAt: string | null;
    nextSyncAt: string | null;
    updatedBy: string;
    unlock: boolean;
}>;

export function updateSource(meta: Meta, sourceId: string, patch: SourcePatch) {
    return meta.call<DataSourceInfo>({
        method: 'POST',
        path: `/private/sumgrey/sources/${encodeURIComponent(sourceId)}`,
        body: patch,
    });
}

export function tagConnection(
    meta: Meta,
    {sourceId, connectionId, kind}: {sourceId: string; connectionId: string; kind: SourceKind},
) {
    return meta.call({
        method: 'POST',
        path: `/private/sumgrey/sources/${encodeURIComponent(sourceId)}/tag-connection`,
        body: {connectionId, kind},
    });
}

export async function getLiveConnections(meta: Meta, sourceId: string) {
    const {connections} = await meta.call<{
        connections: Array<{connectionId: string; workbookId: string | null}>;
    }>({path: `/private/sumgrey/sources/${encodeURIComponent(sourceId)}/connections`});

    return connections;
}

export function markSourceDeleted(meta: Meta, sourceId: string) {
    return meta.call({
        method: 'POST',
        path: `/private/sumgrey/sources/${encodeURIComponent(sourceId)}/delete`,
    });
}

export async function claimDueSources(meta: Meta, limit: number) {
    const {sources} = await meta.call<{sources: DataSourceInfo[]}>({
        method: 'POST',
        path: '/private/sumgrey/source-jobs/claim',
        body: {limit},
    });

    return sources;
}

export function purgeSources(meta: Meta) {
    return meta.call<{purged: number}>({
        method: 'POST',
        path: '/private/sumgrey/source-jobs/purge',
    });
}

export type StoredIntegrations = {
    hasGoogleServiceAccount: boolean;
    googleServiceAccount?: string;
    googleClientEmail: string | null;
    updatedBy: string | null;
    updatedAt: string | null;
};

export function getIntegrations(meta: Meta, withSecret = false) {
    return meta.call<StoredIntegrations>({
        path: `/private/sumgrey/integrations${withSecret ? '?withSecret=true' : ''}`,
    });
}

export function saveIntegrations(
    meta: Meta,
    body: {
        googleServiceAccount: string | null;
        googleClientEmail: string | null;
        updatedBy: string;
    },
) {
    return meta.call<StoredIntegrations>({
        method: 'POST',
        path: '/private/sumgrey/integrations',
        body,
    });
}
