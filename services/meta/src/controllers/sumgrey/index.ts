import {
    privateDeleteAiChatController,
    privateGetAiChatController,
    privateListAiChatsController,
    privateSaveAiChatController,
} from './ai-chats';
import {privateGetAiSettingsController, privateUpdateAiSettingsController} from './ai-settings';
import {
    privateClaimDataSourcesController,
    privateCreateDataSourceController,
    privateDeleteDataSourceController,
    privateGetDataSourceConnectionsController,
    privateGetDataSourceController,
    privatePurgeDataSourcesController,
    privateTagDataSourceConnectionController,
    privateUpdateDataSourceController,
} from './data-sources';
import {privateGetIntegrationsController, privateUpdateIntegrationsController} from './integrations';
import {
    privateAppendUploadRowsController,
    privateCreateUploadTableController,
    privateDeleteUploadTableController,
    privateGetUploadsConnectionController,
    privateReplaceUploadTableController,
} from './uploads';

export default {
    privateGetAiSettingsController,
    privateUpdateAiSettingsController,
    privateListAiChatsController,
    privateGetAiChatController,
    privateSaveAiChatController,
    privateDeleteAiChatController,
    privateCreateUploadTableController,
    privateAppendUploadRowsController,
    privateDeleteUploadTableController,
    privateGetUploadsConnectionController,
    privateReplaceUploadTableController,
    privateCreateDataSourceController,
    privateGetDataSourceController,
    privateUpdateDataSourceController,
    privateTagDataSourceConnectionController,
    privateGetDataSourceConnectionsController,
    privateDeleteDataSourceController,
    privateClaimDataSourcesController,
    privatePurgeDataSourcesController,
    privateGetIntegrationsController,
    privateUpdateIntegrationsController,
};
