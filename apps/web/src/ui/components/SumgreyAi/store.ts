import React from 'react';

import {DL} from 'ui/constants/common';

import type {ChatAttachment, ChatChart, ChatEntry, ChatEvent, PageContext} from './api';
import {deleteChat, getChat, saveChat, streamChat} from './api';

// The open conversation: what is shown (turns) and what the model needs to go on (history, in
// the provider-neutral format of the server). The open chat is kept per user in localStorage, so
// it survives page changes and reloads; every finished answer is also saved on the server, where
// the chat history lives.

export type ChatStep = {
    id: string;
    name: string;
    status: 'running' | 'ok' | 'error';
    summary?: string;
};

export type ChatBlock =
    | {type: 'text'; text: string}
    | {type: 'steps'; steps: ChatStep[]}
    | {type: 'chart'; chart: ChatChart}
    | {type: 'entry'; entry: ChatEntry}
    | {type: 'error'; message: string; code?: string};

export type ChatTurn =
    | {id: string; role: 'user'; text: string; attachments?: ChatAttachment[]}
    | {id: string; role: 'assistant'; blocks: ChatBlock[]; pending: boolean};

type ChatState = {
    open: boolean;
    busy: boolean;
    chatId: string | null;
    title: string;
    turns: ChatTurn[];
    history: unknown[];
    // items attached with "+", sent with the next message
    attachments: ChatAttachment[];
    // the page item the person took out of the next message
    dismissedPageId: string | null;
    // docked beside the page (pinned) or floating over it, and its width
    pinned: boolean;
    width: number;
    // grows each time the saved chats change, so open lists reload
    historyVersion: number;
    // the history list should open (from the home page)
    historyRequested: boolean;
};

const MAX_STORED_TURNS = 40;
const MAX_SAVED_TURNS = 120;
export const MAX_ATTACHMENTS = 5;
export const PANEL_MIN_WIDTH = 320;
export const PANEL_MAX_WIDTH = 720;
const PANEL_DEFAULT_WIDTH = 400;
const ENTRY_ID_RE = /^([a-z0-9]{13})(?:-|$)/;

const OPEN_KEY = 'sumgrey-ai-open';
const PANEL_KEY = 'sg-ai-panel';

let state: ChatState = {
    open: false,
    busy: false,
    chatId: null,
    title: '',
    turns: [],
    history: [],
    attachments: [],
    dismissedPageId: null,
    pinned: true,
    width: PANEL_DEFAULT_WIDTH,
    historyVersion: 0,
    historyRequested: false,
};
let loaded = false;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();

function storageKey() {
    return `sumgrey-ai-chat:${DL.USER_ID || 'anonymous'}`;
}

function load() {
    if (loaded) {
        return;
    }
    loaded = true;

    try {
        state = {...state, open: window.sessionStorage.getItem(OPEN_KEY) === '1'};
    } catch {
        // no session storage: the panel starts closed
    }

    try {
        const panel = JSON.parse(window.localStorage.getItem(PANEL_KEY) || 'null');
        if (panel) {
            state = {
                ...state,
                pinned: panel.pinned !== false,
                width: clampWidth(Number(panel.width) || PANEL_DEFAULT_WIDTH),
            };
        }
    } catch {
        // default size
    }

    try {
        const saved = JSON.parse(window.localStorage.getItem(storageKey()) || 'null');
        if (saved && Array.isArray(saved.turns) && Array.isArray(saved.history)) {
            state = {
                ...state,
                chatId: typeof saved.chatId === 'string' ? saved.chatId : null,
                title: typeof saved.title === 'string' ? saved.title : '',
                turns: saved.turns.map((turn: ChatTurn) =>
                    turn.role === 'assistant' ? {...turn, pending: false} : turn,
                ),
                history: saved.history,
            };
        }
    } catch {
        // a broken copy starts a new conversation
    }
}

function clampWidth(width: number) {
    return Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, width)));
}

function persist() {
    try {
        window.localStorage.setItem(
            storageKey(),
            JSON.stringify({
                chatId: state.chatId,
                title: state.title,
                turns: state.turns.slice(-MAX_STORED_TURNS),
                history: state.history,
            }),
        );
    } catch {
        // storage full or blocked: the conversation still works for this page
    }
}

function persistPanel() {
    try {
        window.localStorage.setItem(
            PANEL_KEY,
            JSON.stringify({pinned: state.pinned, width: state.width}),
        );
    } catch {
        // the panel keeps its size for this page only
    }
}

