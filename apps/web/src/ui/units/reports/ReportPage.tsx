import React from 'react';

import {
    ArrowDownToLine,
    ArrowUturnCcwLeft,
    ArrowUturnCwRight,
    ChartColumn,
    Gear,
    Heading,
    MagnifierMinus,
    MagnifierPlus,
    Pencil,
    Picture,
    Play,
    Sparkles,
    Text as TextIcon,
} from '@gravity-ui/icons';
import {ActionTooltip, Button, Dialog, Icon, Loader, Text, TextInput} from '@gravity-ui/uikit';
import {toaster} from '@gravity-ui/uikit/toaster-singleton';
import block from 'bem-cn-lite';
import type {Action, Location} from 'history';
import {I18n} from 'i18n';
import {useHistory, useLocation, useParams} from 'react-router-dom';
import {ErrorContentTypes, extractEntryId, makeSlugName} from 'shared';
import type {ReportEntry} from 'shared/schema/mix/actions/report/types';
import {ActionPanel} from 'ui/components/ActionPanel';
import ErrorContent from 'ui/components/ErrorContent/ErrorContent';
import {PageTitle} from 'ui/components/PageTitle';
import {SlugifyUrl} from 'ui/components/SlugifyUrl/SlugifyUrl';
import {useAiStatus} from 'ui/components/SumgreyAi/useAiStatus';
import type {DataLensApiError} from 'ui/typings';
import {parseError} from 'ui/utils/errors/parse';

import type {WorkbookChart} from './api';
import {createReport, generateInsight, getReport, listWorkbookCharts, updateReport} from './api';
import {Inspector} from './components/Inspector';
import {PageView} from './components/PageView';
import {PagesSidebar} from './components/PagesSidebar';
import {Presentation} from './components/Presentation';
import {PrintView} from './components/PrintView';
import {SettingsDialog} from './components/SettingsDialog';
import {useElementSize} from './hooks';
import type {
    ReportData,
    ReportPage as ReportPageData,
    ReportWidget,
    ReportWidgetType,
} from './model';
import {
    FOOTER_HEIGHT,
    GRID,
    clampWidget,
    createDefaultReport,
    createWidget,
    duplicatePage,
    estimateInsightHeight,
    getPageSettings,
    newId,
} from './model';

import './ReportPage.scss';

const b = block('sg-report');
const i18n = I18n.keyset('sumgrey-reports');

const MAX_UNDO = 60;
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2];
const CANVAS_PADDING = 40;
// changes to the same thing within this time are one undo step (typing)
const MERGE_WINDOW = 1200;

const WIDGET_BUTTONS: {type: ReportWidgetType; icon: typeof ChartColumn}[] = [
    {type: 'chart', icon: ChartColumn},
    {type: 'title', icon: Heading},
    {type: 'text', icon: TextIcon},
    {type: 'image', icon: Picture},
    {type: 'insight', icon: Sparkles},
];

// while the report page is open the window never scrolls: the editor scrolls inside
const SCROLL_LOCK_CLASS = 'sg-report-open';

type Mode = 'view' | 'edit';
type ApplyOptions = {transient?: boolean; mergeKey?: string};
// what the user was doing when the unsaved changes stopped them
type Leave = {kind: 'navigate'; location: Location; action: Action} | {kind: 'cancel'};

function getEntryName(entry: ReportEntry | null) {
    return entry?.key.split('/').pop() || '';
}

function isTyping(target: EventTarget | null) {
    const node = target as HTMLElement | null;
    if (!node) {
        return false;
    }
    const tag = node.tagName;
    return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        node.isContentEditable ||
        Boolean(node.closest?.('[role="dialog"], [role="listbox"], [role="menu"]'))
    );
}

function getErrorType(error: unknown) {
    const {status} = parseError(error as DataLensApiError);
    if (status === 404) {
        return ErrorContentTypes.NOT_FOUND;
    }
    if (status === 403) {
        return ErrorContentTypes.NO_ENTRY_ACCESS;
    }
    return ErrorContentTypes.ERROR;
}

function updatePage(
    data: ReportData,
    index: number,
    update: (page: ReportPageData) => ReportPageData,
): ReportData {
    return {
        ...data,
        pages: data.pages.map((page, i) => (i === index ? update(page) : page)),
    };
}

