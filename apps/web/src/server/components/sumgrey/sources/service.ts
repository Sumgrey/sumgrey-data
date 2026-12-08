import type {Request, Response} from '@gravity-ui/expresskit';

import type {ParsedFile, ParsedSheet} from '../../../../shared/modules/sumgrey/table-file';
import {
    MAX_ROWS,
    convertMergedRows,
    findSheet,
    formatPreviewValue,
    getSheetKey,
    mergeColumns,
    parseTableBuffer,
} from '../../../../shared/modules/sumgrey/table-file';
import type {
    DataSourceInfo,
    SourceColumn,
    SourceKind,
    SourceLocation,
    SourcePreview,
    SourceSchedule,
    SourceSheet,
} from '../../../../shared/types/sumgrey-sources';
import {SumgreyError, getGateway, toEntryName} from '../common';
import {createDatasetForTable} from '../datasets';

import {downloadSource} from './fetchers';
import type {Meta} from './meta';
import {
    appendRows,
    createSource,
    createTable,
    dropTable,
    getLiveConnections,
    getUploadsConnection,
    markSourceDeleted,
    replaceTable,
    tagConnection,
    updateSource,
} from './meta';

// Connections to files and spreadsheets: their data is copied to tables of the uploads database
// and, for the remote ones, copied again on a schedule. Every refresh loads a new table and puts
// it in place of the old one, so datasets and charts never see half the data.

const BATCH_ROWS = 5000;
const PREVIEW_ROWS = 8;
const TIME_ZONE = process.env.SG_TIMEZONE || 'Europe/Madrid';
const DAILY_HOUR = 6;

// --- schedule ---

function zonedParts(date: Date) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);

    return {
        year: get('year'),
        month: get('month'),
        day: get('day'),
        hour: get('hour'),
        minute: get('minute'),
        second: get('second'),
    };
}

// The UTC instant of a wall-clock time in the time zone of the installation.
function zonedTimeToUtc(year: number, month: number, day: number, hour: number) {
    const wanted = Date.UTC(year, month - 1, day, hour);
    let guess = wanted;

    for (let step = 0; step < 2; step++) {
        const parts = zonedParts(new Date(guess));
        const shown = Date.UTC(
            parts.year,
            parts.month - 1,
            parts.day,
            parts.hour,
            parts.minute,
            parts.second,
        );
        guess += wanted - shown;
    }

    return new Date(guess);
}

export function computeNextSync(schedule: SourceSchedule, from = new Date()): string | null {
    if (schedule === 'hourly') {
        return new Date(from.getTime() + 3600 * 1000).toISOString();
    }

    if (schedule === 'daily') {
        const today = zonedParts(from);
        let next = zonedTimeToUtc(today.year, today.month, today.day, DAILY_HOUR);

        if (next <= from) {
            const tomorrow = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
            next = zonedTimeToUtc(
                tomorrow.getUTCFullYear(),
                tomorrow.getUTCMonth() + 1,
                tomorrow.getUTCDate(),
                DAILY_HOUR,
            );
        }

        return next.toISOString();
    }

    return null;
}

// --- errors and warnings, stored as JSON and translated by the browser ---

export type SheetWarning = {sheetMissing?: boolean; missingColumns?: string[]; truncated?: boolean};

export function toWarning(warning: SheetWarning) {
    const clean: SheetWarning = {};
    if (warning.sheetMissing) clean.sheetMissing = true;
    if (warning.missingColumns?.length) clean.missingColumns = warning.missingColumns.slice(0, 20);
    if (warning.truncated) clean.truncated = true;

    return Object.keys(clean).length ? JSON.stringify(clean) : null;
}

export function serializeError(error: unknown) {
    const code = error instanceof SumgreyError ? error.code : 'SYNC_FAILED';
    const message = (error as Error)?.message || String(error);

    return JSON.stringify({code, message: message.slice(0, 1000)});
}

// --- reading and loading ---

export async function readSourceFile(meta: Meta, kind: SourceKind, location: SourceLocation) {
    const file = await downloadSource(meta, kind, location);
    let parsed: ParsedFile;

    try {
        parsed = await parseTableBuffer(file.buffer, file.fileName);
    } catch (error) {
        meta.ctx.logError('SUMGREY_SOURCE_PARSE_FAILED', error);
        throw new SumgreyError(
            400,
            'FILE_UNREADABLE',
            'The file is not a CSV or Excel file that can be read',
        );
    }

    if (!parsed.sheets.some((sheet) => sheet.rows.length)) {
        throw new SumgreyError(400, 'FILE_EMPTY', 'The file has no rows');
    }

    return {parsed, title: file.title};
}

export function toPreview(parsed: ParsedFile, title: string): SourcePreview {
    return {
        title,
        truncated: parsed.truncated,
        sheets: parsed.sheets.map((sheet) => ({
            key: getSheetKey(parsed, sheet),
            name: sheet.name,
            columns: sheet.columns,
            rows: sheet.rows.length,
            preview: sheet.rows
                .slice(0, PREVIEW_ROWS)
                .map((row) => row.map((value) => formatPreviewValue(value))),
        })),
    };
}

