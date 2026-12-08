import {AppRouteHandler} from '@gravity-ui/expresskit';

import {makeReqParser, z} from '../../components/zod';
import {AI_PROVIDERS, getAiSettings, updateAiSettings} from '../../services/sumgrey/ai-settings';

// Private routes (master token only): the web server checks that the user is an admin before
// calling them, and is the only caller that gets the decrypted API key.

const getRequestSchema = {
    query: z.object({
        withSecret: z
            .enum(['true', 'false'])
            .optional()
            .transform((value) => value === 'true'),
    }),
};

const parseGetReq = makeReqParser(getRequestSchema);

export const privateGetAiSettingsController: AppRouteHandler = async (req, res) => {
    const {query} = await parseGetReq(req);
    const result = await getAiSettings({ctx: req.ctx}, {withSecret: query.withSecret});

    res.status(200).send(result);
};

const updateRequestSchema = {
    body: z.object({
        enabled: z.boolean().optional(),
        provider: z.enum(AI_PROVIDERS).nullable().optional(),
        model: z.string().max(200).nullable().optional(),
        baseUrl: z.string().max(500).nullable().optional(),
        apiKey: z.string().max(1000).nullable().optional(),
        updatedBy: z.string().max(200).nullable().optional(),
    }),
};

const parseUpdateReq = makeReqParser(updateRequestSchema);

export const privateUpdateAiSettingsController: AppRouteHandler = async (req, res) => {
    const {body} = await parseUpdateReq(req);
    const result = await updateAiSettings({ctx: req.ctx}, body);

    res.status(200).send(result);
};
