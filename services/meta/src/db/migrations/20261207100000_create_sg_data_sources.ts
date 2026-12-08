import type {Knex} from 'knex';

// Sumgrey Data: connections to files and spreadsheets (uploaded files, Google Sheets, OneDrive or
// SharePoint and files by URL). Their data is copied to tables of the uploads database; this
// table says where each sheet comes from, which table holds it and when it is refreshed.
export async function up(knex: Knex): Promise<void> {
    return knex.raw(`
        CREATE TABLE sg_data_sources (
            source_id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL DEFAULT 'common'
                REFERENCES tenants (tenant_id) ON UPDATE CASCADE ON DELETE CASCADE,
            workbook_id TEXT NOT NULL,
            connection_id TEXT,
            kind TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            location JSONB NOT NULL DEFAULT '{}'::jsonb,
            sheets JSONB NOT NULL DEFAULT '[]'::jsonb,
            schedule TEXT NOT NULL DEFAULT 'manual',
            status TEXT NOT NULL DEFAULT 'ok',
            last_error TEXT,
            last_sync_at TIMESTAMPTZ,
            next_sync_at TIMESTAMPTZ,
            locked_until TIMESTAMPTZ,
            deleted_at TIMESTAMPTZ,
            created_by TEXT NOT NULL DEFAULT '',
            updated_by TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX sg_data_sources_due_idx
            ON sg_data_sources (next_sync_at)
            WHERE deleted_at IS NULL AND next_sync_at IS NOT NULL;

        CREATE INDEX sg_data_sources_connection_idx ON sg_data_sources (connection_id);
    `);
}

export async function down(knex: Knex): Promise<void> {
    return knex.raw(`
        DROP TABLE sg_data_sources;
    `);
}
