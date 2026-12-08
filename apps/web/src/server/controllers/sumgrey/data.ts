import type {Request, Response} from '@gravity-ui/expresskit';

import {SumgreyError, assertCanEdit, sendError} from '../../components/sumgrey/common';
import type {UploadColumn} from '../../components/sumgrey/datasets';
import {
    appendUploadRows,
    createDatasetForTable,
    createUploadTable,
    deleteUploadTable,
    getLang,
    importTableAsDataset,
} from '../../components/sumgrey/datasets';
import type {OpenDataRequest} from '../../components/sumgrey/open-data';
import {fetchOpenData, getOpenDataCatalog} from '../../components/sumgrey/open-data';

// File uploads (the browser parses the file and sends the rows in batches) and open data imports.

const COLUMN_TYPES = ['string', 'integer', 'float', 'date', 'datetime', 'boolean'];
const TABLE_RE = /^u_[a-z0-9_]{1,60}$/;

function getTable(req: Request) {
    const table = String(req.params.table || '');

    if (!TABLE_RE.test(table)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid table');
    }

    return table;
}

function getString(value: unknown, name: string, max = 200) {
    if (typeof value !== 'string' || !value.trim() || value.length > max) {
        throw new SumgreyError(400, 'BAD_REQUEST', `Invalid ${name}`);
    }

    return value.trim();
}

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

export const sumgreyDataController = {
    createTable: handle(async (req, res) => {
        assertCanEdit(req);

        const title = getString(req.body?.title, 'title');
        const columns = req.body?.columns as UploadColumn[];

        if (
            !Array.isArray(columns) ||
            !columns.length ||
            columns.some(
                (column) =>
                    typeof column?.name !== 'string' || !COLUMN_TYPES.includes(column?.type),
            )
        ) {
            throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid columns');
        }

        return createUploadTable(req, res, {title, columns});
    }),

    appendRows: handle(async (req, res) => {
        assertCanEdit(req);

        const rows = req.body?.rows;
        if (!Array.isArray(rows) || rows.some((row) => !Array.isArray(row))) {
            throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid rows');
        }

        return appendUploadRows(req, res, {table: getTable(req), rows});
    }),

    deleteTable: handle(async (req, res) => {
        assertCanEdit(req);
        await deleteUploadTable(req, res, getTable(req));
        return {};
    }),

    createDataset: handle(async (req, res) => {
        assertCanEdit(req);

        const workbookId = getString(req.body?.workbookId, 'workbookId', 64);
        const table = String(req.body?.table || '');
        const title = getString(req.body?.title, 'title');

        if (!TABLE_RE.test(table)) {
            throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid table');
        }

        return createDatasetForTable(req, res, {workbookId, table, title});
    }),

    openDataCatalog: handle(async (_req, res) => {
        return {items: getOpenDataCatalog(getLang(res))};
    }),

    openDataPreview: handle(async (req, res) => {
        const data = await fetchOpenData(req.body?.request as OpenDataRequest, getLang(res));

        return {
            title: data.title,
            columns: data.columns,
            rows: data.rows.slice(0, 50),
            totalRows: data.rows.length,
            source: data.source,
        };
    }),

    openDataImport: handle(async (req, res) => {
        assertCanEdit(req);

        const workbookId = getString(req.body?.workbookId, 'workbookId', 64);
        const request = req.body?.request as OpenDataRequest;

        if (!request || typeof request !== 'object') {
            throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid request');
        }

        const data = await fetchOpenData(request, getLang(res));
        const title =
            typeof req.body?.title === 'string' && req.body.title.trim()
                ? req.body.title.trim().slice(0, 200)
                : data.title;

        const result = await importTableAsDataset(req, res, {
            workbookId,
            title,
            columns: data.columns,
            rows: data.rows,
            fields: data.fields,
        });

        return {...result, source: data.source};
    }),
};
