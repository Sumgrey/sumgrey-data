import type {SourceKind, SourceLocation} from '../../../../shared/types/sumgrey-sources';
import {SumgreyError} from '../common';
import type {Download} from '../safe-fetch';
import {DownloadStatusError, safeDownload} from '../safe-fetch';

import {getAccessToken, getServiceAccount} from './google';
import type {Meta} from './meta';

// Downloads the file behind a connection: a Google spreadsheet, a file shared from OneDrive or
// SharePoint, or any CSV or Excel file published at an address.

export type SourceFile = {buffer: Buffer; fileName: string; title: string};

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

function stripExtension(name: string) {
    return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
}

function isHtml(download: Download) {
    if (/text\/html/i.test(download.contentType)) {
        return true;
    }
    const start = download.buffer.toString('utf8', 0, 300).trimStart().toLowerCase();
    return start.startsWith('<!doctype html') || start.startsWith('<html');
}

// --- Google Sheets ---

export function parseGoogleSheetsUrl(raw: string) {
    let url: URL;
    try {
        url = new URL(raw.trim());
    } catch {
        throw new SumgreyError(400, 'GSHEETS_LINK_INVALID', 'This is not a Google Sheets link');
    }

    const match =
        /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(url.pathname) ||
        /\/file\/d\/([a-zA-Z0-9_-]{20,})/.exec(url.pathname);
    const id = match?.[1] || url.searchParams.get('id');

    if (!/(^|\.)google\.com$/.test(url.hostname) || !id) {
        throw new SumgreyError(400, 'GSHEETS_LINK_INVALID', 'This is not a Google Sheets link');
    }

    return {spreadsheetId: id, url: url.toString()};
}

async function downloadPublicGoogleSheet(spreadsheetId: string): Promise<SourceFile | null> {
    const attempts = [
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=xlsx`,
        // an Excel file stored in Drive (not converted to a Google spreadsheet)
        `https://drive.google.com/uc?export=download&id=${spreadsheetId}`,
    ];

    for (const address of attempts) {
        try {
            const download = await safeDownload(address);
            const finalHost = new URL(download.finalUrl).hostname;

            if (finalHost === 'accounts.google.com' || isHtml(download)) {
                continue;
            }

            return {
                buffer: download.buffer,
                fileName: download.fileName || `${spreadsheetId}.xlsx`,
                title: stripExtension(download.fileName || ''),
            };
        } catch (error) {
            if (error instanceof DownloadStatusError) {
                continue;
            }
            throw error;
        }
    }

    return null;
}

async function googleApi(path: string, token: string) {
    return safeDownload(`https://www.googleapis.com/drive/v3/${path}`, {
        headers: {authorization: `Bearer ${token}`},
    });
}

async function downloadPrivateGoogleSheet(meta: Meta, spreadsheetId: string): Promise<SourceFile> {
    const account = await getServiceAccount(meta);

    if (!account) {
        throw new SumgreyError(
            403,
            'GSHEETS_NOT_PUBLIC',
            'The spreadsheet is not shared with anyone who has the link, and Google is not set up in Settings → Integrations',
        );
    }

    const token = await getAccessToken(account);
    let info: {name?: string; mimeType?: string};

    try {
        const download = await googleApi(
            `files/${encodeURIComponent(spreadsheetId)}?fields=name,mimeType&supportsAllDrives=true`,
            token,
        );
        info = JSON.parse(download.buffer.toString('utf8'));
    } catch (error) {
        if (error instanceof DownloadStatusError && [403, 404].includes(error.httpStatus)) {
            throw new SumgreyError(
                403,
                'GSHEETS_NOT_SHARED',
                `Share the spreadsheet with ${account.clientEmail} (read access is enough)`,
            );
        }
        throw error;
    }

    const download =
        info.mimeType === GOOGLE_SHEET_MIME
            ? await googleApi(
                  `files/${encodeURIComponent(spreadsheetId)}/export?mimeType=${encodeURIComponent(XLSX_MIME)}`,
                  token,
              )
            : await googleApi(
                  `files/${encodeURIComponent(spreadsheetId)}?alt=media&supportsAllDrives=true`,
                  token,
              );

    const name = info.name || spreadsheetId;

    return {
        buffer: download.buffer,
        fileName: info.mimeType === GOOGLE_SHEET_MIME ? `${name}.xlsx` : name,
        title: stripExtension(name),
    };
}

