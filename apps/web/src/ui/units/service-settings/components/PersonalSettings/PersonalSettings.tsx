import React from 'react';

import {Text, getThemeType} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {useDispatch, useSelector} from 'react-redux';
import {SYSTEM_THEME} from 'shared';
import {ItemField} from 'ui/components/AsideHeaderAdapter/Settings/ItemField/ItemField';
import {LanguageSettings} from 'ui/components/AsideHeaderAdapter/Settings/LanguageSettings';
import {HighcontrastValue} from 'ui/components/AsideHeaderAdapter/Settings/types';
import {
    getHighcontrastOptions,
    getThemeOptions,
    getThemeUpdates,
    isHcEnabled,
} from 'ui/components/AsideHeaderAdapter/Settings/utils';
import {setTheme, updateUserSettings} from 'ui/store/actions/user';
import {selectTheme, selectThemeSettings} from 'ui/store/selectors/user';

import './PersonalSettings.scss';

const b = block('sg-personal-settings');
const i18n = I18n.keyset('sumgrey-settings');
const i18nFields = I18n.keyset('component.aside-header-settings.view');

const Field = ({label, children}: {label: string; children: React.ReactNode}) => (
    <div className={b('field')}>
        <Text color="secondary">{label}</Text>
        <div>{children}</div>
    </div>
);

// Theme and contrast of the current user (what used to live in the settings drawer).
export const PersonalAppearance = () => {
    const dispatch = useDispatch();
    const currentTheme = useSelector(selectTheme);
    const themeSettings = useSelector(selectThemeSettings);

    const currentThemeType = getThemeType(currentTheme);
    const hcEnabled = isHcEnabled(themeSettings);
    const themeValue = currentTheme === SYSTEM_THEME ? currentTheme : currentThemeType;

    const handleThemeChange = (theme: string) => {
        const updates = getThemeUpdates(theme, theme, hcEnabled);
        dispatch(setTheme(updates));
        dispatch(updateUserSettings({newSettings: {...updates}}));
    };

    const handleContrastChange = (value: string) => {
        const updates = getThemeUpdates(
            currentTheme,
            currentThemeType,
            value === HighcontrastValue.hc,
        );
        dispatch(setTheme(updates));
        dispatch(updateUserSettings({newSettings: {...updates}}));
    };

    return (
        <section className={b()}>
            <Text as="h3" variant="subheader-3">
                {i18n('item_appearance')}
            </Text>
            <Text as="p" color="secondary" className={b('description')}>
                {i18n('label_appearance-description')}
            </Text>
            <Field label={i18nFields('field_interface-theme')}>
                <ItemField
                    value={themeValue}
                    onUpdate={handleThemeChange}
                    isMobile={false}
                    options={getThemeOptions()}
                />
            </Field>
            <Field label={i18nFields('field_interface-theme-contrast')}>
                <ItemField
                    value={hcEnabled ? HighcontrastValue.hc : HighcontrastValue.normal}
                    onUpdate={handleContrastChange}
                    isMobile={false}
                    options={getHighcontrastOptions()}
                />
            </Field>
        </section>
    );
};

export const PersonalLanguage = () => (
    <section className={b()}>
        <Text as="h3" variant="subheader-3">
            {i18n('item_language')}
        </Text>
        <Text as="p" color="secondary" className={b('description')}>
            {i18n('label_language-description')}
        </Text>
        <Field label={i18nFields('field_language')}>
            <LanguageSettings isMobile={false} />
        </Field>
    </section>
);
