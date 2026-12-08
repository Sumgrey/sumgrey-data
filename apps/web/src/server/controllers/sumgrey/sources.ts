import type {Request, Response} from '@gravity-ui/expresskit';

import type {ColumnType} from '../../../shared/modules/sumgrey/table-file';
import type {
    IntegrationsStatus,
    SourceColumn,
    SourceKind,
    SourceSchedule,
    SourceSheet,
} from '../../../shared/types/sumgrey-sources';
import {
    REMOTE_SOURCE_KINDS,
    SOURCE_KINDS,
    SOURCE_SCHEDULES,
} from '../../../shared/types/sumgrey-sources';
import {SumgreyError, assertAdmin, assertCanEdit, sendError} from '../../components/sumgrey/common';
import {normalizeLocation} from '../../components/sumgrey/sources/fetchers';
import {getAccessToken, parseServiceAccount} from '../../components/sumgrey/sources/google';
import type {Meta} from '../../components/sumgrey/sources/meta';
import {
    dropTable,
    getIntegrations,
    getSource,
    metaForRequest,
    replaceTable,
    saveIntegrations,
    updateSource,
} from '../../components/sumgrey/sources/meta';
import type {NewSheet, UploadedSheet} from '../../components/sumgrey/sources/service';
import {
    computeNextSync,
    createSheetDataset,
    createSourceConnection,
    loadRemoteSheets,
    readSourceFile,
    toPreview,
    toWarning,
} from '../../components/sumgrey/sources/service';
import {wakeSourcesWorker} from '../../components/sumgrey/sources/worker';

// Connections to files and spreadsheets (uploaded file, Google Sheets, OneDrive or SharePoint, file
// by URL) and the integrations they use.

const COLUMN_TYPES: ColumnType[] = ['string', 'integer', 'float', 'date', 'datetime', 'boolean'];
const TABLE_RE = /^u_[a-z0-9_]{1,60}$/;
const SOURCE_ID_RE = /^[0-9a-f-]{36}$/;
const MAX_SHEETS = 50;

function handle(handler: (req: Request, res: Response) => Promise<unknown>) {
    return async (req: Request, res: Response) => {
        try {
            const result = await handler(req, res);
            res.status(200).send(result ?? {});
        } catch (error) {
            sendError(req, res, error);
        }
    };
}

function getUserId(req: Request) {
    return String(req.ctx.get('user')?.userId || '');
}

function badRequest(what: string): never {
    throw new SumgreyError(400, 'BAD_REQUEST', `Invalid ${what}`);
}

function getString(value: unknown, name: string, max = 300) {
    if (typeof value !== 'string' || !value.trim() || value.length > max) {
        badRequest(name);
    }
    return value.trim();
}

function getKind(value: unknown): SourceKind {
    return SOURCE_KINDS.includes(value as SourceKind) ? (value as SourceKind) : badRequest('kind');
}

function getSchedule(value: unknown): SourceSchedule {
    return SOURCE_SCHEDULES.includes(value as SourceSchedule)
        ? (value as SourceSchedule)
        : badRequest('schedule');
}

function getColumns(value: unknown): SourceColumn[] {
    if (!Array.isArray(value) || value.length > 200) {
        badRequest('columns');
    }
    return value.map((column) => {
        const type = (column as SourceColumn)?.type;
        if (!COLUMN_TYPES.includes(type)) {
            badRequest('column type');
        }
        return {
            name: getString((column as SourceColumn).name, 'column name', 200),
            type,
            decimalComma: Boolean((column as SourceColumn).decimalComma),
        };
    });
}

function getNewSheets(value: unknown): NewSheet[] {
    if (!Array.isArray(value) || !value.length || value.length > MAX_SHEETS) {
        badRequest('sheets');
    }
    return value.map((sheet) => ({
        key: getString((sheet as NewSheet).key, 'sheet', 300),
        columns: (sheet as NewSheet).columns ? getColumns((sheet as NewSheet).columns) : undefined,
    }));
}

