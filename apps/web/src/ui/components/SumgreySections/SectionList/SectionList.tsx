import React from 'react';

import {ArrowUpRightFromSquare, Magnifier, Xmark} from '@gravity-ui/icons';
import {
    ActionTooltip,
    Button,
    Icon,
    SegmentedRadioGroup,
    Select,
    TextInput,
} from '@gravity-ui/uikit';
import {toaster} from '@gravity-ui/uikit/toaster-singleton';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {useHistory} from 'react-router-dom';

import {CreateMenu} from '../CreateMenu/CreateMenu';
import {ItemsTable} from '../ItemsTable/ItemsTable';
import type {ListItem, SortOrder} from '../api';
import {fetchAllWorkbooks, fetchEntriesPage, filterAndSortWorkbooks, setFavorite} from '../api';
import type {SectionConfig} from '../sections';

import './SectionList.scss';

const b = block('sg-section-list');
const i18n = I18n.keyset('sumgrey-nav');

const PAGE_SIZE = 30;
const WORKBOOKS_CACHE_MS = 60 * 1000;

let workbooksCache: {at: number; items: Promise<ListItem[]>} | null = null;

function getWorkbooks(force = false) {
    if (force || !workbooksCache || Date.now() - workbooksCache.at > WORKBOOKS_CACHE_MS) {
        const items = fetchAllWorkbooks();
        workbooksCache = {at: Date.now(), items};
        items.catch(() => {
            workbooksCache = null;
        });
    }
    return workbooksCache.items;
}

export function useDebouncedValue<T>(value: T, delay = 300) {
    const [debounced, setDebounced] = React.useState(value);
    React.useEffect(() => {
        const timer = window.setTimeout(() => setDebounced(value), delay);
        return () => window.clearTimeout(timer);
    }, [value, delay]);
    return debounced;
}

// Optimistic star: flips at once, goes back if storage refuses.
export function useFavoriteToggle(setItems: React.Dispatch<React.SetStateAction<ListItem[]>>) {
    return React.useCallback(
        (item: ListItem) => {
            const next = !item.isFavorite;
            const apply = (value: boolean) =>
                setItems((items) =>
                    items.map((current) =>
                        current.id === item.id ? {...current, isFavorite: value} : current,
                    ),
                );
            apply(next);
            setFavorite(item.id, next).catch(() => {
                apply(!next);
                toaster.add({
                    name: 'sg-favorite-error',
                    title: i18n('toast_favorite-error'),
                    theme: 'danger',
                    autoHiding: 4000,
                });
            });
        },
        [setItems],
    );
}

type State = {
    items: ListItem[];
    page: number;
    hasNextPage: boolean;
    loading: boolean;
    error: boolean;
};

const INITIAL_STATE: State = {items: [], page: 0, hasNextPage: false, loading: true, error: false};

function useSectionItems(
    section: SectionConfig,
    search: string,
    order: SortOrder,
    onlyMine: boolean,
) {
    const [state, setState] = React.useState<State>(INITIAL_STATE);
    const [reloadKey, setReloadKey] = React.useState(0);
    const requestRef = React.useRef(0);

    const load = React.useCallback(
        async (page: number) => {
            const request = ++requestRef.current;
            setState((current) => ({
                ...current,
                loading: true,
                error: false,
                ...(page === 0 ? {items: []} : {}),
            }));
            try {
                let items: ListItem[];
                let hasNextPage: boolean;
                if (section.kind === 'workbook') {
                    const all = filterAndSortWorkbooks(await getWorkbooks(), {
                        search,
                        order,
                        onlyMine,
                    });
                    items = all.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
                    hasNextPage = all.length > (page + 1) * PAGE_SIZE;
                } else {
                    const result = await fetchEntriesPage({
                        scope: section.scope as string,
                        search,
                        order,
                        onlyMine,
                        page,
                        pageSize: PAGE_SIZE,
                    });
                    items = result.items;
                    hasNextPage = result.hasNextPage;
                }
                if (request !== requestRef.current) {
                    return;
                }
                setState((current) => ({
                    items: page === 0 ? items : [...current.items, ...items],
                    page,
                    hasNextPage,
                    loading: false,
                    error: false,
                }));
            } catch {
                if (request === requestRef.current) {
                    setState((current) => ({...current, loading: false, error: true}));
                }
            }
        },
        [section, search, order, onlyMine],
    );

    React.useEffect(() => {
        load(0);
    }, [load, reloadKey]);

    const setItems: React.Dispatch<React.SetStateAction<ListItem[]>> = React.useCallback(
        (update) =>
            setState((current) => ({
                ...current,
                items: typeof update === 'function' ? update(current.items) : update,
            })),
        [],
    );

    return {
        ...state,
        setItems,
        loadMore: () => load(state.page + 1),
        reload: () => {
            if (section.kind === 'workbook') {
                getWorkbooks(true);
            }
            setReloadKey((key) => key + 1);
        },
    };
}

