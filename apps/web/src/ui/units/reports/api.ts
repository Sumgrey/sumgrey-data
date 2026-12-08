import type {ReportEntry} from 'shared/schema/mix/actions/report/types';
import axios from 'ui/libs/axios/axios';
import {getSdk} from 'ui/libs/schematic-sdk';

import type {ReportData} from './model';

type MixReportApi = {
    createReport: (args: {
        workbookId: string;
        name: string;
        data: ReportData;
    }) => Promise<ReportEntry>;
    getReport: (args: {reportId: string; includePermissions?: boolean}) => Promise<ReportEntry>;
    updateReport: (args: {
        entryId: string;
        data: ReportData;
        revId?: string;
    }) => Promise<ReportEntry>;
};

function mix() {
    return getSdk().sdk.mix as unknown as MixReportApi;
}

export function getReport(reportId: string) {
    return mix().getReport({reportId, includePermissions: true});
}

export function createReport(workbookId: string, name: string, data: ReportData) {
    return mix().createReport({workbookId, name, data});
}

export function updateReport(entryId: string, data: ReportData) {
    return mix().updateReport({entryId, data});
}

export type WorkbookChart = {entryId: string; name: string; type: string};

export async function listWorkbookCharts(workbookId: string): Promise<WorkbookChart[]> {
    const charts: WorkbookChart[] = [];
    let page = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
        const response = await getSdk().sdk.us.getWorkbookEntries({
            workbookId,
            scope: 'widget',
            page,
            pageSize: 200,
            orderBy: {field: 'name', direction: 'asc'},
        });
        for (const entry of response.entries) {
            charts.push({
                entryId: entry.entryId,
                name: entry.key?.split('/').pop() || entry.entryId,
                type: entry.type,
            });
        }
        if (!response.nextPageToken || page > 10) {
            break;
        }
        page += 1;
    }
    return charts;
}

export async function getWorkbookTitle(workbookId: string) {
    const workbook = await getSdk().sdk.us.getWorkbook({workbookId});
    return workbook.title;
}

// Grey writes a short analysis of a chart for the "insight" widget.
export async function generateInsight(chartId: string, workbookId: string | null) {
    const {data} = await axios.post<{text: string}>('/api/sumgrey/ai/insight', {
        chartId,
        workbookId,
    });
    return data.text;
}
