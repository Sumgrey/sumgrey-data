import crypto from 'crypto';

import type {Request, Response} from '@gravity-ui/expresskit';

import type {ValidateDatasetUpdate} from '../../../../shared/schema/bi/types';
import type {
    ReportData,
    ReportFormat,
    ReportPage,
    ReportWidget,
} from '../../../../shared/schema/mix/actions/report/types';
import Utils from '../../../utils';
import {USProvider} from '../../charts-engine/components/storage/united-storage/provider';
import {prepareChartData} from '../../charts-engine/controllers/charts';
import {SumgreyError, assertCanEdit, getErrorMessage, getGateway, toEntryName} from '../common';
import {
    createDatasetForTable,
    getLang,
    humanizeColumnName,
    importTableAsDataset,
    looksLikeCoordinates,
    looksLikePolygon,
} from '../datasets';
import type {OpenDataRequest} from '../open-data';
import {fetchOpenData, getOpenDataCatalog} from '../open-data';
import {getSource, getUploadsConnection, metaForRequest} from '../sources/meta';

import type {
    ChartSpec,
    DatasetField,
    ExtraMapLayer,
    FilterSpec,
    MeasureSpec,
} from './chart-builder';
import {
    AGGREGATIONS,
    CHART_TYPES,
    FILTER_OPERATIONS,
    buildChartConfig,
    findField,
    getAggregationOverride,
    makeAggregatedField,
    makeCalculatedFields,
    normalizeTitle,
    requireField,
} from './chart-builder';
import type {AiToolDefinition} from './providers';

// The assistant's tools. They follow the MCP tool shape (name, description, JSON input schema)
// and always run with the permissions of the user who is chatting.

export type AiEvent =
    | {type: 'status'; text: string}
    | {
          type: 'tool_start';
          id: string;
          name: string;
          args: Record<string, unknown>;
      }
    | {type: 'tool_end'; id: string; name: string; ok: boolean; summary: string}
    | {
          type: 'chart';
          chart: {
              id: string;
              title: string;
              datasetId: string;
              workbookId: string | null;
              wizardType: string;
              config: Record<string, unknown>;
          };
      }
    | {
          type: 'entry';
          entry: {kind: string; id: string; title: string; url: string};
      }
    | {type: 'text'; text: string}
    | {type: 'messages'; messages: unknown[]}
    | {type: 'error'; message: string; code?: string}
    | {type: 'done'};

export type ToolContext = {
    req: Request;
    res: Response;
    emit: (event: AiEvent) => void;
    datasets: Map<string, DatasetInfo>;
    entries: Map<string, EntryInfo>;
};

// Where an item lives: its kind, name and workbook.
export type EntryInfo = {
    id: string;
    kind: string;
    name: string;
    type: string;
    workbookId: string | null;
    workbookTitle: string | null;
    meta: Record<string, unknown>;
};

type DatasetInfo = {
    datasetId: string;
    workbookId: string | null;
    name: string;
    dataset: Record<string, unknown>;
    fields: DatasetField[];
};

type ToolHandler = (args: Record<string, unknown>, context: ToolContext) => Promise<unknown>;

type Tool = AiToolDefinition & {handler: ToolHandler; write?: boolean};

const MAX_QUERY_ROWS = 1000;
// types a dataset field can be changed to
const FIELD_TYPES = [
    'string',
    'integer',
    'float',
    'date',
    'genericdatetime',
    'boolean',
    'geopoint',
    'geopolygon',
] as const;
type FieldType = (typeof FIELD_TYPES)[number];
const DEFAULT_QUERY_ROWS = 100;

// --- helpers ---

function getString(args: Record<string, unknown>, name: string, required = true) {
    const value = args[name];

    if (typeof value === 'string' && value.trim()) {
        return value.trim();
    }

    if (required) {
        throw new SumgreyError(400, 'BAD_REQUEST', `"${name}" is required`);
    }

    return undefined;
}

function getArray<T>(args: Record<string, unknown>, name: string): T[] {
    const value = args[name];

    if (value === undefined || value === null) {
        return [];
    }

    return (Array.isArray(value) ? value : [value]) as T[];
}

function entryUrl(kind: string, id: string) {
    switch (kind) {
        case 'workbook':
            return `/workbooks/${id}`;
        case 'dataset':
            return `/datasets/${id}`;
        case 'chart':
            return `/wizard/${id}`;
        case 'report':
            return `/reports/${id}`;
        default:
            return `/${id}`;
    }
}

const SCOPE_TO_KIND: Record<string, string> = {
    widget: 'chart',
    dash: 'dashboard',
    dataset: 'dataset',
    connection: 'connection',
    report: 'report',
};

const KIND_TO_SCOPE: Record<string, string> = {
    chart: 'widget',
    dashboard: 'dash',
    dataset: 'dataset',
    connection: 'connection',
    report: 'report',
};

function describeFields(fields: DatasetField[]) {
    return fields
        .filter((field) => !field.hidden && !(field as {local?: boolean}).local)
        .map((field) => ({
            title: field.title,
            kind: field.type === 'MEASURE' ? 'measure' : 'dimension',
            dataType: field.data_type,
            ...(field.aggregation && field.aggregation !== 'none'
                ? {aggregation: field.aggregation}
                : {}),
            ...(field.calc_mode === 'formula' && field.formula ? {formula: field.formula} : {}),
            ...(field.description ? {description: field.description} : {}),
        }));
}

const CHART_WORDS = new Set([
    'kpi',
    'bar',
    'bars',
    'line',
    'pie',
    'donut',
    'map',
    'mapa',
    'chart',
    'grafico',
    'table',
    'tabla',
    'area',
    'column',
    'metric',
]);

// "ranking-provincias-bar" -> "Ranking provincias": titles are read by people, not slugs.
export function readableTitle(value: string | undefined) {
    const text = (value ?? '').trim();
    if (!text || /\s/.test(text) || !/[-_]/.test(text)) {
        return text || undefined;
    }
    const words = text.split(/[-_]+/).filter(Boolean);
    while (words.length > 1 && CHART_WORDS.has(words[words.length - 1].toLowerCase())) {
        words.pop();
    }
    const joined = words.join(' ');
    return joined.charAt(0).toUpperCase() + joined.slice(1);
}

const SOURCE_LABELS: Record<string, string> = {
    file: 'CSV or Excel file',
    gsheets: 'Google Sheets',
    onedrive: 'Excel in OneDrive or SharePoint',
    url: 'file from a URL',
};

async function getWorkbookTitle(context: ToolContext, workbookId: string | null) {
    if (!workbookId) {
        return null;
    }
    try {
        const {api, base} = getGateway(context.req, context.res);
        const {responseData} = await api.us.getWorkbook({...base, args: {workbookId}});
        return responseData.title;
    } catch {
        return null;
    }
}

export async function getEntryInfo(context: ToolContext, entryId: string): Promise<EntryInfo> {
    const cached = context.entries.get(entryId);
    if (cached) {
        return cached;
    }

    const {api, base} = getGateway(context.req, context.res);
    let meta: Awaited<ReturnType<typeof api.us.getEntryMeta>>['responseData'];
    try {
        meta = (await api.us.getEntryMeta({...base, args: {entryId}})).responseData;
    } catch {
        throw new SumgreyError(404, 'NOT_FOUND', `Item ${entryId} not found or not accessible`);
    }
    const workbookId = (meta.workbookId as string | null) ?? null;
    const info: EntryInfo = {
        id: entryId,
        kind: SCOPE_TO_KIND[meta.scope] ?? meta.scope,
        name: (meta.key || '').split('/').pop() || entryId,
        type: meta.type || '',
        workbookId,
        workbookTitle: await getWorkbookTitle(context, workbookId),
        meta: ((meta as {meta?: Record<string, unknown>}).meta ?? {}) as Record<string, unknown>,
    };

    context.entries.set(entryId, info);

    return info;
}

type LinkedDataset = {id: string; name: string; workbookId: string | null; url: string};

// The datasets built on a connection.
async function getConnectionDatasets(
    context: ToolContext,
    connectionId: string,
): Promise<LinkedDataset[]> {
    const {api, base} = getGateway(context.req, context.res);
    const toDataset = (entry: {entryId: string; key?: string | null; workbookId?: unknown}) => ({
        id: entry.entryId,
        name: (entry.key || '').split('/').pop() || entry.entryId,
        workbookId: (entry.workbookId as string | null) ?? null,
        url: entryUrl('dataset', entry.entryId),
    });
    const isLive = (entry: {scope: string; key?: string | null; entryId: string}) =>
        entry.scope === 'dataset' &&
        entry.entryId !== connectionId &&
        !(entry.key || '').startsWith('__trash');

    try {
        const found = new Map<string, LinkedDataset>();
        for (const direction of ['child', 'parent'] as const) {
            const {responseData} = await api.us.getRelations({
                ...base,
                args: {entryId: connectionId, direction},
            });
            responseData.filter(isLive).forEach((entry) => {
                found.set(entry.entryId, toDataset(entry));
            });
        }
        return Array.from(found.values());
    } catch (error) {
        context.req.ctx.logError('SUMGREY_AI_RELATIONS_FAILED', {
            message: getErrorMessage(error),
        });
    }

    // without relations: the datasets whose links point to the connection
    const found: LinkedDataset[] = [];
    for (let page = 0; page < 5; page++) {
        const {responseData} = await api.us.getEntries({
            ...base,
            args: {scope: 'dataset', includeLinks: true, excludeLocked: true, page, pageSize: 200},
        });
        responseData.entries.forEach((entry) => {
            const links = (entry as {links?: Record<string, string> | null}).links ?? {};
            if (isLive(entry) && Object.values(links).includes(connectionId)) {
                found.push(toDataset(entry));
            }
        });
        if (!responseData.hasNextPage) {
            break;
        }
    }
    return found;
}

