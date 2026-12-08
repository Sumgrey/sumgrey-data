import React from 'react';

import {
    ClockArrowRotateLeft,
    Globe,
    LayoutHeaderCellsLarge,
    Magnifier,
    Sparkles,
    SquareChartBar,
} from '@gravity-ui/icons';
import {Button, Icon, Label, Text, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {useHistory} from 'react-router-dom';
import PageTitle from 'ui/components/PageTitle/PageTitle';
import {Composer} from 'ui/components/SumgreyAi/Composer/Composer';
import type {ComposerSubmit} from 'ui/components/SumgreyAi/Composer/Composer';
import {
    newConversation,
    requestHistory,
    sendMessage,
    setChatOpen,
} from 'ui/components/SumgreyAi/store';
import {useAiStatus} from 'ui/components/SumgreyAi/useAiStatus';
import {CreateMenu} from 'ui/components/SumgreySections/CreateMenu/CreateMenu';
import {ItemsTable} from 'ui/components/SumgreySections/ItemsTable/ItemsTable';
import {
    useDebouncedValue,
    useFavoriteToggle,
} from 'ui/components/SumgreySections/SectionList/SectionList';
import type {ListItem} from 'ui/components/SumgreySections/api';
import {fetchRecentItems} from 'ui/components/SumgreySections/api';
import type {ItemKind} from 'ui/components/SumgreySections/sections';
import {DL} from 'ui/constants/common';

import './HomePage.scss';

const b = block('sg-home');
const i18n = I18n.keyset('sumgrey-home');
const i18nNav = I18n.keyset('sumgrey-nav');

const RECENT_KINDS: (ItemKind | 'all')[] = ['all', 'dashboard', 'chart', 'dataset', 'report'];

type Starter = {key: 'dashboard' | 'insights' | 'open-data'; icon: typeof Sparkles};

const STARTERS: Starter[] = [
    {key: 'dashboard', icon: LayoutHeaderCellsLarge},
    {key: 'insights', icon: SquareChartBar},
    {key: 'open-data', icon: Globe},
];

function getFirstName() {
    const name = (DL.USER_DISPLAY_NAME || '').trim();
    return name ? name.split(/\s+/)[0] : '';
}

// Home: ask Grey, or go back to what you opened last.
export function HomePage() {
    const history = useHistory();
    const status = useAiStatus();
    const enabled = Boolean(status?.enabled);
    const [draft, setDraft] = React.useState('');
    const inputRef = React.useRef<HTMLTextAreaElement>(null);

    const [items, setItems] = React.useState<ListItem[]>([]);
    const [visited, setVisited] = React.useState(true);
    const [loading, setLoading] = React.useState(true);
    const [kind, setKind] = React.useState<ItemKind | 'all'>('all');
    const [search, setSearch] = React.useState('');
    const needle = useDebouncedValue(search.trim().toLowerCase(), 150);
    const toggleFavorite = useFavoriteToggle(setItems);

    React.useEffect(() => {
        let cancelled = false;
        fetchRecentItems(20)
            .then((result) => {
                if (!cancelled) {
                    setItems(result.items);
                    setVisited(result.visited);
                }
            })
            .catch(() => !cancelled && setItems([]))
            .finally(() => !cancelled && setLoading(false));
        return () => {
            cancelled = true;
        };
    }, []);

    const submit: ComposerSubmit = (text, options) => {
        newConversation();
        setChatOpen(true);
        sendMessage(text, options);
    };

    const applyStarter = (starter: Starter) => {
        setDraft(i18n(`prompt_${starter.key}`));
        window.requestAnimationFrame(() => {
            const input = inputRef.current;
            if (input) {
                input.focus();
                input.setSelectionRange(input.value.length, input.value.length);
            }
        });
    };

    const openHistory = () => {
        requestHistory();
        setChatOpen(true);
    };

    const name = getFirstName();
    const visible = items.filter(
        (item) =>
            (kind === 'all' || item.kind === kind) &&
            (!needle || item.name.toLowerCase().includes(needle)),
    );

    return (
        <div className={b()}>
            <PageTitle title={i18n('title_page')} />
            <section className={b('ask')}>
                <h1 className={b('greeting')}>
                    {name ? i18n('title_greeting', {name}) : i18n('title_greeting-anonymous')}
                </h1>

                {status && !enabled ? (
                    <div className={b('off')}>
                        <Icon data={Sparkles} size={20} className={b('off-icon')} />
                        <Text color="secondary">
                            {DL.IS_NATIVE_AUTH_ADMIN
                                ? i18n('label_ai-off-admin')
                                : i18n('label_ai-off')}
                        </Text>
                        {DL.IS_NATIVE_AUTH_ADMIN && (
                            <Button view="action" onClick={() => history.push('/settings/ai')}>
                                {i18n('button_setup-ai')}
                            </Button>
                        )}
                    </div>
                ) : (
                    <React.Fragment>
                        <Composer
                            variant="home"
                            onSubmit={submit}
                            draft={draft}
                            onDraftChange={setDraft}
                            inputRef={inputRef}
                            placeholder={i18n('placeholder_ask')}
                            autoFocus
                        />
                        <div className={b('starters')}>
                            {STARTERS.map((starter) => (
                                <Button
                                    key={starter.key}
                                    view="outlined"
                                    size="l"
                                    className={b('starter')}
                                    onClick={() => applyStarter(starter)}
                                >
                                    <Icon data={starter.icon} size={16} />
                                    {i18n(`chip_${starter.key}`)}
                                </Button>
                            ))}
                            <Button
                                view="outlined"
                                size="l"
                                className={b('starter')}
                                onClick={openHistory}
                            >
                                <Icon data={ClockArrowRotateLeft} size={16} />
                                {i18n('chip_history')}
                            </Button>
                        </div>
                    </React.Fragment>
                )}
            </section>

            <section className={b('recent')}>
                <div className={b('recent-header')}>
                    <h2 className={b('recent-title')}>
                        {visited ? i18n('title_recent') : i18n('title_latest')}
                    </h2>
                    <CreateMenu section="all" />
                </div>
                <div className={b('recent-toolbar')}>
                    <div className={b('kinds')}>
                        {RECENT_KINDS.map((chip) => (
                            <Label
                                key={chip}
                                theme={kind === chip ? 'info' : 'normal'}
                                size="s"
                                interactive
                                className={b('kind')}
                                onClick={() => setKind(chip)}
                            >
                                {chip === 'all'
                                    ? i18nNav('filter_all')
                                    : i18nNav(`section_${chip}s`)}
                            </Label>
                        ))}
                    </div>
                    <TextInput
                        className={b('search')}
                        size="m"
                        value={search}
                        onUpdate={setSearch}
                        placeholder={i18nNav('placeholder_search')}
                        hasClear
                        startContent={
                            <Icon className={b('search-icon')} data={Magnifier} size={16} />
                        }
                    />
                </div>
                <ItemsTable
                    items={visible}
                    showKind
                    loading={loading}
                    emptyText={
                        items.length ? i18nNav('label_empty-search') : i18n('label_recent-empty')
                    }
                    onToggleFavorite={toggleFavorite}
                />
            </section>
        </div>
    );
}

export default HomePage;
