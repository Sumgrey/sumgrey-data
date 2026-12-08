import React from 'react';

import {Plus} from '@gravity-ui/icons';
import {ActionTooltip, Button, Icon, Loader, Popup, Text, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {EntryIcon} from 'ui/components/EntryIcon/EntryIcon';

import {useDebouncedValue} from '../../SumgreySections/SectionList/SectionList';
import {fetchRecentItems, searchItems} from '../../SumgreySections/api';
import type {ListItem} from '../../SumgreySections/api';
import type {ChatAttachment} from '../api';
import {toAttachment} from '../usePageAttachment';

import './Composer.scss';

const b = block('sg-ai-attach');
const i18n = I18n.keyset('sumgrey-ai');
const i18nNav = I18n.keyset('sumgrey-nav');

type Props = {
    selected: ChatAttachment[];
    disabled?: boolean;
    full?: boolean;
    size?: 'm' | 'l';
    onPick: (item: ChatAttachment) => void;
};

// "+": attach a dashboard, chart, dataset, connection or report to the next message.
export function AttachPicker({selected, disabled, full, size = 'm', onPick}: Props) {
    const [open, setOpen] = React.useState(false);
    const [search, setSearch] = React.useState('');
    const [items, setItems] = React.useState<ListItem[]>([]);
    const [loading, setLoading] = React.useState(false);
    const [anchor, setAnchor] = React.useState<HTMLButtonElement | null>(null);
    const debounced = useDebouncedValue(search.trim(), 250);

    React.useEffect(() => {
        if (!open) {
            return undefined;
        }
        let cancelled = false;
        setLoading(true);
        const request = debounced
            ? searchItems(debounced)
            : fetchRecentItems(12).then((result) => result.items);
        request
            .then((result) => !cancelled && setItems(result))
            .catch(() => !cancelled && setItems([]))
            .finally(() => !cancelled && setLoading(false));
        return () => {
            cancelled = true;
        };
    }, [open, debounced]);

    const selectedIds = new Set(selected.map((item) => item.entryId));

    const renderList = () => {
        if (loading && !items.length) {
            return (
                <div className={b('state')}>
                    <Loader size="s" />
                </div>
            );
        }
        if (!items.length) {
            return (
                <Text as="div" color="secondary" className={b('state')}>
                    {i18n('label_attach-empty')}
                </Text>
            );
        }
        return items.map((item) => {
            const isSelected = selectedIds.has(item.id);
            return (
                <button
                    key={item.id}
                    type="button"
                    className={b('item', {selected: isSelected})}
                    disabled={isSelected || full}
                    onClick={() => {
                        onPick(toAttachment(item));
                        setOpen(false);
                    }}
                >
                    <EntryIcon
                        entry={{scope: item.scope, type: item.type}}
                        entityIconSize="m"
                        width={20}
                        height={20}
                    />
                    <span className={b('item-text')}>
                        <span className={b('item-name')}>{item.name}</span>
                        <Text variant="caption-1" color="secondary" ellipsis>
                            {[i18nNav(`kind_${item.kind}`), item.workbookTitle]
                                .filter(Boolean)
                                .join(' · ')}
                        </Text>
                    </span>
                </button>
            );
        });
    };

    return (
        <React.Fragment>
            <ActionTooltip title={i18n('button_attach')}>
                <Button
                    ref={setAnchor}
                    view="flat"
                    size={size}
                    disabled={disabled}
                    selected={open}
                    aria-label={i18n('button_attach')}
                    onClick={() => setOpen((value) => !value)}
                >
                    <Icon data={Plus} size={16} />
                </Button>
            </ActionTooltip>
            <Popup
                open={open}
                anchorElement={anchor}
                placement={['top-start', 'bottom-start']}
                onOpenChange={(value) => setOpen(value)}
                className={b()}
            >
                <div className={b('content')}>
                    <TextInput
                        size="m"
                        value={search}
                        onUpdate={setSearch}
                        placeholder={i18n('placeholder_attach-search')}
                        hasClear
                        autoFocus
                    />
                    <Text variant="caption-2" color="secondary" className={b('caption')}>
                        {full
                            ? i18n('label_attach-limit')
                            : debounced
                              ? i18n('label_attach-results')
                              : i18n('label_attach-recent')}
                    </Text>
                    <div className={b('list')}>{renderList()}</div>
                </div>
            </Popup>
        </React.Fragment>
    );
}
