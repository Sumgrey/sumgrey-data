import type {IconData} from '@gravity-ui/uikit';
import {I18n} from 'i18n';
import type {
    DataSourceInfo,
    IntegrationsStatus,
    SourceColumn,
    SourceKind,
    SourcePreview,
    SourceSchedule,
} from 'shared/types/sumgrey-sources';
import {SOURCE_KINDS, SOURCE_META_ID, SOURCE_META_KIND} from 'shared/types/sumgrey-sources';
import axios from 'ui/libs/axios/axios';

import iconFile from '../../assets/icons/connections/sg-file.svg';
import iconOneDrive from '../../assets/icons/connections/sg-onedrive.svg';
import iconSheets from '../../assets/icons/connections/sg-sheets.svg';
import iconUrl from '../../assets/icons/connections/sg-url.svg';

// Connections to files and spreadsheets: calls to the server and the texts shown for them.

const i18n = I18n.keyset('sumgrey-data');

// reading a remote file and loading it can take a while
const LONG_TIMEOUT = 5 * 60 * 1000;

export type CreatedSource = {source: DataSourceInfo; connectionId: string};

export type UploadedSheetBody = {
    key: string;
    name: string;
    table: string;
    columns: SourceColumn[];
    rows: number;
    missingColumns?: string[];
};

export type NewSheetBody = {key: string; columns?: SourceColumn[]};

export const SOURCE_ICONS: Record<SourceKind, IconData> = {
    file: iconFile,
    gsheets: iconSheets,
    onedrive: iconOneDrive,
    url: iconUrl,
};

export function getSourceKind(meta: unknown): SourceKind | null {
    const kind = (meta as Record<string, unknown> | null | undefined)?.[SOURCE_META_KIND];

    return SOURCE_KINDS.includes(kind as SourceKind) ? (kind as SourceKind) : null;
}

export function getSourceId(meta: unknown): string | null {
    const id = (meta as Record<string, unknown> | null | undefined)?.[SOURCE_META_ID];

    return typeof id === 'string' && id ? id : null;
}

export function getSourceKindTitle(kind: SourceKind) {
    return i18n(`source_kind-${kind}`);
}

export function getScheduleTitle(schedule: SourceSchedule) {
    return i18n(`source_schedule-${schedule}`);
}

// --- errors and warnings (stored as JSON codes by the server) ---

const ERROR_CODES = [
    'URL_NOT_ALLOWED',
    'URL_INVALID',
    'URL_TIMEOUT',
    'URL_TOO_LARGE',
    'URL_UNREACHABLE',
    'URL_HTTP_ERROR',
    'URL_TOO_MANY_REDIRECTS',
    'URL_CERTIFICATE',
    'URL_NOT_A_FILE',
    'GSHEETS_LINK_INVALID',
    'GSHEETS_NOT_PUBLIC',
    'GSHEETS_NOT_SHARED',
    'GOOGLE_KEY_INVALID',
    'GOOGLE_AUTH_FAILED',
    'GOOGLE_UNREACHABLE',
    'GOOGLE_NOT_CONFIGURED',
    'ONEDRIVE_LINK_INVALID',
    'ONEDRIVE_NO_DOWNLOAD',
    'FILE_UNREADABLE',
    'FILE_EMPTY',
    'SHEET_NOT_FOUND',
    'SOURCE_BUSY',
    'SOURCE_NOT_FOUND',
    'LAST_SHEET',
];

function translateError(code: string | undefined, message: string, email?: string | null) {
    if (code && ERROR_CODES.includes(code)) {
        const key = `source_error-${code.toLowerCase().replace(/_/g, '-')}`;
        return i18n(key as 'source_error-url-invalid', {
            // the service account (GSHEETS_NOT_SHARED) and the HTTP status (URL_HTTP_ERROR)
            email: email || /[\w.+-]+@[\w.-]+\.[a-z]+/i.exec(message)?.[0] || '',
            status: /\b\d{3}\b/.exec(message)?.[0] || '',
            message,
        });
    }

    return message;
}

// The message of a failed call, in the language of the user when its code is known.
export function getSourceErrorMessage(error: unknown, email?: string | null) {
    const failed = error as {response?: unknown; request?: unknown; code?: string} | null;
    // no answer from the server: the connection was lost or the request took too long
    if (failed && !failed.response && failed.request) {
        return failed.code === 'ECONNABORTED'
            ? i18n('source_error-request-timeout')
            : i18n('source_error-network');
    }

    const data = (error as {response?: {data?: {code?: string; message?: string}}})?.response?.data;
    const message = data?.message || (error as Error)?.message || String(error);

    return translateError(data?.code, message, email);
}

