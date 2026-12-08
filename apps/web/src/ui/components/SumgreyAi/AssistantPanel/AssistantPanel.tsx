import React from 'react';

import {
    ArrowUpRightFromSquare,
    Check,
    ChevronDown,
    CircleXmark,
    Pin,
    PinFill,
    Sparkles,
    SquarePlus,
    Xmark,
} from '@gravity-ui/icons';
import {ActionTooltip, Button, Icon, Loader, Text} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {Link, useHistory} from 'react-router-dom';
import {DL} from 'ui/constants/common';

import {ChatChart} from '../ChatChart/ChatChart';
import {ChatHistory} from '../ChatHistory/ChatHistory';
import {AttachmentChip, Composer} from '../Composer/Composer';
import type {ComposerSubmit} from '../Composer/Composer';
import {Markdown} from '../Markdown';
import type {ChatBlock, ChatStep, ChatTurn} from '../store';
import {
    PANEL_MAX_WIDTH,
    PANEL_MIN_WIDTH,
    newConversation,
    requestHistory,
    sendMessage,
    setChatOpen,
    setPanelPinned,
    setPanelWidth,
    useChatState,
} from '../store';
import {useAiStatus} from '../useAiStatus';

import './AssistantPanel.scss';

const b = block('sg-ai-panel');
const i18n = I18n.keyset('sumgrey-ai');

// below this width the panel always floats over the page
const DOCK_MIN_VIEWPORT = 900;

const SUGGESTIONS = [
    'suggestion_data',
    'suggestion_summary',
    'suggestion_open-data',
    'suggestion_dashboard',
] as const;

function stepLabel(step: ChatStep) {
    const label = i18n(`step_${step.name}` as 'step_query_data');
    const base = label.startsWith('step_') ? step.name : label;

    if (step.status === 'ok' && step.name === 'query_data' && step.summary) {
        return `${base} · ${i18n('label_rows', {count: step.summary})}`;
    }

    return base;
}

function Steps({steps}: {steps: ChatStep[]}) {
    return (
        <div className={b('steps')}>
            {steps.map((step) => (
                <div key={step.id} className={b('step', {status: step.status})}>
                    <span className={b('step-icon')}>
                        {step.status === 'running' && <Loader size="s" />}
                        {step.status === 'ok' && <Icon data={Check} size={14} />}
                        {step.status === 'error' && <Icon data={CircleXmark} size={14} />}
                    </span>
                    <Text variant="caption-2" color="secondary">
                        {stepLabel(step)}
                    </Text>
                </div>
            ))}
        </div>
    );
}

function ErrorBlock({message, code}: {message: string; code?: string}) {
    let text = i18n('label_error', {message});

    if (code === 'INCOMPLETE') {
        text = i18n('label_incomplete');
    } else if (code === 'STOPPED') {
        text = i18n('label_stopped');
    }

    return (
        <Text as="div" color={code === 'STOPPED' ? 'secondary' : 'danger'} className={b('error')}>
            {text}
        </Text>
    );
}

function Block({value, canSave}: {value: ChatBlock; canSave: boolean}) {
    switch (value.type) {
        case 'text':
            return <Markdown text={value.text} />;
        case 'steps':
            return <Steps steps={value.steps} />;
        case 'chart':
            return <ChatChart chart={value.chart} canSave={canSave} />;
        case 'entry':
            return (
                <Link to={value.entry.url} className={b('entry')}>
                    <div className={b('entry-text')}>
                        <Text variant="caption-2" color="secondary">
                            {i18n(`entry_${value.entry.kind}` as 'entry_chart')}
                        </Text>
                        <Text variant="body-2" ellipsis>
                            {value.entry.title}
                        </Text>
                    </div>
                    <Icon data={ArrowUpRightFromSquare} size={16} />
                </Link>
            );
        case 'error':
            return <ErrorBlock message={value.message} code={value.code} />;
        default:
            return null;
    }
}