// The connection stores uploaded files and open data of everyone: its tables are not listed.
async function isUploadsStorage(context: ToolContext, connection: EntryInfo) {
    if (connection.type !== 'postgres' || connection.meta.sgSource) {
        return false;
    }
    try {
        const {api, base} = getGateway(context.req, context.res);
        const storage = await getUploadsConnection(metaForRequest(context.req, context.res));
        const {responseData} = await api.bi.getConnection({
            ...base,
            args: {connectionId: connection.id, workbookId: connection.workbookId},
        });
        const data = responseData as unknown as {db_name?: string; username?: string};
        return data.db_name === storage.database && data.username === storage.username;
    } catch {
        return false;
    }
}

async function describeConnection(context: ToolContext, connection: EntryInfo) {
    const datasets = await getConnectionDatasets(context, connection.id);
    const sourceKind = connection.meta.sgSource ? String(connection.meta.sgSource) : null;
    const uploads = await isUploadsStorage(context, connection);
    let next: string;

    if (datasets.length) {
        next =
            'Work with these datasets: get_dataset to see their fields, then query_data, show_chart, save_chart or create_dashboard.';
    } else if (uploads) {
        next = 'Uploaded data: its datasets are in the workbook (list_workbook_items).';
    } else {
        next =
            'No datasets yet: list_connection_tables shows its tables and create_dataset makes a dataset from one.';
    }

    return {
        kind: 'connection',
        id: connection.id,
        name: connection.name,
        type: sourceKind ? SOURCE_LABELS[sourceKind] ?? sourceKind : connection.type,
        workbookId: connection.workbookId,
        workbookTitle: connection.workbookTitle,
        datasets,
        next,
    };
}

// One line of context for the model about an item attached to the message or open on the page.
export async function describeContextItem(
    context: ToolContext,
    item: {entryId: string; kind: string; title?: string},
) {
    const fallback = `${item.kind} ${item.entryId}${item.title ? ` "${item.title}"` : ''}`;

    try {
        if (item.kind === 'workbook') {
            const title = await getWorkbookTitle(context, item.entryId);
            return `workbook ${item.entryId}${title ? ` "${title}"` : ''}`;
        }

        const entry = await getEntryInfo(context, item.entryId);
        const where = entry.workbookId
            ? ` in workbook ${entry.workbookId}${entry.workbookTitle ? ` "${entry.workbookTitle}"` : ''}`
            : '';
        let text = `${entry.kind} ${entry.id} "${entry.name}"${where}`;

        if (entry.kind === 'connection') {
            const connection = await describeConnection(context, entry);
            text += ` (${connection.type})`;
            const datasets = connection.datasets.slice(0, 40);
            text += datasets.length
                ? `. Its datasets: ${datasets.map((dataset) => `${dataset.id} "${dataset.name}"`).join(', ')}${
                      connection.datasets.length > datasets.length ? ', …' : ''
                  }`
                : `. ${connection.next}`;
        }

        return text;
    } catch {
        return fallback;
    }
}

// Decimals for the numbers of a chart, from the values it shows.
function pickPrecision(values: unknown[]) {
    const numbers = values
        .filter((value) => value !== null && value !== '')
        .map(Number)
        .filter(Number.isFinite);
    if (!numbers.length) {
        return null;
    }
    const max = Math.max(...numbers.map((value) => Math.abs(value)));
    if (numbers.every((value) => Number.isInteger(value)) || max >= 1000) {
        return 0;
    }
    return max >= 10 ? 1 : 2;
}

async function getDatasetInfo(context: ToolContext, datasetId: string): Promise<DatasetInfo> {
    const cached = context.datasets.get(datasetId);

    if (cached) {
        return cached;
    }

    const {api, base} = getGateway(context.req, context.res);
    let workbookId: string | null = null;
    let name = datasetId;

    try {
        const {responseData: meta} = await api.us.getEntryMeta({
            ...base,
            args: {entryId: datasetId},
        });
        workbookId = (meta.workbookId as string | null) ?? null;
        name = (meta.key || '').split('/').pop() || datasetId;
    } catch (error) {
        throw new SumgreyError(
            404,
            'NOT_FOUND',
            `Dataset ${datasetId} not found or not accessible`,
        );
    }

    const {responseData} = await api.bi.getDatasetByVersion({
        ...base,
        args: {datasetId, version: 'draft', workbookId},
    });

    const dataset = ((responseData as {dataset?: Record<string, unknown>}).dataset ??
        responseData) as Record<string, unknown>;
    const info: DatasetInfo = {
        datasetId,
        workbookId,
        name,
        dataset,
        fields: (dataset.result_schema as DatasetField[]) ?? [],
    };

    context.datasets.set(datasetId, info);

    return info;
}

// Calculated fields are checked by the dataset validator, which also gives their types.
async function resolveCalculatedFields(
    context: ToolContext,
    info: DatasetInfo,
    specs: {title: string; formula: string}[],
) {
    if (!specs.length) {
        return info.fields;
    }

    const calculated = makeCalculatedFields(info.datasetId, specs);
    const {api, base} = getGateway(context.req, context.res);

    try {
        const {responseData} = await api.bi.validateDataset({
            ...base,
            args: {
                datasetId: info.datasetId,
                workbookId: info.workbookId,
                data: {
                    dataset: info.dataset,
                    updates: calculated.map((field) => ({
                        action: 'add_field',
                        field,
                    })) as unknown as ValidateDatasetUpdate[],
                },
            },
        });
        const schema =
            ((
                responseData as unknown as {
                    dataset?: {result_schema?: DatasetField[]};
                }
            ).dataset?.result_schema as DatasetField[]) ?? [];

        const resolved = calculated.map((field) => {
            const validated = schema.find((item) => item.guid === field.guid);
            return {
                ...(validated ?? {}),
                ...field,
                ...(validated
                    ? {
                          type: validated.type,
                          data_type: validated.data_type,
                          cast: validated.cast,
                          initial_data_type: validated.initial_data_type,
                      }
                    : {}),
            } as DatasetField;
        });

        return [...info.fields, ...resolved];
    } catch (error) {
        throw new SumgreyError(
            400,
            'BAD_FORMULA',
            `Calculated field error: ${getErrorMessage(error)}. Formulas use the dataset formula language, e.g. SUM([Sales]) / COUNTD([Order ID]).`,
        );
    }
}

type QueryArgs = {
    datasetId: string;
    dimensions: string[];
    measures: MeasureSpec[];
    calculatedFields: {title: string; formula: string}[];
    filters: FilterSpec[];
    orderBy: {field: string; direction?: string}[];
    limit: number;
};

async function runQuery(context: ToolContext, query: QueryArgs) {
    const info = await getDatasetInfo(context, query.datasetId);
    const calculated = makeCalculatedFields(query.datasetId, query.calculatedFields);
    const updates: {action: string; field: Record<string, unknown>}[] = calculated.map((field) => ({
        action: 'add_field',
        field,
    }));
    const fields = [...info.fields, ...(calculated as unknown as DatasetField[])];

    const requestFields: Record<string, unknown>[] = [];
    const columns: string[] = [];
    // title of the dataset field behind each column
    const sources: string[] = [];

    query.dimensions.forEach((name) => {
        const field = requireField(fields, name);
        requestFields.push({ref: {type: 'id', id: field.guid}, block_id: 0});
        columns.push(field.title);
        sources.push(field.title);
    });

    query.measures.forEach((spec) => {
        const {field: name, aggregation} = typeof spec === 'string' ? {field: spec} : spec;
        const field = requireField(fields, name);
        const override = getAggregationOverride(field, aggregation);
        let target = field;

        if (override) {
            target = makeAggregatedField(field, query.datasetId, override);
            updates.push({action: 'add_field', field: target});
        }

        requestFields.push({
            ref: {type: 'id', id: target.guid},
            block_id: 0,
            role_spec: {role: 'measure'},
        });
        columns.push(override ? `${field.title} (${override})` : field.title);
        sources.push(field.title);
    });

    if (!requestFields.length) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Ask for at least one dimension or measure');
    }

    const filters = query.filters.map((filter) => {
        const field = requireField(fields, filter.field);
        const operation = String(filter.operation || 'IN').toUpperCase();

        if (!FILTER_OPERATIONS.includes(operation as FilterSpec['operation'])) {
            throw new SumgreyError(400, 'BAD_REQUEST', `Unknown filter operation ${operation}`);
        }

        return {
            ref: {type: 'id', id: field.guid},
            operation,
            values: (filter.values ?? []).map(String),
        };
    });

    const orderBy = query.orderBy.map((item) => {
        let index = columns.findIndex(
            (column) => normalizeTitle(column) === normalizeTitle(item.field),
        );
        if (index < 0) {
            index = sources.findIndex(
                (source) => normalizeTitle(source) === normalizeTitle(item.field),
            );
        }
        const ref =
            index >= 0
                ? (requestFields[index].ref as Record<string, unknown>)
                : {type: 'id', id: requireField(fields, item.field).guid};

        return {
            ref,
            direction: String(item.direction).toLowerCase() === 'desc' ? 'desc' : 'asc',
            block_id: 0,
        };
    });

    const limit = Math.min(Math.max(Number(query.limit) || DEFAULT_QUERY_ROWS, 1), MAX_QUERY_ROWS);

    const {req} = context;
    const response = await fetch(
        `${req.ctx.config.endpoints.api.biData}/api/data/v2/datasets/${encodeURIComponent(query.datasetId)}/result`,
        {
            method: 'POST',
            headers: {
                ...(Utils.pickHeaders(req) as Record<string, string>),
                'content-type': 'application/json',
                ...(info.workbookId ? {'x-dl-workbookid': info.workbookId} : {}),
            },
            body: JSON.stringify({
                fields: requestFields,
                filters,
                order_by: orderBy,
                updates,
                limit: limit + 1,
                ignore_nonexistent_filters: true,
                autofill_legend: true,
            }),
            signal: AbortSignal.timeout(120000),
        },
    );

    const text = await response.text();
    let data: Record<string, unknown> | null = null;
    try {
        data = JSON.parse(text);
    } catch {
        data = null;
    }

    if (!response.ok || !data) {
        const details = (data?.details ?? {}) as Record<string, unknown>;
        // the database's own message helps the assistant fix the call; the SQL is left out
        const message = [
            data?.message as string,
            details.db_message as string,
            details.message as string,
            data?.code ? `(${data.code})` : null,
        ]
            .filter(Boolean)
            .join(' ')
            .slice(0, 800);
        throw new SumgreyError(
            400,
            'QUERY_FAILED',
            `Query failed: ${message || text.slice(0, 400)}`,
        );
    }

    const rows = ((data.result_data as {rows: {data: string[]}[]}[])?.[0]?.rows ?? []).map(
        (row) => row.data,
    );
    const responseFields = (data.fields as {title: string; data_type: string}[]) ?? [];

    return {
        dataset: info.name,
        columns: columns.map((title, index) => ({
            title,
            dataType: responseFields[index]?.data_type,
        })),
        rows: rows.slice(0, limit),
        rowCount: Math.min(rows.length, limit),
        truncated: rows.length > limit,
    };
}

