import crypto from 'crypto';

import type {Request, Response} from '@gravity-ui/expresskit';

import type {ValidateDatasetUpdate} from '../../../shared/schema/bi/types';
import type {Dataset} from '../../../shared/types/dataset';

import {SumgreyError, callMetaPrivate, getErrorMessage, getGateway, toEntryName} from './common';

// Turns a table of the uploads storage into a dataset of a workbook: shared by file uploads,
// open data imports and the AI assistant.

export type UploadColumnType = 'string' | 'integer' | 'float' | 'date' | 'datetime' | 'boolean';
export type UploadColumn = {name: string; type: UploadColumnType};
export type UploadValue = string | number | boolean | null;

export type DatasetFieldHint = {
    // title of the column, as created in the table
    name: string;
    cast?: 'geopoint';
    aggregation?: 'sum' | 'avg' | 'max' | 'min' | 'countunique';
    description?: string;
};

export type UploadsConnection = {
    host: string;
    port: number;
    database: string;
    username: string;
    password: string;
};

const ROWS_PER_CALL = 5000;
export const MAX_IMPORT_ROWS = 200000;

const CONNECTION_TITLE: Record<string, string> = {
    es: 'Datos subidos',
    en: 'Uploaded data',
};

export function getLang(res: Response) {
    return res.locals.lang === 'es' ? 'es' : 'en';
}

// The PostgreSQL connector of the data service escapes "%" in column names twice, so a column
// such as "Tasa de paro (%)" cannot be queried. Columns are stored with the full-width sign and
// the dataset fields get the original title back.
const STORED_PERCENT = '％';

export function toStoredColumnName(name: string) {
    return name.replace(/%/g, STORED_PERCENT);
}

export function toFieldTitle(name: string) {
    return name.split(STORED_PERCENT).join('%');
}

export async function createUploadTable(
    req: Request,
    res: Response,
    {title, columns}: {title: string; columns: UploadColumn[]},
) {
    const result = await callMetaPrivate<{table: string; columns: UploadColumn[]}>(req, res, {
        method: 'POST',
        path: '/private/sumgrey/uploads/tables',
        body: {
            title,
            columns: columns.map((column) => ({...column, name: toStoredColumnName(column.name)})),
        },
    });

    return {
        ...result,
        columns: result.columns.map((column) => ({...column, name: toFieldTitle(column.name)})),
    };
}

export async function appendUploadRows(
    req: Request,
    res: Response,
    {table, rows}: {table: string; rows: UploadValue[][]},
) {
    let inserted = 0;

    for (let start = 0; start < rows.length; start += ROWS_PER_CALL) {
        const result = await callMetaPrivate<{inserted: number}>(req, res, {
            method: 'POST',
            path: `/private/sumgrey/uploads/tables/${encodeURIComponent(table)}/rows`,
            body: {rows: rows.slice(start, start + ROWS_PER_CALL)},
        });
        inserted += result.inserted;
    }

    return {inserted};
}

export async function deleteUploadTable(req: Request, res: Response, table: string) {
    await callMetaPrivate(req, res, {
        method: 'DELETE',
        path: `/private/sumgrey/uploads/tables/${encodeURIComponent(table)}`,
    });
}

// The workbook gets one PostgreSQL connection to the uploads storage, reused by every upload.
export async function ensureUploadsConnection(req: Request, res: Response, workbookId: string) {
    const {api, base} = getGateway(req, res);
    const storage = await callMetaPrivate<UploadsConnection>(req, res, {
        path: '/private/sumgrey/uploads/connection',
    });

    const {responseData: entriesData} = await api.us.getWorkbookEntries({
        ...base,
        args: {workbookId, scope: 'connection', pageSize: 200},
    });

    for (const entry of entriesData.entries) {
        if (entry.type !== 'postgres') {
            continue;
        }

        try {
            const {responseData: connection} = await api.bi.getConnection({
                ...base,
                args: {connectionId: entry.entryId, workbookId},
            });
            const data = connection as unknown as {db_name?: string; username?: string};

            if (data.db_name === storage.database && data.username === storage.username) {
                return entry.entryId;
            }
        } catch (error) {
            req.ctx.logError('SUMGREY_UPLOADS_CONNECTION_READ_FAILED', error);
        }
    }

    const lang = getLang(res);
    const names = new Set(
        entriesData.entries.map((entry) => (entry.key || '').split('/').pop()?.toLowerCase()),
    );
    let name = CONNECTION_TITLE[lang];
    for (let index = 2; names.has(name.toLowerCase()); index++) {
        name = `${CONNECTION_TITLE[lang]} ${index}`;
    }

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

    return responseData.id;
}

