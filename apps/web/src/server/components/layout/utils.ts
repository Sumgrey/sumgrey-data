import type {Script} from '@gravity-ui/app-layout';
import isMobile from 'ismobilejs';

import type {ChartkitGlobalSettings} from '../../../shared';
import {DeviceType} from '../../../shared';

export function getPlatform(userAgent: string | undefined) {
    const ua = isMobile(userAgent);

    if (ua.phone) {
        return DeviceType.Phone;
    } else if (ua.tablet) {
        return DeviceType.Tablet;
    }

    return DeviceType.Desktop;
}

type ChartkitLayoutConfig = {
    scripts: Script[];
    inlineScripts: string[];
};

export function getChartkitLayoutSettings(
    chartkitSettings: ChartkitGlobalSettings = {},
): ChartkitLayoutConfig {
    const chartkitScripts: Script[] = [];
    const chartkitInlineScripts = [];

    // External chart scripts are never injected: the bundled open-source renderer is used.
    if (!chartkitSettings.highcharts?.enabled || chartkitSettings.highcharts.external) {
        chartkitInlineScripts.push(`window.Highcharts = {enabled: false};`);
    }

    return {
        scripts: chartkitScripts,
        inlineScripts: chartkitInlineScripts,
    };
}
