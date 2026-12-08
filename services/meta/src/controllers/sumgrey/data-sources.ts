import {AppRouteHandler} from '@gravity-ui/expresskit';

import {makeReqParser, z} from '../../components/zod';
import {
    SOURCE_KINDS,
    SOURCE_SCHEDULES,
    SOURCE_STATUSES,
    claimDueDataSources,
    createDataSource,
    findLiveConnections,
    getDataSource,
    markDataSourceDeleted,
    purgeDeletedDataSources,
    tagConnection,
    updateDataSource,
} from '../../services/sumgrey/data-sources';
import type {DataSourceSheet} from '../../services/sumgrey/data-sources';

// Private routes (master token only), called by the web server after it has checked the user,
// or by its background refresh.

const sheetSchema = z.object({
    key: z.string().max(300),
    name: z.string().max(300),
    table: z.string().regex(/^u_[a-z0-9_]{1,60}$/),
    columns: z
        .array(
            z.object({
                name: z.string().max(200),
                type: z.string().max(20),
                decimalComma: z.boolean().optional(),
            }),
        )
        .max(200),
    rows: z.number().int().min(0),
    updatedAt: z.string().max(40),
    warning: z.string().max(1000).nullable().optional(),
    datasetId: z.string().max(100).nullable().optional(),
});

const locationSchema = z.record(z.string(), z.unknown());

const createSchema = {
    body: z.object({
        workbookId: z.string().min(1).max(100),
        connectionId: z.string().max(100).nullable(),
        kind: z.enum(SOURCE_KINDS),
        title: z.string().max(300),
        location: locationSchema,
        sheets: z.array(sheetSchema).max(50),
        schedule: z.enum(SOURCE_SCHEDULES),
        nextSyncAt: z.string().max(40).nullable(),
        userId: z.string().max(200),
    }),
};

const parseCreateReq = makeReqParser(createSchema);

export const privateCreateDataSourceController: AppRouteHandler = async (req, res) => {
    const {body} = await parseCreateReq(req);
    const result = await createDataSource(
        {ctx: req.ctx},
        {...body, sheets: body.sheets as DataSourceSheet[]},
    );

    res.status(200).send(result);
};

const sourceParams = z.object({sourceId: z.string().uuid()});

const parseGetReq = makeReqParser({params: sourceParams});

export const privateGetDataSourceController: AppRouteHandler = async (req, res) => {
    const {params} = await parseGetReq(req);
    const result = await getDataSource({ctx: req.ctx}, params);

    if (!result) {
        res.status(404).send({message: 'Source not found'});
        return;
    }

    res.status(200).send(result);
};

const updateSchema = {
    params: sourceParams,
    body: z.object({
        connectionId: z.string().max(100).nullable().optional(),
        title: z.string().max(300).optional(),
        location: locationSchema.optional(),
        sheets: z.array(sheetSchema).max(50).optional(),
        schedule: z.enum(SOURCE_SCHEDULES).optional(),
        status: z.enum(SOURCE_STATUSES).optional(),
        lastError: z.string().max(2000).nullable().optional(),
        lastSyncAt: z.string().max(40).nullable().optional(),
        nextSyncAt: z.string().max(40).nullable().optional(),
        updatedBy: z.string().max(200).optional(),
        unlock: z.boolean().optional(),
    }),
};

const parseUpdateReq = makeReqParser(updateSchema);

export const privateUpdateDataSourceController: AppRouteHandler = async (req, res) => {
    const {params, body} = await parseUpdateReq(req);
    const result = await updateDataSource(
        {ctx: req.ctx},
        {
            sourceId: params.sourceId,
            patch: {...body, sheets: body.sheets as DataSourceSheet[] | undefined},
        },
    );

    if (!result) {
        res.status(404).send({message: 'Source not found'});
        return;
    }

    res.status(200).send(result);
};

const tagSchema = {
    params: sourceParams,
    body: z.object({connectionId: z.string().min(1).max(100), kind: z.enum(SOURCE_KINDS)}),
};

const parseTagReq = makeReqParser(tagSchema);

export const privateTagDataSourceConnectionController: AppRouteHandler = async (req, res) => {
    const {params, body} = await parseTagReq(req);
    await tagConnection({ctx: req.ctx}, {...body, sourceId: params.sourceId});

    res.status(200).send({});
};

export const privateGetDataSourceConnectionsController: AppRouteHandler = async (req, res) => {
    const {params} = await parseGetReq(req);
    const connections = await findLiveConnections({ctx: req.ctx}, params);

    res.status(200).send({connections});
};

export const privateDeleteDataSourceController: AppRouteHandler = async (req, res) => {
    const {params} = await parseGetReq(req);
    await markDataSourceDeleted({ctx: req.ctx}, params);

    res.status(200).send({});
};

const parseClaimReq = makeReqParser({body: z.object({limit: z.number().int().min(1).max(10)})});

export const privateClaimDataSourcesController: AppRouteHandler = async (req, res) => {
    const {body} = await parseClaimReq(req);
    const sources = await claimDueDataSources({ctx: req.ctx}, body);

    res.status(200).send({sources});
};

export const privatePurgeDataSourcesController: AppRouteHandler = async (req, res) => {
    const result = await purgeDeletedDataSources({ctx: req.ctx});

    res.status(200).send(result);
};
