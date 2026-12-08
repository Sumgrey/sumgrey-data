import React from 'react';

import {Alert, Button, Loader, Select, Switch, Text, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import type {AiProvider, AiSettings as AiSettingsData, AiSettingsDraft, AiTestResult} from '../api';
import {getAiSettings, getApiErrorMessage, saveAiSettings, testAiSettings} from '../api';
import {reloadAiStatus} from '../useAiStatus';

import './AiSettings.scss';

const b = block('sg-ai-settings');
const i18n = I18n.keyset('sumgrey-ai');

type Form = {
    enabled: boolean;
    provider: AiProvider | null;
    model: string;
    baseUrl: string;
    apiKey: string;
    removeKey: boolean;
};

function toForm(settings: AiSettingsData): Form {
    return {
        enabled: settings.enabled,
        provider: settings.provider,
        model: settings.model ?? '',
        baseUrl: settings.baseUrl ?? '',
        apiKey: '',
        removeKey: false,
    };
}

// Service settings → AI (administrators): provider, model and key of the assistant.
export function AiSettings() {
    const [settings, setSettings] = React.useState<AiSettingsData | null>(null);
    const [form, setForm] = React.useState<Form | null>(null);
    const [loadError, setLoadError] = React.useState('');
    const [saving, setSaving] = React.useState(false);
    const [testing, setTesting] = React.useState(false);
    const [message, setMessage] = React.useState<{
        theme: 'success' | 'danger';
        text: string;
    } | null>(null);

    React.useEffect(() => {
        getAiSettings()
            .then((data) => {
                setSettings(data);
                setForm(toForm(data));
            })
            .catch((error) => setLoadError(getApiErrorMessage(error)));
    }, []);

    if (loadError) {
        return <Alert theme="danger" message={loadError} />;
    }

    if (!settings || !form) {
        return <Loader size="m" />;
    }

    const update = (patch: Partial<Form>) => {
        setForm({...form, ...patch});
        setMessage(null);
    };

    const providerChanged = form.provider !== settings.provider;
    const keySaved = settings.hasApiKey && !providerChanged && !form.removeKey;

    const getDraft = (): AiSettingsDraft => {
        let apiKey: string | null | undefined;

        if (form.apiKey.trim()) {
            apiKey = form.apiKey.trim();
        } else if (form.removeKey || (providerChanged && settings.hasApiKey)) {
            // a key belongs to its provider: it is not kept when the provider changes
            apiKey = null;
        }

        return {
            enabled: form.enabled,
            provider: form.provider,
            model: form.model.trim() || null,
            baseUrl: form.provider === 'openai' ? form.baseUrl.trim() || null : null,
            ...(apiKey === undefined ? {} : {apiKey}),
        };
    };

    const handleTest = async () => {
        setTesting(true);
        setMessage(null);
        try {
            const result: AiTestResult = await testAiSettings(getDraft());
            setMessage(
                result.ok
                    ? {
                          theme: 'success',
                          text: i18n('settings_test-ok', {
                              model: result.model,
                              ms: String(result.ms),
                          }),
                      }
                    : {
                          theme: 'danger',
                          text: i18n('settings_test-failed', {message: result.message}),
                      },
            );
        } catch (error) {
            setMessage({
                theme: 'danger',
                text: i18n('settings_test-failed', {message: getApiErrorMessage(error)}),
            });
        } finally {
            setTesting(false);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        setMessage(null);
        try {
            const saved = await saveAiSettings(getDraft());
            const next = {...settings, ...saved};
            setSettings(next);
            setForm(toForm(next));
            setMessage({theme: 'success', text: i18n('settings_saved')});
            reloadAiStatus();
        } catch (error) {
            setMessage({theme: 'danger', text: getApiErrorMessage(error)});
        } finally {
            setSaving(false);
        }
    };

    const defaultModel = form.provider ? settings.defaultModels[form.provider] : '';
    const statusText =
        settings.enabled && settings.provider
            ? i18n('settings_status-on', {
                  provider: i18n(`provider_${settings.provider}` as 'provider_openai'),
                  model: settings.model || settings.defaultModels[settings.provider],
              })
            : i18n('settings_status-off');

    return (
        <div className={b()}>
            <Text as="h3" variant="subheader-3">
                {i18n('settings_title')}
            </Text>
            <Text as="p" color="secondary" className={b('description')}>
                {i18n('settings_description')}
            </Text>
            <Text as="p" className={b('status')}>
                {statusText}
            </Text>

            {settings.locked ? (
                <Alert theme="info" message={i18n('settings_locked')} />
            ) : (
                <div className={b('form')}>
                    <Switch
                        size="m"
                        checked={form.enabled}
                        onUpdate={(enabled) => update({enabled})}
                        content={i18n('settings_enabled')}
                    />

                    <label className={b('field')}>
                        <Text variant="subheader-1">{i18n('settings_provider')}</Text>
                        <Select
                            size="l"
                            width="max"
                            placeholder={i18n('settings_provider-placeholder')}
                            value={form.provider ? [form.provider] : []}
                            options={settings.providers.map((provider) => ({
                                value: provider,
                                content: i18n(`provider_${provider}` as 'provider_openai'),
                            }))}
                            onUpdate={([provider]) =>
                                update({provider: provider as AiProvider, model: ''})
                            }
                        />
                    </label>

                    {form.provider && (
                        <React.Fragment>
                            <label className={b('field')}>
                                <Text variant="subheader-1">{i18n('settings_model')}</Text>
                                <TextInput
                                    size="l"
                                    value={form.model}
                                    placeholder={defaultModel}
                                    onUpdate={(model) => update({model})}
                                />
                                <Text variant="caption-2" color="secondary">
                                    {i18n('settings_model-hint', {model: defaultModel})}
                                </Text>
                            </label>

                            <label className={b('field')}>
                                <Text variant="subheader-1">{i18n('settings_api-key')}</Text>
                                <TextInput
                                    size="l"
                                    type="password"
                                    autoComplete="off"
                                    value={form.apiKey}
                                    placeholder={
                                        keySaved
                                            ? '••••••••••••'
                                            : i18n('settings_api-key-placeholder')
                                    }
                                    onUpdate={(apiKey) => update({apiKey})}
                                />
                                {keySaved && (
                                    <div className={b('key-saved')}>
                                        <Text variant="caption-2" color="secondary">
                                            {i18n('settings_api-key-saved')}
                                        </Text>
                                        <Button
                                            view="flat-danger"
                                            size="xs"
                                            onClick={() => update({removeKey: true, apiKey: ''})}
                                        >
                                            {i18n('settings_remove-key')}
                                        </Button>
                                    </div>
                                )}
                            </label>

                            {form.provider === 'openai' && (
                                <label className={b('field')}>
                                    <Text variant="subheader-1">{i18n('settings_base-url')}</Text>
                                    <TextInput
                                        size="l"
                                        value={form.baseUrl}
                                        placeholder="https://api.openai.com/v1"
                                        onUpdate={(baseUrl) => update({baseUrl})}
                                    />
                                    <Text variant="caption-2" color="secondary">
                                        {i18n('settings_base-url-hint')}
                                    </Text>
                                </label>
                            )}
                        </React.Fragment>
                    )}

                    <div className={b('actions')}>
                        <Button
                            view="outlined"
                            size="l"
                            loading={testing}
                            disabled={!form.provider}
                            onClick={handleTest}
                        >
                            {i18n('settings_button-test')}
                        </Button>
                        <Button view="action" size="l" loading={saving} onClick={handleSave}>
                            {i18n('settings_button-save')}
                        </Button>
                    </div>
                </div>
            )}

            {message && (
                <Alert theme={message.theme} message={message.text} className={b('message')} />
            )}
        </div>
    );
}

export default AiSettings;