function getUploadedSheets(value: unknown): UploadedSheet[] {
    if (!Array.isArray(value) || !value.length || value.length > MAX_SHEETS) {
        badRequest('sheets');
    }
    return value.map((sheet) => {
        const item = sheet as UploadedSheet;
        if (!TABLE_RE.test(String(item.table)) || !Number.isInteger(item.rows) || item.rows < 0) {
            badRequest('sheet');
        }
        return {
            key: getString(item.key, 'sheet', 300),
            name: getString(item.name, 'sheet name', 300),
            table: item.table,
            columns: getColumns(item.columns),
            rows: item.rows,
            missingColumns: Array.isArray(item.missingColumns)
                ? item.missingColumns
                      .filter((name): name is string => typeof name === 'string')
                      .map((name) => name.slice(0, 300))
                : undefined,
        };
    });
}

function toSourceSheet(sheet: UploadedSheet, updatedAt: string): SourceSheet {
    return {
        key: sheet.key,
        name: sheet.name,
        table: sheet.table,
        columns: sheet.columns,
        rows: sheet.rows,
        updatedAt,
        warning: null,
        datasetId: null,
    };
}

async function loadSource(meta: Meta, req: Request) {
    const sourceId = String(req.params.sourceId || '');
    if (!SOURCE_ID_RE.test(sourceId)) {
        badRequest('source');
    }

    const source = await getSource(meta, sourceId);
    if (!source || source.deletedAt) {
        throw new SumgreyError(404, 'SOURCE_NOT_FOUND', 'The connection no longer exists');
    }

    return source;
}

function assertNotSyncing(status: string) {
    if (status === 'syncing') {
        throw new SumgreyError(
            409,
            'SOURCE_BUSY',
            'The data is being refreshed. Try again in a moment',
        );
    }
}