function SaveDialog({
    open,
    loading,
    onSave,
    onClose,
}: {
    open: boolean;
    loading: boolean;
    onSave: (name: string) => void;
    onClose: () => void;
}) {
    // the name is ready before the dialog opens, so the field can select it when it gets the focus
    const [name, setName] = React.useState(() => i18n('label_default-name'));
    const inputRef = React.useRef<HTMLInputElement>(null);

    React.useEffect(() => {
        if (!open) {
            setName(i18n('label_default-name'));
        }
    }, [open]);

    const trimmed = name.trim();
    const submit = () => trimmed && !loading && onSave(trimmed);

    return (
        <Dialog open={open} onClose={onClose} size="s" initialFocus={inputRef}>
            <Dialog.Header caption={i18n('title_save-report')} />
            <Dialog.Body>
                <TextInput
                    size="l"
                    controlRef={inputRef}
                    value={name}
                    onUpdate={setName}
                    controlProps={{
                        'aria-label': i18n('field_name'),
                        maxLength: 120,
                    }}
                    // the suggested name is replaced by typing (an onFocus in controlProps
                    // would be overridden by the TextInput's own)
                    onFocus={(event) => event.currentTarget.select()}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            submit();
                        }
                    }}
                />
            </Dialog.Body>
            <Dialog.Footer
                textButtonApply={i18n('button_save')}
                textButtonCancel={i18n('button_cancel')}
                propsButtonApply={{disabled: !trimmed, loading}}
                onClickButtonApply={submit}
                onClickButtonCancel={onClose}
            />
        </Dialog>
    );
}

// Asked before anything throws away unsaved changes: save them, discard them or go back.
function LeaveDialog({
    open,
    saving,
    onSave,
    onDiscard,
    onClose,
}: {
    open: boolean;
    saving: boolean;
    onSave: () => void;
    onDiscard: () => void;
    onClose: () => void;
}) {
    return (
        <Dialog open={open} onClose={onClose} size="s">
            <Dialog.Header caption={i18n('title_unsaved-changes')} />
            <Dialog.Body>{i18n('label_unsaved-changes')}</Dialog.Body>
            <Dialog.Footer
                textButtonApply={i18n('button_save')}
                textButtonCancel={i18n('button_keep-editing')}
                propsButtonApply={{loading: saving}}
                onClickButtonApply={onSave}
                onClickButtonCancel={onClose}
            >
                <Button view="flat-danger" size="l" disabled={saving} onClick={onDiscard}>
                    {i18n('button_discard')}
                </Button>
            </Dialog.Footer>
        </Dialog>
    );
}

// One editor per report: opening another report, or a new one, starts afresh (a fresh "new"
// even in the same workbook), while the address change right after creating a report here keeps
// the same editor.
export default function ReportPage() {
    const history = useHistory();
    const location = useLocation();
    const params = useParams<{id?: string; workbookId?: string}>();
    const aliases = React.useRef(new Map<string, string>());
    const lastLocation = React.useRef({key: location.key, path: location.pathname, fresh: 0});

    if (location.key !== lastLocation.current.key) {
        // "create a report" again on the page of a new report
        if (history.action === 'PUSH' && location.pathname === lastLocation.current.path) {
            lastLocation.current.fresh += 1;
        }
        lastLocation.current.key = location.key;
        lastLocation.current.path = location.pathname;
    }

    const target = params.id
        ? `report:${extractEntryId(location.pathname)}`
        : `new:${params.workbookId}:${lastLocation.current.fresh}`;
    const key = aliases.current.get(target) ?? target;

    const handleCreated = React.useCallback(
        (entryId: string) => {
            aliases.current.set(`report:${entryId}`, key);
        },
        [key],
    );

    return <ReportEditor key={key} onCreated={handleCreated} />;
}

