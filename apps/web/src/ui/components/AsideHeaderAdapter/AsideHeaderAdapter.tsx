import React from 'react';

import {CircleQuestion, Gear, House} from '@gravity-ui/icons';
import type {AsideHeaderProps, MenuItem, TopAlertProps} from '@gravity-ui/navigation';
import {AsideHeader, FooterItem} from '@gravity-ui/navigation';
import type {IconData} from '@gravity-ui/uikit';
import {List} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n, i18n as baseI18n} from 'i18n';
import {useDispatch, useSelector} from 'react-redux';
import {Link, useLocation} from 'react-router-dom';
import {DlNavigationQA, Feature} from 'shared';
import {DL} from 'ui/constants';
import {closeDialog, openDialog} from 'ui/store/actions/dialog';
import {
    selectAsideHeaderIsCompact,
    selectAsideHeaderIsHidden,
} from 'ui/store/selectors/asideHeader';
import {isEnabledFeature} from 'ui/utils/isEnabledFeature';

import {setAsideHeaderData, updateAsideHeaderIsCompact} from '../../store/actions/asideHeader';
import type {AsideHeaderData} from '../../store/typings/asideHeader';
import {SectionList} from '../SumgreySections/SectionList/SectionList';
import {FAVORITES_ICON, FAVORITES_PATH, SECTIONS} from '../SumgreySections/sections';
import type {SectionId} from '../SumgreySections/sections';
import {UserAvatar} from '../UserMenu/UserAvatar';
import {UserMenu} from '../UserMenu/UserMenu';

import type {LogoTextProps} from './LogoText/LogoText';
import {LogoText} from './LogoText/LogoText';
import {DIALOG_RELEASE_VERSION} from './VersionDialog/VersionDialog';
import {ASIDE_HEADER_LOGO_ICON_SIZE} from './constants';

import iconCollection from '../../assets/icons/mono-collection.svg';
import defaultLogoIcon from '../../assets/icons/os-logo.svg';

import './AsideHeaderAdapter.scss';

const b = block('dl-aside-header');
const i18n = I18n.keyset('component.aside-header.view');
const i18nNav = I18n.keyset('sumgrey-nav');

const COLLECTIONS_PATH = '/collections';
const SETTINGS_PATH = '/settings';

const FOOTER_ITEM_DEFAULT_SIZE = 18;
const PROMO_SITE_DOMAIN = 'https://sumgrey.com';

export const DOCUMENTATION_LINK = DL.DOCS_URL || PROMO_SITE_DOMAIN;

export const ITEMS_NAVIGATION_DEFAULT_SIZE = 18;

export type AsideHeaderAdapterProps = {
    renderContent?: AsideHeaderProps['renderContent'];
    logoIcon?: IconData;
    logoTextProps?: LogoTextProps & {ref?: React.RefObject<HTMLDivElement>};
    collapseButtonWrapper?: AsideHeaderProps['collapseButtonWrapper'];
    customMenuItems?: MenuItem[];
    // Grey, shown first in the footer as a highlighted button
    assistantItem?: MenuItem | null;
    logoWrapperRef?: React.RefObject<HTMLAnchorElement>;
    asideRef?: React.RefObject<HTMLDivElement>;
};

type SectionPanel = `section-${SectionId}`;
type VisiblePanel = SectionPanel;

const getSectionPanel = (id: SectionId): SectionPanel => `section-${id}`;

const DRAWER_WIDTH_KEY = 'sg-section-drawer-width';
const DRAWER_WIDTH_DEFAULT = 760;
const DRAWER_WIDTH_MIN = 480;
const DRAWER_WIDTH_MAX = 1200;

function getStoredDrawerWidth() {
    try {
        const stored = Number(window.localStorage.getItem(DRAWER_WIDTH_KEY));
        if (stored >= DRAWER_WIDTH_MIN && stored <= DRAWER_WIDTH_MAX) {
            return stored;
        }
    } catch {}
    return DRAWER_WIDTH_DEFAULT;
}

enum PopupName {
    Main = 'main',
    Account = 'account',
}

export const getLinkWrapper = (node: React.ReactNode, path: string) => {
    return (
        <Link to={path} className={b('item-link')} data-qa={DlNavigationQA.AsideMenuItem}>
            <div className={b('item-wrap')}>{node}</div>
        </Link>
    );
};

type DocsItem = {
    text: React.ReactNode;
    hint?: string;
    url?: string;
    itemWrapper?: (item: DocsItem) => React.ReactNode;
};

const getDocsItems = (releaseVersionWrapper: DocsItem['itemWrapper']): DocsItem[] => {
    const items: DocsItem[] = [];
    if (DL.SOURCE_CODE_URL) {
        items.push({text: i18n('label_github'), url: DL.SOURCE_CODE_URL});
    }
    items.push(
        DL.RELEASE_VERSION
            ? {text: i18n('label_about'), itemWrapper: releaseVersionWrapper}
            : {text: i18n('label_about'), url: PROMO_SITE_DOMAIN},
        {text: i18n('label_docs'), url: DOCUMENTATION_LINK},
    );
    return items;
};

