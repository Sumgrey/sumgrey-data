import {Model} from '../../..';
import {mapValuesToSnakeCase} from '../../../../utils';

export const SgDataSourceColumn = {
    SourceId: 'sourceId',
    TenantId: 'tenantId',
    WorkbookId: 'workbookId',
    ConnectionId: 'connectionId',
    Kind: 'kind',
    Title: 'title',
    Location: 'location',
    Sheets: 'sheets',
    Schedule: 'schedule',
    Status: 'status',
    LastError: 'lastError',
    LastSyncAt: 'lastSyncAt',
    NextSyncAt: 'nextSyncAt',
    LockedUntil: 'lockedUntil',
    DeletedAt: 'deletedAt',
    CreatedBy: 'createdBy',
    UpdatedBy: 'updatedBy',
    CreatedAt: 'createdAt',
    UpdatedAt: 'updatedAt',
} as const;

export const SgDataSourceColumnRaw = mapValuesToSnakeCase(SgDataSourceColumn);

export class SgDataSource extends Model {
    static get tableName() {
        return 'sg_data_sources';
    }

    static get idColumn() {
        return SgDataSourceColumn.SourceId;
    }

    [SgDataSourceColumn.SourceId]!: string;
    [SgDataSourceColumn.TenantId]!: string;
    [SgDataSourceColumn.WorkbookId]!: string;
    [SgDataSourceColumn.ConnectionId]!: Nullable<string>;
    [SgDataSourceColumn.Kind]!: string;
    [SgDataSourceColumn.Title]!: string;
    [SgDataSourceColumn.Location]!: Record<string, unknown>;
    [SgDataSourceColumn.Sheets]!: Array<Record<string, unknown>>;
    [SgDataSourceColumn.Schedule]!: string;
    [SgDataSourceColumn.Status]!: string;
    [SgDataSourceColumn.LastError]!: Nullable<string>;
    [SgDataSourceColumn.LastSyncAt]!: Nullable<string>;
    [SgDataSourceColumn.NextSyncAt]!: Nullable<string>;
    [SgDataSourceColumn.LockedUntil]!: Nullable<string>;
    [SgDataSourceColumn.DeletedAt]!: Nullable<string>;
    [SgDataSourceColumn.CreatedBy]!: string;
    [SgDataSourceColumn.UpdatedBy]!: string;
    [SgDataSourceColumn.CreatedAt]!: string;
    [SgDataSourceColumn.UpdatedAt]!: string;
}