type DatasetBody = Partial<Dataset['dataset']>;

type SchemaField = {
    guid: string;
    title: string;
    source?: string;
    type?: string;
    data_type?: string;
    cast?: string;
    aggregation?: string;
    calc_mode?: string;
    hidden?: boolean;
};

// add_source and add_source_avatar are not described by the shared update type
function asUpdates(updates: unknown[]) {
    return updates as ValidateDatasetUpdate[];
}

// "[40.4168, -3.7038]": the text form of a geopoint (spreadsheets and databases keep it as text).
function parseCoordinates(value: unknown) {
    const text = String(value).trim();
    if (!text.startsWith('[') || !text.endsWith(']')) {
        return null;
    }
    const parts = text.slice(1, -1).split(',');
    if (parts.length !== 2 || parts.some((part) => !part.trim())) {
        return null;
    }
    const [lat, lon] = parts.map(Number);
    return Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        Math.abs(lat) <= 90 &&
        Math.abs(lon) <= 180
        ? [lat, lon]
        : null;
}

export function looksLikeCoordinates(values: unknown[]) {
    const filled = values.filter(
        (value) => value !== null && value !== undefined && String(value).trim() !== '',
    );
    if (!filled.length) {
        return false;
    }
    const valid = filled.filter((value) => parseCoordinates(value) !== null);
    return valid.length / filled.length >= 0.8;
}

// "[[[40.43, -3.70], [40.44, -3.69], ...]]": the text form of a geopolygon (zone boundaries).
function isPolygonText(value: unknown) {
    const text = String(value).trim();
    if (!text.startsWith('[[[') || !text.endsWith(']]]')) {
        return false;
    }
    try {
        const rings = JSON.parse(text) as unknown;
        return (
            Array.isArray(rings) &&
            rings.length > 0 &&
            rings.every(
                (ring) =>
                    Array.isArray(ring) &&
                    ring.length >= 3 &&
                    ring.every(
                        (point) =>
                            Array.isArray(point) &&
                            point.length === 2 &&
                            Math.abs(Number(point[0])) <= 90 &&
                            Math.abs(Number(point[1])) <= 180,
                    ),
            )
        );
    } catch {
        return false;
    }
}

export function looksLikePolygon(values: unknown[]) {
    const filled = values.filter(
        (value) => value !== null && value !== undefined && String(value).trim() !== '',
    );
    return filled.length > 0 && filled.filter(isPolygonText).length / filled.length >= 0.8;
}

const LATITUDE = /^(lat|latitud|latitude)$/i;
const LONGITUDE = /^(lon|lng|long|longitud|longitude)$/i;
const NUMERIC = ['integer', 'uinteger', 'float'];
// numbers that identify, date or place something: grouped by, never added up
const NOT_A_MEASURE =
    /(^|[_\s])(id|codigo|cod|code|cp|zip|anio|año|ano|year|mes|month|dia|day|semana|week|hora|hour|lat|latitud|latitude|lon|lng|longitud|longitude)($|[_\s])/i;
// values that are averaged rather than added up
const AVERAGED =
    /(^|[_\s])(precio|price|pct|porcentaje|percent|tasa|rate|ratio|media|promedio|avg|m2|nps|puntuacion|score|edad|age|valoracion|rating|dias|days|duracion|duration|tiempo|time|minutos|minutes|segundos|seconds)($|[_\s])/i;

// "fecha_captacion" -> "Fecha captacion": database columns read as titles
export function humanizeColumnName(name: string) {
    if (!/^[a-z0-9_]+$/.test(name) || !/[a-z]/.test(name)) {
        return name;
    }
    const text = name.replace(/_+/g, ' ').trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
}

// The first rows of a dataset that is not saved yet, by field title.
async function previewColumns(
    req: Request,
    res: Response,
    {dataset, workbookId}: {dataset: DatasetBody; workbookId: string | null},
) {
    const {api, base} = getGateway(req, res);
    const {responseData} = await api.bi.getPreview({
        ...base,
        args: {
            datasetId: '',
            version: 'draft',
            dataset: dataset as Dataset['dataset'],
            workbookId: workbookId ?? undefined,
            limit: 50,
        },
    });
    const result = responseData.result?.data ?? responseData.result?.regular;
    const names = (result?.Type?.[1]?.[1] ?? []).map((column) => String(column[0]));
    const rows = result?.Data ?? [];
    const columns = new Map<string, unknown[]>();
    names.forEach((name, index) => {
        columns.set(
            name,
            rows.map((row) => row[index]),
        );
    });
    return columns;
}

