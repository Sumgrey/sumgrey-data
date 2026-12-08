import React from 'react';

import {dateTime} from '@gravity-ui/date-utils';
import {Book} from '@gravity-ui/icons';
import type {DropdownMenuItem} from '@gravity-ui/uikit';
import {DropdownMenu, Icon, Loader} from '@gravity-ui/uikit';
import {toaster} from '@gravity-ui/uikit/toaster-singleton';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {Link, useHistory} from 'react-router-dom';
import {EntryIcon} from 'ui/components/EntryIcon/EntryIcon';
import {registry} from 'ui/registry';

import {FavoriteButton} from '../FavoriteButton/FavoriteButton';
import type {ListItem} from '../api';

import './ItemsTable.scss';

const b = block('sg-items-table');
const i18n = I18n.keyset('sumgrey-nav');

export type ItemsTableProps = {
    items: ListItem[];
    // show the kind of each row (lists that mix kinds: favorites, recents)
    showKind?: boolean;
    // narrower layout for the side drawer
    compact?: boolean;
    loading?: boolean;
    emptyText?: React.ReactNode;
    onOpen?: (item: ListItem) => void;
    onToggleFavorite?: (item: ListItem) => void;
};

function getAbsoluteUrl(path: string) {
    return new URL(path, window.location.origin).toString();
}

function copyLink(item: ListItem) {
    const url = getAbsoluteUrl(item.url);
    navigator.clipboard?.writeText(url).then(
        () =>
            toaster.add({
                name: 'sg-copy-link',
                title: i18n('toast_link-copied'),
                theme: 'success',
                autoHiding: 2000,
            }),
        () => undefined,
    );
}

function ItemIcon({item}: {item: ListItem}) {
    if (item.kind === 'workbook') {
        return (
            <span className={b('workbook-icon')}>
                <Icon data={Book} size={16} />
            </span>
        );
    }
    return (
        <EntryIcon
            className={b('entry-icon')}
            entry={{scope: item.scope, type: item.type, meta: item.meta}}
            entityIconSize="l"
            width={24}
            height={24}
        />
    );
}

function Row({
    item,
    showKind,
    compact,
    onOpen,
    onToggleFavorite,
}: Omit<ItemsTableProps, 'items' | 'loading' | 'emptyText'> & {item: ListItem}) {
    const history = useHistory();
    const {getLoginById} = registry.common.functions.getAll();
    const LoginById = getLoginById();
    const created = item.createdAt ? dateTime({input: item.createdAt}) : null;
    const place = item.kind === 'workbook' ? item.collectionTitle : item.workbookTitle;

    const menuItems: DropdownMenuItem[] = [
        {
            text: i18n('menu_open-new-tab'),
            action: () => window.open(getAbsoluteUrl(item.url), '_blank', 'noopener'),
        },
    ];
    if (item.kind !== 'workbook' && item.workbookId) {
        menuItems.push({
            text: i18n('menu_open-workbook'),
            action: () => {
                onOpen?.(item);
                history.push(`/workbooks/${item.workbookId}`);
            },
        });
    }
    menuItems.push({text: i18n('menu_copy-link'), action: () => copyLink(item)});

    const stop = (event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
    };

    return (
        <Link
            to={item.url}
            className={b('row', {compact, 'with-kind': showKind})}
            onClick={() => onOpen?.(item)}
        >
            <div className={b('cell', {name: true})}>
                <ItemIcon item={item} />
                <span className={b('name')} title={item.name}>
                    {item.name}
                </span>
            </div>
            {showKind && (
                <div className={b('cell', {secondary: true})}>{i18n(`kind_${item.kind}`)}</div>
            )}
            <div className={b('cell', {secondary: true})} title={place || undefined}>
                <span className={b('ellipsis')}>{place || '—'}</span>
            </div>
            {!compact && (
                <div className={b('cell', {secondary: true})}>
                    {LoginById && item.createdBy ? (
                        <LoginById
                            className={b('ellipsis')}
                            loginOrId={item.createdBy}
                            view="secondary"
                        />
                    ) : (
                        '—'
                    )}
                </div>
            )}
            <div className={b('cell', {secondary: true})} title={created?.format('LLL')}>
                {created?.fromNow() ?? '—'}
            </div>
            <div className={b('cell', {actions: true})} onClick={stop}>
                {item.isFavorite !== null && onToggleFavorite && (
                    <FavoriteButton
                        className={b('favorite', {active: item.isFavorite})}
                        size="s"
                        isFavorite={item.isFavorite}
                        onClick={() => onToggleFavorite(item)}
                    />
                )}
                <DropdownMenu size="m" items={menuItems} switcherWrapperClassName={b('menu')} />
            </div>
        </Link>
    );
}

// The list used by the side drawers, the section pages, favorites and the home page.
export function ItemsTable({
    items,
    showKind,
    compact,
    loading,
    emptyText,
    onOpen,
    onToggleFavorite,
}: ItemsTableProps) {
    if (!items.length) {
        if (loading) {
            return (
                <div className={b('state')}>
                    <Loader size="m" />
                </div>
            );
        }
        return <div className={b('state', {empty: true})}>{emptyText ?? i18n('label_empty')}</div>;
    }

    return (
        <div className={b({compact})} role="list">
            <div className={b('row', {head: true, compact, 'with-kind': showKind})} aria-hidden>
                <div className={b('cell')}>{i18n('column_name')}</div>
                {showKind && <div className={b('cell')}>{i18n('column_type')}</div>}
                <div className={b('cell')}>
                    {items[0]?.kind === 'workbook' && !showKind
                        ? i18n('column_collection')
                        : i18n('column_workbook')}
                </div>
                {!compact && <div className={b('cell')}>{i18n('column_author')}</div>}
                <div className={b('cell')}>{i18n('column_created')}</div>
                <div className={b('cell')} />
            </div>
            {items.map((item) => (
                <Row
                    key={`${item.kind}-${item.id}`}
                    item={item}
                    showKind={showKind}
                    compact={compact}
                    onOpen={onOpen}
                    onToggleFavorite={onToggleFavorite}
                />
            ))}
        </div>
    );
}
