import crypto from 'crypto';

import {AppContext} from '@gravity-ui/nodekit';
import knex from 'knex';
import type {Knex} from 'knex';

import {queryPrimary} from '../../db';
import {
    InstallationSetting,
    InstallationSettingColumn,
} from '../../db/models/new/installation-setting';
import Utils from '../../utils';
import {decryptSecret, encryptSecret} from '../../utils/secrets';

// Storage for uploaded files and imported open data (Sumgrey Data).
//
// Each upload becomes a table in a dedicated PostgreSQL database, created on first use on the
// same server as this service's database. Charts read it through a regular PostgreSQL connection
// that uses a read-only role; its password is generated here and stored encrypted.

const UPLOADS_DB = process.env.SG_UPLOADS_DB || 'sg-uploads-db';
const READER_ROLE = 'sg_uploads_reader';
const SETTING_NAME = 'uploads';
const INSERT_BATCH_SIZE = 500;
// PostgreSQL accepts at most 65535 parameters in one statement
const MAX_STATEMENT_PARAMETERS = 65535;
export const MAX_COLUMNS = 200;

export const COLUMN_TYPES = ['string', 'integer', 'float', 'date', 'datetime', 'boolean'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

const SQL_TYPES: Record<ColumnType, string> = {
    string: 'text',
    integer: 'bigint',
    float: 'double precision',
    date: 'date',
    datetime: 'timestamp',
    boolean: 'boolean',
};

export type UploadColumn = {name: string; type: ColumnType};

type StoredUploadsSettings = {readerPassword?: string};

let uploadsDb: Knex | null = null;
let readyPromise: Promise<void> | null = null;

function getServerDsn() {
    // the first DSN of the list is the primary
    const dsn = Utils.getDsnList().split(',')[0];

    return new URL(dsn);
}

function quoteIdent(name: string) {
    return `"${name.replace(/"/g, '""')}"`;
}

function getUploadsDb() {
    if (!uploadsDb) {
        const url = getServerDsn();
        url.pathname = `/${UPLOADS_DB}`;

        uploadsDb = knex({
            client: 'pg',
            connection: url.toString(),
            pool: {min: 0, max: 5, idleTimeoutMillis: 30000},
        });
    }

    return uploadsDb;
}

// Statements that carry column names taken from the file go to the driver as written. Knex
// would read a dot in a name as "table.column" and turn every "?" into a bind parameter, and
// headers such as "Núm. de pedidos" or "¿Pagado?" have both.
async function execute(sql: string, values: unknown[] = []) {
    const {client} = getUploadsDb();
    const connection = await client.acquireConnection();

    try {
        return await connection.query(sql, values);
    } finally {
        await client.releaseConnection(connection);
    }
}

async function getReaderPassword(ctx: AppContext) {
    const row = await queryPrimary(InstallationSetting)
        .where({[InstallationSettingColumn.Name]: SETTING_NAME})
        .first()
        .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);

    const stored = (row?.data as StoredUploadsSettings | undefined) ?? {};

    if (stored.readerPassword) {
        try {
            return decryptSecret(stored.readerPassword);
        } catch (error) {
            ctx.logError('UPLOADS_READER_PASSWORD_DECRYPT_FAILED', error);
        }
    }

    // only hex characters: the password is written into a CREATE ROLE statement
    const password = crypto.randomBytes(24).toString('hex');
    const data = {...stored, readerPassword: encryptSecret(password)};

    if (row) {
        await queryPrimary(InstallationSetting)
            .where({[InstallationSettingColumn.Name]: SETTING_NAME})
            .patch({data, updatedAt: new Date().toISOString()})
            .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);
    } else {
        await queryPrimary(InstallationSetting)
            .insert({name: SETTING_NAME, data})
            .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);
    }

    return password;
}

