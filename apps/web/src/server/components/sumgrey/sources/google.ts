import jwt from 'jsonwebtoken';

import {SumgreyError} from '../common';

import type {Meta} from './meta';
import {getIntegrations} from './meta';

// Google service account of the installation: it reads the private spreadsheets that were shared
// with its email. The key is stored encrypted in meta and only lives in memory here.

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

export type ServiceAccount = {clientEmail: string; privateKey: string; tokenUri: string};

// Checks the JSON key downloaded from Google Cloud and keeps what is needed.
export function parseServiceAccount(json: string): ServiceAccount {
    let data: Record<string, unknown>;

    try {
        data = JSON.parse(json);
    } catch {
        throw new SumgreyError(400, 'GOOGLE_KEY_INVALID', 'The key is not valid JSON');
    }

    const clientEmail = typeof data.client_email === 'string' ? data.client_email : '';
    const privateKey = typeof data.private_key === 'string' ? data.private_key : '';

    if (data.type !== 'service_account' || !clientEmail || !privateKey.includes('PRIVATE KEY')) {
        throw new SumgreyError(
            400,
            'GOOGLE_KEY_INVALID',
            'This is not the JSON key of a Google service account',
        );
    }

    // always Google's token endpoint: the signed key never goes to an address taken from the file
    return {clientEmail, privateKey, tokenUri: TOKEN_URL};
}

let cachedToken: {email: string; value: string; expiresAt: number} | null = null;

export async function getAccessToken(account: ServiceAccount, {force = false} = {}) {
    const now = Math.floor(Date.now() / 1000);

    if (
        !force &&
        cachedToken &&
        cachedToken.email === account.clientEmail &&
        cachedToken.expiresAt - 120 > now
    ) {
        return cachedToken.value;
    }

    let assertion: string;
    try {
        assertion = jwt.sign(
            {
                iss: account.clientEmail,
                scope: SCOPE,
                aud: account.tokenUri,
                iat: now,
                exp: now + 3600,
            },
            account.privateKey,
            {algorithm: 'RS256'},
        );
    } catch {
        throw new SumgreyError(400, 'GOOGLE_KEY_INVALID', 'The private key could not be read');
    }

    let response: globalThis.Response;
    try {
        response = await fetch(account.tokenUri, {
            method: 'POST',
            headers: {'content-type': 'application/x-www-form-urlencoded'},
            body: new URLSearchParams({
                grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                assertion,
            }).toString(),
            signal: AbortSignal.timeout(30000),
        });
    } catch {
        throw new SumgreyError(502, 'GOOGLE_UNREACHABLE', 'Google could not be reached');
    }

    const data = (await response.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        error_description?: string;
        error?: string;
    };

    if (!response.ok || !data.access_token) {
        throw new SumgreyError(
            400,
            'GOOGLE_AUTH_FAILED',
            `Google rejected the service account: ${data.error_description || data.error || response.status}`,
        );
    }

    cachedToken = {
        email: account.clientEmail,
        value: data.access_token,
        expiresAt: now + (data.expires_in || 3600),
    };

    return cachedToken.value;
}

export async function getServiceAccount(meta: Meta): Promise<ServiceAccount | null> {
    const integrations = await getIntegrations(meta, true);

    if (!integrations.hasGoogleServiceAccount || !integrations.googleServiceAccount) {
        return null;
    }

    try {
        return parseServiceAccount(integrations.googleServiceAccount);
    } catch (error) {
        meta.ctx.logError('SUMGREY_GOOGLE_KEY_UNREADABLE', error);
        return null;
    }
}
