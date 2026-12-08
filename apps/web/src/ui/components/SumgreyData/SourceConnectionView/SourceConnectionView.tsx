import React from 'react';

import {dateTime} from '@gravity-ui/date-utils';
import {
    ArrowRotateRight,
    ArrowUpFromLine,
    Ellipsis,
    Link as LinkIcon,
    Plus,
} from '@gravity-ui/icons';
import type {DropdownMenuItem} from '@gravity-ui/uikit';
import {
    Alert,
    Button,
    Dialog,
    DropdownMenu,
    Icon,
    Label,
    Link,
    Loader,
    Select,
    Text,
    TextInput,
} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {useDispatch} from 'react-redux';
import {useHistory} from 'react-router-dom';
import type {DataSourceInfo, SourceSchedule, SourceSheet} from 'shared/types/sumgrey-sources';
import {SOURCE_SCHEDULES} from 'shared/types/sumgrey-sources';
import type {AppDispatch} from 'ui/store';
import {showToast} from 'ui/store/actions/toaster';

import {ConnectSourceDialog} from '../ConnectSourceDialog/ConnectSourceDialog';
import {UploadFileDialog} from '../UploadFileDialog/UploadFileDialog';
import {
    SOURCE_ICONS,
    createSourceDataset,
    getScheduleTitle,
    getSheetWarnings,
    getSource,
    getSourceErrorMessage,
    getSourceKindTitle,
    getStoredErrorMessage,
    refreshSource,
    removeSourceSheet,
    updateSource,
} from '../sources';

import './SourceConnectionView.scss';

const i18n = I18n.keyset('sumgrey-data');
const b = block('sg-source-view');

const POLL_MS = 3000;

type Props = {
    sourceId: string;
    // the connection shown (a copy of a workbook shares the source of the original)
    connectionId: string;
    workbookId: string | null;
    canEdit: boolean;
};

type Dialogs = 'replace' | 'add-sheets' | 'link' | null;

function formatTime(value: string | null) {
    if (!value) {
        return null;
    }
    const time = dateTime({input: value});
    return {relative: time.fromNow(), full: time.format('LLL')};
}

