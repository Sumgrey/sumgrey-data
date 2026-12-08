import type {Request, Response} from '@gravity-ui/expresskit';

import {SumgreyError, callMetaPrivate} from '../common';

// Grey's chat history, stored by the meta service. Only the signed-in person's chats are ever
// listed, read, saved or deleted: the user id comes from the session, never from the browser.

const MAX_DATA_CHARS = 2 * 1024 * 1024;
const MAX_TITLE_CHARS = 120;
const MAX_SEARCH_CHARS = 50000;
const CHAT_ID_RE = /^[a-zA-Z0-9-]{1,64}$/;

export type AiChatSummary = {chatId: string; title: string; createdAt: string; updatedAt: string};
export type AiChat = AiChatSummary & {data: Record<string, unknown>};

type StoredTurn =
    | {role: 'user'; text?: string}
    | {role: 'assistant'; blocks?: {type: string; text?: string}[]};

function getUserId(req: Request) {
    const user = req.ctx.get('user') as {userId?: string} | undefined;
    return user?.userId || 'anonymous';
}

function checkChatId(chatId: unknown) {
    if (typeof chatId !== 'string' || !CHAT_ID_RE.test(chatId)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid chat id');
    }
    return chatId;
}

// The words the history search looks into: what the person asked and what Grey answered.
function getSearchText(turns: StoredTurn[]) {
    const parts: string[] = [];
    for (const turn of turns) {
        if (turn.role === 'user' && typeof turn.text === 'string') {
            parts.push(turn.text);
        } else if (turn.role === 'assistant' && Array.isArray(turn.blocks)) {
            for (const block of turn.blocks) {
                if (block?.type === 'text' && typeof block.text === 'string') {
                    parts.push(block.text);
                }
            }
        }
    }
    return parts.join('\n').slice(0, MAX_SEARCH_CHARS);
}

function getTitle(title: unknown, turns: StoredTurn[]) {
    const firstQuestion = turns.find((turn) => turn.role === 'user') as {text?: string} | undefined;
    const text = (typeof title === 'string' && title.trim()) || firstQuestion?.text || '';
    const clean = text.replace(/\s+/g, ' ').trim();
    return clean.length > MAX_TITLE_CHARS ? `${clean.slice(0, MAX_TITLE_CHARS - 1)}…` : clean;
}

export async function listAiChats(req: Request, res: Response, search: unknown) {
    const params = new URLSearchParams({userId: getUserId(req)});
    if (typeof search === 'string' && search.trim()) {
        params.set('search', search.trim().slice(0, 200));
    }
    return callMetaPrivate<{chats: AiChatSummary[]}>(req, res, {
        path: `/private/sumgrey/ai-chats?${params}`,
    });
}

export async function getAiChat(req: Request, res: Response, chatId: unknown) {
    const params = new URLSearchParams({userId: getUserId(req)});
    return callMetaPrivate<AiChat>(req, res, {
        path: `/private/sumgrey/ai-chats/${checkChatId(chatId)}?${params}`,
    });
}

export async function saveAiChat(req: Request, res: Response, body: Record<string, unknown>) {
    const data = body?.data as {turns?: unknown; history?: unknown} | undefined;

    if (!data || !Array.isArray(data.turns) || !Array.isArray(data.history)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid chat');
    }
    if (JSON.stringify(data).length > MAX_DATA_CHARS) {
        throw new SumgreyError(413, 'TOO_LARGE', 'The conversation is too long to be saved');
    }

    const turns = data.turns as StoredTurn[];

    return callMetaPrivate<AiChatSummary>(req, res, {
        method: 'POST',
        path: '/private/sumgrey/ai-chats',
        body: {
            userId: getUserId(req),
            chatId: body.chatId ? checkChatId(body.chatId) : null,
            title: getTitle(body.title, turns),
            searchText: getSearchText(turns),
            data: {turns: data.turns, history: data.history},
        },
    });
}

export async function deleteAiChat(req: Request, res: Response, chatId: unknown) {
    const params = new URLSearchParams({userId: getUserId(req)});
    return callMetaPrivate<{chatId: string}>(req, res, {
        method: 'DELETE',
        path: `/private/sumgrey/ai-chats/${checkChatId(chatId)}?${params}`,
    });
}
