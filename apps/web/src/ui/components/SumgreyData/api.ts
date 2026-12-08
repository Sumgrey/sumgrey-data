import axios from 'ui/libs/axios/axios';

import type {CellValue, ColumnType} from './parseFile';

export type OpenDataItem = {
    id: string;
    provider: string;
    title: string;
    description: string;
    frequency: string;
};

export type OpenDataRequest =
    | {preset: string}
    | {source: 'ine'; tableId: string; periods?: number; filter?: string}
    | {source: 'eurostat'; dataset: string; filters?: Record<string, string>; since?: string};

export type CreatedDataset = {datasetId: string; connectionId: string; name: string};

export function getApiErrorMessage(error: unknown) {
    const response = (error as {response?: {data?: {message?: string}}})?.response;

    return response?.data?.message || (error as Error)?.message || String(error);
}

export async function createUploadTable(title: string, columns: {name: string; type: ColumnType}[]) {
    const {data} = await axios.post<{table: string; columns: {name: string; type: ColumnType}[]}>(
        '/api/sumgrey/uploads/tables',
        {title, columns},
    );

    return data;
}

export async function appendUploadRows(table: string, rows: CellValue[][]) {
    const {data} = await axios.post<{inserted: number}>(
        `/api/sumgrey/uploads/tables/${encodeURIComponent(table)}/rows`,
        {rows},
    );

    return data;
}

export async function deleteUploadTable(table: string) {
    await axios.delete(`/api/sumgrey/uploads/tables/${encodeURIComponent(table)}`);
}

export async function createUploadDataset(args: {workbookId: string; table: string; title: string}) {
    const {data} = await axios.post<CreatedDataset>('/api/sumgrey/uploads/datasets', args);

    return data;
}

export async function getOpenDataCatalog() {
    const {data} = await axios.get<{items: OpenDataItem[]}>('/api/sumgrey/open-data/catalog');

    return data.items;
}

export async function importOpenData(args: {
    workbookId: string;
    request: OpenDataRequest;
    title?: string;
}) {
    const {data} = await axios.post<CreatedDataset & {rows: number}>(
        '/api/sumgrey/open-data/import',
        args,
        {timeout: 5 * 60 * 1000},
    );

    return data;
}