type LoadedSheet = {table: string; columns: SourceColumn[]; rows: number; missing: string[]};

// Loads a sheet into a new table. With `known` columns (a refresh) the table keeps them; with
// `chosen` ones (the first load) the types picked by the user are used.
export async function loadSheet(
    meta: Meta,
    {
        title,
        sheet,
        known,
        chosen,
    }: {title: string; sheet: ParsedSheet; known?: SourceColumn[]; chosen?: SourceColumn[]},
): Promise<LoadedSheet> {
    const merged = known
        ? mergeColumns(known, sheet)
        : {
              columns: sheet.columns.map((column, index) => {
                  const picked = chosen?.find((item) => item.name === column.name);
                  return {
                      name: column.name,
                      type: picked?.type ?? column.type,
                      decimalComma: column.decimalComma,
                      index,
                  };
              }),
              missing: [],
          };

    const {table} = await createTable(meta, {title, columns: merged.columns});

    try {
        for (let start = 0; start < sheet.rows.length; start += BATCH_ROWS) {
            await appendRows(
                meta,
                table,
                convertMergedRows(sheet, merged.columns, start, start + BATCH_ROWS),
            );
        }
    } catch (error) {
        await dropTable(meta, table).catch(() => {});
        throw error;
    }

    return {
        table,
        columns: merged.columns.map(({name, type, decimalComma}) => ({name, type, decimalComma})),
        rows: sheet.rows.length,
        missing: merged.missing,
    };
}

// --- refresh ---

export async function syncSheets(meta: Meta, source: DataSourceInfo): Promise<SourceSheet[]> {
    const {parsed} = await readSourceFile(meta, source.kind, source.location);
    const now = new Date().toISOString();
    const sheets: SourceSheet[] = [];

    for (const sheet of source.sheets) {
        const found = findSheet(parsed, sheet.key, source.sheets.length);

        if (!found) {
            // the data stays as it was
            sheets.push({...sheet, warning: toWarning({sheetMissing: true})});
            continue;
        }

        const loaded = await loadSheet(meta, {
            title: sheet.name,
            sheet: found,
            known: sheet.columns,
        });

        try {
            await replaceTable(meta, sheet.table, loaded.table);
        } catch (error) {
            await dropTable(meta, loaded.table).catch(() => {});
            throw error;
        }

        sheets.push({
            ...sheet,
            columns: loaded.columns,
            rows: loaded.rows,
            updatedAt: now,
            warning: toWarning({
                missingColumns: loaded.missing,
                truncated: parsed.truncated && found.rows.length >= MAX_ROWS,
            }),
        });
    }

    return sheets;
}

// Refreshes a source claimed by the background job (or requested with "Refresh now").
export async function runSourceSync(meta: Meta, source: DataSourceInfo) {
    try {
        const live = await getLiveConnections(meta, source.sourceId);

        if (!live.length) {
            await markSourceDeleted(meta, source.sourceId);
            return;
        }

        // the connection may have been deleted while a copy of its workbook still uses the data
        const connectionId = live.some((item) => item.connectionId === source.connectionId)
            ? source.connectionId
            : live[0].connectionId;

        const sheets = await syncSheets(meta, source);

        await updateSource(meta, source.sourceId, {
            sheets,
            connectionId,
            status: 'ok',
            lastError: null,
            lastSyncAt: new Date().toISOString(),
            nextSyncAt: computeNextSync(source.schedule),
            unlock: true,
        });

        meta.ctx.log('SUMGREY_SOURCE_SYNCED', {sourceId: source.sourceId, sheets: sheets.length});
    } catch (error) {
        meta.ctx.logError('SUMGREY_SOURCE_SYNC_FAILED', error, {sourceId: source.sourceId});

        await updateSource(meta, source.sourceId, {
            status: 'error',
            lastError: serializeError(error),
            nextSyncAt: computeNextSync(source.schedule),
            unlock: true,
        }).catch((updateError) => meta.ctx.logError('SUMGREY_SOURCE_STATUS_FAILED', updateError));
    }
}

// --- creation ---

async function getUniqueName(
    req: Request,
    res: Response,
    {
        workbookId,
        scope,
        title,
    }: {workbookId: string; scope: 'connection' | 'dataset'; title: string},
) {
    const {api, base} = getGateway(req, res);
    const baseName = toEntryName(title);
    const {responseData} = await api.us.getWorkbookEntries({
        ...base,
        args: {workbookId, scope, pageSize: 200, filters: {name: baseName}},
    });
    const names = new Set(
        responseData.entries.map((entry) => (entry.key || '').split('/').pop()?.toLowerCase()),
    );

    let name = baseName;
    for (let index = 2; names.has(name.toLowerCase()); index++) {
        name = `${baseName} (${index})`;
    }

    return name;
}

