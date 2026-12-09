import type {Request, Response} from '@gravity-ui/expresskit';
import type {AppContext} from '@gravity-ui/nodekit';
import jwt from 'jsonwebtoken';

import {UserRole} from '../../../shared/components/auth/constants/role';
import {
    TENANT_ID_HEADER,
    US_DYNAMIC_MASTER_TOKEN_HEADER,
    US_MASTER_TOKEN_HEADER,
} from '../../../shared/constants/header';
import {getAuthArgs} from '../../../shared/schema/gateway-utils';
import {registry} from '../../registry';
import type {DatalensGatewaySchemas} from '../../types/gateway';
import Utils from '../../utils';
import {getAuthHeadersUSPrivate} from '../gateway-auth-helpers/us-auth-helpers';

// Helpers shared by the Sumgrey Data server features (uploads, open data, AI assistant).

export class SumgreyError extends Error {
    status: number;
    code: string;

    constructor(status: number, code: string, message?: string) {
        super(message || code);
        this.status = status;
        this.code = code;
    }
}

export function getUserRoles(req: Request): string[] {
    return req.ctx.get('user')?.roles ?? [];
}

export function isAdmin(req: Request) {
    if (!req.ctx.config.isAuthEnabled) {
        return true;
    }

    return getUserRoles(req).includes(UserRole.Admin);
}

export function canEdit(req: Request) {
    if (!req.ctx.config.isAuthEnabled) {
        return true;
    }

    const roles = getUserRoles(req);

    return [UserRole.Admin, UserRole.Editor, UserRole.Creator].some((role) => roles.includes(role));
}

export function assertCanEdit(req: Request) {
    if (!canEdit(req)) {
        throw new SumgreyError(403, 'FORBIDDEN', 'Your role can only view content');
    }
}

export function assertAdmin(req: Request) {
    if (!isAdmin(req)) {
        throw new SumgreyError(403, 'FORBIDDEN', 'Only administrators can do this');
    }
}

// Gateway calls on behalf of the current user: permissions are those of the user.
export function getGateway(req: Request, res: Response) {
    const {gatewayApi} = registry.getGatewayApi<DatalensGatewaySchemas>();

    return {
        api: gatewayApi,
        base: {
            ctx: req.ctx,
            headers: Utils.pickHeaders(req),
            authArgs: getAuthArgs(req, res),
            requestId: req.id,
        },
    };
}

type MetaCall = {method?: string; path: string; body?: unknown; timeoutMs?: number};

const META_TIMEOUT_MS = 2 * 60 * 1000;

async function callMeta<T>(
    ctx: AppContext,
    headers: Record<string, string>,
    {method = 'GET', path, body, timeoutMs = META_TIMEOUT_MS}: MetaCall,
): Promise<T> {
    let response: globalThis.Response;

    try {
        response = await fetch(`${ctx.config.endpoints.api.us}${path}`, {
            method,
            headers: {'content-type': 'application/json', ...headers},
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (error) {
        ctx.logError('SUMGREY_META_UNREACHABLE', error, {path});
        throw new SumgreyError(502, 'META_UNREACHABLE', 'The metadata service did not answer');
    }

    const text = await response.text();
    let data: unknown = null;

    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = {message: text};
    }

    if (!response.ok) {
        const message = (data as {message?: string} | null)?.message || response.statusText;
        ctx.logError('SUMGREY_META_CALL_FAILED', new Error(message), {
            path,
            status: response.status,
        });
        throw new SumgreyError(response.status, 'META_ERROR', message);
    }

    return data as T;
}

// Calls a private route of the meta service (the web server is its only caller).
export async function callMetaPrivate<T>(req: Request, res: Response, call: MetaCall): Promise<T> {
    const {getAuthArgsUSPrivate} = registry.common.auth.getAll();
    const authHeaders = getAuthHeadersUSPrivate({
        authArgs: getAuthArgsUSPrivate(req, res),
    } as Parameters<typeof getAuthHeadersUSPrivate>[0]);

    return callMeta<T>(
        req.ctx,
        {
            'x-request-id': req.id,
            ...(res.locals.currentTenantId
                ? {[TENANT_ID_HEADER]: String(res.locals.currentTenantId)}
                : {}),
            ...(authHeaders as Record<string, string>),
        },
        call,
    );
}

let systemToken: {value: string; expiresAt: number} | null = null;

// Same credentials as the requests of the users (the master token, or a dynamic token signed with
// the private key of the installation), for the work done without a request: the refresh of the
// connections to spreadsheets.
function getSystemAuthHeaders(ctx: AppContext): Record<string, string> {
    // the master token first: it is what the requests of the users send to meta
    if (ctx.config.usMasterToken) {
        return {[US_MASTER_TOKEN_HEADER]: String(ctx.config.usMasterToken)};
    }

    const privateKey = ctx.config.usDynamicMasterTokenPrivateKey as string | undefined;
    if (privateKey) {
        const now = Math.floor(Date.now() / 1000);
        if (!systemToken || systemToken.expiresAt - 300 < now) {
            const expiresAt = now + 3600;
            systemToken = {
                value: jwt.sign({serviceId: 'ui', iat: now, exp: expiresAt}, privateKey, {
                    algorithm: 'RS256',
                }),
                expiresAt,
            };
        }
        return {[US_DYNAMIC_MASTER_TOKEN_HEADER]: systemToken.value};
    }

    return {};
}

export function callMetaSystem<T>(ctx: AppContext, call: MetaCall): Promise<T> {
    return callMeta<T>(ctx, getSystemAuthHeaders(ctx), call);
}

// Sends an error as JSON, with the message of a gateway or meta error when there is one.
export function sendError(req: Request, res: Response, error: unknown) {
    const gatewayError = error as {
        error?: {status?: number; message?: string; code?: string; details?: unknown};
    };

    if (error instanceof SumgreyError) {
        res.status(error.status).send({code: error.code, message: error.message});
        return;
    }

    if (gatewayError?.error?.status) {
        res.status(gatewayError.error.status).send({
            code: gatewayError.error.code || 'GATEWAY_ERROR',
            message: gatewayError.error.message,
        });
        return;
    }

    req.ctx.logError('SUMGREY_ERROR', error);
    res.status(500).send({code: 'INTERNAL_ERROR', message: (error as Error)?.message});
}

// Entry names accept letters (accents included), digits, spaces and a few symbols, and must
// start and end with a letter or digit (same rule as the meta service).
const NAME_FORBIDDEN = /[^\wÀ-ÖØ-öø-ÿĀ-ž@()%.,:;'·| \-–—$*&?!¿¡]/g;

export function toEntryName(title: string, fallback = 'Datos') {
    const name = title
        // symbols names do not accept, written in letters: "€/m²" becomes "EUR por m2"
        .replace(/\s*\/\s*m[²2](?![\wÀ-ž])/g, ' por m2')
        .replace(/€/g, 'EUR')
        .replace(/£/g, 'GBP')
        .replace(/²/g, '2')
        .replace(/³/g, '3')
        .replace(/º/g, 'o')
        .replace(/ª/g, 'a')
        .replace(/[/\\]/g, '-')
        .replace(NAME_FORBIDDEN, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[^\wÀ-ÖØ-öø-ÿĀ-ž@()%¿¡]+|[^\wÀ-ÖØ-öø-ÿĀ-ž@()%?!]+$/g, '')
        .trim()
        .slice(0, 120)
        .trim();

    return name || fallback;
}

export function getErrorMessage(error: unknown) {
    const gatewayError = error as {error?: {message?: string}};

    return gatewayError?.error?.message || (error as Error)?.message || String(error);
}
