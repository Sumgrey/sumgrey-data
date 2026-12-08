import {AppRouteHandler} from '@gravity-ui/expresskit';

import {makeReqParser, z} from '../../components/zod';
import {
    COLUMN_TYPES,
    MAX_COLUMNS,
    appendUploadRows,
    createUploadTable,
    deleteUploadTable,
    getUploadsConnection,
    replaceUploadTable,
} from '../../services/sumgrey/uploads';
import {isTableOfDataSource} from '../../services/sumgrey/data-sources';

// Private routes (master token only), called by the web server after it has checked the user.

const createTableSchema = {
    body: z.object({
        title: z.string().min(1).max(200),
        columns: z
            .array(z.object({name: z.string().max(200), type: z.enum(COLUMN_TYPES)}))
            .min(1)
            .max(MAX_COLUMNS),
    }),
};

const parseCreateTableReq = makeReqParser(createTableSchema);

export const privateCreateUploadTableController: AppRouteHandler = async (req, res) => {
    const {body} = await parseCreateTableReq(req);
    const result = await createUploadTable(req.ctx, body);

    res.status(200).send(result);
};

const appendRowsSchema = {
    params: z.object({table: z.string().max(100)}),
    body: z.object({
        rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))).max(20000),
    }),
};

const parseAppendRowsReq = makeReqParser(appendRowsSchema);

export const privateAppendUploadRowsController: AppRouteHandler = async (req, res) => {
    const {params, body} = await parseAppendRowsReq(req);
    const result = await appendUploadRows(req.ctx, {table: params.table, rows: body.rows});

    res.status(200).send(result);
};

const deleteTableSchema = {
    params: z.object({table: z.string().max(100)}),
};

const parseDeleteTableReq = makeReqParser(deleteTableSchema);

export const privateDeleteUploadTableController: AppRouteHandler = async (req, res) => {
    const {params} = await parseDeleteTableReq(req);

    // the tables of a connection to a file or a spreadsheet go away with their connection
    if (await isTableOfDataSource(params.table)) {
        res.status(409).send({message: 'The table belongs to a connection'});
        return;
    }

    await deleteUploadTable(req.ctx, {table: params.table});

    res.status(200).send({});
};

export const privateGetUploadsConnectionController: AppRouteHandler = async (req, res) => {
    const result = await getUploadsConnection(req.ctx);

    res.status(200).send(result);
};

const replaceTableSchema = {
    params: z.object({table: z.string().max(100)}),
    body: z.object({staging: z.string().max(100)}),
};

const parseReplaceTableReq = makeReqParser(replaceTableSchema);

export const privateReplaceUploadTableController: AppRouteHandler = async (req, res) => {
    const {params, body} = await parseReplaceTableReq(req);
    await replaceUploadTable(req.ctx, {target: params.table, staging: body.staging});

    res.status(200).send({});
};
