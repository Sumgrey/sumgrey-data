import type {AppMiddleware, Request, Response} from '@gravity-ui/expresskit';
import {AuthPolicy} from '@gravity-ui/expresskit';
import type {AppContext} from '@gravity-ui/nodekit';

import {AppEnvironment} from '../../../shared';
import {getAuthArgs} from '../../../shared/schema/gateway-utils';
import {appEnv, isApiMode, isChartsMode, isDatalensMode, isFullMode} from '../../app-env';
import {getAuthRoutes} from '../../components/auth/routes';
import type {ChartsEngine} from '../../components/charts-engine';
import {ping} from '../../controllers/ping';
import {sumgreyAiController} from '../../controllers/sumgrey/ai';
import {sumgreyDataController} from '../../controllers/sumgrey/data';
import {sumgreySourcesController} from '../../controllers/sumgrey/sources';
import {workbooksTransferController} from '../../controllers/workbook-transfer';
import {getConnectorIconsMiddleware} from '../../middlewares';
import {getTenantSettingsMiddleware} from '../../middlewares/tenant-settings';
import type {ExtendedAppRouteDescription} from '../../types/controllers';
import {getConfiguredRoute, getDashboardsRedirectPath} from '../../utils/routes';
import {applyPluginRoutes} from '../charts/init-charts-engine';

export function getRoutes({
    ctx,
    chartsEngine,
    beforeAuth,
    afterAuth,
}: {
    ctx: AppContext;
    chartsEngine?: ChartsEngine;
    beforeAuth: AppMiddleware[];
    afterAuth: AppMiddleware[];
}) {
    let routes: Record<string, ExtendedAppRouteDescription> = {
        ping: {
            beforeAuth: [],
            afterAuth: [],
            route: 'GET /ping',
            handler: ping,
            authPolicy: AuthPolicy.disabled,
        },
    };

    if (appEnv === AppEnvironment.Development || isApiMode) {
        routes = {
            ...routes,
            ...getApiRoutes({beforeAuth, afterAuth}),
        };
    }

    if (ctx.config.isAuthEnabled) {
        routes = {...routes, ...getAuthRoutes({routeParams: {beforeAuth, afterAuth}})};
    }

    if (isFullMode || isDatalensMode) {
        routes = {...routes, ...getDataLensRoutes({ctx, beforeAuth, afterAuth})};
    }

    if (isFullMode || isChartsMode) {
        routes = {...routes, ...getChartsRoutes({chartsEngine, beforeAuth, afterAuth})};
    }

    return routes;
}

function getApiRoutes({
    beforeAuth,
    afterAuth,
}: {
    beforeAuth: AppMiddleware[];
    afterAuth: AppMiddleware[];
}) {
    const routes: Record<string, ExtendedAppRouteDescription> = {
        workbooksMetaManagerCapabilities: {
            handler: workbooksTransferController.capabilities,
            beforeAuth,
            afterAuth,
            route: 'GET /api/internal/v1/workbooks/meta-manager/capabilities/',
            authPolicy: AuthPolicy.disabled,
            disableCsrf: true,
        },
        workbooksExport: {
            handler: workbooksTransferController.export,
            beforeAuth,
            afterAuth,
            route: 'POST /api/internal/v1/workbooks/export/',
            authPolicy: AuthPolicy.disabled,
            disableCsrf: true,
        },
        workbooksImport: {
            handler: workbooksTransferController.import,
            beforeAuth,
            afterAuth,
            route: 'POST /api/internal/v1/workbooks/import/',
            authPolicy: AuthPolicy.disabled,
            disableCsrf: true,
        },
    };

    return routes;
}