async function downloadGoogleSheet(meta: Meta, location: SourceLocation): Promise<SourceFile> {
    const {spreadsheetId} = location.spreadsheetId
        ? {spreadsheetId: location.spreadsheetId}
        : parseGoogleSheetsUrl(location.url || '');

    const file = await downloadPublicGoogleSheet(spreadsheetId);

    return file ?? downloadPrivateGoogleSheet(meta, spreadsheetId);
}

// --- OneDrive and SharePoint ---

export function parseOneDriveUrl(raw: string) {
    let url: URL;
    try {
        url = new URL(raw.trim());
    } catch {
        throw new SumgreyError(
            400,
            'ONEDRIVE_LINK_INVALID',
            'This is not a OneDrive or SharePoint link',
        );
    }

    const host = url.hostname.toLowerCase();
    const personal = host === '1drv.ms' || host.endsWith('onedrive.live.com');
    const business = host.endsWith('.sharepoint.com');

    if (url.protocol !== 'https:' || (!personal && !business)) {
        throw new SumgreyError(
            400,
            'ONEDRIVE_LINK_INVALID',
            'This is not a OneDrive or SharePoint link',
        );
    }

    return {url: url.toString(), personal};
}

function withDownloadParam(raw: string) {
    const url = new URL(raw);
    url.searchParams.set('download', '1');
    return url.toString();
}

function encodeSharingUrl(raw: string) {
    return `u!${Buffer.from(raw, 'utf8').toString('base64').replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-')}`;
}

async function downloadOneDrive(location: SourceLocation): Promise<SourceFile> {
    const {url, personal} = parseOneDriveUrl(location.url || '');
    const attempts = personal
        ? [
              `https://api.onedrive.com/v1.0/shares/${encodeSharingUrl(url)}/root/content`,
              withDownloadParam(url),
          ]
        : [withDownloadParam(url)];

    for (const address of attempts) {
        try {
            const download = await safeDownload(address);
            if (isHtml(download)) {
                continue;
            }
            return {
                buffer: download.buffer,
                fileName: download.fileName,
                title: stripExtension(download.fileName),
            };
        } catch (error) {
            if (error instanceof DownloadStatusError) {
                continue;
            }
            throw error;
        }
    }

    throw new SumgreyError(
        400,
        'ONEDRIVE_NO_DOWNLOAD',
        'This link does not allow a direct download. Share the file with "Anyone with the link"',
    );
}

// --- any address ---

async function downloadUrl(location: SourceLocation): Promise<SourceFile> {
    const download = await safeDownload(location.url || '');

    if (isHtml(download)) {
        throw new SumgreyError(
            400,
            'URL_NOT_A_FILE',
            'The address returns a web page, not a CSV or Excel file',
        );
    }

    return {
        buffer: download.buffer,
        fileName: download.fileName,
        title: stripExtension(download.fileName),
    };
}

export function normalizeLocation(kind: SourceKind, rawUrl: string): SourceLocation {
    switch (kind) {
        case 'gsheets':
            return parseGoogleSheetsUrl(rawUrl);
        case 'onedrive':
            return {url: parseOneDriveUrl(rawUrl).url};
        case 'url':
            return {url: rawUrl.trim()};
        default:
            throw new SumgreyError(400, 'BAD_REQUEST', 'This connection has no link');
    }
}

export async function downloadSource(
    meta: Meta,
    kind: SourceKind,
    location: SourceLocation,
): Promise<SourceFile> {
    switch (kind) {
        case 'gsheets':
            return downloadGoogleSheet(meta, location);
        case 'onedrive':
            return downloadOneDrive(location);
        case 'url':
            return downloadUrl(location);
        default:
            throw new SumgreyError(
                400,
                'BAD_REQUEST',
                'An uploaded file cannot be downloaded again',
            );
    }
}
