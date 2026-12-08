import {DL} from 'ui/constants/common';
import axios from 'ui/libs/axios/axios';

import {refreshAuthToken} from '../../libs/auth/refreshToken';

export type AiProvider = 'openai' | 'anthropic' | 'gemini';

export type AiStatus = {
    enabled: boolean;
    provider: AiProvider | null;
    model: string | null;
    canEdit: boolean;
};

export type AiSettings = {
    enabled: boolean;
    provider: AiProvider | null;
    model: string | null;
    baseUrl: string | null;
    hasApiKey: boolean;
    locked: boolean;
    updatedAt: string | null;
    providers: AiProvider[];
    defaultModels: Record<AiProvider, string>;
};

export type AiSettingsDraft = {
    enabled?: boolean;
    provider?: AiProvider | null;
    model?: string | null;
    baseUrl?: string | null;
    // empty: keep the saved key; null: remove it
    apiKey?: string | null;
};

export type AiTestResult =
    | {ok: true; provider: AiProvider; model: string; reply: string; ms: number}
    | {ok: false; provider: AiProvider; model: string; message: string};

export type ChatChart = {
    id: string;
    title: string;
    datasetId: string;
    workbookId: string | null;
    wizardType: string;
    config: Record<string, unknown>;
    // set in the browser once the person saves it
    saved?: {url: string; name: string};
};

export type ChatEntry = {kind: string; id: string; title: string; url: string};

export type ChatEvent =
    | {type: 'status'; text: string}
    | {type: 'tool_start'; id: string; name: string; args: Record<string, unknown>}
    | {type: 'tool_end'; id: string; name: string; ok: boolean; summary: string}
    | {type: 'chart'; chart: ChatChart}
    | {type: 'entry'; entry: ChatEntry}
    | {type: 'text'; text: string}
    | {type: 'messages'; messages: unknown[]}
    | {type: 'error'; message: string; code?: string}
    | {type: 'done'};

export type PageContext = {
    path?: string;
    entryId?: string;
    entryKind?: string;
    workbookId?: string;
    title?: string;
};

// An item attached to a message ("+" in the chat, or the page the person is on).
export type ChatAttachment = {
    entryId: string;
    kind: 'dashboard' | 'chart' | 'dataset' | 'connection' | 'report' | 'workbook';
    title: string;
    scope?: string;
    type?: string;
    // added because it is the page the person is on
    auto?: boolean;
};

export type ChatSummary = {chatId: string; title: string; createdAt: string; updatedAt: string};
export type StoredChat = ChatSummary & {data: {turns: unknown[]; history: unknown[]}};

export function getApiErrorMessage(error: unknown) {
    const response = (error as {response?: {data?: {message?: string}}})?.response;

    return response?.data?.message || (error as Error)?.message || String(error);
}

export async function getAiStatus() {
    const {data} = await axios.get<AiStatus>('/api/sumgrey/ai/status');
    return data;
}

export async function getAiSettings() {
    const {data} = await axios.get<AiSettings>('/api/sumgrey/ai/settings');
    return data;
}

export async function saveAiSettings(draft: AiSettingsDraft) {
    const {data} = await axios.post<AiSettings>('/api/sumgrey/ai/settings', draft);
    return data;
}

export async function testAiSettings(draft: AiSettingsDraft) {
    const {data} = await axios.post<AiTestResult>('/api/sumgrey/ai/test', draft);
    return data;
}

export async function listWorkbooks() {
    const {data} = await axios.get<{workbooks: {workbookId: string; title: string}[]}>(
        '/api/sumgrey/ai/workbooks',
    );
    return data.workbooks;
}

export async function saveChatChart(args: {
    workbookId: string;
    name: string;
    config: Record<string, unknown>;
}) {
    const {data} = await axios.post<{chartId: string; name: string; url: string}>(
        '/api/sumgrey/ai/charts',
        args,
    );
    return data;
}

export async function listChats(search = '') {
    const {data} = await axios.get<{chats: ChatSummary[]}>('/api/sumgrey/ai/chats', {
        params: search ? {search} : undefined,
    });
    return data.chats;
}

export async function getChat(chatId: string) {
    const {data} = await axios.get<StoredChat>(
        `/api/sumgrey/ai/chats/${encodeURIComponent(chatId)}`,
    );
    return data;
}

export async function saveChat(args: {
    chatId: string | null;
    title?: string;
    data: {turns: unknown[]; history: unknown[]};
}) {
    const {data} = await axios.post<ChatSummary>('/api/sumgrey/ai/chats', args);
    return data;
}

export async function deleteChat(chatId: string) {
    await axios.delete(`/api/sumgrey/ai/chats/${encodeURIComponent(chatId)}`);
}

// The chat answer arrives as server-sent events over a POST request.
export async function streamChat({
    message,
    messages,
    page,
    attachments,
    signal,
    onEvent,
}: {
    message: string;
    messages: unknown[];
    page?: PageContext;
    attachments?: ChatAttachment[];
    signal: AbortSignal;
    onEvent: (event: ChatEvent) => void;
}) {
    if (DL.AUTH_ENABLED) {
        await refreshAuthToken();
    }

    const csrfToken = document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')?.content;
    const response = await fetch('/api/sumgrey/ai/chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            ...(csrfToken ? {'x-csrf-token': csrfToken} : {}),
        },
        body: JSON.stringify({
            message,
            messages,
            page,
            attachments: attachments?.map(({entryId, kind, title}) => ({entryId, kind, title})),
        }),
        signal,
    });

    if (!response.ok || !response.body) {
        let text = response.statusText;
        try {
            const data = await response.json();
            text = data?.message || text;
        } catch {
            // keep the status text
        }
        throw new Error(text);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // eslint-disable-next-line no-constant-condition
    while (true) {
        const {value, done} = await reader.read();

        if (done) {
            break;
        }

        buffer += decoder.decode(value, {stream: true});
        let index = buffer.indexOf('\n\n');

        while (index >= 0) {
            const chunk = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            index = buffer.indexOf('\n\n');

            const data = chunk
                .split('\n')
                .filter((line) => line.startsWith('data: '))
                .map((line) => line.slice(6))
                .join('\n');

            if (data) {
                onEvent(JSON.parse(data) as ChatEvent);
            }
        }
    }
}