async function prepareStorage(ctx: AppContext) {
    const primary = InstallationSetting.primary;
    const exists = await primary.raw('SELECT 1 FROM pg_database WHERE datname = ?', [UPLOADS_DB]);

    if (!exists.rows.length) {
        ctx.log('UPLOADS_CREATE_DATABASE', {database: UPLOADS_DB});
        await primary.raw(`CREATE DATABASE ${quoteIdent(UPLOADS_DB)}`);
    }

    const password = await getReaderPassword(ctx);
    const role = await primary.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [READER_ROLE]);

    if (role.rows.length) {
        await primary.raw(`ALTER ROLE ${READER_ROLE} WITH LOGIN PASSWORD '${password}'`);
    } else {
        await primary.raw(`CREATE ROLE ${READER_ROLE} WITH LOGIN PASSWORD '${password}'`);
    }

    const db = getUploadsDb();
    await db.raw(`GRANT CONNECT ON DATABASE ${quoteIdent(UPLOADS_DB)} TO ${READER_ROLE}`);
    await db.raw(`GRANT USAGE ON SCHEMA public TO ${READER_ROLE}`);
    await db.raw(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${READER_ROLE}`);
    await db.raw(
        `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${READER_ROLE}`,
    );
}

export async function ensureUploadsStorage(ctx: AppContext) {
    if (!readyPromise) {
        readyPromise = prepareStorage(ctx).catch((error) => {
            readyPromise = null;
            throw error;
        });
    }

    return readyPromise;
}

export async function getUploadsConnection(ctx: AppContext) {
    await ensureUploadsStorage(ctx);

    const url = getServerDsn();

    return {
        host: url.hostname,
        port: Number(url.port || 5432),
        database: UPLOADS_DB,
        username: READER_ROLE,
        password: await getReaderPassword(ctx),
    };
}

function slugify(value: string) {
    return value
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40);
}

// Column names are kept as written in the file (they become the field titles), within the
// PostgreSQL limit of 63 bytes and without duplicates.
export function normalizeColumns(columns: UploadColumn[]): UploadColumn[] {
    const used = new Set<string>();

    return columns.slice(0, MAX_COLUMNS).map((column, index) => {
        let name = (column.name || '').trim().replace(/\s+/g, ' ') || `columna_${index + 1}`;

        while (Buffer.byteLength(name, 'utf8') > 60) {
            name = name.slice(0, -1);
        }

        let unique = name;
        let suffix = 2;

        while (used.has(unique.toLowerCase())) {
            unique = `${name} (${suffix++})`;
        }

        used.add(unique.toLowerCase());

        return {name: unique, type: COLUMN_TYPES.includes(column.type) ? column.type : 'string'};
    });
}

const TABLE_NAME_RE = /^u_[a-z0-9_]{1,60}$/;

export function isUploadTableName(table: string) {
    return TABLE_NAME_RE.test(table);
}

export async function createUploadTable(
    ctx: AppContext,
    {title, columns}: {title: string; columns: UploadColumn[]},
) {
    await ensureUploadsStorage(ctx);

    const normalized = normalizeColumns(columns);
    const table = `u_${slugify(title) || 'datos'}_${crypto.randomBytes(3).toString('hex')}`;
    const definition = normalized
        .map((column) => `${quoteIdent(column.name)} ${SQL_TYPES[column.type]}`)
        .join(', ');

    await execute(`CREATE TABLE ${quoteIdent(table)} (${definition})`);
    // utility statements take no bind parameters: the title goes in as an escaped literal
    await execute(`COMMENT ON TABLE ${quoteIdent(table)} IS '${title.replace(/'/g, "''")}'`);

    ctx.log('UPLOADS_TABLE_CREATED', {table, columns: normalized.length});

    return {table, columns: normalized};
}

async function getTableColumns(table: string): Promise<UploadColumn[]> {
    const result = await getUploadsDb().raw(
        `SELECT column_name, data_type FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = ? ORDER BY ordinal_position`,
        [table],
    );

    const byType: Record<string, ColumnType> = {
        text: 'string',
        bigint: 'integer',
        'double precision': 'float',
        date: 'date',
        'timestamp without time zone': 'datetime',
        boolean: 'boolean',
    };

    return result.rows.map((row: {column_name: string; data_type: string}) => ({
        name: row.column_name,
        type: byType[row.data_type] ?? 'string',
    }));
}