function parseQueryArgs(args: Record<string, unknown>): QueryArgs {
    return {
        datasetId: getString(args, 'datasetId') as string,
        dimensions: getArray<string>(args, 'dimensions'),
        measures: getArray<MeasureSpec>(args, 'measures'),
        calculatedFields: getArray<{title: string; formula: string}>(args, 'calculatedFields'),
        filters: getArray<FilterSpec>(args, 'filters'),
        orderBy: getArray<{field: string; direction?: string}>(args, 'orderBy'),
        limit: Number(args.limit) || DEFAULT_QUERY_ROWS,
    };
}

// A measure given as a field title or as {field, aggregation}.
function getMeasureArg(args: Record<string, unknown>, name: string): MeasureSpec | undefined {
    const value = args[name];

    if (typeof value === 'string' && value.trim()) {
        return value.trim();
    }

    if (
        value &&
        typeof value === 'object' &&
        typeof (value as {field?: unknown}).field === 'string'
    ) {
        return value as MeasureSpec;
    }

    return undefined;
}

function parseChartSpec(args: Record<string, unknown>): ChartSpec {
    return {
        datasetId: getString(args, 'datasetId') as string,
        type: getString(args, 'type') as ChartSpec['type'],
        title: readableTitle(getString(args, 'title', false)),
        dimensions: getArray<string>(args, 'dimensions'),
        measures: getArray<MeasureSpec>(args, 'measures'),
        color: getString(args, 'color', false),
        label: getString(args, 'label', false),
        size: getMeasureArg(args, 'size'),
        filters: getArray<FilterSpec>(args, 'filters'),
        sort: getArray<{field: string; direction?: 'asc' | 'desc'}>(args, 'sort'),
        calculatedFields: getArray<{title: string; formula: string}>(args, 'calculatedFields'),
        layers: getArray<Record<string, unknown>>(args, 'layers').map((layer) => ({
            datasetId: getString(layer, 'datasetId') as string,
            title: readableTitle(getString(layer, 'title', false)),
            dimensions: getArray<string>(layer, 'dimensions'),
            measures: getArray<MeasureSpec>(layer, 'measures'),
            color: getString(layer, 'color', false),
            label: getString(layer, 'label', false),
            size: getMeasureArg(layer, 'size'),
            filters: getArray<FilterSpec>(layer, 'filters'),
            calculatedFields: getArray<{title: string; formula: string}>(layer, 'calculatedFields'),
        })),
    };
}

async function prepareChart(context: ToolContext, spec: ChartSpec) {
    const info = await getDatasetInfo(context, spec.datasetId);
    const fields = await resolveCalculatedFields(context, info, spec.calculatedFields ?? []);
    if (spec.layers?.length && spec.type !== 'map') {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Only maps can have layers');
    }
    const extraLayers: ExtraMapLayer[] = await Promise.all(
        (spec.layers ?? []).map(async (layer) => {
            const layerInfo = await getDatasetInfo(context, layer.datasetId);
            return {
                spec: layer,
                fields: await resolveCalculatedFields(
                    context,
                    layerInfo,
                    layer.calculatedFields ?? [],
                ),
            };
        }),
    );
    const built = buildChartConfig(spec, fields, extraLayers);

    // run the chart's query once: wrong fields or formulas are reported to the assistant here
    const measureNames = (spec.measures ?? []).map((item) =>
        typeof item === 'string' ? item : item.field,
    );
    const checkDimensions = [
        ...(spec.dimensions ?? []),
        ...(spec.color ? [spec.color] : []),
    ].filter((name) => {
        const field = requireField(fields, name);
        return !['geopoint', 'geopolygon'].includes(field.data_type);
    });

    let preview: Awaited<ReturnType<typeof runQuery>> | null = null;
    if (checkDimensions.length || measureNames.length) {
        preview = await runQuery(context, {
            datasetId: spec.datasetId,
            dimensions: checkDimensions,
            measures: spec.measures ?? [],
            calculatedFields: spec.calculatedFields ?? [],
            filters: spec.filters ?? [],
            orderBy: [],
            limit: 50,
        });

        // as many decimals as the values need ("49.128.297", not "49.128.297,00")
        built.measureItems.forEach((item, index) => {
            const precision = pickPrecision(
                (preview?.rows ?? []).map((row) => row[checkDimensions.length + index]),
            );
            if (precision !== null && !item.formatting) {
                Object.assign(item, {
                    formatting: {format: 'number', precision, showRankDelimiter: true},
                });
            }
        });
    }

    return {info, built, preview};
}

async function saveChart(
    context: ToolContext,
    {workbookId, name, config}: {workbookId: string; name: string; config: Record<string, unknown>},
) {
    const {req} = context;
    const chartData = prepareWizardChart(context, config);

    const result = (await USProvider.create(req.ctx, {
        key: undefined as unknown as string,
        workbookId,
        name,
        data: chartData.chart,
        type: chartData.type,
        scope: 'widget',
        links: chartData.links,
        headers: {
            ...req.headers,
            ...(req.ctx.config.isAuthEnabled ? Utils.pickAuthHeaders(req) : {}),
        },
        mode: 'publish' as never,
        annotation: {description: ''},
    })) as {entryId: string};

    return result.entryId;
}

function prepareWizardChart(context: ToolContext, config: Record<string, unknown>) {
    const chartData = prepareChartData(
        {data: config as {type?: string}, template: 'datalens', type: ''},
        context.req,
    );

    if (chartData.error) {
        throw new SumgreyError(400, 'BAD_CHART', chartData.error.message);
    }

    return chartData;
}

// Replaces the content of a saved wizard chart: it keeps its name, place and the dashboards
// and reports that show it. Returns its name.
async function replaceChart(
    context: ToolContext,
    {chartId, config}: {chartId: string; config: Record<string, unknown>},
) {
    const {req, res} = context;
    const {api, base} = getGateway(req, res);
    const {responseData: meta} = await api.us.getEntryMeta({...base, args: {entryId: chartId}});

    if (meta.scope !== 'widget' || !String(meta.type || '').endsWith('_wizard_node')) {
        throw new SumgreyError(
            400,
            'BAD_REQUEST',
            'Only charts made with the chart wizard can be replaced; save a new chart instead',
        );
    }

    const chartData = prepareWizardChart(context, config);

    await USProvider.update(req.ctx, {
        entryId: chartId,
        mode: 'publish' as never,
        data: chartData.chart,
        type: chartData.type,
        links: chartData.links,
        headers: {
            ...req.headers,
            ...(req.ctx.config.isAuthEnabled ? Utils.pickAuthHeaders(req) : {}),
        },
        annotation: {description: ''},
    });

    return (meta.key || '').split('/').pop() || '';
}

// The name of an existing entry (the last part of its key), or '' when it cannot be read.
async function getEntryName(context: ToolContext, entryId: string) {
    try {
        const {api, base} = getGateway(context.req, context.res);
        const {responseData: meta} = await api.us.getEntryMeta({...base, args: {entryId}});
        return (meta.key || '').split('/').pop() || '';
    } catch {
        return '';
    }
}

