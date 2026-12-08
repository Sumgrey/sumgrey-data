import React from 'react';

import {Loader} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {Route, Switch} from 'react-router-dom';
import {reducerRegistry} from 'ui/store/reducer-registry';

import {serviceSettings} from '../../store/reducers/serviceSettings';
import type {SettingsPageProps} from '../SettingsPage/SettingsPage';

import './App.scss';

reducerRegistry.register({serviceSettings});

const b = block('service-settings-container');

const SettingsPage = React.lazy(() => import('../SettingsPage/SettingsPage'));

type ServiceSettingsProps = SettingsPageProps & {
    children?: React.ReactNode[];
};

// Settings: the personal ones and, for administrators, the service ones, in a single page.
export const App = ({children, ...props}: ServiceSettingsProps) => (
    <React.Suspense fallback={<Loader size="l" className={b('loader')} />}>
        <Switch>
            {children}
            <Route path="/settings" render={() => <SettingsPage {...props} />} />
        </Switch>
    </React.Suspense>
);