export type SectionListProps = {
    section: SectionConfig;
    mode: 'drawer' | 'page';
    onClose?: () => void;
};

// One section (workbooks, connections, datasets, charts, dashboards, reports) as a list
// with search, order, "mine" and create. The side drawer and the full page share it.
export function SectionList({section, mode, onClose}: SectionListProps) {
    const isDrawer = mode === 'drawer';
    const history = useHistory();
    const [search, setSearch] = React.useState('');
    const [order, setOrder] = React.useState<SortOrder>('newest');
    const [onlyMine, setOnlyMine] = React.useState(false);
    const debouncedSearch = useDebouncedValue(search.trim());

    const {items, hasNextPage, loading, error, setItems, loadMore, reload} = useSectionItems(
        section,
        debouncedSearch,
        order,
        onlyMine,
    );
    const toggleFavorite = useFavoriteToggle(setItems);
    const title = i18n(`section_${section.id}`);

    const orderOptions = [
        {value: 'newest', content: i18n('label_sort-newest')},
        {value: 'oldest', content: i18n('label_sort-oldest')},
        {value: 'name', content: i18n('label_sort-name')},
    ];

    let emptyText: React.ReactNode = debouncedSearch
        ? i18n('label_empty-search')
        : i18n('label_empty');
    if (error) {
        emptyText = (
            <div className={b('error')}>
                <span>{i18n('label_error')}</span>
                <Button view="outlined" size="m" onClick={reload}>
                    {i18n('button_retry')}
                </Button>
            </div>
        );
    }

    return (
        <div className={b({mode})}>
            <div className={b('header')}>
                {isDrawer ? (
                    <h2 className={b('title')}>{title}</h2>
                ) : (
                    <h1 className={b('title')}>{title}</h1>
                )}
                <div className={b('header-actions')}>
                    {!isDrawer && <CreateMenu section={section.id} onNavigate={onClose} />}
                    {isDrawer && (
                        <React.Fragment>
                            <ActionTooltip title={i18n('button_expand')}>
                                <Button
                                    view="flat"
                                    size="m"
                                    onClick={() => {
                                        onClose?.();
                                        history.push(section.path);
                                    }}
                                    aria-label={i18n('button_expand')}
                                >
                                    <Icon data={ArrowUpRightFromSquare} size={16} />
                                </Button>
                            </ActionTooltip>
                            <ActionTooltip title={i18n('button_close')}>
                                <Button
                                    view="flat"
                                    size="m"
                                    onClick={onClose}
                                    aria-label={i18n('button_close')}
                                >
                                    <Icon data={Xmark} size={16} />
                                </Button>
                            </ActionTooltip>
                        </React.Fragment>
                    )}
                </div>
            </div>

            <div className={b('toolbar')}>
                <TextInput
                    className={b('search')}
                    size="m"
                    value={search}
                    onUpdate={setSearch}
                    placeholder={i18n('placeholder_search')}
                    hasClear
                    autoFocus={isDrawer}
                    startContent={<Icon className={b('search-icon')} data={Magnifier} size={16} />}
                />
                <Select
                    size="m"
                    width={isDrawer ? undefined : 180}
                    value={[order]}
                    options={orderOptions}
                    onUpdate={([value]) => setOrder(value as SortOrder)}
                />
                <SegmentedRadioGroup
                    size="m"
                    value={onlyMine ? 'mine' : 'all'}
                    onUpdate={(value) => setOnlyMine(value === 'mine')}
                    options={[
                        {value: 'all', content: i18n('switch_all')},
                        {value: 'mine', content: i18n('switch_mine')},
                    ]}
                />
                {isDrawer && <CreateMenu section={section.id} onNavigate={onClose} />}
            </div>

            <div className={b('content')}>
                <ItemsTable
                    items={error ? [] : items}
                    compact={isDrawer}
                    loading={loading}
                    emptyText={emptyText}
                    onOpen={onClose}
                    onToggleFavorite={toggleFavorite}
                />
                {hasNextPage && !error && (
                    <div className={b('more')}>
                        <Button view="flat-secondary" size="m" loading={loading} onClick={loadMore}>
                            {i18n('button_load-more')}
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
}