// Page of a connection to a file or a spreadsheet: where the data comes from, how it is kept up
// to date and the sheets it has.
export const SourceConnectionView = ({sourceId, connectionId, workbookId, canEdit}: Props) => {
    const dispatch: AppDispatch = useDispatch();
    const history = useHistory();
    const [source, setSource] = React.useState<DataSourceInfo | null>(null);
    const [loadError, setLoadError] = React.useState<string | null>(null);
    const [actionError, setActionError] = React.useState<string | null>(null);
    const [pending, setPending] = React.useState<string | null>(null);
    const [dialog, setDialog] = React.useState<Dialogs>(null);
    const [removing, setRemoving] = React.useState<SourceSheet | null>(null);
    const [link, setLink] = React.useState('');

    const load = React.useCallback(async () => {
        try {
            setSource(await getSource(sourceId));
            setLoadError(null);
        } catch (error) {
            setLoadError(getSourceErrorMessage(error));
        }
    }, [sourceId]);

    React.useEffect(() => {
        load();
    }, [load]);

    // while it refreshes, the status is read again every few seconds
    const syncing = source?.status === 'syncing';
    React.useEffect(() => {
        if (!syncing) {
            return undefined;
        }
        const timer = window.setInterval(load, POLL_MS);
        return () => window.clearInterval(timer);
    }, [syncing, load]);

    const run = async (key: string, action: () => Promise<DataSourceInfo | void>) => {
        setPending(key);
        setActionError(null);
        try {
            const result = await action();
            if (result) {
                setSource(result);
            }
        } catch (error) {
            setActionError(getSourceErrorMessage(error));
        } finally {
            setPending(null);
        }
    };

    if (loadError) {
        return (
            <div className={b()}>
                <Alert theme="danger" title={i18n('source_load-error')} message={loadError} />
            </div>
        );
    }

    if (!source) {
        return (
            <div className={b('loader')}>
                <Loader size="m" />
            </div>
        );
    }

    const remote = source.kind !== 'file';
    const isCopy = Boolean(source.connectionId) && source.connectionId !== connectionId;
    const lastSync = formatTime(source.lastSyncAt);
    const nextSync = remote && source.schedule !== 'manual' ? formatTime(source.nextSyncAt) : null;
    const storedError = source.status === 'error' ? getStoredErrorMessage(source.lastError) : null;

    const handleCreateDataset = (sheet: SourceSheet) =>
        run(`dataset-${sheet.key}`, async () => {
            if (!workbookId) {
                return;
            }
            const {datasetId} = await createSourceDataset(source.sourceId, {
                key: sheet.key,
                connectionId,
                workbookId,
            });
            history.push(`/datasets/${datasetId}`);
        });

    const handleRemoveSheet = (sheet: SourceSheet) =>
        run(`remove-${sheet.key}`, async () => {
            setRemoving(null);
            return removeSourceSheet(source.sourceId, sheet.key);
        });

    const handleSaved = (updated: DataSourceInfo, message: string) => {
        setDialog(null);
        setSource(updated);
        dispatch(showToast({type: 'success', title: message}));
    };

    const renderStatus = () => {
        if (syncing) {
            return (
                <div className={b('status')}>
                    <Loader size="s" />
                    <Text>{i18n('source_status-syncing')}</Text>
                </div>
            );
        }

        return (
            <div className={b('status')}>
                {source.status === 'error' ? (
                    <Label theme="danger">{i18n('source_status-error')}</Label>
                ) : (
                    <Label theme="success">{i18n('source_status-ok')}</Label>
                )}
                {lastSync && (
                    <Text color="secondary" title={lastSync.full}>
                        {i18n('source_updated', {time: lastSync.relative})}
                    </Text>
                )}
                {nextSync && (
                    <Text color="secondary" title={nextSync.full}>
                        · {i18n('source_next-sync', {time: nextSync.full})}
                    </Text>
                )}
            </div>
        );
    };

    const renderHeader = () => (
        <div className={b('header')}>
            <Icon data={SOURCE_ICONS[source.kind]} size={44} />
            <div className={b('header-text')}>
                <Text variant="subheader-3">{getSourceKindTitle(source.kind)}</Text>
                {remote && source.location.url ? (
                    <Link
                        href={source.location.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={b('url')}
                        title={source.location.url}
                    >
                        {source.location.url}
                    </Link>
                ) : (
                    <Text color="secondary">{source.location.fileName || source.title}</Text>
                )}
            </div>
        </div>
    );

    const renderToolbar = () => (
        <div className={b('toolbar')}>
            {remote && (
                <div className={b('schedule')}>
                    <Text color="secondary">{i18n('source_schedule')}</Text>
                    <Select
                        value={[source.schedule]}
                        onUpdate={([value]) =>
                            run('schedule', () =>
                                updateSource(source.sourceId, {
                                    schedule: value as SourceSchedule,
                                }),
                            )
                        }
                        options={SOURCE_SCHEDULES.map((value) => ({
                            value,
                            content: getScheduleTitle(value),
                        }))}
                        disabled={!canEdit || pending === 'schedule'}
                        width={230}
                    />
                </div>
            )}
            {canEdit && (
                <div className={b('actions')}>
                    {remote && (
                        <Button
                            view="action"
                            loading={pending === 'refresh'}
                            disabled={syncing}
                            onClick={() => run('refresh', () => refreshSource(source.sourceId))}
                        >
                            <Icon data={ArrowRotateRight} size={16} />
                            {i18n('source_refresh')}
                        </Button>
                    )}
                    {remote ? (
                        <Button disabled={syncing} onClick={() => setDialog('add-sheets')}>
                            <Icon data={Plus} size={16} />
                            {i18n('source_add-sheets')}
                        </Button>
                    ) : (
                        <Button view="action" onClick={() => setDialog('replace')}>
                            <Icon data={ArrowUpFromLine} size={16} />
                            {i18n('source_replace')}
                        </Button>
                    )}
                    {remote && (
                        <Button
                            disabled={syncing}
                            onClick={() => {
                                setLink(source.location.url || '');
                                setDialog('link');
                            }}
                        >
                            <Icon data={LinkIcon} size={16} />
                            {i18n('source_change-link')}
                        </Button>
                    )}
                </div>
            )}
        </div>
    );

    const renderSheetActions = (sheet: SourceSheet) => {
        const datasetId = isCopy ? null : sheet.datasetId;
        const items: DropdownMenuItem[] = [
            {
                text: i18n('source_remove-sheet'),
                theme: 'danger',
                disabled: source.sheets.length === 1 || syncing,
                action: () => setRemoving(sheet),
            },
        ];

        return (
            <div className={b('sheet-actions')}>
                {datasetId && (
                    <Button
                        view="flat-action"
                        size="s"
                        onClick={() => history.push(`/datasets/${datasetId}`)}
                    >
                        {i18n('source_open-dataset')}
                    </Button>
                )}
                {canEdit && workbookId && (
                    <Button
                        view={datasetId ? 'flat' : 'outlined'}
                        size="s"
                        loading={pending === `dataset-${sheet.key}`}
                        onClick={() => handleCreateDataset(sheet)}
                    >
                        {datasetId ? i18n('source_another-dataset') : i18n('source_create-dataset')}
                    </Button>
                )}
                {canEdit && (
                    <DropdownMenu
                        items={items}
                        renderSwitcher={(props) => (
                            <Button {...props} view="flat" size="s">
                                <Icon data={Ellipsis} size={16} />
                            </Button>
                        )}
                    />
                )}
            </div>
        );
    };

    const renderSheets = () => (
        <div className={b('sheets')}>
            <Text variant="subheader-2">{i18n('source_sheets')}</Text>
            <table className={b('table')}>
                <thead>
                    <tr>
                        <th>{i18n('source_column-sheet')}</th>
                        <th className={b('number')}>{i18n('source_column-rows')}</th>
                        <th className={b('number')}>{i18n('source_column-columns')}</th>
                        <th>{i18n('source_column-updated')}</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {source.sheets.map((sheet) => {
                        const warnings = getSheetWarnings(sheet.warning);
                        const updated = formatTime(sheet.updatedAt);
                        return (
                            <tr key={sheet.key}>
                                <td>
                                    <div className={b('sheet-name')}>{sheet.name}</div>
                                    {warnings.map((warning) => (
                                        <Text
                                            key={warning}
                                            color="warning"
                                            variant="caption-2"
                                            className={b('warning')}
                                        >
                                            {warning}
                                        </Text>
                                    ))}
                                </td>
                                <td className={b('number')}>{sheet.rows.toLocaleString()}</td>
                                <td
                                    className={b('number')}
                                    title={sheet.columns.map((column) => column.name).join(', ')}
                                >
                                    {sheet.columns.length}
                                </td>
                                <td title={updated?.full}>{updated?.relative ?? '—'}</td>
                                <td>{renderSheetActions(sheet)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );

    return (
        <div className={b()}>
            {renderHeader()}
            {renderStatus()}
            {storedError && !syncing && (
                <Alert
                    theme="danger"
                    title={i18n('source_last-error')}
                    message={storedError}
                    actions={
                        canEdit && remote ? (
                            <Alert.Action
                                onClick={() => run('refresh', () => refreshSource(source.sourceId))}
                            >
                                {i18n('source_retry')}
                            </Alert.Action>
                        ) : undefined
                    }
                />
            )}
            {isCopy && <Alert theme="info" message={i18n('source_copy-note')} />}
            {renderToolbar()}
            {actionError && <Alert theme="danger" message={actionError} />}
            {renderSheets()}

            {dialog === 'replace' && (
                <UploadFileDialog
                    open
                    source={source}
                    onClose={() => setDialog(null)}
                    onReplaced={(updated) => handleSaved(updated, i18n('source_toast-replaced'))}
                />
            )}
            {dialog === 'add-sheets' && (
                <ConnectSourceDialog
                    open
                    source={source}
                    connectionId={connectionId}
                    onClose={() => setDialog(null)}
                    onAdded={(updated) => handleSaved(updated, i18n('source_toast-sheets-added'))}
                />
            )}
            <Dialog open={dialog === 'link'} onClose={() => setDialog(null)} size="m">
                <Dialog.Header caption={i18n('source_change-link')} />
                <Dialog.Body>
                    <div className={b('link-dialog')}>
                        <Text color="secondary">{i18n('source_change-link-hint')}</Text>
                        <TextInput value={link} onUpdate={setLink} autoFocus />
                    </div>
                </Dialog.Body>
                <Dialog.Footer
                    onClickButtonCancel={() => setDialog(null)}
                    onClickButtonApply={() => {
                        setDialog(null);
                        run('link', () => updateSource(source.sourceId, {url: link.trim()}));
                    }}
                    textButtonCancel={i18n('button_cancel')}
                    textButtonApply={i18n('source_change-link-button')}
                    propsButtonApply={{disabled: !link.trim()}}
                />
            </Dialog>
            <Dialog open={Boolean(removing)} onClose={() => setRemoving(null)} size="s">
                <Dialog.Header caption={i18n('source_remove-sheet-title')} />
                <Dialog.Body>
                    {removing && i18n('source_remove-sheet-text', {name: removing.name})}
                </Dialog.Body>
                <Dialog.Footer
                    onClickButtonCancel={() => setRemoving(null)}
                    onClickButtonApply={() => removing && handleRemoveSheet(removing)}
                    textButtonCancel={i18n('button_cancel')}
                    textButtonApply={i18n('source_remove-sheet')}
                    propsButtonApply={{view: 'outlined-danger'}}
                />
            </Dialog>
        </div>
    );
};