function convertValue(value: unknown, type: ColumnType) {
    if (value === null || value === undefined || value === '') {
        return null;
    }

    switch (type) {
        case 'integer': {
            const number = typeof value === 'number' ? value : Number(value);
            return Number.isFinite(number) ? Math.round(number) : null;
        }
        case 'float': {
            const number = typeof value === 'number' ? value : Number(value);
            return Number.isFinite(number) ? number : null;
        }
        case 'boolean': {
            if (typeof value === 'boolean') {
                return value;
            }
            const text = String(value).trim().toLowerCase();
            if (['true', '1', 'si', 'sí', 'yes', 'verdadero', 'x'].includes(text)) {
                return true;
            }
            if (['false', '0', 'no', 'falso'].includes(text)) {
                return false;
            }
            return null;
        }
        case 'date':
        case 'datetime': {
            const date = new Date(String(value));
            if (Number.isNaN(date.getTime())) {
                return null;
            }
            return type === 'date' ? String(value).slice(0, 10) : String(value);
        }
        default:
            return String(value);
    }
}

export async function appendUploadRows(
    ctx: AppContext,
    {table, rows}: {table: string; rows: unknown[][]},
) {
    if (!isUploadTableName(table)) {
        throw new Error('Invalid table name');
    }

    await ensureUploadsStorage(ctx);

    const columns = await getTableColumns(table);

    if (!columns.length) {
        throw new Error('Table not found');
    }

    const records = rows.map((row) =>
        columns.map((column, index) => convertValue(row[index], column.type)),
    );
    const columnList = columns.map((column) => quoteIdent(column.name)).join(', ');
    // wide tables insert fewer rows at a time, to stay within the parameter limit
    const batchSize = Math.max(
        1,
        Math.min(INSERT_BATCH_SIZE, Math.floor(MAX_STATEMENT_PARAMETERS / columns.length)),
    );

    for (let start = 0; start < records.length; start += batchSize) {
        const batch = records.slice(start, start + batchSize);
        const tuples = batch.map((_, rowIndex) => {
            const first = rowIndex * columns.length;
            const placeholders = columns.map((__, columnIndex) => `$${first + columnIndex + 1}`);
            return `(${placeholders.join(', ')})`;
        });

        await execute(
            `INSERT INTO ${quoteIdent(table)} (${columnList}) VALUES ${tuples.join(', ')}`,
            batch.flat(),
        );
    }

    return {inserted: records.length};
}

export async function deleteUploadTable(ctx: AppContext, {table}: {table: string}) {
    if (!isUploadTableName(table)) {
        throw new Error('Invalid table name');
    }

    await ensureUploadsStorage(ctx);
    await getUploadsDb().raw(`DROP TABLE IF EXISTS ${quoteIdent(table)}`);

    ctx.log('UPLOADS_TABLE_DELETED', {table});
}

// Puts the rows of a freshly loaded table in place of another one, in one transaction: the
// datasets keep reading the same table name and never see it half loaded.
export async function replaceUploadTable(
    ctx: AppContext,
    {target, staging}: {target: string; staging: string},
) {
    if (!isUploadTableName(target) || !isUploadTableName(staging) || target === staging) {
        throw new Error('Invalid table name');
    }

    await ensureUploadsStorage(ctx);

    await getUploadsDb().transaction(async (trx) => {
        const found = await trx.raw(
            `SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = ?`,
            [staging],
        );
        if (!found.rows.length) {
            throw new Error('Table not found');
        }

        await trx.raw(`DROP TABLE IF EXISTS ${quoteIdent(target)}`);
        await trx.raw(`ALTER TABLE ${quoteIdent(staging)} RENAME TO ${quoteIdent(target)}`);
    });

    ctx.log('UPLOADS_TABLE_REPLACED', {table: target});
}