export const sumgreySourcesController = {
    // Reads a remote file without keeping anything: its sheets, columns and first rows.
    preview: handle(async (req, res) => {
        assertCanEdit(req);
        const kind = getKind(req.body?.kind);
        if (!REMOTE_SOURCE_KINDS.includes(kind)) {
            badRequest('kind');
        }
        const location = normalizeLocation(kind, getString(req.body?.url, 'link', 2000));
        const {parsed, title} = await readSourceFile(metaForRequest(req, res), kind, location);

        return toPreview(parsed, title);
    }),

    create: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const kind = getKind(req.body?.kind);
        const workbookId = getString(req.body?.workbookId, 'workbook', 100);
        const title = getString(req.body?.title, 'name', 200);
        const schedule = kind === 'file' ? 'manual' : getSchedule(req.body?.schedule);
        const createDatasets = req.body?.createDatasets !== false;

        if (kind === 'file') {
            const now = new Date().toISOString();
            const sheets = getUploadedSheets(req.body?.sheets).map((sheet) =>
                toSourceSheet(sheet, now),
            );
            const fileName =
                typeof req.body?.fileName === 'string' ? req.body.fileName.slice(0, 300) : '';

            return createSourceConnection(req, res, meta, {
                workbookId,
                kind,
                title,
                location: {fileName},
                sheets,
                schedule,
                createDatasets,
                userId: getUserId(req),
            });
        }

        const location = normalizeLocation(kind, getString(req.body?.url, 'link', 2000));
        const {sheets} = await loadRemoteSheets(meta, {
            kind,
            location,
            chosen: getNewSheets(req.body?.sheets),
        });

        return createSourceConnection(req, res, meta, {
            workbookId,
            kind,
            title,
            location,
            sheets,
            schedule,
            createDatasets,
            userId: getUserId(req),
        });
    }),

    get: handle(async (req, res) => loadSource(metaForRequest(req, res), req)),

    // Schedule or link of a remote source.
    update: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const source = await loadSource(meta, req);
        const patch: Parameters<typeof updateSource>[2] = {updatedBy: getUserId(req)};

        if (req.body?.schedule !== undefined) {
            if (source.kind === 'file') {
                badRequest('schedule');
            }
            patch.schedule = getSchedule(req.body.schedule);
            if (source.status !== 'syncing') {
                patch.nextSyncAt = computeNextSync(patch.schedule);
            }
        }

        if (req.body?.url !== undefined) {
            if (source.kind === 'file') {
                badRequest('link');
            }
            assertNotSyncing(source.status);
            patch.location = normalizeLocation(source.kind, getString(req.body.url, 'link', 2000));
            // read the new link right away
            patch.status = 'syncing';
            patch.nextSyncAt = new Date().toISOString();
            patch.lastError = null;
        }

        const updated = await updateSource(meta, source.sourceId, patch);
        if (patch.status === 'syncing') {
            wakeSourcesWorker();
        }

        return updated;
    }),

    refresh: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const source = await loadSource(meta, req);

        if (source.kind === 'file') {
            badRequest('source');
        }
        if (source.status === 'syncing') {
            return source;
        }

        const updated = await updateSource(meta, source.sourceId, {
            status: 'syncing',
            nextSyncAt: new Date().toISOString(),
            lastError: null,
            updatedBy: getUserId(req),
        });
        wakeSourcesWorker();

        return updated;
    }),

    // The sheets of the current file, to add more of them.
    sourcePreview: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const source = await loadSource(meta, req);
        if (source.kind === 'file') {
            badRequest('source');
        }
        const {parsed, title} = await readSourceFile(meta, source.kind, source.location);

        return toPreview(parsed, title);
    }),

    addSheets: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const source = await loadSource(meta, req);
        assertNotSyncing(source.status);

        const chosen = getNewSheets(req.body?.sheets).filter(
            (item) => !source.sheets.some((sheet) => sheet.key === item.key),
        );
        if (!chosen.length) {
            return source;
        }
        if (source.sheets.length + chosen.length > MAX_SHEETS) {
            badRequest('sheets');
        }

        const {sheets} = await loadRemoteSheets(meta, {
            kind: source.kind,
            location: source.location,
            chosen,
        });

        const connectionId = getString(req.body?.connectionId, 'connection', 100);
        const all = [...source.sheets];
        for (const sheet of sheets) {
            let datasetId: string | null = null;
            if (req.body?.createDatasets !== false) {
                datasetId = await createSheetDataset(req, res, {
                    workbookId: source.workbookId,
                    connectionId,
                    title: source.title,
                    sheet,
                    count: 2,
                }).catch(() => null);
            }
            all.push({
                ...sheet,
                datasetId: connectionId === source.connectionId ? datasetId : null,
            });
        }

        return updateSource(meta, source.sourceId, {sheets: all, updatedBy: getUserId(req)});
    }),

    removeSheet: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const source = await loadSource(meta, req);
        assertNotSyncing(source.status);

        const key = getString(req.body?.key, 'sheet', 300);
        const sheet = source.sheets.find((item) => item.key === key);
        if (!sheet) {
            return source;
        }
        if (source.sheets.length === 1) {
            throw new SumgreyError(400, 'LAST_SHEET', 'A connection keeps at least one sheet');
        }

        const updated = await updateSource(meta, source.sourceId, {
            sheets: source.sheets.filter((item) => item.key !== key),
            updatedBy: getUserId(req),
        });
        await dropTable(meta, sheet.table).catch((error) =>
            req.ctx.logError('SUMGREY_SOURCE_TABLE_DROP_FAILED', error),
        );

        return updated;
    }),

    // A new version of an uploaded file: the browser has loaded its sheets into new tables, which
    // take the place of the current ones (same table names, so datasets keep working).
    replaceFile: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const source = await loadSource(meta, req);
        if (source.kind !== 'file') {
            badRequest('source');
        }

        const uploaded = getUploadedSheets(req.body?.sheets);
        const now = new Date().toISOString();
        const sheets: SourceSheet[] = [];

        for (const sheet of source.sheets) {
            const next = uploaded.find((item) => item.key === sheet.key);
            if (!next) {
                sheets.push({...sheet, warning: toWarning({sheetMissing: true})});
                continue;
            }
            await replaceTable(meta, sheet.table, next.table);
            sheets.push({
                ...sheet,
                columns: next.columns,
                rows: next.rows,
                updatedAt: now,
                warning: toWarning({missingColumns: next.missingColumns}),
            });
        }

        // sheets that the first version did not have become new ones
        uploaded
            .filter((item) => !source.sheets.some((sheet) => sheet.key === item.key))
            .forEach((item) => sheets.push(toSourceSheet(item, now)));

        const fileName =
            typeof req.body?.fileName === 'string' ? req.body.fileName.slice(0, 300) : '';

        return updateSource(meta, source.sourceId, {
            sheets,
            location: {...source.location, fileName: fileName || source.location.fileName},
            lastSyncAt: now,
            status: 'ok',
            lastError: null,
            updatedBy: getUserId(req),
        });
    }),

    createDataset: handle(async (req, res) => {
        assertCanEdit(req);
        const meta = metaForRequest(req, res);
        const source = await loadSource(meta, req);
        const key = getString(req.body?.key, 'sheet', 300);
        const connectionId = getString(req.body?.connectionId, 'connection', 100);
        const workbookId = getString(req.body?.workbookId, 'workbook', 100);
        const sheet = source.sheets.find((item) => item.key === key);
        if (!sheet) {
            badRequest('sheet');
        }

        const datasetId = await createSheetDataset(req, res, {
            workbookId,
            connectionId,
            title: source.title,
            sheet,
            count: source.sheets.length,
        });

        // the dataset is remembered for the connection the source was created with
        if (connectionId === source.connectionId) {
            await updateSource(meta, source.sourceId, {
                sheets: source.sheets.map((item) =>
                    item.key === key ? {...item, datasetId} : item,
                ),
            });
        }

        return {datasetId};
    }),

    // --- integrations ---

    integrationsStatus: handle(async (req, res): Promise<IntegrationsStatus> => {
        const integrations = await getIntegrations(metaForRequest(req, res));

        return {
            google: {
                configured: integrations.hasGoogleServiceAccount,
                email: integrations.googleClientEmail,
            },
        };
    }),

    getIntegrations: handle(async (req, res) => {
        assertAdmin(req);
        const integrations = await getIntegrations(metaForRequest(req, res));

        return {
            google: {
                configured: integrations.hasGoogleServiceAccount,
                email: integrations.googleClientEmail,
                updatedAt: integrations.updatedAt,
            },
        };
    }),

    saveIntegrations: handle(async (req, res) => {
        assertAdmin(req);
        const meta = metaForRequest(req, res);
        const raw = req.body?.googleServiceAccount;
        let account: {json: string; email: string} | null = null;

        if (raw !== null) {
            const json = getString(raw, 'key', 20000);
            const parsed = parseServiceAccount(json);
            // a key that Google refuses is not saved
            await getAccessToken(parsed, {force: true});
            account = {json, email: parsed.clientEmail};
        }

        const saved = await saveIntegrations(meta, {
            googleServiceAccount: account?.json ?? null,
            googleClientEmail: account?.email ?? null,
            updatedBy: getUserId(req),
        });

        return {
            google: {
                configured: saved.hasGoogleServiceAccount,
                email: saved.googleClientEmail,
                updatedAt: saved.updatedAt,
            },
        };
    }),

    testIntegrations: handle(async (req, res) => {
        assertAdmin(req);
        const integrations = await getIntegrations(metaForRequest(req, res), true);

        if (!integrations.googleServiceAccount) {
            throw new SumgreyError(400, 'GOOGLE_NOT_CONFIGURED', 'Google is not set up');
        }

        await getAccessToken(parseServiceAccount(integrations.googleServiceAccount), {force: true});

        return {ok: true};
    }),
};