function getDataLensRoutes({
    beforeAuth,
    afterAuth,
}: {
    ctx: AppContext;
    beforeAuth: AppMiddleware[];
    afterAuth: AppMiddleware[];
}) {
    const ui: Omit<ExtendedAppRouteDescription, 'handler' | 'route'> = {
        beforeAuth,
        afterAuth: [
            ...afterAuth,
            getConnectorIconsMiddleware({
                getAdditionalArgs: (req, res) => ({
                    authArgs: getAuthArgs(req, res),
                }),
            }),
            getTenantSettingsMiddleware(),
        ],
        ui: true,
    };

    const server: Omit<ExtendedAppRouteDescription, 'handler' | 'route'> = {
        beforeAuth,
        afterAuth,
    };

    const routes: Record<string, ExtendedAppRouteDescription> = {
        getConnections: getConfiguredRoute('navigation', {...ui, route: 'GET /connections'}),
        getDatasets: getConfiguredRoute('navigation', {...ui, route: 'GET /datasets'}),
        getWidgets: getConfiguredRoute('navigation', {...ui, route: 'GET /widgets'}),
        getDashboards: getConfiguredRoute('navigation', {...ui, route: 'GET /dashboards'}),
        getDatasetsAll: getConfiguredRoute('dl-main', {...ui, route: 'GET /datasets/*'}),
        getConnectionsAll: getConfiguredRoute('dl-main', {...ui, route: 'GET /connections/*'}),
        getSettingsAll: getConfiguredRoute('dl-main', {...ui, route: 'GET /settings/*'}),
        getDashboardsAll: {
            route: 'GET /dashboards/*',
            beforeAuth,
            afterAuth,
            handler: (req: Request, res: Response) => res.redirect(getDashboardsRedirectPath(req)),
        },

        getWizardAll: getConfiguredRoute('dl-main', {...ui, route: 'GET /wizard/*'}),
        getPreview: getConfiguredRoute('dl-main', {...ui, route: 'GET /preview*'}),
        getWorkbooks: getConfiguredRoute('dl-main', {...ui, route: 'GET /workbooks*'}),
        // Sumgrey Data sections and pages (side menu)
        getCharts: getConfiguredRoute('dl-main', {...ui, route: 'GET /charts'}),
        getFavorites: getConfiguredRoute('dl-main', {...ui, route: 'GET /favorites'}),
        getReports: getConfiguredRoute('dl-main', {...ui, route: 'GET /reports'}),
        getReportsAll: getConfiguredRoute('dl-main', {...ui, route: 'GET /reports/*'}),

        postDeleteLock: getConfiguredRoute('api.deleteLock', {
            ...server,
            route: 'POST /api/private/deleteLock',
        }),

        postGateway: getConfiguredRoute('schematic-gateway', {
            ...server,
            route: 'POST /gateway/:scope/:service/:action?',
        }),

        // Sumgrey Data: file uploads and open data
        sumgreyCreateUploadTable: {
            ...server,
            route: 'POST /api/sumgrey/uploads/tables',
            handler: sumgreyDataController.createTable,
        },
        sumgreyAppendUploadRows: {
            ...server,
            route: 'POST /api/sumgrey/uploads/tables/:table/rows',
            handler: sumgreyDataController.appendRows,
        },
        sumgreyDeleteUploadTable: {
            ...server,
            route: 'DELETE /api/sumgrey/uploads/tables/:table',
            handler: sumgreyDataController.deleteTable,
        },
        sumgreyCreateUploadDataset: {
            ...server,
            route: 'POST /api/sumgrey/uploads/datasets',
            handler: sumgreyDataController.createDataset,
        },
        sumgreyOpenDataCatalog: {
            ...server,
            route: 'GET /api/sumgrey/open-data/catalog',
            handler: sumgreyDataController.openDataCatalog,
        },
        sumgreyOpenDataPreview: {
            ...server,
            route: 'POST /api/sumgrey/open-data/preview',
            handler: sumgreyDataController.openDataPreview,
        },
        sumgreyOpenDataImport: {
            ...server,
            route: 'POST /api/sumgrey/open-data/import',
            handler: sumgreyDataController.openDataImport,
        },

        // Sumgrey Data: connections to files and spreadsheets ("preview" goes before ":sourceId")
        sumgreySourcePreview: {
            ...server,
            route: 'POST /api/sumgrey/sources/preview',
            handler: sumgreySourcesController.preview,
        },
        sumgreySourceCreate: {
            ...server,
            route: 'POST /api/sumgrey/sources',
            handler: sumgreySourcesController.create,
        },
        sumgreySourceGet: {
            ...server,
            route: 'GET /api/sumgrey/sources/:sourceId',
            handler: sumgreySourcesController.get,
        },
        sumgreySourceUpdate: {
            ...server,
            route: 'POST /api/sumgrey/sources/:sourceId',
            handler: sumgreySourcesController.update,
        },
        sumgreySourceRefresh: {
            ...server,
            route: 'POST /api/sumgrey/sources/:sourceId/refresh',
            handler: sumgreySourcesController.refresh,
        },
        sumgreySourceFilePreview: {
            ...server,
            route: 'POST /api/sumgrey/sources/:sourceId/preview',
            handler: sumgreySourcesController.sourcePreview,
        },
        sumgreySourceAddSheets: {
            ...server,
            route: 'POST /api/sumgrey/sources/:sourceId/sheets',
            handler: sumgreySourcesController.addSheets,
        },
        sumgreySourceRemoveSheet: {
            ...server,
            route: 'POST /api/sumgrey/sources/:sourceId/sheets/remove',
            handler: sumgreySourcesController.removeSheet,
        },
        sumgreySourceReplaceFile: {
            ...server,
            route: 'POST /api/sumgrey/sources/:sourceId/replace',
            handler: sumgreySourcesController.replaceFile,
        },
        sumgreySourceCreateDataset: {
            ...server,
            route: 'POST /api/sumgrey/sources/:sourceId/datasets',
            handler: sumgreySourcesController.createDataset,
        },

        // Sumgrey Data: integrations (Google service account)
        sumgreyIntegrationsStatus: {
            ...server,
            route: 'GET /api/sumgrey/integrations/status',
            handler: sumgreySourcesController.integrationsStatus,
        },
        sumgreyIntegrationsGet: {
            ...server,
            route: 'GET /api/sumgrey/integrations/settings',
            handler: sumgreySourcesController.getIntegrations,
        },
        sumgreyIntegrationsSave: {
            ...server,
            route: 'POST /api/sumgrey/integrations/settings',
            handler: sumgreySourcesController.saveIntegrations,
        },
        sumgreyIntegrationsTest: {
            ...server,
            route: 'POST /api/sumgrey/integrations/test',
            handler: sumgreySourcesController.testIntegrations,
        },

        // Sumgrey Data: AI assistant
        sumgreyAiStatus: {
            ...server,
            route: 'GET /api/sumgrey/ai/status',
            handler: sumgreyAiController.status,
        },
        sumgreyAiGetSettings: {
            ...server,
            route: 'GET /api/sumgrey/ai/settings',
            handler: sumgreyAiController.getSettings,
        },
        sumgreyAiSaveSettings: {
            ...server,
            route: 'POST /api/sumgrey/ai/settings',
            handler: sumgreyAiController.saveSettings,
        },
        sumgreyAiTest: {
            ...server,
            route: 'POST /api/sumgrey/ai/test',
            handler: sumgreyAiController.test,
        },
        sumgreyAiWorkbooks: {
            ...server,
            route: 'GET /api/sumgrey/ai/workbooks',
            handler: sumgreyAiController.workbooks,
        },
        sumgreyAiSaveChart: {
            ...server,
            route: 'POST /api/sumgrey/ai/charts',
            handler: sumgreyAiController.saveChart,
        },
        sumgreyAiListChats: {
            ...server,
            route: 'GET /api/sumgrey/ai/chats',
            handler: sumgreyAiController.listChats,
        },
        sumgreyAiSaveChat: {
            ...server,
            route: 'POST /api/sumgrey/ai/chats',
            handler: sumgreyAiController.saveChat,
        },
        sumgreyAiGetChat: {
            ...server,
            route: 'GET /api/sumgrey/ai/chats/:chatId',
            handler: sumgreyAiController.getChat,
        },
        sumgreyAiDeleteChat: {
            ...server,
            route: 'DELETE /api/sumgrey/ai/chats/:chatId',
            handler: sumgreyAiController.deleteChat,
        },
        sumgreyAiChat: {
            ...server,
            route: 'POST /api/sumgrey/ai/chat',
            handler: sumgreyAiController.chat,
        },
        sumgreyAiInsight: {
            ...server,
            route: 'POST /api/sumgrey/ai/insight',
            handler: sumgreyAiController.insight,
        },

        getNavigate: getConfiguredRoute('navigate', {...ui, route: 'GET /navigate/:entryId'}),

        getEntry: getConfiguredRoute('dl-main', {...ui, route: 'GET  /:entryId'}),
        getNewWizard: getConfiguredRoute('dl-main', {...ui, route: 'GET  /:entryId/new/wizard'}),
        getWidget: getConfiguredRoute('dl-main', {...ui, route: 'GET  /:entryId/:widgetId'}),

        getRoot: getConfiguredRoute('dl-main', {...ui, route: 'GET /'}),

        getEditorAll: getConfiguredRoute('dl-main', {...ui, route: 'GET /editor*'}),

        getSql: {
            handler: (_req: Request, res: Response) => {
                res.redirect(`/ql`);
            },
            beforeAuth,
            afterAuth,
            route: 'GET /sql',
        },

        // Path to UI ql Charts
        getQlEntry: getConfiguredRoute('dl-main', {...ui, route: 'GET /ql/:entryId'}),
        getQlNew: getConfiguredRoute('dl-main', {...ui, route: 'GET /ql/new'}),
        getQlNnewMonitoringql: getConfiguredRoute('dl-main', {
            ...ui,
            route: 'GET /ql/new/monitoringql',
        }),
        getQlNewSql: getConfiguredRoute('dl-main', {...ui, route: 'GET /ql/new/sql'}),
        getQlNewPromql: getConfiguredRoute('dl-main', {...ui, route: 'GET /ql/new/promql'}),
        getEntrNewQl: getConfiguredRoute('dl-main', {...ui, route: 'GET  /:entryId/new/ql'}),
    };

    return routes;
}

