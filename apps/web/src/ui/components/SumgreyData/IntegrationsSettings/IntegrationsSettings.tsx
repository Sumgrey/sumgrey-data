import React from 'react';

import {dateTime} from '@gravity-ui/date-utils';
import {ArrowUpFromLine} from '@gravity-ui/icons';
import {
    Alert,
    Button,
    ClipboardButton,
    Icon,
    Label,
    Loader,
    Text,
    TextArea,
} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import type {IntegrationsSettings as Settings} from '../sources';
import {
    SOURCE_ICONS,
    getIntegrationsSettings,
    getSourceErrorMessage,
    saveGoogleServiceAccount,
    testIntegrations,
} from '../sources';

import './IntegrationsSettings.scss';

const b = block('sg-integrations-settings');
const i18n = I18n.keyset('sumgrey-data');

type Message = {theme: 'success' | 'danger'; text: string} | null;

// Settings → Integrations (administrators): the Google service account that reads private
// spreadsheets. The key is sent once and never comes back to the browser.
export function IntegrationsSettings() {
    const fileRef = React.useRef<HTMLInputElement>(null);
    const [settings, setSettings] = React.useState<Settings | null>(null);
    const [loadError, setLoadError] = React.useState('');
    const [editing, setEditing] = React.useState(false);
    const [keyText, setKeyText] = React.useState('');
    const [pending, setPending] = React.useState<'save' | 'test' | 'remove' | null>(null);
    const [message, setMessage] = React.useState<Message>(null);

    React.useEffect(() => {
        getIntegrationsSettings()
            .then(setSettings)
            .catch((error) => setLoadError(getSourceErrorMessage(error)));
    }, []);

    if (loadError) {
        return <Alert theme="danger" message={loadError} />;
    }

    if (!settings) {
        return <Loader size="m" />;
    }

    const google = settings.google;
    const showForm = editing || !google.configured;

    const run = async (kind: 'save' | 'test' | 'remove', action: () => Promise<Message>) => {
        setPending(kind);
        setMessage(null);
        try {
            setMessage(await action());
        } catch (error) {
            setMessage({theme: 'danger', text: getSourceErrorMessage(error)});
        } finally {
            setPending(null);
        }
    };

    const handleSave = () =>
        run('save', async () => {
            const saved = await saveGoogleServiceAccount(keyText.trim());
            setSettings(saved);
            setKeyText('');
            setEditing(false);
            return {theme: 'success', text: i18n('integrations_saved')};
        });

    const handleTest = () =>
        run('test', async () => {
            await testIntegrations();
            return {theme: 'success', text: i18n('integrations_test-ok')};
        });

    const handleRemove = () =>
        run('remove', async () => {
            setSettings(await saveGoogleServiceAccount(null));
            return {theme: 'success', text: i18n('integrations_removed')};
        });

    const handleFile = async (file?: File | null) => {
        if (file) {
            setKeyText(await file.text());
        }
    };

    return (
        <div className={b()}>
            <Text as="h3" variant="subheader-3">
                {i18n('integrations_title')}
            </Text>
            <Text as="p" color="secondary" className={b('description')}>
                {i18n('integrations_description')}
            </Text>

            <div className={b('card')}>
                <div className={b('card-header')}>
                    <Icon data={SOURCE_ICONS.gsheets} size={32} />
                    <div className={b('card-title')}>
                        <Text variant="subheader-2">{i18n('integrations_google-title')}</Text>
                        <Text color="secondary">{i18n('integrations_google-description')}</Text>
                    </div>
                    {google.configured ? (
                        <Label theme="success">{i18n('integrations_configured')}</Label>
                    ) : (
                        <Label theme="unknown">{i18n('integrations_not-configured')}</Label>
                    )}
                </div>

                {google.configured && google.email && (
                    <div className={b('account')}>
                        <Text variant="subheader-1">{i18n('integrations_google-email')}</Text>
                        <div className={b('email')}>
                            <Text variant="code-1">{google.email}</Text>
                            <ClipboardButton
                                text={google.email}
                                size="s"
                                tooltipInitialText={i18n('button_copy')}
                                tooltipSuccessText={i18n('button_copied')}
                            />
                        </div>
                        <Text color="secondary">{i18n('integrations_google-share')}</Text>
                        {google.updatedAt && (
                            <Text color="secondary" variant="caption-2">
                                {i18n('integrations_updated', {
                                    time: dateTime({input: google.updatedAt}).format('LLL'),
                                })}
                            </Text>
                        )}
                    </div>
                )}

                {showForm ? (
                    <div className={b('form')}>
                        <Text variant="subheader-1">{i18n('integrations_google-key')}</Text>
                        <Text color="secondary">{i18n('integrations_google-key-hint')}</Text>
                        <TextArea
                            value={keyText}
                            onUpdate={setKeyText}
                            minRows={6}
                            maxRows={12}
                            placeholder={i18n('integrations_google-key-placeholder')}
                            disabled={Boolean(pending)}
                            controlProps={{spellCheck: false, autoComplete: 'off'}}
                        />
                        <div className={b('actions')}>
                            <Button
                                view="action"
                                loading={pending === 'save'}
                                disabled={!keyText.trim() || Boolean(pending)}
                                onClick={handleSave}
                            >
                                {i18n('integrations_save')}
                            </Button>
                            <Button
                                disabled={Boolean(pending)}
                                onClick={() => fileRef.current?.click()}
                            >
                                <Icon data={ArrowUpFromLine} size={16} />
                                {i18n('integrations_load-file')}
                            </Button>
                            {google.configured && (
                                <Button
                                    view="flat"
                                    disabled={Boolean(pending)}
                                    onClick={() => {
                                        setEditing(false);
                                        setKeyText('');
                                    }}
                                >
                                    {i18n('button_cancel')}
                                </Button>
                            )}
                            <input
                                ref={fileRef}
                                type="file"
                                accept=".json,application/json"
                                className={b('input')}
                                onChange={(event) => {
                                    handleFile(event.target.files?.[0]);
                                    event.target.value = '';
                                }}
                            />
                        </div>
                    </div>
                ) : (
                    <div className={b('actions')}>
                        <Button
                            loading={pending === 'test'}
                            disabled={Boolean(pending)}
                            onClick={handleTest}
                        >
                            {i18n('integrations_test')}
                        </Button>
                        <Button disabled={Boolean(pending)} onClick={() => setEditing(true)}>
                            {i18n('integrations_change-key')}
                        </Button>
                        <Button
                            view="outlined-danger"
                            loading={pending === 'remove'}
                            disabled={Boolean(pending)}
                            onClick={handleRemove}
                        >
                            {i18n('integrations_remove')}
                        </Button>
                    </div>
                )}

                {message && <Alert theme={message.theme} message={message.text} />}
            </div>

            <Alert
                theme="info"
                title={i18n('integrations_microsoft-title')}
                message={i18n('integrations_microsoft-text')}
            />
        </div>
    );
}

export default IntegrationsSettings;
