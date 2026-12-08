import React from 'react';

import {
    ArrowLeft,
    Droplet,
    Globe,
    Palette,
    Person,
    Persons,
    PlugConnection,
    Sparkles,
} from '@gravity-ui/icons';
import type {IconData} from '@gravity-ui/uikit';
import {Icon, Loader, Text} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {Link, Redirect, Route, Switch, useLocation, useParams} from 'react-router-dom';
import {PageTitle} from 'ui/components/PageTitle';
import {DL} from 'ui/constants';
import {UserProfile} from 'ui/units/auth/containers/UserProfile/UserProfile';

import {CreateUserForm} from '../../components/CreateUserForm/CreateUserForm';
import {
    PersonalAppearance,
    PersonalLanguage,
} from '../../components/PersonalSettings/PersonalSettings';
import AccessErrorPage from '../AccessErrorPage/AccessErrorPage';

import './SettingsPage.scss';

const b = block('sg-settings');
const i18n = I18n.keyset('sumgrey-settings');

const PalettesSettings = React.lazy(
    () => import('../../components/AppearanceSettings/AppearanceSettings'),
);
const UsersList = React.lazy(() => import('../../components/UsersList/UsersList'));
const AiSettings = React.lazy(
    () => import('../../../../components/SumgreyAi/AiSettings/AiSettings'),
);
const IntegrationsSettings = React.lazy(
    () => import('../../../../components/SumgreyData/IntegrationsSettings/IntegrationsSettings'),
);

type SettingsItem = {
    id: string;
    title: string;
    icon: IconData;
    path: string;
};

type SettingsGroup = {
    id: string;
    title: string;
    items: SettingsItem[];
};

export type SettingsPageProps = {
    disablePalettesEdit?: boolean;
};

// Without authentication every visitor manages the installation (the server allows it too).
const isAdmin = () => !DL.AUTH_ENABLED || DL.IS_NATIVE_AUTH_ADMIN;

function getGroups(): SettingsGroup[] {
    const admin = isAdmin();
    const account: SettingsItem[] = [
        ...(DL.AUTH_ENABLED
            ? [
                  {
                      id: 'profile',
                      title: i18n('item_profile'),
                      icon: Person,
                      path: '/settings/profile',
                  },
              ]
            : []),
        {
            id: 'appearance',
            title: i18n('item_appearance'),
            icon: Palette,
            path: '/settings/appearance',
        },
        {id: 'language', title: i18n('item_language'), icon: Globe, path: '/settings/language'},
    ];
    const service: SettingsItem[] = [
        ...(admin && DL.AUTH_ENABLED
            ? [{id: 'users', title: i18n('item_users'), icon: Persons, path: '/settings/users'}]
            : []),
        {
            id: 'palettes',
            title: i18n('item_palettes'),
            icon: Droplet,
            path: '/settings/palettes',
        },
        ...(admin
            ? [
                  {id: 'ai', title: i18n('item_ai'), icon: Sparkles, path: '/settings/ai'},
                  {
                      id: 'integrations',
                      title: i18n('item_integrations'),
                      icon: PlugConnection,
                      path: '/settings/integrations',
                  },
              ]
            : []),
    ];

    return [
        {id: 'account', title: i18n('group_account'), items: account},
        {id: 'service', title: i18n('group_service'), items: service},
    ];
}

const BackToUsers = () => (
    <Link to="/settings/users" className={b('back')}>
        <Icon data={ArrowLeft} size={14} />
        {i18n('button_back-to-users')}
    </Link>
);

const OtherUserProfile = () => {
    const {userId} = useParams<{userId: string}>();

    return (
        <React.Fragment>
            <BackToUsers />
            <UserProfile userId={userId} />
        </React.Fragment>
    );
};

const NewUser = () => (
    <React.Fragment>
        <BackToUsers />
        <CreateUserForm />
    </React.Fragment>
);

const SettingsPage = ({disablePalettesEdit}: SettingsPageProps) => {
    const {pathname} = useLocation();
    const groups = getGroups();
    const items = groups.flatMap((group) => group.items);
    const firstPath = items[0].path;
    const has = (id: string) => items.some((item) => item.id === id);

    const isCurrent = (path: string) => pathname === path || pathname.startsWith(`${path}/`);

    return (
        <div className={b()}>
            <PageTitle title={i18n('label_title')} />
            <nav className={b('nav')}>
                <Text as="h2" variant="header-1" className={b('title')}>
                    {i18n('label_title')}
                </Text>
                {groups.map((group) =>
                    group.items.length ? (
                        <div key={group.id} className={b('group')}>
                            <Text
                                variant="caption-2"
                                color="secondary"
                                className={b('group-title')}
                            >
                                {group.title}
                            </Text>
                            {group.items.map((item) => (
                                <Link
                                    key={item.id}
                                    to={item.path}
                                    className={b('item', {current: isCurrent(item.path)})}
                                >
                                    <Icon data={item.icon} size={16} />
                                    <span className={b('item-text')}>{item.title}</span>
                                </Link>
                            ))}
                        </div>
                    ) : null,
                )}
            </nav>
            <main className={b('content')}>
                <React.Suspense fallback={<Loader size="m" className={b('loader')} />}>
                    <Switch>
                        {has('profile') && (
                            <Route exact path="/settings/profile">
                                <UserProfile userId={DL.USER.uid} currentUserProfile />
                            </Route>
                        )}
                        <Route exact path="/settings/appearance" component={PersonalAppearance} />
                        <Route exact path="/settings/language" component={PersonalLanguage} />
                        <Route exact path="/settings/palettes">
                            <PalettesSettings disablePalettesEdit={disablePalettesEdit} />
                        </Route>
                        {has('users') && (
                            <Route exact path="/settings/users" component={UsersList} />
                        )}
                        {has('users') && (
                            <Route exact path="/settings/users/new" component={NewUser} />
                        )}
                        {has('users') && (
                            <Route path="/settings/users/:userId" component={OtherUserProfile} />
                        )}
                        {has('ai') && <Route exact path="/settings/ai" component={AiSettings} />}
                        {has('integrations') && (
                            <Route
                                exact
                                path="/settings/integrations"
                                component={IntegrationsSettings}
                            />
                        )}
                        <Redirect exact from="/settings/general" to="/settings/palettes" />
                        {/* an admin page opened by someone else */}
                        {['/settings/users', '/settings/ai', '/settings/integrations'].some(
                            isCurrent,
                        ) && (
                            <Route>
                                <AccessErrorPage />
                            </Route>
                        )}
                        <Redirect to={firstPath} />
                    </Switch>
                </React.Suspense>
            </main>
        </div>
    );
};

export default SettingsPage;
