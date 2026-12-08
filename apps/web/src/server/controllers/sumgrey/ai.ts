import type {Request, Response} from '@gravity-ui/expresskit';

import type {Attachment, PageContext} from '../../components/sumgrey/ai/agent';
import {runAgent} from '../../components/sumgrey/ai/agent';
import {deleteAiChat, getAiChat, listAiChats, saveAiChat} from '../../components/sumgrey/ai/chats';
import type {AiMessage, AiProvider} from '../../components/sumgrey/ai/providers';
import {DEFAULT_MODELS, complete} from '../../components/sumgrey/ai/providers';
import type {SaveAiSettingsArgs} from '../../components/sumgrey/ai/settings';
import {
    AI_PROVIDERS,
    getAiConfig,
    getAiSettingsView,
    getAiStatus,
    getConfigForTest,
    saveAiSettings,
} from '../../components/sumgrey/ai/settings';
import type {AiEvent} from '../../components/sumgrey/ai/tools';
import {listWorkbooksForChat, saveChartFromChat} from '../../components/sumgrey/ai/tools';
import {
    SumgreyError,
    assertAdmin,
    canEdit,
    getErrorMessage,
    sendError,
} from '../../components/sumgrey/common';

// AI assistant: status for everyone, settings for administrators, and the chat, streamed as
// server-sent events.

const MAX_MESSAGE_CHARS = 8000;
const MAX_ATTACHMENTS = 5;
const ATTACHMENT_KINDS = ['dashboard', 'chart', 'dataset', 'connection', 'report', 'workbook'];
const MAX_HISTORY = 400;
const HEARTBEAT_MS = 15000;
const INSIGHT_TIMEOUT_MS = 90000;
const ENTRY_ID_RE = /^[a-z0-9]{1,40}$/;

const INSIGHT_INSTRUCTIONS = `# Task: an insight for a report
You are writing a short analysis of one chart that will be printed in a report, next to the chart.
- Read the chart with describe_item, then get_dataset and query_data with the same fields and filters, so every figure comes from the data.
- Reply ONLY with the analysis: 3 to 5 short Markdown bullet points (about 90 words in total) with the key figures, the trend and anything notable (peaks, changes, outliers).
- No title, no introduction, no questions, no offers, no links. Do not call show_chart and do not create anything.`;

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

function optionalString(value: unknown, name: string, max = 500) {
    if (value === undefined) {
        return undefined;
    }

    if (value === null || value === '') {
        return null;
    }

    if (typeof value !== 'string' || value.length > max) {
        throw new SumgreyError(400, 'BAD_REQUEST', `Invalid ${name}`);
    }

    return value.trim() || null;
}

function parseSettings(body: Record<string, unknown> = {}): SaveAiSettingsArgs {
    const provider = optionalString(body.provider, 'provider', 20);

    if (provider && !AI_PROVIDERS.includes(provider as AiProvider)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Unknown provider');
    }

    return {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        provider: provider as AiProvider | null | undefined,
        model: optionalString(body.model, 'model', 200),
        baseUrl: optionalString(body.baseUrl, 'base URL', 500),
        // an empty key keeps the stored one; null removes it
        apiKey:
            body.apiKey === null ? null : optionalString(body.apiKey, 'API key', 2000) || undefined,
    };
}

function parsePage(value: unknown): PageContext | undefined {
    if (!value || typeof value !== 'object') {
        return undefined;
    }

    const page = value as Record<string, unknown>;
    const pick = (key: string, max = 300) =>
        typeof page[key] === 'string' ? String(page[key]).slice(0, max) : undefined;

    return {
        path: pick('path'),
        entryId: pick('entryId', 40),
        entryKind: pick('entryKind', 40),
        workbookId: pick('workbookId', 40),
        title: pick('title', 200),
    };
}

// Items the person attached to the message with "+" (or the page they are on).
function parseAttachments(value: unknown): Attachment[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value
        .filter((item) => item && typeof item === 'object')
        .map((item) => item as Record<string, unknown>)
        .filter(
            (item) =>
                typeof item.entryId === 'string' &&
                /^[a-z0-9]{1,40}$/.test(item.entryId) &&
                typeof item.kind === 'string' &&
                ATTACHMENT_KINDS.includes(item.kind),
        )
        .slice(0, MAX_ATTACHMENTS)
        .map((item) => ({
            entryId: item.entryId as string,
            kind: item.kind as string,
            title: typeof item.title === 'string' ? item.title.slice(0, 200) : '',
        }));
}

