import React from 'react';

import {ArrowUp, Stop, Xmark} from '@gravity-ui/icons';
import {Button, Icon, TextArea} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {EntryIcon} from 'ui/components/EntryIcon/EntryIcon';

import type {ChatAttachment} from '../api';
import {
    MAX_ATTACHMENTS,
    addAttachment,
    dismissPageAttachment,
    removeAttachment,
    stopChat,
    useChatState,
} from '../store';
import {usePageAttachment} from '../usePageAttachment';

import {AttachPicker} from './AttachPicker';

import './Composer.scss';

const b = block('sg-ai-composer');
const i18n = I18n.keyset('sumgrey-ai');

export type ComposerSubmit = (
    text: string,
    options: {attachments: ChatAttachment[]; withPage: boolean},
) => void;

type Props = {
    onSubmit: ComposerSubmit;
    variant?: 'panel' | 'home';
    placeholder?: string;
    autoFocus?: boolean;
    // text put in the box from outside (home suggestions)
    draft?: string;
    onDraftChange?: (text: string) => void;
    inputRef?: React.Ref<HTMLTextAreaElement>;
};

export function AttachmentChip({item, onRemove}: {item: ChatAttachment; onRemove?: () => void}) {
    return (
        <span className={b('chip', {auto: Boolean(item.auto)})} title={item.title}>
            <EntryIcon
                entry={{scope: item.scope || item.kind, type: item.type}}
                entityIconSize="s"
                width={16}
                height={16}
            />
            <span className={b('chip-text')}>{item.title}</span>
            {onRemove && (
                <button
                    type="button"
                    className={b('chip-remove')}
                    aria-label={i18n('button_remove-attachment')}
                    title={i18n('button_remove-attachment')}
                    onClick={onRemove}
                >
                    <Icon data={Xmark} size={12} />
                </button>
            )}
        </span>
    );
}

// The message box: attachment chips, the text, "+" and send (or stop while Grey answers).
export function Composer({
    onSubmit,
    variant = 'panel',
    placeholder,
    autoFocus,
    draft,
    onDraftChange,
    inputRef,
}: Props) {
    const {busy, attachments, dismissedPageId} = useChatState();
    const pageItem = usePageAttachment();
    const [ownText, setOwnText] = React.useState('');
    const text = draft ?? ownText;
    const setText = onDraftChange ?? setOwnText;
    const isHome = variant === 'home';

    const showPageItem =
        pageItem &&
        pageItem.entryId !== dismissedPageId &&
        !attachments.some((item) => item.entryId === pageItem.entryId);
    const chips = [...(showPageItem && pageItem ? [pageItem] : []), ...attachments];
    const full = chips.length >= MAX_ATTACHMENTS;

    const submit = () => {
        if (!text.trim() || busy) {
            return;
        }
        onSubmit(text, {
            attachments: chips,
            withPage: !pageItem || pageItem.entryId !== dismissedPageId,
        });
        setText('');
    };

    const handleKeyDown = (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
        }
    };

    return (
        <div className={b({variant})}>
            {chips.length > 0 && (
                <div className={b('chips')}>
                    {chips.map((item) => (
                        <AttachmentChip
                            key={item.entryId}
                            item={item}
                            onRemove={() =>
                                item.auto
                                    ? dismissPageAttachment(item.entryId)
                                    : removeAttachment(item.entryId)
                            }
                        />
                    ))}
                </div>
            )}
            <TextArea
                value={text}
                onUpdate={setText}
                onKeyDown={handleKeyDown}
                placeholder={placeholder ?? i18n('placeholder_message')}
                minRows={isHome ? 2 : 1}
                maxRows={isHome ? 10 : 8}
                view="clear"
                size="l"
                className={b('input')}
                autoFocus={autoFocus}
                controlRef={inputRef}
            />
            <div className={b('actions')}>
                <AttachPicker
                    selected={chips}
                    full={full}
                    size={isHome ? 'l' : 'm'}
                    onPick={addAttachment}
                />
                <div className={b('spacer')} />
                {busy ? (
                    <Button
                        view="normal"
                        size={isHome ? 'l' : 'm'}
                        title={i18n('button_stop')}
                        onClick={stopChat}
                    >
                        <Icon data={Stop} size={16} />
                    </Button>
                ) : (
                    <Button
                        view="action"
                        size={isHome ? 'l' : 'm'}
                        title={i18n('button_send')}
                        aria-label={i18n('button_send')}
                        disabled={!text.trim()}
                        onClick={submit}
                    >
                        <Icon data={ArrowUp} size={16} />
                    </Button>
                )}
            </div>
        </div>
    );
}
