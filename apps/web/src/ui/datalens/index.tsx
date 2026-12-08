import React from 'react';
import {Route, Switch, Redirect} from 'react-router-dom';
import {useSelector} from 'react-redux';
import coreReducers from 'store/reducers';
import {getIsAsideHeaderEnabled} from 'components/AsideHeaderAdapter';
import LocationChange from '../components/LocationChange/LocationChange';
import {selectIsLanding} from 'store/selectors/landing';
import FallbackPage from './pages/FallbackPage/FallbackPage';
import DashAndWizardQLPages, {
    dashAndWizardQLRoutes,
} from './pages/DashAndWizardQLPages/DashAndWizardQLPages';
import {locationChangeHandler} from './helpers';
import {isEmbeddedMode, isTvMode} from '../utils/embedded';
import {reducerRegistry} from '../store';
import {AsideHeaderAdapter} from 'ui/components/AsideHeaderAdapter/AsideHeaderAdapter';
import {MobileHeaderComponent} from 'ui/components/MobileHeader/MobileHeaderComponent/MobileHeaderComponent';
import {DL} from 'ui/constants';
import {useClearReloadedQuery} from '../units/auth/hooks/useClearReloadedQuery';
import {reducer} from 'ui/units/auth/store/reducers';
import {useIframeRender} from './hooks';
import {OPEN_SOURCE_INSTALLATION_INFO} from 'ui/constants/navigation';
import {chartkitApi} from 'ui/store/toolkit/chartkit/api';
import {useChatState} from 'ui/components/SumgreyAi/store';
import {useAssistantMenuItems} from 'ui/components/SumgreyAi/useAssistantMenuItems';
import {FAVORITES_PATH, SECTIONS} from 'ui/components/SumgreySections/sections';
import {useRecentTracker} from 'ui/components/SumgreySections/recents';

reducerRegistry.register(coreReducers);
reducerRegistry.register({auth: reducer});
reducerRegistry.register({chartkitApi: chartkitApi.reducer});

reducerRegistry.registerMiddleware(chartkitApi.middleware);

const DatasetPage = React.lazy(() => import('./pages/DatasetPage/DatasetPage'));
const PreviewPage = React.lazy(() => import('./pages/PreviewPage/PreviewPage'));
const ConnectionsPage = React.lazy(
    () =>
        import(
            /* webpackChunkName: "connections-page" */ './pages/ConnectionsPage/ConnectionsPage'
        ),
);
// comment till we have main page
// const MainPage = React.lazy(() => import('./pages/MainPage/MainPage'));
const CollectionsNavigtaionPage = React.lazy(
    () => import('./pages/CollectionsNavigationPage/CollectionsNavigationPage'),
);
const ServiceSettings = React.lazy(() => import('./pages/ServiceSettingsPage/ServiceSettingsPage'));

const LandingPage = React.lazy(() => import('./pages/LandingPage/LandingPage'));
const AssistantPanel = React.lazy(
    () => import('ui/components/SumgreyAi/AssistantPanel/AssistantPanel'),
);
const SectionPage = React.lazy(
    () => import('ui/components/SumgreySections/SectionPage/SectionPage'),
);
const HomePage = React.lazy(() => import('ui/units/home/HomePage'));
const ReportPage = React.lazy(
    () => import(/* webpackChunkName: "report-page" */ 'ui/units/reports/ReportPage'),
);
const FavoritesPage = React.lazy(
    () => import('ui/components/SumgreySections/FavoritesPage/FavoritesPage'),
);
const AuthPage = React.lazy(
    () => import(/* webpackChunkName: "auth-page" */ './pages/AuthPage/AuthPage'),
);

const DatalensPageView = () => {
    useClearReloadedQuery();

    const isLanding = useSelector(selectIsLanding);

    if (isLanding) {
        return (
            <React.Suspense fallback={<FallbackPage />}>
                <LandingPage />
            </React.Suspense>
        );
    }

    if (DL.IS_AUTH_PAGE) {
        return (
            <React.Suspense fallback={<FallbackPage />}>
                <AuthPage />
            </React.Suspense>
        );
    }

    return (
        <React.Suspense fallback={<FallbackPage />}>
            <Switch>
                {DL.AUTH_ENABLED && <Route path="/auth" component={AuthPage} />}

                {/* side menu sections and favorites (exact, before the generic routes) */}
                {SECTIONS.map((section) => (
                    <Route key={section.id} exact path={section.path}>
                        <SectionPage sectionId={section.id} />
                    </Route>
                ))}
                <Route exact path={FAVORITES_PATH} component={FavoritesPage} />

                <Route
                    path={['/workbooks/:workbookId/datasets/new', '/datasets/:id']}
                    component={DatasetPage}
                />

                <Route path="/preview" component={PreviewPage} />

                <Route
                    path={['/workbooks/:workbookId/reports/new', '/reports/:id']}
                    component={ReportPage}
                />

                {/* Prevent attempts to create a standalone (outside of workbook) connection */}
                <Route path={['/connections/new/:type', '/connections/new']}>
                    <Redirect to={`/collections${location.search}`} />
                </Route>
                <Route
                    path={[
                        '/connections/:id',
                        '/workbooks/:workbookId/connections/new/:type',
                        '/workbooks/:workbookId/connections/new',
                    ]}
                    component={ConnectionsPage}
                />

                <Route path="/profile">
                    <Redirect to="/settings/profile" />
                </Route>

                <Route path="/settings" component={ServiceSettings} />

                <Route path={['/collections']} component={CollectionsNavigtaionPage} />

                <Route exact path={dashAndWizardQLRoutes} component={DashAndWizardQLPages} />

                <Route
                    path={['/collections/:collectionId', '/workbooks/:workbookId']}
                    component={CollectionsNavigtaionPage}
                />

                <Route exact path="/" component={HomePage} />

                <Route path="/">
                    <Redirect to={`/collections${location.search}`} />
                </Route>

                {/* comment till we have main page */}
                {/*<Route path="/" component={MainPage} />*/}
            </Switch>
            <LocationChange onLocationChanged={locationChangeHandler} />
        </React.Suspense>
    );
};

const DatalensPage: React.FC = () => {
    const showAsideHeaderAdapter = getIsAsideHeaderEnabled() && !isEmbeddedMode() && !isTvMode();
    const showMobileHeader =
        !isEmbeddedMode() && DL.IS_MOBILE && !DL.IS_NOT_AUTHENTICATED && !DL.IS_AUTH_PAGE;

    useIframeRender();
    useRecentTracker();

    const assistantMenuItems = useAssistantMenuItems();
    const {open: assistantOpen} = useChatState();
    const assistant =
        assistantOpen && !isEmbeddedMode() && !isTvMode() ? (
            <React.Suspense fallback={null}>
                <AssistantPanel />
            </React.Suspense>
        ) : null;

    if (showMobileHeader) {
        return (
            <MobileHeaderComponent
                renderContent={() => <DatalensPageView />}
                logoTextProps={{installationInfo: OPEN_SOURCE_INSTALLATION_INFO}}
            />
        );
    }

    if (showAsideHeaderAdapter) {
        return (
            <React.Fragment>
                <AsideHeaderAdapter
                    renderContent={() => <DatalensPageView />}
                    logoTextProps={{installationInfo: OPEN_SOURCE_INSTALLATION_INFO}}
                    assistantItem={assistantMenuItems[0] ?? null}
                />
                {assistant}
            </React.Fragment>
        );
    }

    return <DatalensPageView />;
};

export default DatalensPage;
