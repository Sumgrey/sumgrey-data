import {getTypedApi} from '../../..';
import {EntryScope, EntryUpdateMode} from '../../../..';
import {ServerError} from '../../../../constants/error';
import {createAction} from '../../../gateway-utils';

import type {
    CreateReportArgs,
    GetReportArgs,
    ReportData,
    ReportEntry,
    UpdateReportArgs,
} from './types';

const MAX_PAGES = 100;
const MAX_WIDGETS_PER_PAGE = 100;
const MAX_DATA_CHARS = 1024 * 1024;

function validateData(data: ReportData) {
    const pages = data?.pages;
    if (
        !data ||
        typeof data !== 'object' ||
        !data.settings ||
        !Array.isArray(pages) ||
        !pages.length ||
        pages.length > MAX_PAGES ||
        pages.some(
            (page) =>
                !page || !Array.isArray(page.widgets) || page.widgets.length > MAX_WIDGETS_PER_PAGE,
        )
    ) {
        throw new ServerError('Invalid report', {status: 400});
    }
    if (JSON.stringify(data).length > MAX_DATA_CHARS) {
        throw new ServerError('The report is too large', {status: 413});
    }
}

// The charts a report shows, as storage links (relations, copies of workbooks).
function gatherLinks(data: ReportData) {
    const links: Record<string, string> = {};
    for (const page of data.pages) {
        for (const widget of page.widgets) {
            const chartId = widget.data?.chartId;
            if (chartId && (widget.type === 'chart' || widget.type === 'insight')) {
                links[chartId] = chartId;
            }
        }
    }
    return links;
}

function toReportEntry(entry: Record<string, unknown>): ReportEntry {
    return {
        entryId: entry.entryId as string,
        key: entry.key as string,
        workbookId: (entry.workbookId as string) ?? null,
        revId: entry.revId as string,
        savedId: entry.savedId as string,
        publishedId: (entry.publishedId as string) ?? null,
        createdAt: entry.createdAt as string,
        createdBy: entry.createdBy as string,
        updatedAt: entry.updatedAt as string,
        updatedBy: entry.updatedBy as string,
        data: entry.data as ReportData,
        isFavorite: entry.isFavorite as boolean | undefined,
        permissions: entry.permissions as Record<string, boolean> | undefined,
    };
}

export const reportActions = {
    createReport: createAction<ReportEntry, CreateReportArgs>(
        async (api, args): Promise<ReportEntry> => {
            const typedApi = getTypedApi(api);
            validateData(args.data);

            const created = await typedApi.us._createEntry({
                scope: EntryScope.Report,
                type: '',
                workbookId: args.workbookId,
                name: args.name,
                data: args.data as unknown as Record<string, unknown>,
                meta: {},
                links: gatherLinks(args.data),
                mode: EntryUpdateMode.Publish,
            });

            return toReportEntry(created as unknown as Record<string, unknown>);
        },
    ),

    getReport: createAction<ReportEntry, GetReportArgs>(async (api, args): Promise<ReportEntry> => {
        const typedApi = getTypedApi(api);
        const entry = await typedApi.us._getEntryWithAudit({
            entryId: args.reportId,
            includePermissionsInfo: args.includePermissions,
            includeFavorite: true,
            branch: 'published',
        });

        if (entry.scope !== EntryScope.Report) {
            throw new ServerError('No entry found', {status: 404});
        }

        return toReportEntry(entry as unknown as Record<string, unknown>);
    }),

    updateReport: createAction<ReportEntry, UpdateReportArgs>(
        async (api, args): Promise<ReportEntry> => {
            const typedApi = getTypedApi(api);
            validateData(args.data);

            const current = await typedApi.us._getEntryWithAudit({
                entryId: args.entryId,
                branch: 'published',
            });
            if (current.scope !== EntryScope.Report) {
                throw new ServerError('Entry not found', {status: 404});
            }

            const updated = await typedApi.us._updateEntry({
                entryId: args.entryId,
                mode: EntryUpdateMode.Publish,
                data: args.data as unknown as Record<string, unknown>,
                revId: args.revId,
                links: gatherLinks(args.data),
            });

            return toReportEntry(updated as unknown as Record<string, unknown>);
        },
    ),
};
