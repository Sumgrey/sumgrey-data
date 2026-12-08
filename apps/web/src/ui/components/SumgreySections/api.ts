import {getEntryNameByKey, makeUserId} from 'shared';
import {DL} from 'ui/constants';
import navigateHelper from 'ui/libs/navigateHelper';
import {getSdk} from 'ui/libs/schematic-sdk';

import {getRecentVisits} from './recents';
import type {ItemKind} from './sections';
import {SCOPE_TO_KIND} from './sections';

export type SortOrder = 'newest' | 'oldest' | 'name';

// One row of any list (sections, favorites, recents, attachments).
export type ListItem = {
    id: string;
    kind: ItemKind;
    name: string;
    scope: string;
    type: string;
    url: string;
    workbookId: string | null;
    workbookTitle: string | null;
    collectionTitle: string | null;
    createdBy: string;
    createdAt: string;
    // null: the item cannot be a favorite (workbooks)
    isFavorite: boolean | null;
    // entry meta (connections to files and spreadsheets have their own icon)
    meta?: unknown;
};

export type ListPage = {items: ListItem[]; hasNextPage: boolean};

type RawEntry = {
    entryId: string;
    scope: string;
    type?: string | null;
    key?: string | null;
    workbookId?: string | null;
    workbookTitle?: string | null;
    collectionTitle?: string | null;
    createdBy?: string;
    createdAt?: string;
    isFavorite?: boolean;
    isLocked?: boolean;
    meta?: unknown;
};

export function getEntryPath(entry: {entryId: string; scope: string; type?: string; key?: string}) {
    const url = new URL(
        navigateHelper.redirectUrlSwitcher({
            entryId: entry.entryId,
            scope: entry.scope,
            type: entry.type || '',
            key: entry.key || '',
        }),
    );
    return url.pathname + url.search;
}

export function toListItem(entry: RawEntry): ListItem {
    const key = entry.key || '';
    return {
        id: entry.entryId,
        kind: SCOPE_TO_KIND[entry.scope] ?? 'chart',
        name: getEntryNameByKey({key}) || entry.entryId,
        scope: entry.scope,
        type: entry.type || '',
        url: getEntryPath({
            entryId: entry.entryId,
            scope: entry.scope,
            type: entry.type || '',
            key,
        }),
        workbookId: entry.workbookId ?? null,
        workbookTitle: entry.workbookTitle ?? null,
        collectionTitle: entry.collectionTitle ?? null,
        createdBy: entry.createdBy || '',
        createdAt: entry.createdAt || '',
        isFavorite: Boolean(entry.isFavorite),
        meta: entry.meta ?? null,
    };
}

function getCreatedBy(onlyMine: boolean) {
    return onlyMine ? [DL.USER_LOGIN, makeUserId(DL.USER_ID)] : undefined;
}

export async function fetchEntriesPage(args: {
    scope: string;
    search: string;
    order: SortOrder;
    onlyMine: boolean;
    page: number;
    pageSize?: number;
}): Promise<ListPage> {
    const {scope, search, order, onlyMine, page, pageSize = 30} = args;
    const response = await getSdk().sdk.us.getEntries({
        scope,
        page,
        pageSize,
        excludeLocked: true,
        filters: search ? {name: search} : undefined,
        orderBy:
            order === 'name'
                ? {field: 'name', direction: 'asc'}
                : {field: 'createdAt', direction: order === 'oldest' ? 'asc' : 'desc'},
        createdBy: getCreatedBy(onlyMine),
    });
    const entries = response.entries as unknown as RawEntry[];
    return {
        items: entries.filter((entry) => !entry.isLocked).map(toListItem),
        hasNextPage: response.hasNextPage,
    };
}

export async function fetchEntriesByIds(ids: string[]): Promise<ListItem[]> {
    if (!ids.length) {
        return [];
    }
    const response = await getSdk().sdk.us.getEntries({ids, excludeLocked: true, pageSize: 100});
    const entries = response.entries as unknown as RawEntry[];
    return entries.filter((entry) => !entry.isLocked && entry.scope !== 'folder').map(toListItem);
}

type StructureItem = {
    entity: 'collection' | 'workbook';
    collectionId?: string | null;
    workbookId?: string;
    title: string;
    createdBy: string;
    createdAt: string;
};

const MAX_COLLECTIONS = 60;

