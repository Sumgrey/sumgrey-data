import React from 'react';

import {useLocation} from 'react-router-dom';

import {fetchEntriesByIds} from '../SumgreySections/api';
import type {ListItem} from '../SumgreySections/api';
import {getEntryIdFromPath} from '../SumgreySections/recents';

import type {ChatAttachment} from './api';

const cache = new Map<string, Promise<ListItem | null>>();

function getItem(entryId: string) {
    let item = cache.get(entryId);
    if (!item) {
        item = fetchEntriesByIds([entryId])
            .then((items) => items[0] ?? null)
            .catch(() => null);
        cache.set(entryId, item);
    }
    return item;
}

export function toAttachment(item: ListItem, auto = false): ChatAttachment {
    return {
        entryId: item.id,
        kind: item.kind,
        title: item.name,
        scope: item.scope,
        type: item.type,
        auto,
    };
}

// The item of the page the person is on (dashboard, chart, dataset...), offered as an
// attachment of the next message.
export function usePageAttachment(): ChatAttachment | null {
    const {pathname} = useLocation();
    const entryId = getEntryIdFromPath(pathname);
    const [attachment, setAttachment] = React.useState<ChatAttachment | null>(null);

    React.useEffect(() => {
        let cancelled = false;
        setAttachment(null);
        if (entryId) {
            getItem(entryId).then((item) => {
                if (!cancelled && item) {
                    setAttachment(toAttachment(item, true));
                }
            });
        }
        return () => {
            cancelled = true;
        };
    }, [entryId]);

    return attachment;
}
