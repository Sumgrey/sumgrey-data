import type {AppConfig} from '@gravity-ui/nodekit';

import type {AppEnvironment} from '../../../shared';
import {
    AppInstallation,
    CSP_HEADER,
    CSP_REPORT_TO_HEADER,
    DL_CONTEXT_HEADER,
    Language,
    PALETTE_ID,
    US_DYNAMIC_MASTER_TOKEN_HEADER,
    US_MASTER_TOKEN_HEADER,
    isTrueArg,
} from '../../../shared';
import {UserRole} from '../../../shared/components/auth/constants/role';
import {resolveSource} from '../../../shared/endpoints/sources';
import type {SourceConfig} from '../../components/charts-engine/types';
import {SERVICE_NAME_DATALENS} from '../../constants';
import {getEnvCert} from '../../utils/env-utils';
import controlDashChartTemplate from '../shared/control-dash-chart-template';
import datalensChartTemplate from '../shared/datalens-chart-template';
import qlChartTemplate from '../shared/ql-chart-template';

const sensitiveHeaders = [
    CSP_HEADER,
    CSP_REPORT_TO_HEADER,
    US_DYNAMIC_MASTER_TOKEN_HEADER,
    US_MASTER_TOKEN_HEADER,
];

export default {
    // DATALENS MODE
    serviceName: SERVICE_NAME_DATALENS,

    expressCookieSecret: process.env.COOKIE_SECRET,

    appAuthPolicy: 'required',
    runResponseWhitelist: [
        'sourceId',
        'sourceType',
        'body',
        'status',
        'latency',
        'size',
        'data',
        'datasetId',
        'code',
        'details',
    ],

    regionalEnvConfig: {
        // SG_DEFAULT_LANG lets each installation choose the default UI language (en | es).
        defaultLang: process.env.SG_DEFAULT_LANG === Language.En ? Language.En : Language.Es,
        allowLanguages: [Language.Es, Language.En],
    },

    appLangQueryParamName: '_lang',

    expressBodyParserRawConfig: {
        type: 'multipart/form-data',
        limit: '21mb',
    },
    usMasterToken: process.env.US_MASTER_TOKEN || 'fake-us-master-token',
    usDynamicMasterTokenPrivateKey: getEnvCert(process.env.US_DYNAMIC_MASTER_TOKEN_PRIVATE_KEY),

    // CHARTS MODE

    allowBodyConfig: true,

    chartTemplates: {
        ql: qlChartTemplate,
        datalens: datalensChartTemplate,
        control_dash: controlDashChartTemplate,
    },

    getSourcesByEnv: (env: AppEnvironment): Record<string, SourceConfig> => {
        const sources = resolveSource(AppInstallation.Opensource, env);

        return {
            bi: {
                dataEndpoint: sources.bi,
                passedCredentials: {},
                description: {
                    title: {
                        en: 'Sumgrey Data BI',
                        es: 'Sumgrey Data BI',
                    },
                },
            },
            bi_connections: {
                dataEndpoint: sources.bi_connections,
                passedCredentials: {},
                description: {
                    title: {
                        en: 'Sumgrey Data BI Connections',
                        es: 'Sumgrey Data BI Connections',
                    },
                },
            },
            bi_datasets: {
                dataEndpoint: sources.bi_datasets,
                passedCredentials: {},
                description: {
                    title: {
                        en: 'Sumgrey Data BI Datasets',
                        es: 'Sumgrey Data BI Datasets',
                    },
                },
            },
            bi_datasets_embed: {
                dataEndpoint: sources.bi_datasets_embed,
                passedCredentials: {},
                description: {
                    title: {
                        en: 'Sumgrey Data BI Datasets Embed',
                        es: 'Sumgrey Data BI Datasets Embed',
                    },
                },
            },
            bi_connections_embed: {
                dataEndpoint: sources.bi_connections_embed,
                passedCredentials: {},
                description: {
                    title: {
                        en: 'Sumgrey Data BI Connections Embed',
                        es: 'Sumgrey Data BI Connections Embed',
                    },
                },
            },
            us_color_palettes: {
                description: {
                    title: {
                        en: 'US color palettes',
                        es: 'US color palettes',
                    },
                },
                dataEndpoint: `${process.env.US_ENDPOINT || sources.us}/v1/color-palettes`,
                passedCredentials: {},
            },
        };
    },

    redis: null,

    iamResources: {
        collection: {
            roles: {
                admin: 'datalens.collections.admin',
                editor: 'datalens.collections.editor',
                viewer: 'datalens.collections.viewer',
                limitedViewer: 'datalens.collections.limitedViewer',
                entryBindingCreator: 'datalens.collections.entryBindingCreator',
                limitedEntryBindingCreator: 'datalens.collections.limitedEntryBindingCreator',
            },
        },
        workbook: {
            roles: {
                admin: 'datalens.workbooks.admin',
                editor: 'datalens.workbooks.editor',
                viewer: 'datalens.workbooks.viewer',
                limitedViewer: 'datalens.workbooks.limitedViewer',
            },
        },
        sharedEntry: {
            roles: {
                admin: 'datalens.sharedEntries.admin',
                editor: 'datalens.sharedEntries.editor',
                viewer: 'datalens.sharedEntries.viewer',
                limitedViewer: 'datalens.sharedEntries.limitedViewer',
                entryBindingCreator: 'datalens.sharedEntries.entryBindingCreator',
                limitedEntryBindingCreator: 'datalens.sharedEntries.limitedEntryBindingCreator',
            },
        },
    },

    orderedAuthRoles: [UserRole.Admin, UserRole.Editor, UserRole.Viewer],

    chartsEngineConfig: {
        secrets: {},
        enableTelemetry: true,
        usEndpointPostfix: '',
        dataFetcherProxiedHeaders: [DL_CONTEXT_HEADER],
    },

    // Sumgrey Data never loads chart or map libraries from third-party CDNs: the commercial
    // charts library and the vendor map plugin stay disabled. Charts are drawn with the bundled
    // open-source renderer and maps with MapLibre GL JS. The default basemap is bundled too;
    // SG_MAP_STYLE_URL can point to any MapLibre style (for example a self-hosted one or
    // OpenFreeMap), and SG_MAP_STYLE_URL_DARK to the one used with the dark theme.
    chartkitSettings: {
        highcharts: {
            enabled: false,
        },
        yandexMap: {
            enabled: false,
        },
        maps: {
            enabled: process.env.SG_MAPS_ENABLED !== 'false',
            styleUrl: process.env.SG_MAP_STYLE_URL || undefined,
            styleUrlDark: process.env.SG_MAP_STYLE_URL_DARK || undefined,
        },
    },
    defaultColorPaletteId: PALETTE_ID.DEFAULT_20,

    appSensitiveKeys: sensitiveHeaders,
    appSensitiveHeaders: sensitiveHeaders,

    // auth
    isAuthEnabled: isTrueArg(process.env.AUTH_ENABLED),
    authTokenPublicKey: getEnvCert(process.env.AUTH_TOKEN_PUBLIC_KEY),
    authManageLocalUsersDisabled: isTrueArg(process.env.AUTH_MANAGE_LOCAL_USERS_DISABLED),
    authSignupDisabled: isTrueArg(process.env.AUTH_SIGNUP_DISABLED),
    authCookieName: process.env.AUTH_COOKIE_NAME,

    apiPrefix: '/api',
} satisfies Partial<AppConfig>;
