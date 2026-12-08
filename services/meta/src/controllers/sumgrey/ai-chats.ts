import {AppRouteHandler} from '@gravity-ui/expresskit';

import {makeReqParser, z} from '../../components/zod';
import {deleteAiChat, getAiChat, listAiChats, saveAiChat} from '../../services/sumgrey/ai-chats';

// Private routes (master token only) for Grey's chat history. The web server passes the id of
// the signed-in person; every query is limited to that person's chats.

const MAX_DATA_CHARS = 2 * 1024 * 1024;

const userId = z.string().min(1).max(200);
const chatId = z.string().min(1).max(64);

const parseListReq = makeReqParser({
    query: z.object({
        userId,
        search: z.string().max(200).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
    }),
});

export const privateListAiChatsController: AppRouteHandler = async (req, res) => {
    const {query} = await parseListReq(req);
    const chats = await listAiChats({ctx: req.ctx}, query);

    res.status(200).send({chats});
};

const parseGetReq = makeReqParser({
    params: z.object({chatId}),
    query: z.object({userId}),
});

export const privateGetAiChatController: AppRouteHandler = async (req, res) => {
    const {params, query} = await parseGetReq(req);
    const chat = await getAiChat({ctx: req.ctx}, {userId: query.userId, chatId: params.chatId});

    if (!chat) {
        res.status(404).send({code: 'NOT_FOUND', message: 'Chat not found'});
        return;
    }

    res.status(200).send(chat);
};

const parseSaveReq = makeReqParser({
    body: z.object({
        userId,
        chatId: chatId.nullable().optional(),
        title: z.string().max(300),
        searchText: z.string().max(100000),
        data: z.record(z.string(), z.unknown()),
    }),
});

export const privateSaveAiChatController: AppRouteHandler = async (req, res) => {
    const {body} = await parseSaveReq(req);

    if (JSON.stringify(body.data).length > MAX_DATA_CHARS) {
        res.status(413).send({code: 'TOO_LARGE', message: 'Chat is too large'});
        return;
    }

    const chat = await saveAiChat({ctx: req.ctx}, body);

    if (!chat) {
        res.status(404).send({code: 'NOT_FOUND', message: 'Chat not found'});
        return;
    }

    res.status(200).send(chat);
};

const parseDeleteReq = makeReqParser({
    params: z.object({chatId}),
    query: z.object({userId}),
});

export const privateDeleteAiChatController: AppRouteHandler = async (req, res) => {
    const {params, query} = await parseDeleteReq(req);
    const deleted = await deleteAiChat({ctx: req.ctx}, {userId: query.userId, chatId: params.chatId});

    if (!deleted) {
        res.status(404).send({code: 'NOT_FOUND', message: 'Chat not found'});
        return;
    }

    res.status(200).send({chatId: params.chatId});
};
