import React from 'react';

import {
    Alert,
    Button,
    Checkbox,
    ClipboardButton,
    Dialog,
    Icon,
    Loader,
    Select,
    Text,
    TextInput,
} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import type {
    DataSourceInfo,
    IntegrationsStatus,
    SourceKind,
    SourcePreview,
    SourceSchedule,
} from 'shared/types/sumgrey-sources';
import {SOURCE_SCHEDULES} from 'shared/types/sumgrey-sources';

import {SheetsSelector} from '../SheetsSelector/SheetsSelector';
import type {SelectorSheet} from '../SheetsSelector/SheetsSelector';
import type {ColumnType} from '../parseFile';
import type {CreatedSource} from '../sources';
import {
    SOURCE_ICONS,
    addSourceSheets,
    createRemoteSource,
    getIntegrationsStatus,
    getScheduleTitle,
    getSourceErrorMessage,
    getSourceKindTitle,
    previewSource,
    previewSourceSheets,
} from '../sources';

import './ConnectSourceDialog.scss';

const i18n = I18n.keyset('sumgrey-data');
const b = block('sg-connect-source-dialog');

type RemoteKind = Exclude<SourceKind, 'file'>;

type Props = {
    open: boolean;
    onClose: () => void;
} & (
    | {
          // a new connection
          kind: RemoteKind;
          workbookId: string;
          onCreated: (result: CreatedSource) => void;
          source?: undefined;
      }
    | {
          // more sheets for a connection
          source: DataSourceInfo;
          connectionId: string;
          onAdded: (source: DataSourceInfo) => void;
          kind?: undefined;
      }
);

function getTitleFromUrl(raw: string) {
    try {
        const url = new URL(raw);
        const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
        return (
            last
                .replace(/\.[a-z0-9]{2,5}$/i, '')
                .replace(/[_]+/g, ' ')
                .trim() || url.hostname
        );
    } catch {
        return '';
    }
}