function setState(next: Partial<ChatState>) {
    state = {...state, ...next};
    listeners.forEach((listener) => listener());
}

export function useChatState() {
    load();
    const [, force] = React.useReducer((value: number) => value + 1, 0);

    React.useEffect(() => {
        listeners.add(force);
        return () => {
            listeners.delete(force);
        };
    }, []);

    return state;
}

export function setChatOpen(open: boolean) {
    setState({open});
    try {
        window.sessionStorage.setItem(OPEN_KEY, open ? '1' : '0');
    } catch {
        // the panel just does not stay open across reloads
    }
}

export function toggleChat() {
    setChatOpen(!state.open);
}

export function setPanelPinned(pinned: boolean) {
    setState({pinned});
    persistPanel();
}

export function setPanelWidth(width: number, save = true) {
    setState({width: clampWidth(width)});
    if (save) {
        persistPanel();
    }
}

export function addAttachment(item: ChatAttachment) {
    if (
        state.attachments.length >= MAX_ATTACHMENTS ||
        state.attachments.some((current) => current.entryId === item.entryId)
    ) {
        return;
    }
    setState({attachments: [...state.attachments, {...item, auto: false}]});
}

export function removeAttachment(entryId: string) {
    setState({attachments: state.attachments.filter((item) => item.entryId !== entryId)});
}

export function dismissPageAttachment(entryId: string | null) {
    setState({dismissedPageId: entryId});
}

export function requestHistory(requested = true) {
    setState({historyRequested: requested});
}

// Saves the open chat on the server (after every finished answer).
async function saveToServer() {
    if (!state.turns.length) {
        return;
    }
    const data = {turns: state.turns.slice(-MAX_SAVED_TURNS), history: state.history};
    const chatId = state.chatId;
    try {
        let saved;
        try {
            saved = await saveChat({chatId, data});
        } catch (error) {
            // deleted meanwhile (another tab): keep it as a new chat
            if (!chatId) {
                throw error;
            }
            saved = await saveChat({chatId: null, data});
        }
        if (state.chatId === chatId) {
            setState({
                chatId: saved.chatId,
                title: saved.title,
                historyVersion: state.historyVersion + 1,
            });
            persist();
        }
    } catch {
        // not saved this time; the next answer tries again
    }
}

export async function openChat(chatId: string) {
    controller?.abort();
    const chat = await getChat(chatId);
    const turns = (chat.data?.turns ?? []) as ChatTurn[];
    setState({
        chatId: chat.chatId,
        title: chat.title,
        turns: turns.map((turn) => (turn.role === 'assistant' ? {...turn, pending: false} : turn)),
        history: chat.data?.history ?? [],
        busy: false,
        attachments: [],
    });
    persist();
}

export async function removeChat(chatId: string) {
    await deleteChat(chatId);
    if (state.chatId === chatId) {
        newConversation();
    }
    setState({historyVersion: state.historyVersion + 1});
}

// Remembers that a chart of the chat was saved, so the conversation shows its link afterwards.
export function markChartSaved(chartId: string, saved: {url: string; name: string}) {
    setState({
        turns: state.turns.map((turn) =>
            turn.role === 'assistant'
                ? {
                      ...turn,
                      blocks: turn.blocks.map((block) =>
                          block.type === 'chart' && block.chart.id === chartId
                              ? {...block, chart: {...block.chart, saved}}
                              : block,
                      ),
                  }
                : turn,
        ),
    });
    persist();
}

export function newConversation() {
    controller?.abort();
    setState({chatId: null, title: '', turns: [], history: [], busy: false, attachments: []});
    persist();
}

export function stopChat() {
    controller?.abort();
}

function newId() {
    return Math.random().toString(36).slice(2, 10);
}

// What the person is looking at, so "this dashboard" or "this dataset" make sense.
export function getPageContext(): PageContext {
    const path = window.location.pathname;
    const parts = path.split('/').filter(Boolean);
    const title = document.title.replace(/\s+-\s+Sumgrey Data$/, '').slice(0, 200);
    const context: PageContext = {path, title};
    const idFrom = (value?: string) => value?.match(ENTRY_ID_RE)?.[1];

    switch (parts[0]) {
        case 'workbooks':
            context.workbookId = idFrom(parts[1]);
            break;
        case 'collections':
        case 'settings':
            break;
        case 'datasets':
            context.entryId = idFrom(parts[1]);
            context.entryKind = 'dataset';
            break;
        case 'connections':
            context.entryId = idFrom(parts[1]);
            context.entryKind = 'connection';
            break;
        case 'reports':
            context.entryId = idFrom(parts[1]);
            context.entryKind = 'report';
            break;
        case 'wizard':
        case 'ql':
        case 'preview':
            context.entryId = idFrom(parts[1]);
            context.entryKind = 'chart';
            break;
        default:
            if (idFrom(parts[0])) {
                context.entryId = idFrom(parts[0]);
                context.entryKind = 'dashboard';
            }
    }

    return context;
}