// The last refresh error saved with the source.
export function getStoredErrorMessage(lastError: string | null, email?: string | null) {
    if (!lastError) {
        return null;
    }

    try {
        const {code, message} = JSON.parse(lastError) as {code?: string; message?: string};
        return translateError(code, message || '', email);
    } catch {
        return lastError;
    }
}

export function getSheetWarnings(warning: string | null | undefined): string[] {
    if (!warning) {
        return [];
    }

    try {
        const parsed = JSON.parse(warning) as {
            sheetMissing?: boolean;
            missingColumns?: string[];
            truncated?: boolean;
        };
        const result: string[] = [];

        if (parsed.sheetMissing) {
            result.push(i18n('source_warning-sheet-missing'));
        }
        if (parsed.missingColumns?.length) {
            result.push(
                i18n('source_warning-missing-columns', {
                    columns: parsed.missingColumns.join(', '),
                }),
            );
        }
        if (parsed.truncated) {
            result.push(i18n('source_warning-truncated'));
        }

        return result;
    } catch {
        return [];
    }
}

// --- calls ---

export async function previewSource(kind: SourceKind, url: string) {
    const {data} = await axios.post<SourcePreview>(
        '/api/sumgrey/sources/preview',
        {kind, url},
        {timeout: LONG_TIMEOUT},
    );

    return data;
}

export async function createRemoteSource(body: {
    workbookId: string;
    kind: SourceKind;
    title: string;
    url: string;
    schedule: SourceSchedule;
    sheets: NewSheetBody[];
    createDatasets: boolean;
}) {
    const {data} = await axios.post<CreatedSource>('/api/sumgrey/sources', body, {
        timeout: LONG_TIMEOUT,
    });

    return data;
}

export async function createFileSource(body: {
    workbookId: string;
    title: string;
    fileName: string;
    sheets: UploadedSheetBody[];
    createDatasets: boolean;
}) {
    const {data} = await axios.post<CreatedSource>(
        '/api/sumgrey/sources',
        {...body, kind: 'file'},
        {timeout: LONG_TIMEOUT},
    );

    return data;
}

function sourcePath(sourceId: string, action = '') {
    return `/api/sumgrey/sources/${encodeURIComponent(sourceId)}${action ? `/${action}` : ''}`;
}

export async function getSource(sourceId: string) {
    const {data} = await axios.get<DataSourceInfo>(sourcePath(sourceId));

    return data;
}

export async function updateSource(
    sourceId: string,
    patch: {schedule?: SourceSchedule; url?: string},
) {
    const {data} = await axios.post<DataSourceInfo>(sourcePath(sourceId), patch);

    return data;
}

export async function refreshSource(sourceId: string) {
    const {data} = await axios.post<DataSourceInfo>(sourcePath(sourceId, 'refresh'));

    return data;
}

export async function previewSourceSheets(sourceId: string) {
    const {data} = await axios.post<SourcePreview>(
        sourcePath(sourceId, 'preview'),
        {},
        {timeout: LONG_TIMEOUT},
    );

    return data;
}

export async function addSourceSheets(
    sourceId: string,
    body: {connectionId: string; sheets: NewSheetBody[]; createDatasets: boolean},
) {
    const {data} = await axios.post<DataSourceInfo>(sourcePath(sourceId, 'sheets'), body, {
        timeout: LONG_TIMEOUT,
    });

    return data;
}

export async function removeSourceSheet(sourceId: string, key: string) {
    const {data} = await axios.post<DataSourceInfo>(sourcePath(sourceId, 'sheets/remove'), {key});

    return data;
}

export async function replaceSourceFile(
    sourceId: string,
    body: {fileName: string; sheets: UploadedSheetBody[]},
) {
    const {data} = await axios.post<DataSourceInfo>(sourcePath(sourceId, 'replace'), body, {
        timeout: LONG_TIMEOUT,
    });

    return data;
}

export async function createSourceDataset(
    sourceId: string,
    body: {key: string; connectionId: string; workbookId: string},
) {
    const {data} = await axios.post<{datasetId: string}>(sourcePath(sourceId, 'datasets'), body);

    return data;
}

// --- integrations ---

export type IntegrationsSettings = {
    google: {configured: boolean; email: string | null; updatedAt?: string | null};
};

export async function getIntegrationsStatus() {
    const {data} = await axios.get<IntegrationsStatus>('/api/sumgrey/integrations/status');

    return data;
}

export async function getIntegrationsSettings() {
    const {data} = await axios.get<IntegrationsSettings>('/api/sumgrey/integrations/settings');

    return data;
}

export async function saveGoogleServiceAccount(json: string | null) {
    const {data} = await axios.post<IntegrationsSettings>('/api/sumgrey/integrations/settings', {
        googleServiceAccount: json,
    });

    return data;
}

export async function testIntegrations() {
    await axios.post('/api/sumgrey/integrations/test');
}