async function getUniqueName(
    context: ToolContext,
    workbookId: string,
    scope: string,
    title: string,
) {
    const {api, base} = getGateway(context.req, context.res);
    const baseName = toEntryName(title, 'Sumgrey');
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

// --- dashboard layout ---

type DashWidget = {chartId: string; title: string; type: string};

function getWidgetSize(type: string, metricCount: number) {
    switch (type) {
        case 'metric':
            // KPIs share one row (up to four per row)
            return {w: Math.floor(36 / Math.min(Math.max(metricCount, 1), 4)), h: 7};
        case 'table':
        case 'pivot':
            return {w: 36, h: 16};
        case 'map':
            return {w: 18, h: 18};
        default:
            return {w: 18, h: 14};
    }
}

function buildDashData(title: string, description: string | undefined, widgets: DashWidget[]) {
    const id = () => crypto.randomBytes(3).toString('hex');
    const items: Record<string, unknown>[] = [];
    const layout: Record<string, unknown>[] = [];
    let y = 0;

    // the dashboard's name is already shown above its content
    if (description) {
        const textId = id();
        items.push({
            id: textId,
            namespace: 'default',
            type: 'text',
            data: {text: description},
        });
        layout.push({i: textId, x: 0, y, w: 36, h: 3});
        y += 3;
    }

    // KPIs first, in one row; then the rest, two per row
    const ordered = [
        ...widgets.filter((widget) => widget.type === 'metric'),
        ...widgets.filter((widget) => widget.type !== 'metric'),
    ];
    const metricCount = ordered.filter((widget) => widget.type === 'metric').length;
    let x = 0;
    let rowHeight = 0;

    ordered.forEach((widget, index) => {
        const size = getWidgetSize(widget.type, metricCount);
        const firstAfterMetrics = index === metricCount && metricCount > 0;

        if (x + size.w > 36 || (firstAfterMetrics && x > 0)) {
            x = 0;
            y += rowHeight;
            rowHeight = 0;
        }

        const itemId = id();
        items.push({
            id: itemId,
            namespace: 'default',
            type: 'widget',
            data: {
                hideTitle: false,
                tabs: [
                    {
                        id: id(),
                        title: widget.title || 'Chart',
                        description: '',
                        chartId: widget.chartId,
                        isDefault: true,
                        params: {},
                        autoHeight: false,
                    },
                ],
            },
        });
        layout.push({i: itemId, x, y, w: size.w, h: size.h});
        x += size.w;
        rowHeight = Math.max(rowHeight, size.h);
    });

    return {
        counter: items.length + 1,
        salt: String(Math.random()),
        tabs: [
            {
                id: id(),
                title: title.slice(0, 60) || 'Dashboard',
                items,
                layout,
                connections: [],
                aliases: {},
            },
        ],
        settings: {
            autoupdateInterval: null,
            maxConcurrentRequests: null,
            silentLoading: false,
            dependentSelectors: true,
            hideTabs: false,
            hideDashTitle: false,
            expandTOC: false,
        },
    };
}

// --- JSON schemas shared by several tools ---

const FILTER_SCHEMA = {
    type: 'array',
    description:
        'Filters. Dates as YYYY-MM-DD. BETWEEN takes two values; IN/NIN a list; the others one value.',
    items: {
        type: 'object',
        properties: {
            field: {type: 'string', description: 'Field title'},
            operation: {type: 'string', enum: [...FILTER_OPERATIONS]},
            values: {type: 'array', items: {type: 'string'}},
        },
        required: ['field', 'operation'],
    },
};

const MEASURE_SCHEMA = {
    type: 'object',
    properties: {
        field: {type: 'string', description: 'Field title'},
        aggregation: {type: 'string', enum: [...AGGREGATIONS]},
    },
    required: ['field'],
};

const MEASURES_SCHEMA = {
    type: 'array',
    description:
        'Values to aggregate. Each item: {field, aggregation?}. Measures of the dataset already have their aggregation; give one only to change it or to aggregate a dimension.',
    items: MEASURE_SCHEMA,
};

const CALCULATED_SCHEMA = {
    type: 'array',
    description:
        'Extra fields defined by a formula, usable by title in dimensions, measures, filters or sort. Example: {"title": "Ticket medio", "formula": "SUM([Ventas]) / COUNTD([Pedido])"}.',
    items: {
        type: 'object',
        properties: {
            title: {type: 'string'},
            formula: {type: 'string'},
        },
        required: ['title', 'formula'],
    },
};

const CHART_PROPERTIES = {
    datasetId: {type: 'string'},
    type: {
        type: 'string',
        enum: [...CHART_TYPES],
        description:
            'line/area: trend over time (dimensions[0] = date). column: categories or periods. bar: ranking of categories (horizontal). pie/donut: share of a whole, 2-7 categories. metric: one KPI number. table: detail rows. pivot: matrix (dimensions = rows, color = columns). scatter: relation between 2-3 measures (dimensions[0] = point label). treemap: hierarchy sizes. map: dimensions must include a geopoint or geopolygon field; the other dimensions and the measures go to the tooltip. Geopolygon (zones): colored by color (a number gives a yellow-to-red scale), or else by measures[0]; zones under points are left without color. Geopoint: color = category; size = a measure for the point size (leave it out for points of the same size).',
    },
    title: {
        type: 'string',
        description: 'Short title, in the language of the user',
    },
    dimensions: {
        type: 'array',
        items: {type: 'string'},
        description: 'Field titles: the X axis or categories (in order)',
    },
    measures: MEASURES_SCHEMA,
    color: {
        type: 'string',
        description: 'Field title to split the series by color (or the columns of a pivot table)',
    },
    label: {
        type: 'string',
        description:
            'Maps only: field written on each zone or next to each point (for example the zone name)',
    },
    size: {
        ...MEASURE_SCHEMA,
        description:
            'Maps with points only: the measure that sets the size of the points. Leave it out for points of the same size (best when there are many).',
    },
    filters: FILTER_SCHEMA,
    sort: {
        type: 'array',
        items: {
            type: 'object',
            properties: {
                field: {type: 'string'},
                direction: {type: 'string', enum: ['asc', 'desc']},
            },
            required: ['field'],
        },
    },
    calculatedFields: CALCULATED_SCHEMA,
    layers: {
        type: 'array',
        description:
            'Maps only: more layers drawn UNDER this one, each from any dataset (for example the zones colored by price under the points of the properties). Same fields as a map chart.',
        items: {
            type: 'object',
            properties: {
                datasetId: {type: 'string'},
                title: {type: 'string', description: 'Layer name, shown in the legend'},
                dimensions: {type: 'array', items: {type: 'string'}},
                measures: MEASURES_SCHEMA,
                color: {type: 'string'},
                label: {type: 'string'},
                size: MEASURE_SCHEMA,
                filters: FILTER_SCHEMA,
                calculatedFields: CALCULATED_SCHEMA,
            },
            required: ['datasetId', 'dimensions'],
        },
    },
};

// --- report layout ---

type ReportChart = {chartId: string; title: string; type: string};
type ReportPageSpec = {title?: string; text?: string; charts: ReportChart[]};

const REPORT_MARGIN = 48;
const REPORT_GAP = 16;
// room kept at the bottom for the footer
const REPORT_BOTTOM = 64;
const MAX_REPORT_PAGES = 30;
const MAX_REPORT_CHARTS = 12;

function snap8(value: number) {
    return Math.round(value / 8) * 8;
}

function estimateTextHeight(text: string, width: number) {
    const charsPerLine = Math.max(20, Math.floor(width / 7.5));
    const lines = text.split('\n').reduce((sum, line) => {
        const wrapped = Math.max(1, Math.ceil(line.length / charsPerLine));
        // headings are bigger
        return sum + (line.startsWith('#') ? wrapped * 2 : wrapped);
    }, 0);
    return Math.min(400, Math.max(48, snap8(lines * 22 + 24)));
}

// The page already has its title: headings at the top of the text would repeat it.
function cleanPageText(text: string | undefined) {
    if (!text) {
        return undefined;
    }
    const lines = text.split('\n');
    while (lines.length && (lines[0].startsWith('#') || !lines[0].trim())) {
        lines.shift();
    }
    return lines.join('\n').trim() || undefined;
}

// Pages with a title, a text and the charts in a grid (two per row on paper, three on slides);
// what does not fit goes on to the next page.
function buildReportData(title: string, format: ReportFormat, specs: ReportPageSpec[]): ReportData {
    const id = () => crypto.randomBytes(4).toString('hex');
    const slides = format === '16:9';
    const width = slides ? 1280 : 794;
    const height = slides ? 720 : 1123;
    const contentWidth = width - REPORT_MARGIN * 2;
    const bottom = height - REPORT_BOTTOM;
    const pages: ReportPage[] = [];

    specs.forEach((spec, specIndex) => {
        let widgets: ReportWidget[] = [];
        let y = REPORT_MARGIN;
        const add = (widget: Omit<ReportWidget, 'id' | 'z'>) => {
            widgets.push({...widget, id: id(), z: widgets.length + 1});
        };
        const newPage = () => {
            pages.push({id: id(), widgets});
            widgets = [];
            y = REPORT_MARGIN;
        };

        if (spec.title) {
            const level = pages.length === 0 && specIndex === 0 ? 1 : 2;
            const h = level === 1 ? 64 : 48;
            add({
                type: 'title',
                x: REPORT_MARGIN,
                y,
                w: contentWidth,
                h,
                data: {text: spec.title, level, align: 'left'},
            });
            y += h + 8;
        }
        const text = cleanPageText(spec.text);
        if (text) {
            const h = estimateTextHeight(text, contentWidth);
            add({
                type: 'text',
                x: REPORT_MARGIN,
                y,
                w: contentWidth,
                h,
                data: {text, align: 'left'},
            });
            y += h + REPORT_GAP;
        }

        // KPIs first, several per row; then the other charts
        const metrics = spec.charts.filter((chart) => chart.type === 'metric');
        const others = spec.charts.filter((chart) => chart.type !== 'metric');
        const placeRow = (row: ReportChart[], columns: number, rowHeight: number) => {
            if (y + rowHeight > bottom && widgets.length) {
                newPage();
            }
            const w = Math.floor((contentWidth - REPORT_GAP * (columns - 1)) / columns);
            row.forEach((chart, index) => {
                add({
                    type: 'chart',
                    x: REPORT_MARGIN + index * (w + REPORT_GAP),
                    y,
                    w,
                    h: rowHeight,
                    data: {chartId: chart.chartId, text: chart.title},
                });
            });
            y += rowHeight + REPORT_GAP;
        };

        const metricColumns = slides ? 4 : 3;
        for (let index = 0; index < metrics.length; index += metricColumns) {
            placeRow(metrics.slice(index, index + metricColumns), metricColumns, 136);
        }

        const columns = slides ? Math.min(3, Math.max(1, others.length)) : 2;
        let index = 0;
        while (index < others.length) {
            const chart = others[index];
            // tables and pivots read better full width
            if (chart.type === 'table' || chart.type === 'pivot') {
                placeRow([chart], 1, slides ? 400 : 360);
                index += 1;
                continue;
            }
            const row: ReportChart[] = [];
            while (
                index < others.length &&
                row.length < columns &&
                others[index].type !== 'table' &&
                others[index].type !== 'pivot'
            ) {
                row.push(others[index]);
                index += 1;
            }
            const rows = Math.ceil((others.length - index + row.length) / columns);
            const free = bottom - y - REPORT_GAP * (rows - 1);
            const rowHeight = snap8(
                Math.min(slides ? 520 : 320, Math.max(240, free / Math.max(rows, 1))),
            );
            placeRow(row, row.length === 1 && !slides ? 1 : columns, rowHeight);
        }

        newPage();
    });

    return {
        version: 1,
        settings: {
            format,
            orientation: slides ? 'landscape' : 'portrait',
            background: '#ffffff',
            radius: 12,
            footer: {enabled: true, text: title, pageNumbers: true, onFirstPage: false},
        },
        pages: pages.slice(0, 100),
    };
}

// --- tools ---

export const TOOLS: Tool[] = [
    {
        name: 'list_workbooks',
        description:
            'Lists the workbooks the user can open (id, title, description). Use it to find where the data, charts and dashboards are.',
        inputSchema: {
            type: 'object',
            properties: {
                search: {
                    type: 'string',
                    description: 'Text to look for in the title',
                },
            },
        },
        handler: async (args, context) => {
            const {api, base} = getGateway(context.req, context.res);
            const {responseData} = await api.us.getWorkbooksList({
                ...base,
                args: {
                    filterString: getString(args, 'search', false),
                    pageSize: 50,
                    orderField: 'updatedAt',
                    orderDirection: 'desc',
                },
            });

            return {
                workbooks: responseData.workbooks.map((workbook) => ({
                    workbookId: workbook.workbookId,
                    title: workbook.title,
                    description: workbook.description || undefined,
                    url: entryUrl('workbook', workbook.workbookId),
                })),
            };
        },
    },
    {
        name: 'list_workbook_items',
        description:
            'Lists the datasets, charts, dashboards, reports and connections of a workbook, with their ids.',
        inputSchema: {
            type: 'object',
            properties: {
                workbookId: {type: 'string'},
                kind: {
                    type: 'string',
                    enum: ['dataset', 'chart', 'dashboard', 'report', 'connection'],
                },
            },
            required: ['workbookId'],
        },
        handler: async (args, context) => {
            const {api, base} = getGateway(context.req, context.res);
            const kind = getString(args, 'kind', false);
            const workbookId = getString(args, 'workbookId') as string;
            const {responseData} = await api.us.getWorkbookEntries({
                ...base,
                args: {
                    workbookId,
                    pageSize: 200,
                    ...(kind ? {scope: KIND_TO_SCOPE[kind] ?? kind} : {}),
                },
            });

            return {
                items: responseData.entries.map((entry) => {
                    const itemKind = SCOPE_TO_KIND[entry.scope] ?? entry.scope;
                    return {
                        id: entry.entryId,
                        kind: itemKind,
                        name: (entry.key || '').split('/').pop(),
                        type: entry.type || undefined,
                        url: entryUrl(itemKind, entry.entryId),
                    };
                }),
            };
        },
    },
    {
        name: 'search_items',
        description:
            'Finds datasets, connections, charts, dashboards or reports by name in every workbook the user can open (id, name, workbook). Use it when you do not know the workbook.',
        inputSchema: {
            type: 'object',
            properties: {
                search: {type: 'string', description: 'Text to look for in the name'},
                kind: {
                    type: 'string',
                    enum: ['dataset', 'connection', 'chart', 'dashboard', 'report'],
                },
            },
            required: ['search'],
        },
        handler: async (args, context) => {
            const {api, base} = getGateway(context.req, context.res);
            const search = getString(args, 'search') as string;
            const kind = getString(args, 'kind', false);
            const kinds = kind ? [kind] : ['dataset', 'connection', 'dashboard', 'chart', 'report'];
            const results = await Promise.all(
                kinds.map(async (itemKind) => {
                    const {responseData} = await api.us.getEntries({
                        ...base,
                        args: {
                            scope: KIND_TO_SCOPE[itemKind] ?? itemKind,
                            filters: {name: search},
                            excludeLocked: true,
                            pageSize: kind ? 50 : 15,
                            orderBy: {field: 'name', direction: 'asc'},
                        },
                    });
                    return responseData.entries
                        .filter((entry) => !('isLocked' in entry && entry.isLocked))
                        .map((entry) => {
                            const item = entry as typeof entry & {
                                workbookId?: string | null;
                                workbookTitle?: string | null;
                                key?: string;
                            };
                            return {
                                id: item.entryId,
                                kind: itemKind,
                                name: (item.key || '').split('/').pop(),
                                workbookId: item.workbookId ?? null,
                                workbookTitle: item.workbookTitle ?? undefined,
                                url: entryUrl(itemKind, item.entryId),
                            };
                        });
                }),
            );

            return {items: results.flat()};
        },
    },
    {
        name: 'list_connection_tables',
        description:
            'Lists the tables and views of a database connection (or the sheets of a spreadsheet connection), to create datasets from them with create_dataset.',
        inputSchema: {
            type: 'object',
            properties: {
                connectionId: {type: 'string'},
                search: {type: 'string', description: 'Only tables whose name contains this text'},
            },
            required: ['connectionId'],
        },
        handler: async (args, context) => {
            const connectionId = getString(args, 'connectionId') as string;
            const connection = await getEntryInfo(context, connectionId);

            if (connection.kind !== 'connection') {
                throw new SumgreyError(400, 'BAD_REQUEST', `${connectionId} is not a connection`);
            }

            const datasets = await getConnectionDatasets(context, connectionId);
            const sourceId = connection.meta.sgSourceId as string | undefined;

            if (sourceId) {
                const source = await getSource(metaForRequest(context.req, context.res), sourceId);
                return {
                    connection: connection.name,
                    workbookId: connection.workbookId,
                    tables: (source?.sheets ?? []).map((sheet) => ({
                        table: sheet.table,
                        title: sheet.name,
                        rows: sheet.rows,
                        columns: sheet.columns.map((column) => column.name),
                    })),
                    datasets,
                };
            }

            if (await isUploadsStorage(context, connection)) {
                return {
                    connection: connection.name,
                    workbookId: connection.workbookId,
                    tables: [],
                    datasets,
                    note: 'This connection stores uploaded files and open data: use the datasets of its workbook (list_workbook_items).',
                };
            }

            const {api, base} = getGateway(context.req, context.res);
            const {responseData} = await api.bi.getSources({
                ...base,
                args: {
                    connectionId,
                    workbookId: connection.workbookId,
                    search_text: getString(args, 'search', false),
                    limit: 500,
                },
            });

            return {
                connection: connection.name,
                type: connection.type,
                workbookId: connection.workbookId,
                tables: responseData.sources.map((source) => ({
                    table: source.parameters?.table_name ?? source.title,
                    schema: source.parameters?.schema_name || undefined,
                    title: source.title,
                })),
                datasets,
            };
        },
    },
    {
        name: 'get_dataset',
        description:
            'Returns the fields of a dataset (title, dimension or measure, data type, aggregation, formula) and a few sample rows. Call it before querying or charting a dataset: field titles must be used exactly.',
        inputSchema: {
            type: 'object',
            properties: {datasetId: {type: 'string'}},
            required: ['datasetId'],
        },
        handler: async (args, context) => {
            const info = await getDatasetInfo(context, getString(args, 'datasetId') as string);
            const fields = describeFields(info.fields);
            let sample: unknown = null;

            try {
                const dimensions = fields
                    .filter(
                        (field) =>
                            field.kind === 'dimension' &&
                            !['geopoint', 'geopolygon'].includes(field.dataType),
                    )
                    .slice(0, 8)
                    .map((field) => field.title);
                const measures = fields
                    .filter((field) => field.kind === 'measure')
                    .slice(0, 4)
                    .map((field) => field.title);

                if (dimensions.length || measures.length) {
                    sample = (
                        await runQuery(context, {
                            datasetId: info.datasetId,
                            dimensions,
                            measures,
                            calculatedFields: [],
                            filters: [],
                            orderBy: [],
                            limit: 5,
                        })
                    ).rows;
                }
            } catch {
                sample = null;
            }

            // coordinates and boundaries kept as text cannot be drawn on a map until they are
            // geopoints and geopolygons
            const described: Record<string, unknown>[] = fields;
            for (const field of described) {
                if (
                    field.dataType !== 'string' ||
                    !/coord|geo|ubicaci|locali|posici|location|lat.?lon|limite|límite|contorno|pol[ií]gono|polygon|boundar|shape|per[ií]metro/i.test(
                        String(field.title),
                    )
                ) {
                    continue;
                }
                try {
                    const values = await runQuery(context, {
                        datasetId: info.datasetId,
                        dimensions: [String(field.title)],
                        measures: [],
                        calculatedFields: [],
                        filters: [],
                        orderBy: [],
                        limit: 20,
                    });
                    const column = values.rows.map((row) => row[0]);
                    if (looksLikeCoordinates(column)) {
                        field.note =
                            'Coordinates stored as text "[lat, lon]". For maps, change its type to geopoint with update_dataset, or use a calculated field GEOPOINT([field]).';
                    } else if (looksLikePolygon(column)) {
                        field.note =
                            'Zone boundaries stored as text "[[[lat, lon], ...]]". For maps by zone, change its type to geopolygon with update_dataset.';
                    }
                } catch {
                    // only a hint
                }
            }

            return {
                datasetId: info.datasetId,
                name: info.name,
                workbookId: info.workbookId,
                fields: described,
                sampleRows: sample,
                url: entryUrl('dataset', info.datasetId),
            };
        },
    },
    {
        name: 'get_field_values',
        description:
            'Distinct values of a field (to find the exact spelling for a filter, e.g. "Madrid, Comunidad de").',
        inputSchema: {
            type: 'object',
            properties: {
                datasetId: {type: 'string'},
                field: {type: 'string'},
                search: {
                    type: 'string',
                    description: 'Only values containing this text',
                },
                limit: {type: 'number'},
            },
            required: ['datasetId', 'field'],
        },
        handler: async (args, context) => {
            const field = getString(args, 'field') as string;
            const search = getString(args, 'search', false);
            const result = await runQuery(context, {
                datasetId: getString(args, 'datasetId') as string,
                dimensions: [field],
                measures: [],
                calculatedFields: [],
                filters: search ? [{field, operation: 'CONTAINS', values: [search]}] : [],
                orderBy: [{field, direction: 'asc'}],
                limit: Math.min(Number(args.limit) || 100, 500),
            });

            return {
                field,
                values: result.rows.map((row) => row[0]),
                truncated: result.truncated,
            };
        },
    },
    {
        name: 'query_data',
        description:
            'Runs an aggregated query on a dataset and returns the rows: group by dimensions, aggregate measures, filter, sort and limit. Use it for every number you give: never estimate. Dates come as YYYY-MM-DD; group by month or year with a calculated field such as DATE(DATETRUNC([Fecha], "month")) or YEAR([Fecha]).',
        inputSchema: {
            type: 'object',
            properties: {
                datasetId: {type: 'string'},
                dimensions: {
                    type: 'array',
                    items: {type: 'string'},
                    description: 'Field titles to group by',
                },
                measures: MEASURES_SCHEMA,
                calculatedFields: CALCULATED_SCHEMA,
                filters: FILTER_SCHEMA,
                orderBy: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            field: {type: 'string'},
                            direction: {type: 'string', enum: ['asc', 'desc']},
                        },
                        required: ['field'],
                    },
                },
                limit: {
                    type: 'number',
                    description: `Rows to return, up to ${MAX_QUERY_ROWS}`,
                },
            },
            required: ['datasetId'],
        },
        handler: async (args, context) => runQuery(context, parseQueryArgs(args)),
    },
    {
        name: 'show_chart',
        description:
            'Shows a chart in the chat, built from a dataset. Nothing is saved: the user can save it from the chat, or ask you to. Prefer it to long tables of numbers.',
        inputSchema: {
            type: 'object',
            properties: CHART_PROPERTIES,
            required: ['datasetId', 'type'],
        },
        handler: async (args, context) => {
            const spec = parseChartSpec(args);
            const {info, built, preview} = await prepareChart(context, spec);
            const chartId = `chart_${crypto.randomBytes(4).toString('hex')}`;

            context.emit({
                type: 'chart',
                chart: {
                    id: chartId,
                    title: spec.title || '',
                    datasetId: spec.datasetId,
                    workbookId: info.workbookId,
                    wizardType: built.wizardType,
                    config: built.config,
                },
            });

            return {
                shown: true,
                chartRef: chartId,
                // the data behind the chart, so the answer can mention it
                data: preview ? {columns: preview.columns, rows: preview.rows.slice(0, 30)} : null,
            };
        },
    },
    {
        name: 'create_workbook',
        description: 'Creates a workbook (a folder for datasets, charts and dashboards).',
        write: true,
        inputSchema: {
            type: 'object',
            properties: {
                title: {type: 'string'},
                description: {type: 'string'},
            },
            required: ['title'],
        },
        handler: async (args, context) => {
            const {api, base} = getGateway(context.req, context.res);
            const title = toEntryName(
                readableTitle(getString(args, 'title') as string) as string,
                'Sumgrey',
            );
            const {responseData} = await api.us.createWorkbook({
                ...base,
                args: {
                    title,
                    description: getString(args, 'description', false),
                    collectionId: null,
                },
            });
            const url = entryUrl('workbook', responseData.workbookId);

            context.emit({
                type: 'entry',
                entry: {kind: 'workbook', id: responseData.workbookId, title, url},
            });

            return {workbookId: responseData.workbookId, title, url};
        },
    },
    {
        name: 'create_dataset',
        description:
            'Creates a dataset from a table or view of a connection (see list_connection_tables), in the workbook of the connection. Column names become readable titles, numbers get an aggregation (ids, years and coordinates stay as dimensions) and coordinates become geopoints for maps. Returns its id and fields.',
        write: true,
        inputSchema: {
            type: 'object',
            properties: {
                connectionId: {type: 'string'},
                table: {
                    type: 'string',
                    description: 'Table name, as listed by list_connection_tables',
                },
                schema: {type: 'string', description: 'Schema of the table, if listed'},
                title: {
                    type: 'string',
                    description:
                        'Name of the dataset, in the language of the user (e.g. "Inmuebles")',
                },
            },
            required: ['connectionId', 'table'],
        },
        handler: async (args, context) => {
            const connectionId = getString(args, 'connectionId') as string;
            const table = getString(args, 'table') as string;
            const connection = await getEntryInfo(context, connectionId);

            if (connection.kind !== 'connection' || !connection.workbookId) {
                throw new SumgreyError(
                    400,
                    'BAD_REQUEST',
                    `${connectionId} is not a connection of a workbook`,
                );
            }

            const sourceId = connection.meta.sgSourceId as string | undefined;
            let tableName = table;
            let title = readableTitle(getString(args, 'title', false));

            if (sourceId) {
                const source = await getSource(metaForRequest(context.req, context.res), sourceId);
                const sheet = source?.sheets.find(
                    (item) =>
                        item.table === table || normalizeTitle(item.name) === normalizeTitle(table),
                );
                if (!sheet) {
                    throw new SumgreyError(
                        404,
                        'NOT_FOUND',
                        `${table} is not a sheet of this connection (see list_connection_tables)`,
                    );
                }
                tableName = sheet.table;
                title = title || `${connection.name} - ${sheet.name}`;
            } else if (await isUploadsStorage(context, connection)) {
                throw new SumgreyError(
                    400,
                    'BAD_REQUEST',
                    'This connection stores uploaded data: use the datasets of its workbook',
                );
            }

            const database = !sourceId;
            const created = await createDatasetForTable(context.req, context.res, {
                workbookId: connection.workbookId,
                connectionId,
                table: tableName,
                schemaName: getString(args, 'schema', false),
                title: title || humanizeColumnName(table.replace(/^v_/, '')),
                humanize: database,
                aggregations: database,
            });
            const info = await getDatasetInfo(context, created.datasetId);
            const url = entryUrl('dataset', created.datasetId);

            context.emit({
                type: 'entry',
                entry: {kind: 'dataset', id: created.datasetId, title: created.name, url},
            });

            return {
                datasetId: created.datasetId,
                name: created.name,
                workbookId: connection.workbookId,
                fields: describeFields(info.fields),
                url,
            };
        },
    },
    {
        name: 'update_dataset',
        description:
            'Changes fields of a dataset for everyone who uses it: type (e.g. text coordinates to geopoint, for maps), aggregation, title, description or hidden, and adds or changes calculated fields (formulas). Only when it helps what the user asked (e.g. a map needs a geopoint) or they ask; say what you changed.',
        write: true,
        inputSchema: {
            type: 'object',
            properties: {
                datasetId: {type: 'string'},
                fields: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            field: {type: 'string', description: 'Current field title'},
                            type: {type: 'string', enum: [...FIELD_TYPES]},
                            aggregation: {type: 'string', enum: ['none', ...AGGREGATIONS]},
                            title: {type: 'string', description: 'New title'},
                            description: {type: 'string'},
                            hidden: {type: 'boolean'},
                        },
                        required: ['field'],
                    },
                },
                calculatedFields: CALCULATED_SCHEMA,
            },
            required: ['datasetId'],
        },
        handler: async (args, context) => {
            const datasetId = getString(args, 'datasetId') as string;
            context.datasets.delete(datasetId);
            const info = await getDatasetInfo(context, datasetId);
            const updates: Record<string, unknown>[] = [];

            getArray<Record<string, unknown>>(args, 'fields').forEach((change) => {
                const field = requireField(info.fields, String(change.field ?? ''));
                const update: Record<string, unknown> = {guid: field.guid};

                if (change.type) {
                    if (!FIELD_TYPES.includes(String(change.type) as FieldType)) {
                        throw new SumgreyError(
                            400,
                            'BAD_REQUEST',
                            `Unknown type ${change.type}. Use one of: ${FIELD_TYPES.join(', ')}`,
                        );
                    }
                    update.cast = change.type;
                }
                if (change.aggregation) {
                    const aggregation = String(change.aggregation).toLowerCase();
                    if (aggregation !== 'none' && !AGGREGATIONS.includes(aggregation as never)) {
                        throw new SumgreyError(
                            400,
                            'BAD_REQUEST',
                            `Unknown aggregation ${change.aggregation}`,
                        );
                    }
                    update.aggregation = aggregation;
                }
                if (typeof change.title === 'string' && change.title.trim()) {
                    update.title = change.title.trim();
                }
                if (typeof change.description === 'string') {
                    update.description = change.description;
                }
                if (typeof change.hidden === 'boolean') {
                    update.hidden = change.hidden;
                }
                if (Object.keys(update).length > 1) {
                    updates.push({action: 'update_field', field: update});
                }
            });

            getArray<{title: string; formula: string}>(args, 'calculatedFields').forEach((spec) => {
                const existing = findField(info.fields, spec.title);
                if (existing && existing.calc_mode === 'formula') {
                    updates.push({
                        action: 'update_field',
                        field: {guid: existing.guid, formula: spec.formula},
                    });
                    return;
                }
                if (existing) {
                    throw new SumgreyError(
                        400,
                        'BAD_REQUEST',
                        `The dataset already has a field "${spec.title}"`,
                    );
                }
                const [field] = makeCalculatedFields(datasetId, [spec]);
                // a field of the dataset itself, not a local field of a chart
                const datasetField: Record<string, unknown> = {...field};
                delete datasetField.local;
                delete datasetField.datasetId;
                updates.push({action: 'add_field', field: datasetField});
            });

            if (!updates.length) {
                throw new SumgreyError(400, 'BAD_REQUEST', 'Nothing to change');
            }

            const {api, base} = getGateway(context.req, context.res);
            let dataset: Record<string, unknown>;
            try {
                const {responseData} = await api.bi.validateDataset({
                    ...base,
                    args: {
                        datasetId,
                        workbookId: info.workbookId,
                        data: {
                            dataset: info.dataset,
                            updates: updates as unknown as ValidateDatasetUpdate[],
                        },
                    },
                });
                dataset = (responseData as unknown as {dataset: Record<string, unknown>}).dataset;
            } catch (error) {
                throw new SumgreyError(
                    400,
                    'BAD_DATASET_CHANGE',
                    `The dataset does not accept the change: ${getErrorMessage(error)}`,
                );
            }

            await api.bi.updateDataset({
                ...base,
                args: {datasetId, data: {dataset}},
            });

            context.datasets.delete(datasetId);
            const updated = await getDatasetInfo(context, datasetId);

            return {
                datasetId,
                name: updated.name,
                fields: describeFields(updated.fields),
                url: entryUrl('dataset', datasetId),
            };
        },
    },
    {
        name: 'save_chart',
        description:
            'Saves a chart in a workbook (same arguments as show_chart, plus workbookId and name). Only when the user asks to save or confirms. To change or fix a chart that is already saved, pass its chartId instead of workbookId: the chart is replaced with the new definition (give the whole chart again) and keeps its name, place and the dashboards that show it.',
        write: true,
        inputSchema: {
            type: 'object',
            properties: {
                workbookId: {type: 'string'},
                chartId: {
                    type: 'string',
                    description: 'A saved wizard chart to replace (instead of workbookId)',
                },
                name: {type: 'string'},
                ...CHART_PROPERTIES,
            },
            required: ['datasetId', 'type'],
        },
        handler: async (args, context) => {
            const spec = parseChartSpec(args);
            spec.title = spec.title || readableTitle(getString(args, 'name', false));
            const replacedId = getString(args, 'chartId', false);

            if (replacedId) {
                const {built} = await prepareChart(context, spec);
                const name = await replaceChart(context, {
                    chartId: replacedId,
                    config: built.config,
                });
                const url = entryUrl('chart', replacedId);

                context.emit({
                    type: 'entry',
                    entry: {kind: 'chart', id: replacedId, title: name, url},
                });

                return {chartId: replacedId, name, url, replaced: true};
            }

            const workbookId = getString(args, 'workbookId') as string;
            const {built} = await prepareChart(context, spec);
            const name = await getUniqueName(
                context,
                workbookId,
                'widget',
                spec.title || 'Gráfico',
            );
            const chartId = await saveChart(context, {
                workbookId,
                name,
                config: built.config,
            });
            const url = entryUrl('chart', chartId);

            context.emit({
                type: 'entry',
                entry: {kind: 'chart', id: chartId, title: name, url},
            });

            return {chartId, name, url};
        },
    },
    {
        name: 'create_dashboard',
        description:
            'Creates a dashboard in a workbook with several charts, laid out automatically (KPIs on top, two charts per row, tables full width). Each chart is either an existing chart id or a new chart (same fields as show_chart), which is saved in the workbook too. Only when the user asks for a dashboard or confirms.',
        write: true,
        inputSchema: {
            type: 'object',
            properties: {
                workbookId: {type: 'string'},
                title: {type: 'string'},
                description: {
                    type: 'string',
                    description: 'Optional text shown under the title (markdown)',
                },
                charts: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            chartId: {type: 'string', description: 'An existing chart'},
                            ...CHART_PROPERTIES,
                        },
                    },
                },
            },
            required: ['workbookId', 'title', 'charts'],
        },
        handler: async (args, context) => {
            const workbookId = getString(args, 'workbookId') as string;
            const title = readableTitle(getString(args, 'title') as string) as string;
            const charts = getArray<Record<string, unknown>>(args, 'charts');

            if (!charts.length) {
                throw new SumgreyError(400, 'BAD_REQUEST', 'A dashboard needs at least one chart');
            }

            // check every new chart before saving anything
            const prepared = await Promise.all(
                charts.map(async (chart) => {
                    if (typeof chart.chartId === 'string' && chart.chartId) {
                        return {
                            chartId: chart.chartId,
                            title: String(
                                chart.title || (await getEntryName(context, chart.chartId)),
                            ),
                            type: String(chart.type || 'column'),
                        };
                    }
                    const spec = parseChartSpec(chart);
                    const {built} = await prepareChart(context, spec);
                    return {spec, built};
                }),
            );

            const widgets: DashWidget[] = [];
            for (const item of prepared) {
                if ('chartId' in item) {
                    widgets.push({
                        chartId: String(item.chartId),
                        title: String(item.title || 'Chart'),
                        type: String(item.type),
                    });
                    continue;
                }
                const name = await getUniqueName(
                    context,
                    workbookId,
                    'widget',
                    item.spec.title || 'Gráfico',
                );
                const chartId = await saveChart(context, {
                    workbookId,
                    name,
                    config: item.built.config,
                });
                widgets.push({
                    chartId,
                    title: item.spec.title || name,
                    type: item.spec.type,
                });
            }

            const {api, base} = getGateway(context.req, context.res);
            const name = await getUniqueName(context, workbookId, 'dash', title);
            const data = buildDashData(title, getString(args, 'description', false), widgets);
            const {responseData} = await api.mix.createDashboardV1({
                ...base,
                args: {entry: {workbookId, name, meta: {}, data}} as never,
            });
            const created = responseData as unknown as {
                entry?: {entryId: string};
                entryId?: string;
            };
            const dashId = String(created.entry?.entryId ?? created.entryId);
            const url = entryUrl('dashboard', dashId);

            context.emit({
                type: 'entry',
                entry: {kind: 'dashboard', id: dashId, title: name, url},
            });

            return {
                dashboardId: dashId,
                name,
                url,
                charts: widgets.map((widget) => widget.chartId),
            };
        },
    },
    {
        name: 'create_report',
        description:
            'Creates a report in a workbook: pages to read, print as PDF or present (format a4 = document, 16:9 = slides). Each page has an optional title, an optional Markdown text (your own analysis, with figures from query_data) and charts: existing chart ids or new charts (same fields as show_chart), which are saved in the workbook too. Charts are laid out automatically (KPIs on top, two per row on A4, up to three on slides; what does not fit continues on the next page). Only when the user asks for a report or confirms.',
        write: true,
        inputSchema: {
            type: 'object',
            properties: {
                workbookId: {type: 'string'},
                title: {type: 'string', description: 'Name of the report'},
                format: {
                    type: 'string',
                    enum: ['a4', '16:9'],
                    description: 'a4 for a document (default), 16:9 for slides',
                },
                pages: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            title: {
                                type: 'string',
                                description:
                                    'Title of the page. Leave it empty on the first page to use the name of the report.',
                            },
                            text: {
                                type: 'string',
                                description:
                                    'Markdown shown under the title: short paragraphs or bullet points (summary, conclusions with figures), without headings',
                            },
                            charts: {
                                type: 'array',
                                items: {
                                    type: 'object',
                                    properties: {
                                        chartId: {type: 'string', description: 'An existing chart'},
                                        ...CHART_PROPERTIES,
                                    },
                                },
                            },
                        },
                    },
                },
            },
            required: ['workbookId', 'title', 'pages'],
        },
        handler: async (args, context) => {
            const workbookId = getString(args, 'workbookId') as string;
            const title = readableTitle(getString(args, 'title') as string) as string;
            const format: ReportFormat = args.format === '16:9' ? '16:9' : 'a4';
            const pageArgs = getArray<Record<string, unknown>>(args, 'pages');

            if (!pageArgs.length || pageArgs.length > MAX_REPORT_PAGES) {
                throw new SumgreyError(
                    400,
                    'BAD_REQUEST',
                    `A report needs between 1 and ${MAX_REPORT_PAGES} pages`,
                );
            }

            // check every new chart before saving anything
            const prepared = await Promise.all(
                pageArgs.map(async (page) => {
                    const charts = getArray<Record<string, unknown>>(page, 'charts');
                    if (charts.length > MAX_REPORT_CHARTS) {
                        throw new SumgreyError(
                            400,
                            'BAD_REQUEST',
                            `Up to ${MAX_REPORT_CHARTS} charts per page`,
                        );
                    }
                    return {
                        title: getString(page, 'title', false),
                        text: getString(page, 'text', false),
                        charts: await Promise.all(
                            charts.map(async (chart) => {
                                if (typeof chart.chartId === 'string' && chart.chartId) {
                                    return {
                                        chartId: chart.chartId,
                                        title: String(
                                            chart.title ||
                                                (await getEntryName(context, chart.chartId)),
                                        ),
                                        type: String(chart.type || 'column'),
                                    };
                                }
                                const spec = parseChartSpec(chart);
                                const {built} = await prepareChart(context, spec);
                                return {spec, built};
                            }),
                        ),
                    };
                }),
            );

            const specs: ReportPageSpec[] = [];
            for (const [index, page] of prepared.entries()) {
                const charts: ReportChart[] = [];
                for (const item of page.charts) {
                    if ('chartId' in item) {
                        charts.push({
                            chartId: String(item.chartId),
                            title: String(item.title || ''),
                            type: String(item.type),
                        });
                        continue;
                    }
                    const name = await getUniqueName(
                        context,
                        workbookId,
                        'widget',
                        item.spec.title || 'Gráfico',
                    );
                    const chartId = await saveChart(context, {
                        workbookId,
                        name,
                        config: item.built.config,
                    });
                    charts.push({chartId, title: item.spec.title || name, type: item.spec.type});
                }
                specs.push({
                    // the cover carries the name of the report
                    title: index === 0 ? page.title || title : page.title,
                    text: page.text,
                    charts,
                });
            }

            const {api, base} = getGateway(context.req, context.res);
            const name = await getUniqueName(context, workbookId, 'report', title);
            const data = buildReportData(title, format, specs);
            const {responseData} = await api.mix.createReport({
                ...base,
                args: {workbookId, name, data},
            });
            const reportId = String(responseData.entryId);
            const url = entryUrl('report', reportId);

            context.emit({
                type: 'entry',
                entry: {kind: 'report', id: reportId, title: name, url},
            });

            return {reportId, name, url, pages: data.pages.length};
        },
    },
    {
        name: 'list_open_data',
        description:
            'Lists the open data sets that can be imported (INE, Eurostat, ECB). Any other INE table or Eurostat dataset can also be imported by its code.',
        inputSchema: {type: 'object', properties: {}},
        handler: async (_args, context) => ({
            items: getOpenDataCatalog(getLang(context.res)),
        }),
    },
    {
        name: 'import_open_data',
        description:
            'Downloads public statistics (INE, Eurostat, ECB) and saves them as a dataset of a workbook (returns its id and fields). Give a preset id from list_open_data, or an INE table id, or a Eurostat dataset code with filters. Only when the user asks for public statistics: never instead of their own data.',
        write: true,
        inputSchema: {
            type: 'object',
            properties: {
                workbookId: {type: 'string'},
                preset: {type: 'string'},
                ineTableId: {
                    type: 'string',
                    description: 'INE table number, e.g. 50902',
                },
                inePeriods: {
                    type: 'number',
                    description: 'Latest periods to download',
                },
                eurostatDataset: {type: 'string', description: 'e.g. une_rt_a'},
                eurostatFilters: {
                    type: 'object',
                    description: 'Dimension codes, e.g. {"unit": "PC_ACT", "geo": "ES+FR"}',
                },
                since: {
                    type: 'string',
                    description: 'Eurostat start period, e.g. 2015',
                },
                title: {type: 'string'},
            },
            required: ['workbookId'],
        },
        handler: async (args, context) => {
            const workbookId = getString(args, 'workbookId') as string;
            let request: OpenDataRequest;

            if (getString(args, 'preset', false)) {
                request = {preset: getString(args, 'preset') as string};
            } else if (getString(args, 'ineTableId', false)) {
                request = {
                    source: 'ine',
                    tableId: getString(args, 'ineTableId') as string,
                    periods: Number(args.inePeriods) || 24,
                };
            } else if (getString(args, 'eurostatDataset', false)) {
                request = {
                    source: 'eurostat',
                    dataset: getString(args, 'eurostatDataset') as string,
                    filters: (args.eurostatFilters as Record<string, string>) ?? {},
                    since: getString(args, 'since', false),
                };
            } else {
                throw new SumgreyError(
                    400,
                    'BAD_REQUEST',
                    'Give preset, ineTableId or eurostatDataset',
                );
            }

            const data = await fetchOpenData(request, getLang(context.res));
            const title = getString(args, 'title', false) || data.title;
            const result = await importTableAsDataset(context.req, context.res, {
                workbookId,
                title,
                columns: data.columns,
                rows: data.rows,
                fields: data.fields,
            });
            const url = entryUrl('dataset', result.datasetId);

            context.emit({
                type: 'entry',
                entry: {
                    kind: 'dataset',
                    id: result.datasetId,
                    title: result.name,
                    url,
                },
            });

            return {
                datasetId: result.datasetId,
                name: result.name,
                rows: result.rows,
                columns: result.columns,
                url,
            };
        },
    },
    {
        name: 'describe_item',
        description:
            'Describes any item and says which workbook it is in: a connection (its type and the datasets built on it), a dataset (its fields), a chart (dataset and fields used, chart type), a dashboard (its charts and texts) or a report (its pages, charts and texts). Start here with attached items.',
        inputSchema: {
            type: 'object',
            properties: {id: {type: 'string'}},
            required: ['id'],
        },
        handler: async (args, context) => {
            const id = getString(args, 'id') as string;
            const {api, base} = getGateway(context.req, context.res);
            const {responseData: meta} = await api.us.getEntryMeta({
                ...base,
                args: {entryId: id},
            });
            const entryInfo = await getEntryInfo(context, id);
            const where = {
                workbookId: entryInfo.workbookId,
                workbookTitle: entryInfo.workbookTitle,
            };

            if (meta.scope === 'connection') {
                return describeConnection(context, entryInfo);
            }

            if (meta.scope === 'dataset') {
                const info = await getDatasetInfo(context, id);
                return {
                    kind: 'dataset',
                    name: info.name,
                    ...where,
                    fields: describeFields(info.fields),
                };
            }

            const {responseData: entry} = await api.us.getEntry({
                ...base,
                args: {
                    entryId: id,
                    workbookId: meta.workbookId,
                    branch: 'published',
                } as never,
            });
            const data = (entry as {data?: Record<string, unknown>}).data ?? {};
            const name = (meta.key || '').split('/').pop();

            if (meta.scope === 'dash') {
                const tabs =
                    (data.tabs as {
                        title: string;
                        items: Record<string, unknown>[];
                    }[]) ?? [];
                return {
                    kind: 'dashboard',
                    name,
                    ...where,
                    tabs: tabs.map((tab) => ({
                        title: tab.title,
                        items: tab.items.map((item) => {
                            const itemData = item.data as Record<string, unknown>;
                            if (item.type === 'widget') {
                                return {
                                    type: 'chart',
                                    charts: (
                                        itemData.tabs as {title: string; chartId: string}[]
                                    ).map((widgetTab) => ({
                                        title: widgetTab.title,
                                        chartId: widgetTab.chartId,
                                    })),
                                };
                            }
                            return {type: item.type, text: itemData.text};
                        }),
                    })),
                };
            }

            if (meta.scope === 'report') {
                const report = data as unknown as Partial<ReportData>;
                return {
                    kind: 'report',
                    name,
                    ...where,
                    format: report.settings?.format,
                    pages: (report.pages ?? []).map((page, index) => ({
                        page: index + 1,
                        items: [...(page.widgets ?? [])]
                            .sort((one, two) => one.y - two.y || one.x - two.x)
                            .map((widget) => {
                                if (widget.type === 'chart' || widget.type === 'insight') {
                                    return {
                                        type: widget.type,
                                        chartId: widget.data?.chartId,
                                        caption: widget.data?.text || undefined,
                                        insight: widget.data?.insight
                                            ? String(widget.data.insight).slice(0, 600)
                                            : undefined,
                                    };
                                }
                                if (widget.type === 'image') {
                                    return {type: 'image', alt: widget.data?.alt || undefined};
                                }
                                return {
                                    type: widget.type,
                                    text: String(widget.data?.text ?? '').slice(0, 600),
                                };
                            }),
                    })),
                };
            }

            if (meta.scope === 'widget') {
                let shared: Record<string, unknown> = {};
                try {
                    shared =
                        typeof data.shared === 'string'
                            ? JSON.parse(data.shared as string)
                            : (data.shared as Record<string, unknown>) ?? {};
                } catch {
                    shared = {};
                }
                const visualization = (shared.visualization as Record<string, unknown>) ?? {};
                const placeholders =
                    (visualization.placeholders as {
                        id: string;
                        items: {title: string; fakeTitle?: string}[];
                    }[]) ?? [];
                // copies of a field with another aggregation keep a technical title
                const shownTitle = (item: {title: string; fakeTitle?: string}) =>
                    item.fakeTitle || item.title;

                return {
                    kind: 'chart',
                    name,
                    ...where,
                    chartType: visualization.id ?? meta.type,
                    datasetIds: shared.datasetsIds,
                    placeholders: placeholders.map((placeholder) => ({
                        id: placeholder.id,
                        fields: placeholder.items.map(shownTitle),
                    })),
                    colors: ((shared.colors as {title: string; fakeTitle?: string}[]) ?? []).map(
                        shownTitle,
                    ),
                    filters: ((shared.filters as {title: string; filter?: unknown}[]) ?? []).map(
                        (item) => ({field: item.title, filter: item.filter}),
                    ),
                };
            }

            return {
                kind: SCOPE_TO_KIND[meta.scope] ?? meta.scope,
                name,
                ...where,
                type: meta.type,
            };
        },
    },
];

