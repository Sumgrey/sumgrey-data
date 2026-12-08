import React from 'react';

import {TrashBin} from '@gravity-ui/icons';
import {Button, Icon, Loader, Popup, Text, TextInput} from '@gravity-ui/uikit';
import {toaster} from '@gravity-ui/uikit/toaster-singleton';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import {useDebouncedValue} from '../../SumgreySections/SectionList/SectionList';
import type {ChatSummary} from '../api';
import {getApiErrorMessage, listChats} from '../api';
import {openChat, removeChat, useChatState} from '../store';

import './ChatHistory.scss';

const b = block('sg-ai-history');
const i18n = I18n.keyset('sumgrey-ai');

type Group = 'today' | 'yesterday' | 'week' | 'older';
const GROUPS: Group[] = ['today', 'yesterday', 'week', 'older'];
const DAY = 24 * 60 * 60 * 1000;

function getGroup(date: string, now = new Date()): Group {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const time = new Date(date).getTime();
    if (time >= startOfToday) {
        return 'today';
    }
    if (time >= startOfToday - DAY) {
        return 'yesterday';
    }
    if (time >= startOfToday - 6 * DAY) {
        return 'week';
    }
    return 'older';
}

type Props = {
    open: boolean;
    anchor: HTMLElement | null;
    onClose: () => void;
};

// The person's saved chats, newest first, grouped by day, with search and delete.
export function ChatHistory({open, anchor, onClose}: Props) {
    const {chatId: currentId, historyVersion} = useChatState();
    const [search, setSearch] = React.useState('');
    const [chats, setChats] = React.useState<ChatSummary[] | null>(null);
    const [error, setError] = React.useState(false);
    const [confirmId, setConfirmId] = React.useState<string | null>(null);
    const debounced = useDebouncedValue(search.trim(), 250);

    React.useEffect(() => {
        if (!open) {
            return undefined;
        }
        let cancelled = false;
        setError(false);
        listChats(debounced)
            .then((result) => !cancelled && setChats(result))
            .catch(() => {
                if (!cancelled) {
                    setError(true);
                    setChats([]);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [open, debounced, historyVersion]);

    React.useEffect(() => {
        if (!open) {
            setConfirmId(null);
        }
    }, [open]);

    const handleOpen = (chat: ChatSummary) => {
        onClose();
        if (chat.chatId !== currentId) {
            openChat(chat.chatId).catch((err) =>
                toaster.add({
                    name: 'sg-ai-open-chat',
                    title: i18n('label_history-error'),
                    content: getApiErrorMessage(err),
                    theme: 'danger',
                    autoHiding: 4000,
                }),
            );
        }
    };

    const handleDelete = (chat: ChatSummary) => {
        setConfirmId(null);
        setChats((current) => current?.filter((item) => item.chatId !== chat.chatId) ?? null);
        removeChat(chat.chatId).catch((err) =>
            toaster.add({
                name: 'sg-ai-delete-chat',
                title: i18n('label_delete-error'),
                content: getApiErrorMessage(err),
                theme: 'danger',
                autoHiding: 4000,
            }),
        );
    };

    const renderList = () => {
        if (chats === null) {
            return (
                <div className={b('state')}>
                    <Loader size="s" />
                </div>
            );
        }
        if (!chats.length) {
            return (
                <Text as="div" color="secondary" className={b('state')}>
                    {error
                        ? i18n('label_history-error')
                        : debounced
                          ? i18n('label_attach-empty')
                          : i18n('label_history-empty')}
                </Text>
            );
        }

        const now = new Date();
        return GROUPS.map((group) => {
            const items = chats.filter((chat) => getGroup(chat.updatedAt, now) === group);
            if (!items.length) {
                return null;
            }
            return (
                <div key={group} className={b('group')}>
                    <Text variant="caption-2" color="secondary" className={b('group-title')}>
                        {i18n(`label_history-${group}`)}
                    </Text>
                    {items.map((chat) => (
                        <div
                            key={chat.chatId}
                            className={b('item', {current: chat.chatId === currentId})}
                        >
                            <button
                                type="button"
                                className={b('item-open')}
                                title={chat.title}
                                onClick={() => handleOpen(chat)}
                            >
                                {chat.title || i18n('label_new-chat')}
                            </button>
                            {confirmId === chat.chatId ? (
                                <Button
                                    view="flat-danger"
                                    size="s"
                                    onClick={() => handleDelete(chat)}
                                >
                                    {i18n('button_confirm-delete')}
                                </Button>
                            ) : (
                                <Button
                                    className={b('item-delete')}
                                    view="flat-secondary"
                                    size="s"
                                    title={i18n('button_delete-chat')}
                                    aria-label={i18n('button_delete-chat')}
                                    onClick={() => setConfirmId(chat.chatId)}
                                >
                                    <Icon data={TrashBin} size={14} />
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            );
        });
    };

    return (
        <Popup
            open={open}
            anchorElement={anchor}
            placement={['bottom-start', 'bottom-end']}
            onOpenChange={(value) => !value && onClose()}
            className={b()}
        >
            <div className={b('content')}>
                <TextInput
                    size="m"
                    value={search}
                    onUpdate={setSearch}
                    placeholder={i18n('placeholder_history-search')}
                    hasClear
                    autoFocus
                />
                <div className={b('list')}>{renderList()}</div>
            </div>
        </Popup>
    );
}