// Better defaults for a new dataset: text coordinates become geopoints and text boundaries
// geopolygons (maps work at once),
// latitude and longitude get a geopoint field, and, when asked, column names read as titles and
// numbers get an aggregation (ids, years and coordinates stay as dimensions).
export async function improveDatasetFields(
    req: Request,
    res: Response,
    {
        dataset,
        workbookId,
        humanize = false,
        aggregations = false,
        lang = 'es',
    }: {
        dataset: DatasetBody;
        workbookId: string | null;
        humanize?: boolean;
        aggregations?: boolean;
        lang?: string;
    },
): Promise<DatasetBody> {
    const {api, base} = getGateway(req, res);
    const schema = ((dataset.result_schema ?? []) as unknown as SchemaField[]).filter(
        (field) => !field.hidden,
    );
    const updates: Record<string, unknown>[] = [];
    const changes = new Map<string, Record<string, unknown>>();
    const change = (field: SchemaField, values: Record<string, unknown>) => {
        changes.set(field.guid, {...(changes.get(field.guid) ?? {guid: field.guid}), ...values});
    };

    const textFields = schema.filter(
        (field) => field.data_type === 'string' && field.calc_mode !== 'formula',
    );
    let geoFound = schema.some((field) => ['geopoint', 'geopolygon'].includes(String(field.cast)));

    if (textFields.length) {
        try {
            const columns = await previewColumns(req, res, {dataset, workbookId});
            textFields.forEach((field) => {
                const values = columns.get(field.title) ?? columns.get(field.guid) ?? [];
                if (looksLikeCoordinates(values)) {
                    change(field, {cast: 'geopoint'});
                    geoFound = true;
                } else if (looksLikePolygon(values)) {
                    // zone boundaries: maps colored by zone work at once
                    change(field, {cast: 'geopolygon', aggregation: 'none'});
                }
            });
        } catch (error) {
            req.ctx.logError('SUMGREY_DATASET_PREVIEW_FAILED', {message: getErrorMessage(error)});
        }
    }

    schema.forEach((field) => {
        const name = field.source || field.title;

        if (humanize && field.calc_mode !== 'formula') {
            const title = humanizeColumnName(field.title);
            if (title !== field.title) {
                change(field, {title});
            }
        }

        if (aggregations && NUMERIC.includes(String(field.data_type))) {
            if (NOT_A_MEASURE.test(name)) {
                if (field.aggregation && field.aggregation !== 'none') {
                    change(field, {aggregation: 'none'});
                }
            } else if (!field.aggregation || field.aggregation === 'none') {
                change(field, {aggregation: AVERAGED.test(name) ? 'avg' : 'sum'});
            }
        }
    });

    changes.forEach((field) => updates.push({action: 'update_field', field}));

    const latitude = schema.find(
        (field) => NUMERIC.includes(String(field.data_type)) && LATITUDE.test(field.title),
    );
    const longitude = schema.find(
        (field) => NUMERIC.includes(String(field.data_type)) && LONGITUDE.test(field.title),
    );
    if (!geoFound && latitude && longitude) {
        const title = lang === 'es' ? 'Coordenadas' : 'Coordinates';
        if (!schema.some((field) => field.title.toLowerCase() === title.toLowerCase())) {
            const titleOf = (field: SchemaField) =>
                String(changes.get(field.guid)?.title ?? field.title);
            updates.push({
                action: 'add_field',
                field: {
                    guid: crypto.randomUUID(),
                    title,
                    formula: `GEOPOINT([${titleOf(latitude)}], [${titleOf(longitude)}])`,
                    calc_mode: 'formula',
                    source: '',
                    hidden: false,
                    aggregation: 'none',
                    managed_by: 'user',
                    description: '',
                },
            });
        }
    }

    if (!updates.length) {
        return dataset;
    }

    try {
        const {responseData} = await api.bi.validateDataset({
            ...base,
            args: {datasetId: '', workbookId, data: {dataset, updates: asUpdates(updates)}},
        });
        return (responseData as unknown as {dataset: DatasetBody}).dataset;
    } catch (error) {
        // these are only better defaults: the dataset is still useful without them
        req.ctx.logError('SUMGREY_DATASET_DEFAULTS_FAILED', {message: getErrorMessage(error)});
        return dataset;
    }
}