// Saves a chart shown in the chat (its config comes back from the browser) in a workbook.
export async function saveChartFromChat(
    req: Request,
    res: Response,
    {workbookId, name, config}: {workbookId: string; name: string; config: Record<string, unknown>},
) {
    assertCanEdit(req);

    const context: ToolContext = {
        req,
        res,
        emit: () => {},
        datasets: new Map(),
        entries: new Map(),
    };
    const uniqueName = await getUniqueName(context, workbookId, 'widget', name || 'Gráfico');
    const chartId = await saveChart(context, {workbookId, name: uniqueName, config});

    return {chartId, name: uniqueName, url: entryUrl('chart', chartId)};
}

export async function listWorkbooksForChat(req: Request, res: Response) {
    const {api, base} = getGateway(req, res);
    const {responseData} = await api.us.getWorkbooksList({
        ...base,
        args: {pageSize: 100, orderField: 'title', orderDirection: 'asc'},
    });

    return {
        workbooks: responseData.workbooks.map((workbook) => ({
            workbookId: workbook.workbookId,
            title: workbook.title,
        })),
    };
}

export function isWriteTool(name: string) {
    return Boolean(TOOLS.find((item) => item.name === name)?.write);
}

export function getToolDefinitions(canWrite: boolean): AiToolDefinition[] {
    return TOOLS.filter((tool) => canWrite || !tool.write).map(
        ({name, description, inputSchema}) => ({
            name,
            description,
            inputSchema,
        }),
    );
}

export async function runTool(
    name: string,
    args: Record<string, unknown>,
    context: ToolContext,
): Promise<unknown> {
    const tool = TOOLS.find((item) => item.name === name);

    if (!tool) {
        throw new SumgreyError(400, 'UNKNOWN_TOOL', `Unknown tool ${name}`);
    }

    if (tool.write) {
        assertCanEdit(context.req);
    }

    return tool.handler(args ?? {}, context);
}
