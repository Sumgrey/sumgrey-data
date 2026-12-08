import {I18N} from '@gravity-ui/i18n';

import en from './keysets/en.js';
import es from './keysets/es.js';

const i18nInstance = new I18N();

// Sumgrey Data: English by default; ChartKitAdapter switches it to the user language.
i18nInstance.setLang('en');
i18nInstance.setFallbackLang('en');

i18nInstance.registerKeysets('en', en);
i18nInstance.registerKeysets('es', es);

const i18n = i18nInstance.i18n.bind(i18nInstance);

export {i18nInstance as I18N, i18nInstance as I18n, i18n};
