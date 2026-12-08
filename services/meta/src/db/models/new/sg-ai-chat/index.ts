import {Model} from '../../..';
import {mapValuesToSnakeCase} from '../../../../utils';

export const SgAiChatColumn = {
    ChatId: 'chatId',
    TenantId: 'tenantId',
    UserId: 'userId',
    Title: 'title',
    SearchText: 'searchText',
    Data: 'data',
    CreatedAt: 'createdAt',
    UpdatedAt: 'updatedAt',
} as const;

export const SgAiChatColumnRaw = mapValuesToSnakeCase(SgAiChatColumn);

export class SgAiChat extends Model {
    static get tableName() {
        return 'sg_ai_chats';
    }

    static get idColumn() {
        return SgAiChatColumn.ChatId;
    }

    [SgAiChatColumn.ChatId]!: string;
    [SgAiChatColumn.TenantId]!: string;
    [SgAiChatColumn.UserId]!: string;
    [SgAiChatColumn.Title]!: string;
    [SgAiChatColumn.SearchText]!: string;
    [SgAiChatColumn.Data]!: Record<string, unknown>;
    [SgAiChatColumn.CreatedAt]!: string;
    [SgAiChatColumn.UpdatedAt]!: string;
}
