import type {Request, Response} from '@gravity-ui/expresskit';

import {SumgreyError, callMetaPrivate} from '../common';

import type {AiConfig, AiProvider} from './providers';
import {DEFAULT_MODELS} from './providers';

// Where the assistant's provider comes from:
// - SG_AI_PROVIDER / SG_AI_MODEL / SG_AI_API_KEY / SG_AI_BASE_URL in the environment: they win
//   and lock the settings page;
// - otherwise, Settings → AI, stored by the meta service with the key encrypted.
// Without either the assistant is off. Nothing is hardcoded.

export const AI_PROVIDERS: AiProvider[] = ['openai', 'anthropic', 'gemini'];

type StoredSettings = {
    enabled: boolean;
    provider: AiProvider | null;
    model: string | null;
    baseUrl: string | null;
    hasApiKey: boolean;
    apiKey?: string;
    updatedAt: string | null;
    updatedBy: string | null;
};

export type AiSettingsView = {
    enabled: boolean;
    provider: AiProvider | null;
    model: string | null;
    baseUrl: string | null;
    hasApiKey: boolean;
    locked: boolean;
    updatedAt: string | null;
};

export type AiStatus = {
    enabled: boolean;
    provider: AiProvider | null;
    model: string | null;
};

function getEnvConfig(): AiConfig | null {
    const provider = (process.env.SG_AI_PROVIDER || '').trim().toLowerCase() as AiProvider;

    if (!provider) {
        return null;
    }

    if (!AI_PROVIDERS.includes(provider)) {
        throw new SumgreyError(
            500,
            'AI_NOT_CONFIGURED',
            `SG_AI_PROVIDER "${provider}" is not supported`,
        );
    }

    return {
        provider,
        model: (process.env.SG_AI_MODEL || '').trim() || DEFAULT_MODELS[provider],
        apiKey: (process.env.SG_AI_API_KEY || '').trim(),
        baseUrl: (process.env.SG_AI_BASE_URL || '').trim() || null,
    };
}

export function isAiLockedByEnv() {
    return Boolean((process.env.SG_AI_PROVIDER || '').trim());
}

async function getStoredSettings(req: Request, res: Response, withSecret: boolean) {
    return callMetaPrivate<StoredSettings>(req, res, {
        path: `/private/sumgrey/ai-settings${withSecret ? '?withSecret=true' : ''}`,
    });
}

// A key is required, except for OpenAI-compatible local servers (Ollama, vLLM) set by base URL.
function isUsable(config: Partial<AiConfig>) {
    return Boolean(
        config.provider &&
            config.model &&
            (config.apiKey || (config.provider === 'openai' && config.baseUrl)),
    );
}

export async function getAiConfig(req: Request, res: Response): Promise<AiConfig> {
    const envConfig = getEnvConfig();

    if (envConfig) {
        if (!isUsable(envConfig)) {
            throw new SumgreyError(400, 'AI_NOT_CONFIGURED', 'SG_AI_API_KEY is missing');
        }
        return envConfig;
    }

    const stored = await getStoredSettings(req, res, true);
    const config = {
        provider: stored.provider ?? undefined,
        model: stored.model || (stored.provider ? DEFAULT_MODELS[stored.provider] : undefined),
        apiKey: stored.apiKey ?? '',
        baseUrl: stored.baseUrl,
    };

    if (!stored.enabled || !isUsable(config)) {
        throw new SumgreyError(
            400,
            'AI_NOT_CONFIGURED',
            'The AI assistant is not configured. An administrator can set it up in Settings → AI.',
        );
    }

    return config as AiConfig;
}

export async function getAiStatus(req: Request, res: Response): Promise<AiStatus> {
    const envConfig = getEnvConfig();

    if (envConfig) {
        return {
            enabled: isUsable(envConfig),
            provider: envConfig.provider,
            model: envConfig.model,
        };
    }

    const stored = await getStoredSettings(req, res, false);
    const model = stored.model || (stored.provider ? DEFAULT_MODELS[stored.provider] : null);

    return {
        enabled: Boolean(
            stored.enabled &&
                stored.provider &&
                (stored.hasApiKey || (stored.provider === 'openai' && stored.baseUrl)),
        ),
        provider: stored.provider,
        model,
    };
}

export async function getAiSettingsView(req: Request, res: Response): Promise<AiSettingsView> {
    const envConfig = getEnvConfig();

    if (envConfig) {
        return {
            enabled: isUsable(envConfig),
            provider: envConfig.provider,
            model: envConfig.model,
            baseUrl: envConfig.baseUrl ?? null,
            hasApiKey: Boolean(envConfig.apiKey),
            locked: true,
            updatedAt: null,
        };
    }

    const stored = await getStoredSettings(req, res, false);

    return {
        enabled: stored.enabled,
        provider: stored.provider,
        model: stored.model,
        baseUrl: stored.baseUrl,
        hasApiKey: stored.hasApiKey,
        locked: false,
        updatedAt: stored.updatedAt,
    };
}

export type SaveAiSettingsArgs = {
    enabled?: boolean;
    provider?: AiProvider | null;
    model?: string | null;
    baseUrl?: string | null;
    apiKey?: string | null;
};

export async function saveAiSettings(req: Request, res: Response, args: SaveAiSettingsArgs) {
    if (isAiLockedByEnv()) {
        throw new SumgreyError(
            409,
            'AI_LOCKED',
            'The AI provider is set by environment variables (SG_AI_*) and cannot be changed here',
        );
    }

    if (args.provider && !AI_PROVIDERS.includes(args.provider)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Unknown provider');
    }

    if (args.baseUrl && !/^https?:\/\/[^\s]+$/i.test(args.baseUrl)) {
        throw new SumgreyError(
            400,
            'BAD_REQUEST',
            'The base URL must start with http:// or https://',
        );
    }

    await callMetaPrivate(req, res, {
        method: 'POST',
        path: '/private/sumgrey/ai-settings',
        body: {...args, updatedBy: req.ctx.get('user')?.userId ?? null},
    });

    return getAiSettingsView(req, res);
}

// Settings to test: the stored ones, with the values the admin is editing on top.
export async function getConfigForTest(
    req: Request,
    res: Response,
    draft: SaveAiSettingsArgs,
): Promise<AiConfig> {
    if (isAiLockedByEnv()) {
        return getAiConfig(req, res);
    }

    const stored = await getStoredSettings(req, res, true);
    const provider = (draft.provider ?? stored.provider) as AiProvider | null;

    if (!provider) {
        throw new SumgreyError(400, 'AI_NOT_CONFIGURED', 'Choose a provider');
    }

    const config = {
        provider,
        model: draft.model || stored.model || DEFAULT_MODELS[provider],
        apiKey: draft.apiKey || (provider === stored.provider ? stored.apiKey ?? '' : ''),
        baseUrl: draft.baseUrl === undefined ? stored.baseUrl : draft.baseUrl,
    };

    if (!isUsable(config)) {
        throw new SumgreyError(400, 'AI_NOT_CONFIGURED', 'Enter the API key');
    }

    return config;
}