// A report: view mode (pages one under another), edit mode (pages, canvas, inspector),
// presentation and PDF export.
function ReportEditor({onCreated}: {onCreated: (entryId: string) => void}) {
    const history = useHistory();
    const location = useLocation();
    const params = useParams<{id?: string; workbookId?: string}>();
    const entryId = params.id ? extractEntryId(location.pathname) : null;
    const isNew = !entryId;

    const [entry, setEntry] = React.useState<ReportEntry | null>(null);
    const [loadError, setLoadError] = React.useState<unknown>(null);
    const [saved, setSaved] = React.useState<ReportData | null>(() =>
        isNew ? createDefaultReport() : null,
    );
    const [draft, setDraft] = React.useState<ReportData | null>(saved);
    const [mode, setMode] = React.useState<Mode>(isNew ? 'edit' : 'view');
    const [pageIndex, setPageIndex] = React.useState(0);
    const [selectedId, setSelectedId] = React.useState<string | null>(null);
    const [zoom, setZoom] = React.useState<number | 'fit'>('fit');
    const [charts, setCharts] = React.useState<WorkbookChart[] | null>(null);
    const [settingsOpen, setSettingsOpen] = React.useState(false);
    const [saveOpen, setSaveOpen] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [presenting, setPresenting] = React.useState<number | null>(null);
    const [printing, setPrinting] = React.useState(false);
    const [generatingId, setGeneratingId] = React.useState<string | null>(null);
    const [leave, setLeave] = React.useState<Leave | null>(null);
    const [, setHistoryVersion] = React.useState(0);

    const aiStatus = useAiStatus();
    const [canvasRef, canvasSize] = useElementSize<HTMLDivElement>();
    const [documentRef, documentSize] = useElementSize<HTMLDivElement>();

    const workbookId = entry?.workbookId ?? params.workbookId ?? null;
    const canEdit = isNew || entry?.permissions?.edit !== false;
    const dirty = mode === 'edit' && draft !== saved;
    const allowLeave = React.useRef(false);
    // where to go once the name dialog has saved a new report
    const leaveAfterSave = React.useRef<Leave | null>(null);

    // undo / redo
    const draftRef = React.useRef<ReportData | null>(draft);
    const past = React.useRef<ReportData[]>([]);
    const future = React.useRef<ReportData[]>([]);
    const pendingBase = React.useRef<ReportData | null>(null);
    const lastMerge = React.useRef<{key: string; time: number} | null>(null);

    const resetHistory = React.useCallback(() => {
        past.current = [];
        future.current = [];
        pendingBase.current = null;
        lastMerge.current = null;
        setHistoryVersion((v) => v + 1);
    }, []);

    const replaceDraft = React.useCallback((data: ReportData | null) => {
        draftRef.current = data;
        setDraft(data);
    }, []);

    const apply = React.useCallback(
        (update: (data: ReportData) => ReportData, options: ApplyOptions = {}) => {
            const current = draftRef.current;
            if (!current) {
                return;
            }
            const next = update(current);
            if (next === current) {
                return;
            }
            if (options.transient) {
                pendingBase.current = pendingBase.current ?? current;
            } else {
                const now = Date.now();
                const merge =
                    options.mergeKey &&
                    lastMerge.current?.key === options.mergeKey &&
                    now - lastMerge.current.time < MERGE_WINDOW;
                if (!merge) {
                    past.current.push(pendingBase.current ?? current);
                    if (past.current.length > MAX_UNDO) {
                        past.current.shift();
                    }
                }
                lastMerge.current = options.mergeKey ? {key: options.mergeKey, time: now} : null;
                pendingBase.current = null;
                future.current = [];
                setHistoryVersion((v) => v + 1);
            }
            replaceDraft(next);
        },
        [replaceDraft],
    );

    const undo = React.useCallback(() => {
        const previous = past.current.pop();
        if (previous && draftRef.current) {
            future.current.push(draftRef.current);
            lastMerge.current = null;
            replaceDraft(previous);
            setHistoryVersion((v) => v + 1);
        }
    }, [replaceDraft]);

    const redo = React.useCallback(() => {
        const next = future.current.pop();
        if (next && draftRef.current) {
            past.current.push(draftRef.current);
            lastMerge.current = null;
            replaceDraft(next);
            setHistoryVersion((v) => v + 1);
        }
    }, [replaceDraft]);

    // stable, so the presentation and the print view do not restart on every render
    const closePresentation = React.useCallback(() => setPresenting(null), []);
    const finishPrinting = React.useCallback(() => setPrinting(false), []);

    // load (not again after creating it here)
    React.useEffect(() => {
        if (!entryId || entry?.entryId === entryId) {
            return undefined;
        }
        let cancelled = false;
        setLoadError(null);
        setSaved(null);
        replaceDraft(null);
        getReport(entryId)
            .then((loaded) => {
                if (cancelled) {
                    return;
                }
                setEntry(loaded);
                setSaved(loaded.data);
                replaceDraft(loaded.data);
                setMode('view');
                setPageIndex(0);
                setSelectedId(null);
                resetHistory();
            })
            .catch((error) => {
                if (!cancelled) {
                    setLoadError(error);
                }
            });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [entryId]);

    // the charts of the workbook, for the chart and insight widgets
    React.useEffect(() => {
        if (mode !== 'edit' || !workbookId || charts !== null) {
            return;
        }
        listWorkbookCharts(workbookId)
            .then(setCharts)
            .catch(() => setCharts([]));
    }, [mode, workbookId, charts]);

    // The page fills the window and its parts scroll inside. If anything ever makes the document
    // taller, the window must not scroll with it, or the menu and the editor slide out of view.
    React.useEffect(() => {
        const root = document.documentElement;
        root.classList.add(SCROLL_LOCK_CLASS);
        const keepAtTop = () => {
            if (window.scrollY || window.scrollX) {
                window.scrollTo(0, 0);
            }
        };
        keepAtTop();
        window.addEventListener('scroll', keepAtTop);
        return () => {
            root.classList.remove(SCROLL_LOCK_CLASS);
            window.removeEventListener('scroll', keepAtTop);
        };
    }, []);

    // closing the tab with unsaved changes
    React.useEffect(() => {
        if (!dirty) {
            return undefined;
        }
        const handleUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            // eslint-disable-next-line no-param-reassign
            event.returnValue = true;
        };
        window.addEventListener('beforeunload', handleUnload);
        return () => window.removeEventListener('beforeunload', handleUnload);
    }, [dirty]);

    // going anywhere else in the app with unsaved changes: ask first (LeaveDialog)
    const currentPath = location.pathname;
    React.useEffect(() => {
        if (!dirty) {
            return undefined;
        }
        return history.block((next, action) => {
            if (allowLeave.current) {
                return undefined;
            }
            // the address of this same report (its name in the URL) is not leaving it
            const sameReport = entryId
                ? next.pathname.startsWith('/reports/') && extractEntryId(next.pathname) === entryId
                : action === 'REPLACE' && next.pathname === currentPath;
            if (sameReport) {
                return undefined;
            }
            setLeave({kind: 'navigate', location: next, action});
            return false;
        });
    }, [dirty, history, entryId, currentPath]);

    const navigateTo = React.useCallback(
        (next: Location, action: Action) => {
            allowLeave.current = true;
            if (action === 'REPLACE') {
                history.replace(next);
            } else {
                history.push(next);
            }
            allowLeave.current = false;
        },
        [history],
    );

    const report = draft;
    const currentIndex = report ? Math.min(pageIndex, report.pages.length - 1) : 0;
    const page = report?.pages[currentIndex];
    const pageSize = report && page ? getPageSettings(report.settings, page) : null;
    const selected = page?.widgets.find((widget) => widget.id === selectedId) ?? null;

    // --- widgets ---

    const changeWidget = React.useCallback(
        (widget: ReportWidget, transient = false, mergeKey?: string) => {
            apply(
                (data) =>
                    updatePage(data, currentIndex, (current) => ({
                        ...current,
                        widgets: current.widgets.map((item) =>
                            item.id === widget.id ? widget : item,
                        ),
                    })),
                {transient, mergeKey},
            );
        },
        [apply, currentIndex],
    );

    const handleCanvasChange = React.useCallback(
        (widget: ReportWidget, transient: boolean) => changeWidget(widget, transient),
        [changeWidget],
    );

    const addWidget = (type: ReportWidgetType) => {
        if (!report || !page || !pageSize) {
            return;
        }
        const widget = createWidget(type, pageSize, page.widgets);
        apply((data) =>
            updatePage(data, currentIndex, (current) => ({
                ...current,
                widgets: [...current.widgets, widget],
            })),
        );
        setSelectedId(widget.id);
    };

    const deleteWidget = (widgetId: string) => {
        apply((data) =>
            updatePage(data, currentIndex, (current) => ({
                ...current,
                widgets: current.widgets.filter((item) => item.id !== widgetId),
            })),
        );
        setSelectedId(null);
    };

    const duplicateWidget = (widget: ReportWidget) => {
        if (!pageSize || !page) {
            return;
        }
        const z = page.widgets.reduce((max, item) => Math.max(max, item.z), 0) + 1;
        const copy = clampWidget(
            {
                ...widget,
                id: newId(),
                x: widget.x + GRID * 2,
                y: widget.y + GRID * 2,
                z,
                data: {...widget.data},
            },
            pageSize,
        );
        apply((data) =>
            updatePage(data, currentIndex, (current) => ({
                ...current,
                widgets: [...current.widgets, copy],
            })),
        );
        setSelectedId(copy.id);
    };

    const moveLayer = (widget: ReportWidget, direction: 'front' | 'back') => {
        apply((data) =>
            updatePage(data, currentIndex, (current) => {
                const others = current.widgets
                    .filter((item) => item.id !== widget.id)
                    .sort((one, two) => one.z - two.z);
                const ordered = direction === 'front' ? [...others, widget] : [widget, ...others];
                const zById = new Map(ordered.map((item, index) => [item.id, index + 1]));
                return {
                    ...current,
                    widgets: current.widgets.map((item) => ({
                        ...item,
                        z: zById.get(item.id) ?? item.z,
                    })),
                };
            }),
        );
    };

    const generate = async (widget: ReportWidget) => {
        if (!widget.data.chartId) {
            return;
        }
        setGeneratingId(widget.id);
        try {
            const text = await generateInsight(widget.data.chartId, workbookId);
            apply((data) => ({
                ...data,
                pages: data.pages.map((item) => {
                    const size = getPageSettings(data.settings, item);
                    return {
                        ...item,
                        widgets: item.widgets.map((current) => {
                            if (current.id !== widget.id) {
                                return current;
                            }
                            // grow the box so the whole analysis shows (within the page)
                            const needed = estimateInsightHeight(text, current.w);
                            const room = size.height - current.y - FOOTER_HEIGHT;
                            return {
                                ...current,
                                h: Math.max(current.h, Math.min(needed, room)),
                                data: {
                                    ...current.data,
                                    insight: text,
                                    generatedAt: new Date().toISOString(),
                                },
                            };
                        }),
                    };
                }),
            }));
        } catch (error) {
            toaster.add({
                name: 'sg-report-insight',
                title: i18n('toast_insight-error'),
                content: parseError(error as DataLensApiError).message || undefined,
                theme: 'danger',
                autoHiding: 6000,
            });
        } finally {
            setGeneratingId(null);
        }
    };

    // --- pages ---

    const addPage = () => {
        apply((data) => {
            const pages = [...data.pages];
            pages.splice(currentIndex + 1, 0, {id: newId(), widgets: []});
            return {...data, pages};
        });
        setPageIndex(currentIndex + 1);
        setSelectedId(null);
    };

    const duplicatePageAt = (index: number) => {
        apply((data) => {
            const pages = [...data.pages];
            pages.splice(index + 1, 0, duplicatePage(data.pages[index]));
            return {...data, pages};
        });
        setPageIndex(index + 1);
        setSelectedId(null);
    };

    const deletePageAt = (index: number) => {
        if (!report || report.pages.length <= 1) {
            return;
        }
        apply((data) => ({...data, pages: data.pages.filter((_, i) => i !== index)}));
        setPageIndex(Math.max(0, index <= currentIndex ? currentIndex - 1 : currentIndex));
        setSelectedId(null);
    };

    const movePage = (from: number, to: number) => {
        if (!report || to < 0 || to >= report.pages.length || from === to) {
            return;
        }
        apply((data) => {
            const pages = [...data.pages];
            const [moved] = pages.splice(from, 1);
            pages.splice(to, 0, moved);
            return {...data, pages};
        });
        if (from === currentIndex) {
            setPageIndex(to);
        }
    };

    // --- modes and saving ---

    const startEditing = () => {
        resetHistory();
        setSelectedId(null);
        setMode('edit');
    };

    const discardEdits = () => {
        if (isNew) {
            allowLeave.current = true;
            history.push(workbookId ? `/workbooks/${workbookId}` : '/reports');
            allowLeave.current = false;
            return;
        }
        replaceDraft(saved);
        resetHistory();
        setSelectedId(null);
        setMode('view');
    };

    const cancelEditing = () => {
        if (dirty) {
            setLeave({kind: 'cancel'});
            return;
        }
        discardEdits();
    };

    // after saving, finish what the user was doing (cancelling needs nothing more: saving
    // already went back to view mode)
    const continueLeaving = (target: Leave) => {
        if (target.kind === 'navigate') {
            navigateTo(target.location, target.action);
        }
    };

    const afterSave = (result: ReportEntry, data: ReportData) => {
        setEntry(result);
        setSaved(data);
        replaceDraft(data);
        resetHistory();
        setSelectedId(null);
        setMode('view');
        toaster.add({
            name: 'sg-report-saved',
            title: i18n('toast_saved'),
            theme: 'success',
            autoHiding: 3000,
        });
    };

    const showSaveError = (error: unknown) => {
        toaster.add({
            name: 'sg-report-save-error',
            title: i18n('toast_save-error'),
            content: parseError(error as DataLensApiError).message || undefined,
            theme: 'danger',
            autoHiding: 8000,
        });
    };

    // true once the report is saved
    const save = async (name?: string): Promise<boolean> => {
        const data = draftRef.current;
        if (!data || saving) {
            return false;
        }
        if (isNew && !name) {
            setSaveOpen(true);
            return false;
        }
        setSaving(true);
        try {
            if (isNew && workbookId && name) {
                const created = await createReport(workbookId, name, data);
                // the report's own address keeps this editor (it is the same report)
                onCreated(created.entryId);
                afterSave(created, data);
                setSaveOpen(false);
                allowLeave.current = true;
                history.replace(`/reports/${makeSlugName(created.entryId, name)}`);
                allowLeave.current = false;
                return true;
            }
            if (entryId) {
                const updated = await updateReport(entryId, data);
                afterSave(updated, data);
                return true;
            }
            return false;
        } catch (error) {
            showSaveError(error);
            return false;
        } finally {
            setSaving(false);
        }
    };

    const saveAndLeave = async () => {
        const target = leave;
        if (!target) {
            return;
        }
        if (isNew) {
            // a new report needs its name first; leaving goes on once it is saved
            leaveAfterSave.current = target;
            setLeave(null);
            setSaveOpen(true);
            return;
        }
        if (await save()) {
            setLeave(null);
            continueLeaving(target);
        }
    };

    const discardAndLeave = () => {
        const target = leave;
        setLeave(null);
        if (!target) {
            return;
        }
        if (target.kind === 'cancel') {
            discardEdits();
        } else {
            navigateTo(target.location, target.action);
        }
    };

    const saveNamed = async (value: string) => {
        const target = leaveAfterSave.current;
        if (await save(value)) {
            leaveAfterSave.current = null;
            if (target) {
                continueLeaving(target);
            }
        }
    };

    const closeSaveDialog = () => {
        leaveAfterSave.current = null;
        setSaveOpen(false);
    };

    // --- keyboard ---

    React.useEffect(() => {
        if (mode !== 'edit') {
            return undefined;
        }
        const handleKey = (event: KeyboardEvent) => {
            const mod = event.ctrlKey || event.metaKey;
            if (mod && event.key.toLowerCase() === 's') {
                event.preventDefault();
                save();
                return;
            }
            if (isTyping(event.target) || presenting !== null || printing) {
                return;
            }
            if (mod && event.key.toLowerCase() === 'z') {
                event.preventDefault();
                if (event.shiftKey) {
                    redo();
                } else {
                    undo();
                }
                return;
            }
            if (mod && event.key.toLowerCase() === 'y') {
                event.preventDefault();
                redo();
                return;
            }
            if (!selected || !pageSize) {
                return;
            }
            if (mod && event.key.toLowerCase() === 'd') {
                event.preventDefault();
                duplicateWidget(selected);
                return;
            }
            const step = event.altKey ? 1 : GRID;
            const moves: Record<string, [number, number]> = {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, -step],
                ArrowDown: [0, step],
            };
            if (moves[event.key]) {
                event.preventDefault();
                const [dx, dy] = moves[event.key];
                changeWidget(
                    clampWidget({...selected, x: selected.x + dx, y: selected.y + dy}, pageSize),
                    false,
                    `nudge:${selected.id}`,
                );
            } else if (event.key === 'Delete' || event.key === 'Backspace') {
                event.preventDefault();
                deleteWidget(selected.id);
            } else if (event.key === 'Escape') {
                setSelectedId(null);
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    });

    // --- rendering ---

    if (loadError) {
        return (
            <div className={b({state: 'error'})}>
                <ErrorContent
                    type={getErrorType(loadError)}
                    error={loadError as DataLensApiError}
                />
            </div>
        );
    }

    if (!report || !page || !pageSize) {
        return (
            <div className={b({state: 'loading'})}>
                <Loader size="l" />
            </div>
        );
    }

    const name = getEntryName(entry) || i18n('label_new-report');

    let scale = 1;
    if (zoom === 'fit') {
        const available = {
            width: canvasSize.width - CANVAS_PADDING * 2,
            height: canvasSize.height - CANVAS_PADDING * 2,
        };
        scale =
            available.width > 0 && available.height > 0
                ? Math.min(
                      1.5,
                      available.width / pageSize.width,
                      Math.max(available.height / pageSize.height, 0.5),
                  )
                : 0;
    } else {
        scale = zoom;
    }

    const zoomBy = (direction: 1 | -1) => {
        const current = zoom === 'fit' ? scale : zoom;
        const steps = direction > 0 ? ZOOM_STEPS : [...ZOOM_STEPS].reverse();
        const next = steps.find((value) =>
            direction > 0 ? value > current + 0.001 : value < current - 0.001,
        );
        setZoom(next ?? current);
    };

    const viewButtons = [
        <Button
            key="present"
            view="flat"
            size="m"
            onClick={() => setPresenting(mode === 'edit' ? currentIndex : 0)}
        >
            <Icon data={Play} size={16} />
            {i18n('button_present')}
        </Button>,
        <Button key="pdf" view="flat" size="m" onClick={() => setPrinting(true)}>
            <Icon data={ArrowDownToLine} size={16} />
            {i18n('button_export-pdf')}
        </Button>,
    ];

    const rightItems =
        mode === 'edit'
            ? [
                  ...viewButtons,
                  <Button key="cancel" view="outlined" size="m" onClick={cancelEditing}>
                      {i18n('button_cancel')}
                  </Button>,
                  <Button
                      key="save"
                      view="action"
                      size="m"
                      loading={saving}
                      disabled={!isNew && !dirty}
                      onClick={() => save()}
                  >
                      {i18n('button_save')}
                  </Button>,
              ]
            : [
                  ...viewButtons,
                  canEdit && (
                      <Button key="edit" view="action" size="m" onClick={startEditing}>
                          <Icon data={Pencil} size={16} />
                          {i18n('button_edit')}
                      </Button>
                  ),
              ];

    return (
        <div className={b({mode})}>
            <PageTitle title={name} />
            {entry && (
                <SlugifyUrl entryId={entry.entryId} name={getEntryName(entry)} history={history} />
            )}
            <ActionPanel
                key={entry?.entryId ?? 'new'}
                entryId={entry?.entryId}
                leftItems={
                    entry ? undefined : (
                        <Text key="title" variant="subheader-2" className={b('new-title')}>
                            {name}
                        </Text>
                    )
                }
                rightItems={<div className={b('actions')}>{rightItems}</div>}
            />

            {mode === 'edit' ? (
                <div className={b('editor')}>
                    <PagesSidebar
                        report={report}
                        current={currentIndex}
                        onSelect={(index) => {
                            setPageIndex(index);
                            setSelectedId(null);
                        }}
                        onAdd={addPage}
                        onDuplicate={duplicatePageAt}
                        onDelete={deletePageAt}
                        onMove={movePage}
                    />
                    <div className={b('workspace')}>
                        <div
                            className={b('toolbar')}
                            role="toolbar"
                            aria-label={i18n('label_toolbar')}
                        >
                            <div className={b('toolbar-group')}>
                                {WIDGET_BUTTONS.map(({type, icon}) => (
                                    <Button
                                        key={type}
                                        view="flat"
                                        size="m"
                                        onClick={() => addWidget(type)}
                                    >
                                        <Icon data={icon} size={16} />
                                        {i18n(`widget_${type}`)}
                                    </Button>
                                ))}
                            </div>
                            <div className={b('toolbar-group')}>
                                <ActionTooltip title={i18n('button_undo')}>
                                    <Button
                                        view="flat"
                                        size="m"
                                        aria-label={i18n('button_undo')}
                                        disabled={!past.current.length}
                                        onClick={undo}
                                    >
                                        <Icon data={ArrowUturnCcwLeft} size={16} />
                                    </Button>
                                </ActionTooltip>
                                <ActionTooltip title={i18n('button_redo')}>
                                    <Button
                                        view="flat"
                                        size="m"
                                        aria-label={i18n('button_redo')}
                                        disabled={!future.current.length}
                                        onClick={redo}
                                    >
                                        <Icon data={ArrowUturnCwRight} size={16} />
                                    </Button>
                                </ActionTooltip>
                                <span className={b('separator')} />
                                <ActionTooltip title={i18n('button_zoom-out')}>
                                    <Button
                                        view="flat"
                                        size="m"
                                        aria-label={i18n('button_zoom-out')}
                                        onClick={() => zoomBy(-1)}
                                    >
                                        <Icon data={MagnifierMinus} size={16} />
                                    </Button>
                                </ActionTooltip>
                                <Button
                                    view={zoom === 'fit' ? 'normal' : 'flat'}
                                    size="m"
                                    className={b('zoom')}
                                    title={i18n('button_zoom-fit')}
                                    onClick={() => setZoom('fit')}
                                >
                                    {Math.round(scale * 100)}%
                                </Button>
                                <ActionTooltip title={i18n('button_zoom-in')}>
                                    <Button
                                        view="flat"
                                        size="m"
                                        aria-label={i18n('button_zoom-in')}
                                        onClick={() => zoomBy(1)}
                                    >
                                        <Icon data={MagnifierPlus} size={16} />
                                    </Button>
                                </ActionTooltip>
                                <span className={b('separator')} />
                                <Button view="flat" size="m" onClick={() => setSettingsOpen(true)}>
                                    <Icon data={Gear} size={16} />
                                    {i18n('button_settings')}
                                </Button>
                            </div>
                        </div>
                        <div
                            className={b('canvas')}
                            ref={canvasRef}
                            onPointerDown={(event) => {
                                if (event.target === event.currentTarget) {
                                    setSelectedId(null);
                                }
                            }}
                        >
                            {scale > 0 && (
                                <PageView
                                    report={report}
                                    page={page}
                                    pageIndex={currentIndex}
                                    pageCount={report.pages.length}
                                    scale={scale}
                                    workbookId={workbookId}
                                    editable
                                    selectedId={selectedId}
                                    onSelect={setSelectedId}
                                    onChangeWidget={handleCanvasChange}
                                    className={b('canvas-page')}
                                />
                            )}
                        </div>
                    </div>
                    {selected && (
                        <Inspector
                            key={selected.id}
                            widget={selected}
                            charts={charts}
                            aiEnabled={Boolean(aiStatus?.enabled)}
                            generating={generatingId === selected.id}
                            onChange={(widget) =>
                                changeWidget(widget, false, `inspect:${widget.id}`)
                            }
                            onGenerate={() => generate(selected)}
                            onDuplicate={() => duplicateWidget(selected)}
                            onDelete={() => deleteWidget(selected.id)}
                            onLayer={(direction) => moveLayer(selected, direction)}
                            onClose={() => setSelectedId(null)}
                        />
                    )}
                </div>
            ) : (
                <div className={b('document')} ref={documentRef}>
                    {documentSize.width > 0 &&
                        report.pages.map((item, index) => {
                            const size = getPageSettings(report.settings, item);
                            const pageScale = Math.min(
                                1,
                                (documentSize.width - CANVAS_PADDING * 2) / size.width,
                            );
                            return (
                                <PageView
                                    key={item.id}
                                    report={report}
                                    page={item}
                                    pageIndex={index}
                                    pageCount={report.pages.length}
                                    scale={pageScale}
                                    workbookId={workbookId}
                                    className={b('document-page')}
                                />
                            );
                        })}
                </div>
            )}

            <SettingsDialog
                open={settingsOpen}
                settings={report.settings}
                page={page}
                pageNumber={currentIndex + 1}
                onClose={() => setSettingsOpen(false)}
                onApply={(settings, pageSettings) => {
                    const cleaned = Object.fromEntries(
                        Object.entries(pageSettings ?? {}).filter(
                            ([, value]) => value !== undefined,
                        ),
                    ) as ReportPageData['settings'];
                    apply((data) => ({
                        ...updatePage(data, currentIndex, (current) => ({
                            ...current,
                            settings: Object.keys(cleaned ?? {}).length ? cleaned : undefined,
                        })),
                        settings,
                    }));
                    setSettingsOpen(false);
                }}
            />
            <SaveDialog
                open={saveOpen}
                loading={saving}
                onSave={saveNamed}
                onClose={closeSaveDialog}
            />
            <LeaveDialog
                open={leave !== null}
                saving={saving}
                onSave={saveAndLeave}
                onDiscard={discardAndLeave}
                onClose={() => setLeave(null)}
            />
            {presenting !== null && (
                <Presentation
                    report={report}
                    workbookId={workbookId}
                    startPage={presenting}
                    onClose={closePresentation}
                />
            )}
            {printing && (
                <PrintView
                    report={report}
                    title={name}
                    workbookId={workbookId}
                    onDone={finishPrinting}
                />
            )}
        </div>
    );
}
