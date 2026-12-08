import React from 'react';

import {Magnifier, Star} from '@gravity-ui/icons';
import {Button, Icon, Label, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import PageTitle from 'ui/components/PageTitle/PageTitle';

import {ItemsTable} from '../ItemsTable/ItemsTable';
import {useDebouncedValue, useFavoriteToggle} from '../SectionList/SectionList';
import type {ListItem} from '../api';
import {fetchFavorites} from '../api';
import type {ItemKind} from '../sections';
import {ENTRY_KINDS} from '../sections';

import './FavoritesPage.scss';

const b = block('sg-favorites');
const list = block('sg-section-list');
const i18n = I18n.keyset('sumgrey-nav');

// The person's starred items (dashboards, charts, datasets, connections, reports).
export function FavoritesPage() {
    const [search, setSearch] = React.useState('');
    const [kind, setKind] = React.useState<ItemKind | 'all'>('all');
    const [items, setItems] = React.useState<ListItem[]>([]);
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState(false);
    const [reloadKey, setReloadKey] = React.useState(0);
    const debouncedSearch = useDebouncedValue(search.trim());
    const toggleFavorite = useFavoriteToggle(setItems);

    React.useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(false);
        fetchFavorites(debouncedSearch)
            .then((result) => {
                if (!cancelled) {
                    setItems(result);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setError(true);
                    setItems([]);
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [debouncedSearch, reloadKey]);

    const visible = kind === 'all' ? items : items.filter((item) => item.kind === kind);
    const counts = items.reduce<Record<string, number>>((acc, item) => {
        acc[item.kind] = (acc[item.kind] || 0) + 1;
        return acc;
    }, {});

    let emptyText: React.ReactNode;
    if (error) {
        emptyText = (
            <div className={list('error')}>
                <span>{i18n('label_error')}</span>
                <Button view="outlined" size="m" onClick={() => setReloadKey((key) => key + 1)}>
                    {i18n('button_retry')}
                </Button>
            </div>
        );
    } else if (debouncedSearch || kind !== 'all') {
        emptyText = i18n('label_empty-search');
    } else {
        emptyText = (
            <div className={b('empty')}>
                <Icon data={Star} size={28} className={b('empty-icon')} />
                <div className={b('empty-title')}>{i18n('label_favorites-empty')}</div>
                <div className={b('empty-hint')}>{i18n('label_favorites-hint')}</div>
            </div>
        );
    }

    const chips: (ItemKind | 'all')[] = ['all', ...ENTRY_KINDS];

    return (
        <div className={list({mode: 'page'})}>
            <PageTitle title={i18n('section_favorites')} />
            <div className={list('header')}>
                <h1 className={list('title')}>{i18n('section_favorites')}</h1>
            </div>
            <div className={list('toolbar')}>
                <TextInput
                    className={list('search')}
                    size="m"
                    value={search}
                    onUpdate={setSearch}
                    placeholder={i18n('placeholder_search')}
                    hasClear
                    startContent={
                        <Icon className={list('search-icon')} data={Magnifier} size={16} />
                    }
                />
            </div>
            <div className={b('chips')} role="radiogroup">
                {chips.map((chip) => {
                    const selected = kind === chip;
                    const count = chip === 'all' ? items.length : counts[chip] || 0;
                    return (
                        <Label
                            key={chip}
                            className={b('chip', {selected})}
                            theme={selected ? 'info' : 'normal'}
                            size="s"
                            interactive
                            onClick={() => setKind(chip)}
                            value={loading ? undefined : String(count)}
                        >
                            {chip === 'all' ? i18n('filter_all') : i18n(`section_${chip}s`)}
                        </Label>
                    );
                })}
            </div>
            <div className={list('content')}>
                <ItemsTable
                    items={visible}
                    showKind
                    loading={loading}
                    emptyText={emptyText}
                    onToggleFavorite={toggleFavorite}
                />
            </div>
        </div>
    );
}

export default FavoritesPage;