export const ConnectSourceDialog = (props: Props) => {
    const {open, onClose} = props;
    const adding = props.source;
    const kind = (props.source?.kind ?? props.kind) as RemoteKind;

    const [url, setUrl] = React.useState('');
    const [preview, setPreview] = React.useState<SourcePreview | null>(null);
    const [selected, setSelected] = React.useState<string[]>([]);
    const [types, setTypes] = React.useState<Record<string, ColumnType[]>>({});
    const [title, setTitle] = React.useState('');
    const [schedule, setSchedule] = React.useState<SourceSchedule>('daily');
    const [createDatasets, setCreateDatasets] = React.useState(true);
    const [reading, setReading] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [integrations, setIntegrations] = React.useState<IntegrationsStatus | null>(null);

    const googleEmail = integrations?.google.configured ? integrations.google.email : null;
    const existingKeys = React.useMemo(
        () => adding?.sheets.map((sheet) => sheet.key) ?? [],
        [adding],
    );
    const busy = reading || saving;

    const showPreview = React.useCallback(
        (result: SourcePreview) => {
            const firstNew = result.sheets.find(
                (sheet) => sheet.rows && !existingKeys.includes(sheet.key),
            );
            setPreview(result);
            setSelected([...existingKeys, ...(firstNew ? [firstNew.key] : [])]);
            setTypes(
                Object.fromEntries(
                    result.sheets.map((sheet) => [
                        sheet.key,
                        sheet.columns.map((column) => column.type),
                    ]),
                ),
            );
        },
        [existingKeys],
    );

    React.useEffect(() => {
        if (!open) {
            return;
        }

        if (kind === 'gsheets') {
            getIntegrationsStatus()
                .then(setIntegrations)
                .catch(() => setIntegrations(null));
        }

        // the sheets of the file of the connection are read at once
        if (adding) {
            setReading(true);
            setError(null);
            previewSourceSheets(adding.sourceId)
                .then(showPreview)
                .catch((readError) => setError(getSourceErrorMessage(readError)))
                .finally(() => setReading(false));
        }
    }, [open, kind, adding, showPreview]);

    const reset = () => {
        setUrl('');
        setPreview(null);
        setSelected([]);
        setTypes({});
        setTitle('');
        setSchedule('daily');
        setCreateDatasets(true);
        setError(null);
        setReading(false);
        setSaving(false);
    };

    const handleClose = () => {
        if (saving) {
            return;
        }
        reset();
        onClose();
    };

    const handleRead = async () => {
        if (!url.trim()) {
            return;
        }

        setReading(true);
        setError(null);
        setPreview(null);

        try {
            const result = await previewSource(kind, url.trim());
            showPreview(result);
            setTitle(result.title || getTitleFromUrl(url.trim()) || getSourceKindTitle(kind));
        } catch (readError) {
            setError(getSourceErrorMessage(readError, googleEmail));
        } finally {
            setReading(false);
        }
    };

    const handleApply = async () => {
        if (!preview) {
            return;
        }

        const sheets = preview.sheets
            .filter((sheet) => selected.includes(sheet.key) && !existingKeys.includes(sheet.key))
            .map((sheet) => ({
                key: sheet.key,
                columns: sheet.columns.map((column, index) => ({
                    name: column.name,
                    type: types[sheet.key]?.[index] ?? column.type,
                })),
            }));

        if (!sheets.length) {
            return;
        }

        setSaving(true);
        setError(null);

        try {
            if (props.source) {
                const updated = await addSourceSheets(props.source.sourceId, {
                    connectionId: props.connectionId,
                    sheets,
                    createDatasets,
                });
                reset();
                props.onAdded(updated);
            } else {
                const result = await createRemoteSource({
                    workbookId: props.workbookId,
                    kind,
                    title: title.trim(),
                    url: url.trim(),
                    schedule,
                    sheets,
                    createDatasets,
                });
                reset();
                props.onCreated(result);
            }
        } catch (saveError) {
            setSaving(false);
            setError(getSourceErrorMessage(saveError, googleEmail));
        }
    };

    const renderHelp = () => {
        if (kind === 'gsheets') {
            if (googleEmail) {
                return (
                    <div className={b('help')}>
                        <Text color="secondary">{i18n('connect_help-gsheets-private')}</Text>
                        <div className={b('email')}>
                            <Text variant="code-1">{googleEmail}</Text>
                            <ClipboardButton
                                text={googleEmail}
                                size="s"
                                tooltipInitialText={i18n('button_copy')}
                                tooltipSuccessText={i18n('button_copied')}
                            />
                        </div>
                    </div>
                );
            }
            return <Text color="secondary">{i18n('connect_help-gsheets-public')}</Text>;
        }

        return <Text color="secondary">{i18n(`connect_help-${kind}`)}</Text>;
    };

    const renderLink = () => (
        <div className={b('link')}>
            <div className={b('link-row')}>
                <TextInput
                    value={url}
                    onUpdate={(value) => {
                        setUrl(value);
                        setPreview(null);
                    }}
                    placeholder={i18n(`connect_placeholder-${kind}`)}
                    disabled={busy}
                    autoFocus
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            handleRead();
                        }
                    }}
                />
                <Button
                    view={preview ? 'normal' : 'action'}
                    onClick={handleRead}
                    loading={reading}
                    disabled={!url.trim() || saving}
                >
                    {i18n('connect_read')}
                </Button>
            </div>
            {renderHelp()}
        </div>
    );

    const renderPreview = () => {
        if (!preview) {
            return null;
        }

        // adding sheets, and every sheet of the file is already in the connection
        if (
            adding &&
            preview.sheets.every((sheet) => existingKeys.includes(sheet.key) || !sheet.rows)
        ) {
            return <Alert theme="info" message={i18n('connect_no-new-sheets')} />;
        }

        const items: SelectorSheet[] = preview.sheets.map((sheet) => ({
            key: sheet.key,
            name: sheet.name,
            rows: sheet.rows,
            columns: sheet.columns,
            preview: sheet.preview,
            note: existingKeys.includes(sheet.key) ? i18n('connect_sheet-added') : undefined,
            locked: existingKeys.includes(sheet.key),
        }));

        return (
            <div className={b('preview')}>
                <SheetsSelector
                    sheets={items}
                    selected={selected}
                    onSelectedChange={setSelected}
                    types={types}
                    onTypesChange={(key, next) =>
                        setTypes((current) => ({...current, [key]: next}))
                    }
                    truncated={preview.truncated}
                    disabled={busy}
                />
                {!adding && (
                    <div className={b('row')}>
                        <div className={b('field')}>
                            <Text variant="subheader-1">{i18n('source_name')}</Text>
                            <TextInput value={title} onUpdate={setTitle} disabled={busy} />
                        </div>
                        <div className={b('field', {narrow: true})}>
                            <Text variant="subheader-1">{i18n('source_schedule')}</Text>
                            <Select
                                value={[schedule]}
                                onUpdate={([value]) => setSchedule(value as SourceSchedule)}
                                options={SOURCE_SCHEDULES.map((value) => ({
                                    value,
                                    content: getScheduleTitle(value),
                                }))}
                                disabled={busy}
                                width="max"
                            />
                        </div>
                    </div>
                )}
                <Checkbox
                    checked={createDatasets}
                    onUpdate={setCreateDatasets}
                    disabled={busy}
                    content={i18n('source_create-datasets')}
                />
            </div>
        );
    };

    const newSelected = selected.filter((key) => !existingKeys.includes(key));

    return (
        <Dialog open={open} onClose={handleClose} size="l" className={b()}>
            <Dialog.Header
                caption={adding ? i18n('connect_add-sheets-title') : getSourceKindTitle(kind)}
                insertBefore={<Icon data={SOURCE_ICONS[kind]} size={24} className={b('icon')} />}
            />
            <Dialog.Body className={b('body')}>
                {!adding && renderLink()}
                {adding && reading && (
                    <div className={b('loading')}>
                        <Loader size="m" />
                        <Text color="secondary">{i18n('connect_reading')}</Text>
                    </div>
                )}
                {renderPreview()}
                {saving && (
                    <div className={b('saving')}>
                        <Loader size="s" />
                        <Text color="secondary">{i18n('connect_saving')}</Text>
                    </div>
                )}
                {error && <Alert theme="danger" message={error} />}
            </Dialog.Body>
            <Dialog.Footer
                onClickButtonCancel={handleClose}
                onClickButtonApply={handleApply}
                textButtonCancel={i18n('button_cancel')}
                textButtonApply={
                    adding ? i18n('connect_add-sheets-button') : i18n('source_button-create')
                }
                loading={saving}
                propsButtonApply={{
                    disabled: !preview || !newSelected.length || (!adding && !title.trim()),
                }}
                propsButtonCancel={{disabled: saving}}
            />
        </Dialog>
    );
};