// Every workbook the user can see, walking the collections tree. Storage only lists one
// collection at a time, which is fine for a self-hosted installation.
export async function fetchAllWorkbooks(): Promise<ListItem[]> {
    const sdk = getSdk().sdk;
    const workbooks: ListItem[] = [];
    const queue: {collectionId: string | null; title: string | null}[] = [
        {collectionId: null, title: null},
    ];
    let visited = 0;

    while (queue.length && visited < MAX_COLLECTIONS) {
        const batch = queue.splice(0, 8);
        visited += batch.length;
        const results = await Promise.all(
            batch.map(async (collection) => {
                const items: StructureItem[] = [];
                // no page on the first call: a null page reaches storage as the text "null"
                let page: string | undefined;
                do {
                    const response = await sdk.us.getStructureItems({
                        collectionId: collection.collectionId,
                        page,
                        pageSize: 200,
                    });
                    items.push(...(response.items as unknown as StructureItem[]));
                    page = response.nextPageToken ?? undefined;
                } while (page);
                return {collection, items};
            }),
        );

        for (const {collection, items} of results) {
            for (const item of items) {
                if (item.entity === 'collection' && item.collectionId) {
                    queue.push({collectionId: item.collectionId, title: item.title});
                } else if (item.entity === 'workbook' && item.workbookId) {
                    workbooks.push({
                        id: item.workbookId,
                        kind: 'workbook',
                        name: item.title,
                        scope: 'workbook',
                        type: '',
                        url: `/workbooks/${item.workbookId}`,
                        workbookId: item.workbookId,
                        workbookTitle: null,
                        collectionTitle: collection.title,
                        createdBy: item.createdBy,
                        createdAt: item.createdAt,
                        isFavorite: null,
                    });
                }
            }
        }
    }

    return workbooks;
}

export function filterAndSortWorkbooks(
    workbooks: ListItem[],
    {search, order, onlyMine}: {search: string; order: SortOrder; onlyMine: boolean},
) {
    const needle = search.trim().toLowerCase();
    const mine = new Set(getCreatedBy(true));
    const filtered = workbooks.filter(
        (item) =>
            (!needle || item.name.toLowerCase().includes(needle)) &&
            (!onlyMine || mine.has(item.createdBy)),
    );
    return filtered.sort((a, b) => {
        if (order === 'name') {
            return a.name.localeCompare(b.name);
        }
        const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return order === 'oldest' ? diff : -diff;
    });
}

export async function fetchFavorites(search: string): Promise<ListItem[]> {
    const items: ListItem[] = [];
    let page = 0;
    let hasNextPage = true;
    while (hasNextPage && page < 10) {
        const response = await getSdk().sdk.us.getFavorites({
            page,
            pageSize: 100,
            filters: search ? {name: search} : undefined,
            orderBy: {field: 'name', direction: 'asc'},
        });
        const entries = response.entries as unknown as RawEntry[];
        items.push(
            ...entries
                .filter((entry) => !entry.isLocked && entry.scope !== 'folder')
                .map((entry) => ({...toListItem(entry), isFavorite: true})),
        );
        hasNextPage = response.hasNextPage;
        page += 1;
    }
    return items;
}

export async function setFavorite(entryId: string, isFavorite: boolean) {
    if (isFavorite) {
        await getSdk().sdk.us.addFavorite({entryId});
    } else {
        await getSdk().sdk.us.deleteFavorite({entryId});
    }
}

const RECENT_SCOPES = ['dash', 'widget', 'dataset', 'report'];
const SEARCH_SCOPES = ['dash', 'widget', 'dataset', 'connection', 'report'];

async function fetchLatestCreated(scopes: string[], search: string, perScope: number) {
    const pages = await Promise.all(
        scopes.map((scope) =>
            fetchEntriesPage({
                scope,
                search,
                order: 'newest',
                onlyMine: false,
                page: 0,
                pageSize: perScope,
            }).catch(() => ({items: [] as ListItem[], hasNextPage: false})),
        ),
    );
    return pages.flatMap((page) => page.items);
}

// What the person opened last in this browser; when there is nothing yet, the newest items.
export async function fetchRecentItems(limit = 20): Promise<{items: ListItem[]; visited: boolean}> {
    const visits = getRecentVisits().slice(0, limit);
    if (visits.length) {
        const found = new Map(
            (await fetchEntriesByIds(visits.map((visit) => visit.id))).map((item) => [
                item.id,
                item,
            ]),
        );
        const items = visits
            .map((visit) => found.get(visit.id))
            .filter((item): item is ListItem => Boolean(item));
        if (items.length) {
            return {items, visited: true};
        }
    }

    const latest = await fetchLatestCreated(RECENT_SCOPES, '', 8);
    latest.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return {items: latest.slice(0, limit), visited: false};
}

// Items of every kind whose name contains the text (the chat's "+" picker).
export async function searchItems(search: string, perKind = 5) {
    return fetchLatestCreated(SEARCH_SCOPES, search, perKind);
}