async function createUploadsConnection(
    req: Request,
    res: Response,
    meta: Meta,
    {workbookId, title}: {workbookId: string; title: string},
) {
    const {api, base} = getGateway(req, res);
    const storage = await getUploadsConnection(meta);
    const name = await getUniqueName(req, res, {workbookId, scope: 'connection', title});

    const {responseData} = await api.bi.createConnection({
        ...base,
        args: {
            type: 'postgres',
            name,
            workbook_id: workbookId,
            host: storage.host,
            port: storage.port,
            username: storage.username,
            password: storage.password,
            db_name: storage.database,
            raw_sql_level: 'off',
            ssl_enable: 'off',
            cache_ttl_sec: null,
        },
    });

    return {connectionId: responseData.id, name};
}

function getDatasetTitle(title: string, sheet: SourceSheet, count: number) {
    return count > 1 ? `${title} - ${sheet.name}` : title;
}

export async function createSheetDataset(
    req: Request,
    res: Response,
    {
        workbookId,
        connectionId,
        title,
        sheet,
        count,
    }: {workbookId: string; connectionId: string; title: string; sheet: SourceSheet; count: number},
) {
    const dataset = await createDatasetForTable(req, res, {
        workbookId,
        table: sheet.table,
        title: getDatasetTitle(title, sheet, count),
        connectionId,
    });

    return dataset.datasetId;
}

export type NewSheet = {key: string; columns?: SourceColumn[]};
export type UploadedSheet = {
    key: string;
    name: string;
    table: string;
    columns: SourceColumn[];
    rows: number;
    // columns of the previous version that the new file no longer has (replacing a file)
    missingColumns?: string[];
};

// Loads the chosen sheets of a remote file into new tables.
export async function loadRemoteSheets(
    meta: Meta,
    {kind, location, chosen}: {kind: SourceKind; location: SourceLocation; chosen: NewSheet[]},
) {
    const {parsed, title} = await readSourceFile(meta, kind, location);
    const now = new Date().toISOString();
    const sheets: SourceSheet[] = [];

    try {
        for (const item of chosen) {
            const sheet = findSheet(parsed, item.key, chosen.length);
            if (!sheet) {
                throw new SumgreyError(
                    400,
                    'SHEET_NOT_FOUND',
                    `The sheet "${item.key}" is not in the file`,
                );
            }

            const loaded = await loadSheet(meta, {title: sheet.name, sheet, chosen: item.columns});
            sheets.push({
                key: getSheetKey(parsed, sheet),
                name: sheet.name,
                table: loaded.table,
                columns: loaded.columns,
                rows: loaded.rows,
                updatedAt: now,
                warning: toWarning({truncated: parsed.truncated && sheet.rows.length >= MAX_ROWS}),
            });
        }
    } catch (error) {
        await Promise.all(sheets.map((sheet) => dropTable(meta, sheet.table).catch(() => {})));
        throw error;
    }

    return {sheets, title};
}

export async function createSourceConnection(
    req: Request,
    res: Response,
    meta: Meta,
    args: {
        workbookId: string;
        kind: SourceKind;
        title: string;
        location: SourceLocation;
        sheets: SourceSheet[];
        schedule: SourceSchedule;
        createDatasets: boolean;
        userId: string;
    },
) {
    let source: DataSourceInfo | null = null;

    try {
        const {connectionId, name} = await createUploadsConnection(req, res, meta, {
            workbookId: args.workbookId,
            title: args.title,
        });

        source = await createSource(meta, {
            workbookId: args.workbookId,
            connectionId,
            kind: args.kind,
            title: name,
            location: args.location,
            sheets: args.sheets,
            schedule: args.kind === 'file' ? 'manual' : args.schedule,
            nextSyncAt: args.kind === 'file' ? null : computeNextSync(args.schedule),
            userId: args.userId,
        });

        await tagConnection(meta, {sourceId: source.sourceId, connectionId, kind: args.kind});

        const sheets = [...args.sheets];
        if (args.createDatasets) {
            for (const [index, sheet] of sheets.entries()) {
                try {
                    const datasetId = await createSheetDataset(req, res, {
                        workbookId: args.workbookId,
                        connectionId,
                        title: name,
                        sheet,
                        count: sheets.length,
                    });
                    sheets[index] = {...sheet, datasetId};
                } catch (error) {
                    // the connection is still useful: the dataset can be created from its page
                    req.ctx.logError('SUMGREY_SOURCE_DATASET_FAILED', error);
                }
            }
            source = await updateSource(meta, source.sourceId, {sheets});
        }

        return {source, connectionId};
    } catch (error) {
        if (source) {
            // its tables go away with it
            await markSourceDeleted(meta, source.sourceId).catch(() => {});
        } else {
            await Promise.all(
                args.sheets.map((sheet) => dropTable(meta, sheet.table).catch(() => {})),
            );
        }
        throw error;
    }
}
