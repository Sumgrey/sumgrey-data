import crypto from 'crypto';

import {AppContext} from '@gravity-ui/nodekit';

import {queryPrimary, queryReplica} from '../../db';
import {SgAiChat, SgAiChatColumn} from '../../db/models/new/sg-ai-chat';

// Conversations with Grey (Sumgrey Data). The web server tells who the person is (userId) and
// every query is limited to that person's chats in the current tenant.

const DEFAULT_TENANT_ID = 'common';
const MAX_LIST = 100;

export type AiChatSummary = {
    chatId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
};

export type AiChat = AiChatSummary & {data: Record<string, unknown>};

function getTenantId(ctx: AppContext) {
    const info = ctx.get('info') as {tenantId?: string} | undefined;
    return info?.tenantId || DEFAULT_TENANT_ID;
}

function escapeLike(text: string) {
    return text.replace(/[\%_]/g, (char) => `\${char}`);
}

export async function listAiChats(
    {ctx}: {ctx: AppContext},
    {userId, search, limit = 50}: {userId: string; search?: string; limit?: number},
): Promise<AiChatSummary[]> {
    let query = queryReplica(SgAiChat)
        .select(
            SgAiChatColumn.ChatId,
            SgAiChatColumn.Title,
            SgAiChatColumn.CreatedAt,
            SgAiChatColumn.UpdatedAt,
        )
        .where({
            [SgAiChatColumn.TenantId]: getTenantId(ctx),
            [SgAiChatColumn.UserId]: userId,
        });

    const needle = search?.trim();
    if (needle) {
        const pattern = `%${escapeLike(needle)}%`;
        query = query.where((builder) =>
            builder
                .where(SgAiChatColumn.Title, 'ilike', pattern)
                .orWhere(SgAiChatColumn.SearchText, 'ilike', pattern),
        );
    }

    const rows = await query
        .orderBy(SgAiChatColumn.UpdatedAt, 'desc')
        .limit(Math.min(Math.max(limit, 1), MAX_LIST))
        .timeout(SgAiChat.DEFAULT_QUERY_TIMEOUT);

    return rows.map((row) => ({
        chatId: row.chatId,
        title: row.title,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }));
}

export async function getAiChat(
    {ctx}: {ctx: AppContext},
    {userId, chatId}: {userId: string; chatId: string},
): Promise<AiChat | null> {
    const row = await queryReplica(SgAiChat)
        .where({
            [SgAiChatColumn.ChatId]: chatId,
            [SgAiChatColumn.TenantId]: getTenantId(ctx),
            [SgAiChatColumn.UserId]: userId,
        })
        .first()
        .timeout(SgAiChat.DEFAULT_QUERY_TIMEOUT);

    if (!row) {
        return null;
    }

    return {
        chatId: row.chatId,
        title: row.title,
        data: row.data,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}

// Creates the chat, or replaces it when it already belongs to this person.
export async function saveAiChat(
    {ctx}: {ctx: AppContext},
    args: {
        userId: string;
        chatId?: string | null;
        title: string;
        searchText: string;
        data: Record<string, unknown>;
    },
): Promise<AiChatSummary | null> {
    const tenantId = getTenantId(ctx);
    const now = new Date().toISOString();

    if (args.chatId) {
        const updated = await queryPrimary(SgAiChat)
            .where({
                [SgAiChatColumn.ChatId]: args.chatId,
                [SgAiChatColumn.TenantId]: tenantId,
                [SgAiChatColumn.UserId]: args.userId,
            })
            .patch({
                [SgAiChatColumn.Title]: args.title,
                [SgAiChatColumn.SearchText]: args.searchText,
                [SgAiChatColumn.Data]: args.data,
                [SgAiChatColumn.UpdatedAt]: now,
            })
            .returning('*')
            .first()
            .timeout(SgAiChat.DEFAULT_QUERY_TIMEOUT);

        if (updated) {
            return {
                chatId: updated.chatId,
                title: updated.title,
                createdAt: updated.createdAt,
                updatedAt: updated.updatedAt,
            };
        }

        // the id is unknown or belongs to someone else: never write over another person's chat
        const exists = await queryPrimary(SgAiChat)
            .where({[SgAiChatColumn.ChatId]: args.chatId})
            .first()
            .timeout(SgAiChat.DEFAULT_QUERY_TIMEOUT);
        if (exists) {
            return null;
        }
    }

    const created = await queryPrimary(SgAiChat)
        .insert({
            [SgAiChatColumn.ChatId]: crypto.randomUUID(),
            [SgAiChatColumn.TenantId]: tenantId,
            [SgAiChatColumn.UserId]: args.userId,
            [SgAiChatColumn.Title]: args.title,
            [SgAiChatColumn.SearchText]: args.searchText,
            [SgAiChatColumn.Data]: args.data,
            [SgAiChatColumn.CreatedAt]: now,
            [SgAiChatColumn.UpdatedAt]: now,
        })
        .returning('*')
        .timeout(SgAiChat.DEFAULT_QUERY_TIMEOUT);

    ctx.log('SG_AI_CHAT_CREATED');

    return {
        chatId: created.chatId,
        title: created.title,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
    };
}

export async function deleteAiChat(
    {ctx}: {ctx: AppContext},
    {userId, chatId}: {userId: string; chatId: string},
): Promise<boolean> {
    const deleted = await queryPrimary(SgAiChat)
        .where({
            [SgAiChatColumn.ChatId]: chatId,
            [SgAiChatColumn.TenantId]: getTenantId(ctx),
            [SgAiChatColumn.UserId]: userId,
        })
        .delete()
        .timeout(SgAiChat.DEFAULT_QUERY_TIMEOUT);

    return deleted > 0;
}
