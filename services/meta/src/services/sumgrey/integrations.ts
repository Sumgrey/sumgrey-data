import {AppContext} from '@gravity-ui/nodekit';

import {queryPrimary, queryReplica} from '../../db';
import {
    InstallationSetting,
    InstallationSettingColumn,
} from '../../db/models/new/installation-setting';
import {decryptSecret, encryptSecret} from '../../utils/secrets';

// Integrations of the installation (Sumgrey Data), stored in installation_settings under the
// "integrations" name. Today: the Google service account that reads private spreadsheets. Its
// key is stored encrypted and only returned decrypted to the web server. The web server checks
// that the user is an administrator.
const SETTING_NAME = 'integrations';

type StoredIntegrations = {
    googleServiceAccount: string | null; // encrypted JSON key
    googleClientEmail: string | null;
    updatedBy: string | null;
};

export type Integrations = Omit<StoredIntegrations, 'googleServiceAccount'> & {
    hasGoogleServiceAccount: boolean;
    googleServiceAccount?: string;
    updatedAt: string | null;
};

const EMPTY: StoredIntegrations = {
    googleServiceAccount: null,
    googleClientEmail: null,
    updatedBy: null,
};

async function readRow(primary: boolean) {
    const query = primary ? queryPrimary(InstallationSetting) : queryReplica(InstallationSetting);
    return query
        .where({[InstallationSettingColumn.Name]: SETTING_NAME})
        .first()
        .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);
}

function toPublic(
    stored: StoredIntegrations,
    updatedAt: string | null,
    withSecret: boolean,
    ctx: AppContext,
): Integrations {
    const {googleServiceAccount, ...rest} = stored;
    const result: Integrations = {
        ...rest,
        hasGoogleServiceAccount: Boolean(googleServiceAccount),
        updatedAt,
    };

    if (withSecret && googleServiceAccount) {
        try {
            result.googleServiceAccount = decryptSecret(googleServiceAccount);
        } catch (error) {
            ctx.logError('INTEGRATIONS_DECRYPT_FAILED', error);
            result.hasGoogleServiceAccount = false;
        }
    }

    return result;
}

export async function getIntegrations(
    {ctx}: {ctx: AppContext},
    {withSecret = false}: {withSecret?: boolean} = {},
): Promise<Integrations> {
    const row = await readRow(false);
    const stored = {...EMPTY, ...((row?.data as Partial<StoredIntegrations>) ?? {})};

    return toPublic(stored, row?.updatedAt ?? null, withSecret, ctx);
}

export async function updateIntegrations(
    {ctx}: {ctx: AppContext},
    args: {
        // undefined keeps the stored key, null removes it
        googleServiceAccount?: string | null;
        googleClientEmail?: string | null;
        updatedBy?: string | null;
    },
): Promise<Integrations> {
    const row = await readRow(true);
    const next: StoredIntegrations = {
        ...EMPTY,
        ...((row?.data as Partial<StoredIntegrations>) ?? {}),
    };

    if (args.googleServiceAccount !== undefined) {
        next.googleServiceAccount = args.googleServiceAccount
            ? encryptSecret(args.googleServiceAccount)
            : null;
        next.googleClientEmail = args.googleServiceAccount ? args.googleClientEmail ?? null : null;
    }
    if (args.updatedBy !== undefined) {
        next.updatedBy = args.updatedBy;
    }

    // never log the key itself
    ctx.log('UPDATE_INTEGRATIONS', {googleChanged: args.googleServiceAccount !== undefined});

    const data = next as unknown as Record<string, unknown>;
    const now = new Date().toISOString();

    if (row) {
        await queryPrimary(InstallationSetting)
            .where({[InstallationSettingColumn.Name]: SETTING_NAME})
            .patch({data, updatedAt: now})
            .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);
    } else {
        await queryPrimary(InstallationSetting)
            .insert({name: SETTING_NAME, data})
            .timeout(InstallationSetting.DEFAULT_QUERY_TIMEOUT);
    }

    return toPublic(next, now, false, ctx);
}