export async function createDatasetForTable(
    req: Request,
    res: Response,
    {
        workbookId,
        table,
        schemaName,
        title,
        fields = [],
        connectionId: knownConnectionId,
        humanize = false,
        aggregations = false,
    }: {
        workbookId: string;
        table: string;
        // the schema of the table, when the database has several
        schemaName?: string;
        title: string;
        fields?: DatasetFieldHint[];
        // by default, the connection of the workbook to the uploads database
        connectionId?: string;
        // database tables: column names as titles and an aggregation for numbers
        humanize?: boolean;
        aggregations?: boolean;
    },
) {
    const {api, base} = getGateway(req, res);
    const connectionId = knownConnectionId ?? (await ensureUploadsConnection(req, res, workbookId));

    const {responseData: sourcesData} = await api.bi.getSources({
        ...base,
        args: {connectionId, workbookId, search_text: table},
    });

    const template = sourcesData.sources.find((source) => {
        const parameters = (source as {parameters?: {table_name?: string; schema_name?: string}})
            .parameters;
        return (
            parameters?.table_name === table &&
            (!schemaName || !parameters.schema_name || parameters.schema_name === schemaName)
        );
    });

    if (!template) {
        throw new SumgreyError(404, 'SOURCE_NOT_FOUND', `Table ${table} is not available`);
    }

    const sourceId = crypto.randomUUID();
    const {responseData: validated} = await api.bi.validateDataset({
        ...base,
        args: {
            datasetId: '',
            workbookId,
            data: {
                dataset: {},
                updates: asUpdates([
                    {action: 'add_source', source: {...template, id: sourceId, title}},
                    {
                        action: 'add_source_avatar',
                        source_avatar: {
                            id: crypto.randomUUID(),
                            source_id: sourceId,
                            title,
                            is_root: true,
                        },
                    },
                ]),
            },
        },
    });

    let dataset: DatasetBody = (validated as unknown as {dataset: DatasetBody}).dataset;
    const schema = dataset.result_schema ?? [];
    const updates = schema
        .map((field) => {
            const fieldTitle = toFieldTitle(field.title);
            const hint = fields.find((item) => item.name === fieldTitle);

            if (!hint && fieldTitle === field.title) {
                return null;
            }

            return {
                action: 'update_field',
                field: {
                    guid: field.guid,
                    ...(fieldTitle === field.title ? {} : {title: fieldTitle}),
                    ...(hint?.cast ? {cast: hint.cast} : {}),
                    ...(hint?.aggregation ? {aggregation: hint.aggregation} : {}),
                    ...(hint?.description ? {description: hint.description} : {}),
                },
            };
        })
        .filter(Boolean);

    if (updates.length) {
        try {
            const {responseData: withHints} = await api.bi.validateDataset({
                ...base,
                args: {datasetId: '', workbookId, data: {dataset, updates: asUpdates(updates)}},
            });
            dataset = (withHints as unknown as {dataset: DatasetBody}).dataset;
        } catch (error) {
            // the hints only improve the defaults: the dataset is still useful without them
            req.ctx.logError('SUMGREY_DATASET_HINTS_FAILED', {message: getErrorMessage(error)});
        }
    }

    dataset = await improveDatasetFields(req, res, {
        dataset,
        workbookId,
        humanize,
        aggregations,
        lang: getLang(res),
    });

    const baseName = toEntryName(title);
    const {responseData: entriesData} = await api.us.getWorkbookEntries({
        ...base,
        args: {workbookId, scope: 'dataset', pageSize: 200, filters: {name: baseName}},
    });
    const names = new Set(
        entriesData.entries.map((entry) => (entry.key || '').split('/').pop()?.toLowerCase()),
    );
    let name = baseName;
    for (let index = 2; names.has(name.toLowerCase()); index++) {
        name = `${baseName} (${index})`;
    }

    const {responseData: created} = await api.bi.createDataset({
        ...base,
        args: {dataset, workbook_id: workbookId, name},
    });

    return {datasetId: (created as {id: string}).id, connectionId, name};
}

// Full pipeline: table, rows and dataset. The table is removed if a later step fails.
export async function importTableAsDataset(
    req: Request,
    res: Response,
    {
        workbookId,
        title,
        columns,
        rows,
        fields,
    }: {
        workbookId: string;
        title: string;
        columns: UploadColumn[];
        rows: UploadValue[][];
        fields?: DatasetFieldHint[];
    },
) {
    if (rows.length > MAX_IMPORT_ROWS) {
        throw new SumgreyError(
            400,
            'TOO_MANY_ROWS',
            `The import has ${rows.length} rows; the limit is ${MAX_IMPORT_ROWS}`,
        );
    }

    const {table, columns: created} = await createUploadTable(req, res, {title, columns});

    try {
        await appendUploadRows(req, res, {table, rows});
        const dataset = await createDatasetForTable(req, res, {workbookId, table, title, fields});

        return {...dataset, table, columns: created, rows: rows.length};
    } catch (error) {
        await deleteUploadTable(req, res, table).catch(() => {});
        throw error;
    }
}
