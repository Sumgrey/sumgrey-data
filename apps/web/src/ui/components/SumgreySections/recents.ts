import React from 'react';

import {useLocation} from 'react-router-dom';
import {DL} from 'ui/constants/common';

// "Recent" items: what the person opened last, kept in this browser (storage cannot sort by
// visits). Only ids are stored; names and links are read from storage when shown.

const MAX_RECENTS = 30;
const ENTRY_ID_RE = /^([a-z0-9]{13})(?:-|$)/;
const ENTRY_PREFIXES = ['wizard', 'ql', 'datasets', 'connections', 'reports', 'preview', 'editor'];
const NOT_ENTRIES = ['workbooks', 'collections', 'settings', 'favorites', 'profile', 'auth'];

type Visit = {id: string; at: number};

function storageKey() {
    return `sg-recent:${DL.USER_ID || 'anonymous'}`;
}

function read(): Visit[] {
    try {
        const value = JSON.parse(window.localStorage.getItem(storageKey()) || '[]');
        return Array.isArray(value)
            ? value.filter(
                  (visit) => typeof visit?.id === 'string' && typeof visit?.at === 'number',
              )
            : [];
    } catch {
        return [];
    }
}

// The entry id in an item page address (/abc123..., /wizard/abc123..., /datasets/abc123...).
export function getEntryIdFromPath(pathname: string) {
    const parts = pathname.split('/').filter(Boolean);
    const idFrom = (value?: string) => value?.match(ENTRY_ID_RE)?.[1];

    if (!parts.length || NOT_ENTRIES.includes(parts[0])) {
        return undefined;
    }
    if (ENTRY_PREFIXES.includes(parts[0])) {
        return idFrom(parts[1]);
    }
    return idFrom(parts[0]);
}

export function recordVisit(pathname: string) {
    const id = getEntryIdFromPath(pathname);
    if (!id) {
        return;
    }
    const visits = [{id, at: Date.now()}, ...read().filter((visit) => visit.id !== id)];
    try {
        window.localStorage.setItem(storageKey(), JSON.stringify(visits.slice(0, MAX_RECENTS)));
    } catch {
        // storage full or blocked: recents just are not remembered
    }
}

export function getRecentVisits() {
    return read();
}

export function forgetVisit(id: string) {
    try {
        window.localStorage.setItem(
            storageKey(),
            JSON.stringify(read().filter((visit) => visit.id !== id)),
        );
    } catch {
        // nothing to do
    }
}

// Remembers each item page the person opens.
export function useRecentTracker() {
    const {pathname} = useLocation();
    React.useEffect(() => {
        recordVisit(pathname);
    }, [pathname]);
}