export const sumgreyAiController = {
    status: handle(async (req, res) => {
        let status = {
            enabled: false,
            provider: null as string | null,
            model: null as string | null,
        };

        try {
            status = await getAiStatus(req, res);
        } catch (error) {
            req.ctx.logError('SUMGREY_AI_STATUS_FAILED', {
                message: getErrorMessage(error),
            });
        }

        return {...status, canEdit: canEdit(req)};
    }),

    getSettings: handle(async (req, res) => {
        assertAdmin(req);

        return {
            ...(await getAiSettingsView(req, res)),
            providers: AI_PROVIDERS,
            defaultModels: DEFAULT_MODELS,
        };
    }),

    saveSettings: handle(async (req, res) => {
        assertAdmin(req);

        return saveAiSettings(req, res, parseSettings(req.body));
    }),

    test: handle(async (req, res) => {
        assertAdmin(req);

        const config = await getConfigForTest(req, res, parseSettings(req.body));
        const started = Date.now();

        try {
            const result = await complete({
                config,
                system: 'You are a connection test. Reply with the single word OK.',
                messages: [{role: 'user', content: 'Test'}],
                tools: [],
            });

            return {
                ok: true,
                provider: config.provider,
                model: config.model,
                reply: result.content.slice(0, 200),
                ms: Date.now() - started,
            };
        } catch (error) {
            return {
                ok: false,
                provider: config.provider,
                model: config.model,
                message: getErrorMessage(error),
            };
        }
    }),

    workbooks: handle(async (req, res) => listWorkbooksForChat(req, res)),

    listChats: handle(async (req, res) => listAiChats(req, res, req.query?.search)),

    getChat: handle(async (req, res) => getAiChat(req, res, req.params?.chatId)),

    saveChat: handle(async (req, res) => saveAiChat(req, res, req.body ?? {})),

    deleteChat: handle(async (req, res) => deleteAiChat(req, res, req.params?.chatId)),

    insight: handle(async (req, res) => {
        const chartId = req.body?.chartId;
        const workbookId = req.body?.workbookId;

        if (typeof chartId !== 'string' || !ENTRY_ID_RE.test(chartId)) {
            throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid chart');
        }
        if (workbookId !== undefined && workbookId !== null) {
            if (typeof workbookId !== 'string' || !ENTRY_ID_RE.test(workbookId)) {
                throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid workbook');
            }
        }

        const config = await getAiConfig(req, res);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), INSIGHT_TIMEOUT_MS);
        const abort = () => controller.abort();
        req.on('close', abort);
        let error: string | null = null;

        try {
            const messages = await runAgent({
                req,
                res,
                config,
                history: [{role: 'user', content: `Write the insight for the chart ${chartId}.`}],
                page: workbookId ? {workbookId} : undefined,
                attachments: [{entryId: chartId, kind: 'chart', title: ''}],
                emit: (event) => {
                    if (event.type === 'error') {
                        error = event.message;
                    }
                },
                signal: controller.signal,
                readOnly: true,
                instructions: INSIGHT_INSTRUCTIONS,
            });
            const answer = [...messages]
                .reverse()
                .find((message) => message.role === 'assistant' && !message.toolCalls?.length);
            const text = typeof answer?.content === 'string' ? answer.content.trim() : '';

            if (!text) {
                if (controller.signal.aborted) {
                    throw new SumgreyError(504, 'AI_TIMEOUT', 'The assistant took too long');
                }
                throw new SumgreyError(502, 'AI_FAILED', error || 'The assistant gave no answer');
            }

            return {text};
        } finally {
            clearTimeout(timer);
            req.off('close', abort);
        }
    }),

    saveChart: handle(async (req, res) => {
        const workbookId = req.body?.workbookId;
        const config = req.body?.config;

        if (
            typeof workbookId !== 'string' ||
            !workbookId ||
            !config ||
            typeof config !== 'object'
        ) {
            throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid chart');
        }

        const name = typeof req.body?.name === 'string' ? req.body.name.slice(0, 200) : '';

        return saveChartFromChat(req, res, {workbookId, name, config});
    }),

    chat: async (req: Request, res: Response) => {
        const message = req.body?.message;
        const history = req.body?.messages ?? [];

        if (typeof message !== 'string' || !message.trim() || message.length > MAX_MESSAGE_CHARS) {
            sendError(req, res, new SumgreyError(400, 'BAD_REQUEST', 'Invalid message'));
            return;
        }

        if (!Array.isArray(history) || history.length > MAX_HISTORY) {
            sendError(req, res, new SumgreyError(400, 'BAD_REQUEST', 'Invalid history'));
            return;
        }

        let config;
        try {
            config = await getAiConfig(req, res);
        } catch (error) {
            sendError(req, res, error);
            return;
        }

        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();

        const controller = new AbortController();
        let closed = false;

        res.on('close', () => {
            closed = true;
            controller.abort();
        });

        const write = (chunk: string) => {
            if (!closed) {
                res.write(chunk);
            }
        };
        const emit = (event: AiEvent) => write(`data: ${JSON.stringify(event)}\n\n`);
        const heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS);

        try {
            const messages = await runAgent({
                req,
                res,
                config,
                history: [...(history as AiMessage[]), {role: 'user', content: message.trim()}],
                page: parsePage(req.body?.page),
                attachments: parseAttachments(req.body?.attachments),
                emit,
                signal: controller.signal,
            });

            emit({type: 'messages', messages});
        } catch (error) {
            emit({type: 'error', message: getErrorMessage(error)});
        } finally {
            clearInterval(heartbeat);
            emit({type: 'done'});
            if (!closed) {
                res.end();
            }
        }
    },
};
