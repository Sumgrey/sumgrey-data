import type {Knex} from 'knex';

// Sumgrey Data: conversations with Grey, the AI assistant, one row per chat and person.
export async function up(knex: Knex): Promise<void> {
    return knex.raw(`
        CREATE TABLE sg_ai_chats (
            chat_id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'common'
                REFERENCES tenants (tenant_id) ON UPDATE CASCADE ON DELETE CASCADE,
            user_id TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            search_text TEXT NOT NULL DEFAULT '',
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX sg_ai_chats_user_updated_idx
            ON sg_ai_chats (tenant_id, user_id, updated_at DESC);
    `);
}

export async function down(knex: Knex): Promise<void> {
    return knex.raw(`
        DROP TABLE sg_ai_chats;
    `);
}
