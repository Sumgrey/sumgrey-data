import {AppContext} from '@gravity-ui/nodekit';

import {queryPrimary, queryReplica} from '../../db';
import {
    InstallationSetting,
    InstallationSettingColumn,
} from '../../db/models/new/installation-setting';
import {decryptSecret, encryptSecret} from '../../utils/secrets';

// AI assistant settings of the installation, stored in installation_settings under the "ai" name.
// The API key is stored encrypted and only returned decrypted by the private route that the
// web server uses to call the provider. Authorization (admin only) is done by the web server.
const SETTING_NAME = 'ai';

export const AI_PROVIDERS = ['openai', 'anthropic', 'gemini'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

type StoredAiSettings = {
    enabled: boolean;
    provider: AiProvider | null;
    model: string | null;
    baseUrl: string | null;
    apiKey: string | null; // encrypted
    updatedBy: string | null;
};

export type AiSettings = Omit<StoredAiSettings, 'apiKey'> & {
    hasApiKey: boolean;
    apiKey?: string;
    updatedAt: string | null;
};

export type UpdateAiSettingsArgs = {
    enabled?: boolean;
    provider?: AiProvider | null;
    model?: string | null;
    baseUrl?: string | null;
    // undefined keeps the stored key, null or '' removes it
    apiKey?: string | null;
    updatedBy?: string | null;
};

const EMPTY: StoredAiSettings = {
    enabled: false,
    provider: null,
    model: null,
    baseUrl: null,
    apiKey: null,
    updatedBy: null,
};

function toPublic(
    stored: StoredAiSettings,
    updatedAt: string | null,
    withSecret: boolean,
    ctx: AppContext,
): AiSettings {
    const {apiKey, ...rest} = stored;
    const result: AiSettings = {...rest, hasApiKey: Boolean(apiKey), updatedAt};

    if (withSecret && apiKey) {
        try {
            result.apiKey = decryptSecret(apiKey);
        } catch (error) {
            ctx.logError('AI_SETTINGS_DECRYPT_FAILED', error);
            result.hasApiKey = false;
        }
    }

    return result;
}

export async function getAiSettings(
    {ctx}: {ctx: AppContext},
    {withSecret = false}: {withSecret?: boolean} = {},
): Promise<AiSettings> {
    const row = await queryReplica(InstallationSetting)
        .where({[InstallationSettingColumn.Name]: SETTING_NAME})
        .first()
        .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);

    const stored = {...EMPTY, ...((row?.data as Partial<StoredAiSettings>) ?? {})};

    return toPublic(stored, row?.updatedAt ?? null, withSecret, ctx);
}

export async function updateAiSettings(
    {ctx}: {ctx: AppContext},
    args: UpdateAiSettingsArgs,
): Promise<AiSettings> {
    const row = await queryPrimary(InstallationSetting)
        .where({[InstallationSettingColumn.Name]: SETTING_NAME})
        .first()
        .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);

    const current = {...EMPTY, ...((row?.data as Partial<StoredAiSettings>) ?? {})};
    const next: StoredAiSettings = {...current};

    if (args.enabled !== undefined) next.enabled = args.enabled;
    if (args.provider !== undefined) next.provider = args.provider;
    if (args.model !== undefined) next.model = args.model || null;
    if (args.baseUrl !== undefined) next.baseUrl = args.baseUrl || null;
    if (args.updatedBy !== undefined) next.updatedBy = args.updatedBy;
    if (args.apiKey !== undefined) {
        next.apiKey = args.apiKey ? encryptSecret(args.apiKey) : null;
    }

    // never log the key itself
    ctx.log('UPDATE_AI_SETTINGS', {
        enabled: next.enabled,
        provider: next.provider,
        model: next.model,
        apiKeyChanged: args.apiKey !== undefined,
    });

    const data = next as unknown as Record<string, unknown>;
    const saved = row
        ? await queryPrimary(InstallationSetting)
              .where({[InstallationSettingColumn.Name]: SETTING_NAME})
              .patch({data, updatedAt: new Date().toISOString()})
              .returning('*')
              .first()
              .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT)
        : await queryPrimary(InstallationSetting)
              .insert({name: SETTING_NAME, data})
              .returning('*')
              .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);

    const savedRow = (Array.isArray(saved) ? saved[0] : saved) as InstallationSetting | undefined;

    return toPublic(next, savedRow?.updatedAt ?? null, false, ctx);
}
