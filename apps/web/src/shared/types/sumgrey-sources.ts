import type {ColumnType} from '../modules/sumgrey/table-file';

// Connections to files and spreadsheets (Sumgrey Data): shared by the server and the browser.

export const SOURCE_KINDS = ['file', 'gsheets', 'onedrive', 'url'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const REMOTE_SOURCE_KINDS: SourceKind[] = ['gsheets', 'onedrive', 'url'];

export const SOURCE_SCHEDULES = ['manual', 'hourly', 'daily'] as const;
export type SourceSchedule = (typeof SOURCE_SCHEDULES)[number];

export type SourceStatus = 'ok' | 'syncing' | 'error';

export type SourceColumn = {name: string; type: ColumnType; decimalComma?: boolean};

export type SourceSheet = {
    // the sheet name in a spreadsheet, "*" for a CSV file
    key: string;
    name: string;
    table: string;
    columns: SourceColumn[];
    rows: number;
    updatedAt: string;
    warning?: string | null;
    datasetId?: string | null;
};

export type SourceLocation = {url?: string; spreadsheetId?: string; fileName?: string};

export type DataSourceInfo = {
    sourceId: string;
    workbookId: string;
    connectionId: string | null;
    kind: SourceKind;
    title: string;
    location: SourceLocation;
    sheets: SourceSheet[];
    schedule: SourceSchedule;
    status: SourceStatus;
    lastError: string | null;
    lastSyncAt: string | null;
    nextSyncAt: string | null;
    deletedAt: string | null;
    createdBy: string;
    updatedBy: string;
    createdAt: string;
    updatedAt: string;
};

export type SourcePreviewSheet = {
    key: string;
    name: string;
    columns: SourceColumn[];
    // first rows as text, to show them
    preview: string[][];
    rows: number;
};

export type SourcePreview = {
    title: string;
    sheets: SourcePreviewSheet[];
    truncated: boolean;
};

// Metadata keys written into the connection entry (flat values, as US requires).
export const SOURCE_META_KIND = 'sgSource';
export const SOURCE_META_ID = 'sgSourceId';

export type IntegrationsStatus = {google: {configured: boolean; email: string | null}};