function Turn({turn, canSave}: {turn: ChatTurn; canSave: boolean}) {
    if (turn.role === 'user') {
        return (
            <div className={b('turn', {role: 'user'})}>
                {turn.attachments?.length ? (
                    <div className={b('turn-attachments')}>
                        {turn.attachments.map((item) => (
                            <AttachmentChip key={item.entryId} item={item} />
                        ))}
                    </div>
                ) : null}
                <div className={b('bubble')}>{turn.text}</div>
            </div>
        );
    }

    const last = turn.blocks[turn.blocks.length - 1];
    const waiting =
        turn.pending &&
        (!last || last.type !== 'steps' || last.steps.every((step) => step.status !== 'running'));

    return (
        <div className={b('turn', {role: 'assistant'})}>
            {turn.blocks.map((value, index) => (
                <Block key={index} value={value} canSave={canSave} />
            ))}
            {waiting && (
                <div className={b('thinking')}>
                    <Loader size="s" />
                    <Text variant="caption-2" color="secondary">
                        {i18n('label_thinking')}
                    </Text>
                </div>
            )}
        </div>
    );
}

export function AssistantPanel() {
    const history = useHistory();
    const {open, turns, title, pinned, width, historyRequested} = useChatState();
    const status = useAiStatus();
    const scrollRef = React.useRef<HTMLDivElement>(null);
    const [historyAnchor, setHistoryAnchor] = React.useState<HTMLButtonElement | null>(null);
    const [historyOpen, setHistoryOpen] = React.useState(false);
    const [resizing, setResizing] = React.useState(false);
    const [viewport, setViewport] = React.useState(() => window.innerWidth);

    React.useEffect(() => {
        const handleResize = () => setViewport(window.innerWidth);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const docked = open && pinned && viewport >= DOCK_MIN_VIEWPORT;

    // pinned on a wide enough screen, the page makes room for the panel
    React.useEffect(() => {
        if (!docked) {
            return undefined;
        }
        document.body.classList.add('sg-ai-docked');
        return () => {
            document.body.classList.remove('sg-ai-docked');
            window.dispatchEvent(new Event('resize'));
        };
    }, [docked]);

    React.useEffect(() => {
        document.documentElement.style.setProperty('--sg-ai-panel-width', `${width}px`);
        if (docked && !resizing) {
            // charts and grids measure their container on resize
            window.dispatchEvent(new Event('resize'));
        }
    }, [width, docked, resizing]);

    React.useEffect(() => {
        const node = scrollRef.current;
        if (node) {
            node.scrollTop = node.scrollHeight;
        }
    }, [turns, open]);

    React.useEffect(() => {
        if (open && historyRequested && historyAnchor) {
            setHistoryOpen(true);
            requestHistory(false);
        }
    }, [open, historyRequested, historyAnchor]);

    const startResize = (event: React.PointerEvent) => {
        event.preventDefault();
        const startX = event.clientX;
        const startWidth = width;
        setResizing(true);

        const handleMove = (moveEvent: PointerEvent) => {
            setPanelWidth(startWidth + (startX - moveEvent.clientX), false);
        };
        const handleUp = (upEvent: PointerEvent) => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleUp);
            setPanelWidth(startWidth + (startX - upEvent.clientX));
            setResizing(false);
        };
        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleUp);
    };

    const handleResizeKey = (event: React.KeyboardEvent) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            setPanelWidth(width + (event.key === 'ArrowLeft' ? 24 : -24));
        }
    };

    if (!open) {
        return null;
    }

    const enabled = Boolean(status?.enabled);
    const canSave = Boolean(status?.canEdit);

    const submit: ComposerSubmit = (text, options) => {
        sendMessage(text, options);
    };

    const renderBody = () => {
        if (!status) {
            return <Loader size="m" className={b('loader')} />;
        }

        if (!enabled) {
            return (
                <div className={b('empty')}>
                    <Text color="secondary">
                        {DL.IS_NATIVE_AUTH_ADMIN
                            ? i18n('label_not-configured-admin')
                            : i18n('label_not-configured')}
                    </Text>
                    {DL.IS_NATIVE_AUTH_ADMIN && (
                        <Button
                            view="action"
                            onClick={() => {
                                history.push('/settings/ai');
                                setChatOpen(false);
                            }}
                        >
                            {i18n('button_open-settings')}
                        </Button>
                    )}
                </div>
            );
        }

        if (!turns.length) {
            return (
                <div className={b('empty')}>
                    <Text color="secondary">{i18n('label_intro')}</Text>
                    <div className={b('suggestions')}>
                        {SUGGESTIONS.map((key) => (
                            <Button
                                key={key}
                                view="outlined"
                                size="m"
                                width="max"
                                className={b('suggestion')}
                                onClick={() => sendMessage(i18n(key))}
                            >
                                {i18n(key)}
                            </Button>
                        ))}
                    </div>
                </div>
            );
        }

        return turns.map((turn) => <Turn key={turn.id} turn={turn} canSave={canSave} />);
    };

    return (
        <aside
            className={b({docked, floating: !docked, resizing})}
            style={{width: `min(${width}px, 100vw)`}}
            aria-label={i18n('label_title')}
        >
            <div
                className={b('resizer')}
                role="separator"
                aria-orientation="vertical"
                aria-label={i18n('button_resize')}
                aria-valuemin={PANEL_MIN_WIDTH}
                aria-valuemax={PANEL_MAX_WIDTH}
                aria-valuenow={width}
                tabIndex={0}
                onPointerDown={startResize}
                onKeyDown={handleResizeKey}
            />
            <div className={b('header')}>
                <Icon data={Sparkles} size={18} className={b('logo')} />
                <button
                    type="button"
                    ref={setHistoryAnchor}
                    className={b('title-button')}
                    aria-haspopup="dialog"
                    aria-expanded={historyOpen}
                    title={i18n('button_history')}
                    disabled={!enabled}
                    onClick={() => setHistoryOpen((value) => !value)}
                >
                    <span className={b('title')}>
                        {turns.length ? title || i18n('label_new-chat') : i18n('label_title')}
                    </span>
                    <Icon data={ChevronDown} size={14} className={b('title-chevron')} />
                </button>
                <ChatHistory
                    open={historyOpen}
                    anchor={historyAnchor}
                    onClose={() => setHistoryOpen(false)}
                />
                {turns.length > 0 && (
                    <ActionTooltip title={i18n('button_new-chat')}>
                        <Button
                            view="flat"
                            size="m"
                            aria-label={i18n('button_new-chat')}
                            onClick={newConversation}
                        >
                            <Icon data={SquarePlus} size={16} />
                        </Button>
                    </ActionTooltip>
                )}
                {viewport >= DOCK_MIN_VIEWPORT && (
                    <ActionTooltip title={pinned ? i18n('button_unpin') : i18n('button_pin')}>
                        <Button
                            view="flat"
                            size="m"
                            selected={pinned}
                            aria-pressed={pinned}
                            aria-label={pinned ? i18n('button_unpin') : i18n('button_pin')}
                            onClick={() => setPanelPinned(!pinned)}
                        >
                            <Icon data={pinned ? PinFill : Pin} size={16} />
                        </Button>
                    </ActionTooltip>
                )}
                <ActionTooltip title={i18n('button_close')}>
                    <Button
                        view="flat"
                        size="m"
                        aria-label={i18n('button_close')}
                        onClick={() => setChatOpen(false)}
                    >
                        <Icon data={Xmark} size={16} />
                    </Button>
                </ActionTooltip>
            </div>
            <div className={b('messages')} ref={scrollRef}>
                {renderBody()}
            </div>
            {enabled && (
                <div className={b('footer')}>
                    <Composer onSubmit={submit} autoFocus />
                    <Text variant="caption-1" color="secondary" className={b('note')}>
                        {canSave
                            ? i18n('label_disclaimer')
                            : `${i18n('label_viewer')} ${i18n('label_disclaimer')}`}
                    </Text>
                </div>
            )}
        </aside>
    );
}

export default AssistantPanel;