function getChartsRoutes({
    chartsEngine,
    beforeAuth,
    afterAuth,
}: {
    chartsEngine?: ChartsEngine;
    beforeAuth: AppMiddleware[];
    afterAuth: AppMiddleware[];
}) {
    if (!chartsEngine) {
        return {};
    }

    const routes: Record<string, ExtendedAppRouteDescription> = {
        // Routes from Charts Engine
        postApiRun: {
            beforeAuth,
            afterAuth,
            route: 'POST /api/run',
            handler: chartsEngine.controllers.run,
        },
        postApiExport: {
            beforeAuth,
            afterAuth,
            route: 'POST /api/export',
            handler: chartsEngine.controllers.export,
        },

        getApiPrivateConfig: {
            beforeAuth,
            afterAuth,
            route: 'GET  /api/private/config',
            handler: chartsEngine.controllers.config,
        },

        // Routes for charts
        postApiChartsV1Charts: {
            beforeAuth,
            afterAuth,
            route: 'POST /api/charts/v1/charts',
            handler: chartsEngine.controllers.charts.create,
        },
        getApiChartsV1ChartsEntryByKey: {
            beforeAuth,
            afterAuth,
            route: 'GET /api/charts/v1/charts/entryByKey',
            handler: chartsEngine.controllers.charts.entryByKey,
        },
        getApiChartsV1ChartsEntry: {
            beforeAuth,
            afterAuth,
            route: 'GET /api/charts/v1/charts/:entryId',
            handler: chartsEngine.controllers.charts.get,
        },
        postApiChartsV1ChartsEntry: {
            beforeAuth,
            afterAuth,
            route: 'POST /api/charts/v1/charts/:entryId',
            handler: chartsEngine.controllers.charts.update,
        },
        deleteApiChartsV1ChartsEntry: {
            beforeAuth,
            afterAuth,
            route: 'DELETE /api/charts/v1/charts/:entryId',
            handler: chartsEngine.controllers.charts.delete,
        },
    };

    // Apply routes from plugins
    applyPluginRoutes({chartsEngine, routes, beforeAuth, afterAuth});

    return routes;
}
