import {AppRouteHandler} from '@gravity-ui/expresskit';

import {makeReqParser, z} from '../../components/zod';
import {getIntegrations, updateIntegrations} from '../../services/sumgrey/integrations';

// Private routes (master token only): the web server checks the role and is the only caller that
// gets the decrypted key.

const parseGetReq = makeReqParser({
    query: z.object({
        withSecret: z
            .enum(['true', 'false'])
            .optional()
            .transform((value) => value === 'true'),
    }),
});

export const privateGetIntegrationsController: AppRouteHandler = async (req, res) => {
    const {query} = await parseGetReq(req);
    const result = await getIntegrations({ctx: req.ctx}, {withSecret: query.withSecret});

    res.status(200).send(result);
};

const parseUpdateReq = makeReqParser({
    body: z.object({
        googleServiceAccount: z.string().max(20000).nullable().optional(),
        googleClientEmail: z.string().max(300).nullable().optional(),
        updatedBy: z.string().max(200).nullable().optional(),
    }),
});

export const privateUpdateIntegrationsController: AppRouteHandler = async (req, res) => {
    const {body} = await parseUpdateReq(req);
    const result = await updateIntegrations({ctx: req.ctx}, body);

    res.status(200).send(result);
};