function updateAssistant(
    turnId: string,
    update: (blocks: ChatBlock[]) => ChatBlock[],
    pending?: boolean,
) {
    setState({
        turns: state.turns.map((turn) =>
            turn.id === turnId && turn.role === 'assistant'
                ? {...turn, blocks: update(turn.blocks), pending: pending ?? turn.pending}
                : turn,
        ),
    });
}

function applyEvent(turnId: string, event: ChatEvent) {
    switch (event.type) {
        case 'text':
            updateAssistant(turnId, (blocks) => [...blocks, {type: 'text', text: event.text}]);
            break;
        case 'tool_start':
            updateAssistant(turnId, (blocks) => {
                const last = blocks[blocks.length - 1];
                const step: ChatStep = {id: event.id, name: event.name, status: 'running'};
                if (last?.type === 'steps') {
                    return [...blocks.slice(0, -1), {...last, steps: [...last.steps, step]}];
                }
                return [...blocks, {type: 'steps', steps: [step]}];
            });
            break;
        case 'tool_end':
            updateAssistant(turnId, (blocks) =>
                blocks.map((block) =>
                    block.type === 'steps'
                        ? {
                              ...block,
                              steps: block.steps.map((step) =>
                                  step.id === event.id && step.status === 'running'
                                      ? {
                                            ...step,
                                            status: event.ok ? 'ok' : 'error',
                                            summary: event.summary,
                                        }
                                      : step,
                              ),
                          }
                        : block,
                ),
            );
            break;
        case 'chart':
            updateAssistant(turnId, (blocks) => [...blocks, {type: 'chart', chart: event.chart}]);
            break;
        case 'entry':
            updateAssistant(turnId, (blocks) => [...blocks, {type: 'entry', entry: event.entry}]);
            break;
        case 'error':
            updateAssistant(turnId, (blocks) => [
                ...blocks,
                {type: 'error', message: event.message, code: event.code},
            ]);
            break;
        case 'messages':
            setState({history: event.messages});
            break;
        default:
            break;
    }
}

// Sends a message with the given attachments (the page item, unless taken out, and the "+" ones).
export async function sendMessage(
    text: string,
    {attachments = [], withPage = true}: {attachments?: ChatAttachment[]; withPage?: boolean} = {},
) {
    const message = text.trim();

    if (!message || state.busy) {
        return;
    }

    const turnId = newId();
    controller = new AbortController();
    const page = getPageContext();
    if (!withPage) {
        delete page.entryId;
        delete page.entryKind;
    }

    setState({
        busy: true,
        attachments: [],
        turns: [
            ...state.turns,
            {
                id: newId(),
                role: 'user',
                text: message,
                ...(attachments.length ? {attachments} : {}),
            },
            {id: turnId, role: 'assistant', blocks: [], pending: true},
        ],
    });

    try {
        await streamChat({
            message,
            messages: state.history,
            page,
            attachments,
            signal: controller.signal,
            onEvent: (event) => applyEvent(turnId, event),
        });
    } catch (error) {
        if (controller.signal.aborted) {
            updateAssistant(turnId, (blocks) => [
                ...blocks,
                {type: 'error', message: '', code: 'STOPPED'},
            ]);
        } else {
            updateAssistant(turnId, (blocks) => [
                ...blocks,
                {type: 'error', message: (error as Error)?.message || String(error)},
            ]);
        }
    } finally {
        // the steps that never finished (stopped or failed) are not running any more
        updateAssistant(
            turnId,
            (blocks) =>
                blocks.map((block) =>
                    block.type === 'steps'
                        ? {
                              ...block,
                              steps: block.steps.map((step) =>
                                  step.status === 'running' ? {...step, status: 'error'} : step,
                              ),
                          }
                        : block,
                ),
            false,
        );
        controller = null;
        setState({busy: false});
        persist();
        saveToServer();
    }
}