const renderDocsItem = (item: DocsItem) => {
    const {text, url, hint, itemWrapper} = item;
    const title = hint ?? (typeof text === 'string' ? text : undefined);
    if (typeof itemWrapper === 'function') {
        return itemWrapper(item);
    } else if (url) {
        return (
            <a
                className={b('docs-link')}
                rel="noopener noreferrer"
                target="_blank"
                href={url}
                title={title}
            >
                {text}
            </a>
        );
    } else {
        return text;
    }
};

export const AsideHeaderAdapter = ({
    renderContent,
    logoIcon,
    logoTextProps,
    collapseButtonWrapper,
    customMenuItems,
    assistantItem,
    logoWrapperRef,
    asideRef,
}: AsideHeaderAdapterProps) => {
    const dispatch = useDispatch();
    const {pathname} = useLocation();
    const isCompact = useSelector(selectAsideHeaderIsCompact);
    const isHidden = useSelector(selectAsideHeaderIsHidden);
    const [visiblePanel, setVisiblePanel] = React.useState<VisiblePanel>();
    const [drawerWidth, setDrawerWidth] = React.useState(getStoredDrawerWidth);
    const [currentPopup, setCurrentPopup] = React.useState<PopupName | null>(null);

    const renderAsideHeaderContent = React.useCallback(
        (asideHeaderData: AsideHeaderData) => {
            // Cause it's dispatch moving it to next tick to prevent render race warnings
            window.requestAnimationFrame(() => {
                dispatch(setAsideHeaderData(asideHeaderData));
            });

            return renderContent?.(asideHeaderData);
        },
        [renderContent, dispatch],
    );

    const onChangeCompact = React.useCallback(
        (compact: boolean) => {
            dispatch(updateAsideHeaderIsCompact(compact));
        },
        [dispatch],
    );

    const handleClosePanel = React.useCallback(() => {
        setVisiblePanel(undefined);
    }, []);

    const togglePanel = React.useCallback((panel: VisiblePanel) => {
        setCurrentPopup(null);
        setVisiblePanel((current) => (current === panel ? undefined : panel));
    }, []);

    const handleDrawerResize = React.useCallback((width: number) => {
        setDrawerWidth(width);
        try {
            window.localStorage.setItem(DRAWER_WIDTH_KEY, String(Math.round(width)));
        } catch {}
    }, []);

    // a section drawer never outlives the page it was opened on
    React.useEffect(() => {
        setVisiblePanel(undefined);
    }, [pathname]);

    const isReadOnly = isEnabledFeature(Feature.ReadOnlyMode);
    const topAlert: TopAlertProps | undefined = isReadOnly
        ? {
              message: baseI18n('common.read-only', 'toast_editing-warning'),
          }
        : undefined;

    const menuItems: MenuItem[] = React.useMemo(
        () => [
            {
                id: 'home',
                title: i18nNav('section_home'),
                icon: House,
                iconSize: ITEMS_NAVIGATION_DEFAULT_SIZE,
                current: pathname === '/' && !visiblePanel,
                itemWrapper: (params, makeItem) => getLinkWrapper(makeItem(params), '/'),
            },
            {
                id: 'collections',
                title: i18n('label_collections'),
                icon: iconCollection,
                iconSize: 16,
                current: pathname.includes(COLLECTIONS_PATH),
                itemWrapper: (params, makeItem) => {
                    return getLinkWrapper(makeItem(params), COLLECTIONS_PATH);
                },
            },
            {
                id: 'favorites',
                title: i18nNav('section_favorites'),
                icon: FAVORITES_ICON,
                iconSize: ITEMS_NAVIGATION_DEFAULT_SIZE,
                current: pathname === FAVORITES_PATH,
                itemWrapper: (params, makeItem) => {
                    return getLinkWrapper(makeItem(params), FAVORITES_PATH);
                },
            },
            {id: 'sections-divider', title: '', type: 'divider'},
            ...SECTIONS.map(
                (section): MenuItem => ({
                    id: getSectionPanel(section.id),
                    title: i18nNav(`section_${section.id}`),
                    icon: section.icon,
                    iconSize: ITEMS_NAVIGATION_DEFAULT_SIZE,
                    current: visiblePanel
                        ? visiblePanel === getSectionPanel(section.id)
                        : pathname === section.path,
                    onItemClick: () => togglePanel(getSectionPanel(section.id)),
                }),
            ),
            ...(customMenuItems || []),
        ],
        [pathname, customMenuItems, visiblePanel, togglePanel],
    );

    const panelItems = React.useMemo(
        () => [
            ...SECTIONS.map((section) => ({
                id: getSectionPanel(section.id),
                className: b('section-drawer'),
                visible: visiblePanel === getSectionPanel(section.id),
                resizable: true,
                width: drawerWidth,
                minResizeWidth: DRAWER_WIDTH_MIN,
                maxResizeWidth: DRAWER_WIDTH_MAX,
                onResize: handleDrawerResize,
                content: <SectionList section={section} mode="drawer" onClose={handleClosePanel} />,
            })),
        ],
        [visiblePanel, drawerWidth, handleDrawerResize, handleClosePanel],
    );

    const getReliaseVersionWrapper = React.useCallback(
        ({text}) => {
            const handleShowReleaseVersion = () => {
                setCurrentPopup(null);
                dispatch(
                    openDialog({
                        id: DIALOG_RELEASE_VERSION,
                        props: {
                            releaseVersion: DL.RELEASE_VERSION || '',
                            open: true,
                            onClose: () => {
                                dispatch(closeDialog());
                            },
                        },
                    }),
                );
            };

            return (
                <div className={b('info-btn')} onClick={handleShowReleaseVersion}>
                    {text}
                </div>
            );
        },
        [dispatch],
    );

    const handleClosePopup = React.useCallback(() => {
        setCurrentPopup(null);
    }, []);

    const renderFooter = () => {
        return (
            <React.Fragment>
                {assistantItem && (
                    <FooterItem
                        compact={isCompact}
                        item={{
                            ...assistantItem,
                            type: 'action',
                            tooltipText: assistantItem.tooltipText ?? assistantItem.title,
                            onItemClick: (item, collapsed, event) => {
                                setVisiblePanel(undefined);
                                setCurrentPopup(null);
                                assistantItem.onItemClick?.(item, collapsed, event);
                            },
                        }}
                    />
                )}
                <FooterItem
                    compact={isCompact}
                    item={{
                        id: 'settings',
                        icon: Gear,
                        iconSize: FOOTER_ITEM_DEFAULT_SIZE,
                        title: i18n('label_settings'),
                        tooltipText: i18n('label_settings'),
                        current:
                            pathname === SETTINGS_PATH || pathname.startsWith(`${SETTINGS_PATH}/`),
                        itemWrapper: (params, makeItem) =>
                            getLinkWrapper(makeItem(params), SETTINGS_PATH),
                    }}
                />
                <FooterItem
                    compact={isCompact}
                    item={{
                        id: PopupName.Main,
                        icon: CircleQuestion,
                        iconSize: FOOTER_ITEM_DEFAULT_SIZE,
                        title: i18n('label_main'),
                        tooltipText: i18n('label_main'),
                        current: currentPopup === PopupName.Main,
                        onItemClick: () => {
                            setVisiblePanel(undefined);
                            setCurrentPopup(
                                currentPopup === PopupName.Main ? null : PopupName.Main,
                            );
                        },
                    }}
                    enableTooltip={false}
                    popupVisible={currentPopup === PopupName.Main}
                    popupOffset={{mainAxis: 0, crossAxis: 8}}
                    onOpenChangePopup={(isOpen) => {
                        if (!isOpen) {
                            setCurrentPopup(null);
                        }
                    }}
                    renderPopupContent={() => {
                        return (
                            <List
                                size="s"
                                items={getDocsItems(getReliaseVersionWrapper)}
                                filterable={false}
                                virtualized={false}
                                renderItem={renderDocsItem}
                            />
                        );
                    }}
                />
                {DL.AUTH_ENABLED && (
                    <FooterItem
                        compact={isCompact}
                        item={{
                            id: PopupName.Account,
                            itemWrapper: (params, makeItem) =>
                                makeItem({...params, icon: <UserAvatar size="m" />}),
                            title: i18n('label_account'),
                            tooltipText: i18n('label_account'),
                            current: currentPopup === PopupName.Account,
                            onItemClick: () => {
                                setVisiblePanel(undefined);
                                setCurrentPopup(
                                    currentPopup === PopupName.Account ? null : PopupName.Account,
                                );
                            },
                        }}
                        enableTooltip={false}
                        popupVisible={currentPopup === PopupName.Account}
                        popupOffset={{mainAxis: 0, crossAxis: 8}}
                        onOpenChangePopup={(isOpen) => {
                            if (!isOpen) {
                                handleClosePopup();
                            }
                        }}
                        renderPopupContent={() => <UserMenu onClose={handleClosePopup} />}
                    />
                )}
            </React.Fragment>
        );
    };

    return (
        <AsideHeader
            compact={isCompact}
            logo={{
                text: () => <LogoText {...logoTextProps} />,
                icon: logoIcon ?? defaultLogoIcon,
                iconSize: ASIDE_HEADER_LOGO_ICON_SIZE,
                iconClassName: b('logo-icon'),
                className: b('logo'),
                wrapper: (logoElement) => (
                    <a ref={logoWrapperRef} href="/" className={b('logo')}>
                        {logoElement}
                    </a>
                ),
            }}
            topAlert={topAlert}
            menuItems={menuItems}
            panelItems={panelItems}
            headerDecoration={false}
            onChangeCompact={onChangeCompact}
            renderFooter={renderFooter}
            renderContent={renderAsideHeaderContent}
            onClosePanel={handleClosePanel}
            className={b({
                hidden: isHidden,
            })}
            collapseButtonWrapper={collapseButtonWrapper}
            ref={asideRef}
        />
    );
};
