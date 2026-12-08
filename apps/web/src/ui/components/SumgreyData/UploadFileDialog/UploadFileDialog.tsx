import React from 'react';

import {ArrowUpFromLine} from '@gravity-ui/icons';
import {
    Alert,
    Button,
    Checkbox,
    Dialog,
    Icon,
    Loader,
    Progress,
    Text,
    TextInput,
} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import type {DataSourceInfo, SourceColumn, SourceSheet} from 'shared/types/sumgrey-sources';

import {SheetsSelector} from '../SheetsSelector/SheetsSelector';
import type {SelectorSheet} from '../SheetsSelector/SheetsSelector';
import {appendUploadRows, createUploadTable, deleteUploadTable} from '../api';
import type {ColumnType, ParsedFile, ParsedSheet} from '../parseFile';
import {
    MAX_FILE_SIZE,
    convertMergedRows,
    findSheet,
    formatPreviewValue,
    getSheetKey,
    mergeColumns,
    parseFile,
} from '../parseFile';
import type {CreatedSource, UploadedSheetBody} from '../sources';
import {createFileSource, getSourceErrorMessage, replaceSourceFile} from '../sources';

import './UploadFileDialog.scss';

const i18n = I18n.keyset('sumgrey-data');
const b = block('sg-upload-file-dialog');

const BATCH_SIZE = 5000;
const PREVIEW_ROWS = 8;
const ACCEPT = '.csv,.tsv,.txt,.xlsx,.xls,.ods';

type Props = {
    open: boolean;
    onClose: () => void;
} & (
    | {
          // a new "File" connection; 'dataset' when it was asked for from Datasets
          workbookId: string;
          target?: 'connection' | 'dataset';
          onCreated: (result: CreatedSource) => void;
          source?: undefined;
      }
    | {
          // a new version of the file of a connection
          source: DataSourceInfo;
          onReplaced: (source: DataSourceInfo) => void;
          workbookId?: undefined;
      }
);

type UploadProgress = {done: number; total: number; stage: 'rows' | 'saving'};

type MergedColumn = {name: string; type: ColumnType; decimalComma: boolean; index: number};

function getTitleFromFileName(name: string) {
    return (
        name
            .replace(/\.[^.]+$/, '')
            .replace(/[_]+/g, ' ')
            .trim() || name
    );
}

// Which sheet of the connection each sheet of the new file replaces.
function matchSheets(parsed: ParsedFile, source?: DataSourceInfo) {
    const matches = new Map<ParsedSheet, SourceSheet>();

    source?.sheets.forEach((sheet) => {
        const found = findSheet(parsed, sheet.key, source.sheets.length);
        if (found && !matches.has(found)) {
            matches.set(found, sheet);
        }
    });

    return matches;
}

export const UploadFileDialog = (props: Props) => {
    const {open, onClose} = props;
    const replacing = props.source;
    const target = props.source ? 'replace' : props.target ?? 'connection';

    const inputRef = React.useRef<HTMLInputElement>(null);
    const [parsed, setParsed] = React.useState<ParsedFile | null>(null);
    const [fileName, setFileName] = React.useState('');
    const [selected, setSelected] = React.useState<string[]>([]);
    const [types, setTypes] = React.useState<Record<string, ColumnType[]>>({});
    const [title, setTitle] = React.useState('');
    const [createDatasets, setCreateDatasets] = React.useState(true);
    const [reading, setReading] = React.useState(false);
    const [dragging, setDragging] = React.useState(false);
    const [progress, setProgress] = React.useState<UploadProgress | null>(null);
    const [error, setError] = React.useState<string | null>(null);

    const busy = reading || Boolean(progress);
    const matches = React.useMemo(
        () => (parsed ? matchSheets(parsed, replacing) : new Map<ParsedSheet, SourceSheet>()),
        [parsed, replacing],
    );

    // the key a sheet is sent with: the one of the sheet it replaces, if any
    const getKey = React.useCallback(
        (file: ParsedFile, sheet: ParsedSheet) =>
            matches.get(sheet)?.key ?? getSheetKey(file, sheet),
        [matches],
    );

    const reset = () => {
        setParsed(null);
        setFileName('');
        setSelected([]);
        setTypes({});
        setTitle('');
        setCreateDatasets(true);
        setError(null);
        setProgress(null);
    };

    const handleClose = () => {
        if (progress) {
            return;
        }
        reset();
        onClose();
    };

    const handleFile = async (file?: File | null) => {
        if (!file) {
            return;
        }

        setError(null);

        if (file.size > MAX_FILE_SIZE) {
            setError(i18n('upload_error-size'));
            return;
        }

        setReading(true);

        try {
            const result = await parseFile(file);

            if (!result.sheets.some((item) => item.rows.length)) {
                setError(i18n('upload_error-empty'));
                return;
            }

            const found = matchSheets(result, replacing);
            const keyOf = (sheet: ParsedSheet) =>
                found.get(sheet)?.key ?? getSheetKey(result, sheet);
            const initial = replacing
                ? result.sheets.filter((sheet) => found.has(sheet)).map(keyOf)
                : result.sheets
                      .filter((sheet) => sheet.rows.length)
                      .slice(0, 1)
                      .map(keyOf);

            setParsed(result);
            setFileName(file.name);
            setSelected(initial);
            setTypes(
                Object.fromEntries(
                    result.sheets.map((sheet) => [
                        keyOf(sheet),
                        sheet.columns.map((column) => column.type),
                    ]),
                ),
            );
            setTitle(getTitleFromFileName(file.name));
        } catch (readError) {
            setError(i18n('upload_error-read', {message: getSourceErrorMessage(readError)}));
        } finally {
            setReading(false);
        }
    };

    const getColumns = (file: ParsedFile, sheet: ParsedSheet): MergedColumn[] => {
        const known = matches.get(sheet);
        if (known) {
            return mergeColumns(known.columns, sheet).columns;
        }

        const chosen = types[getKey(file, sheet)] ?? [];
        return sheet.columns.map((column, index) => ({
            name: column.name,
            type: chosen[index] ?? column.type,
            decimalComma: column.decimalComma,
            index,
        }));
    };

    const getMissingColumns = (sheet: ParsedSheet) => {
        const known = matches.get(sheet);
        return known ? mergeColumns(known.columns, sheet).missing : undefined;
    };

    const handleApply = async () => {
        if (!parsed || !selected.length || (!replacing && !title.trim())) {
            return;
        }

        const sheets = parsed.sheets.filter((sheet) => selected.includes(getKey(parsed, sheet)));
        const total = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);
        const tables: string[] = [];
        const uploaded: UploadedSheetBody[] = [];
        const name = replacing ? replacing.title : title.trim();

        setError(null);
        setProgress({done: 0, total, stage: 'rows'});

        try {
            let done = 0;

            for (const sheet of sheets) {
                const columns = getColumns(parsed, sheet);
                const created = await createUploadTable(
                    sheets.length > 1 ? `${name} ${sheet.name}` : name,
                    columns.map((column) => ({name: column.name, type: column.type})),
                );
                tables.push(created.table);

                for (let start = 0; start < sheet.rows.length; start += BATCH_SIZE) {
                    await appendUploadRows(
                        created.table,
                        convertMergedRows(sheet, columns, start, start + BATCH_SIZE),
                    );
                    done += Math.min(BATCH_SIZE, sheet.rows.length - start);
                    setProgress({done, total, stage: 'rows'});
                }

                uploaded.push({
                    key: getKey(parsed, sheet),
                    name: sheet.name,
                    table: created.table,
                    columns: columns.map(
                        ({name: columnName, type, decimalComma}): SourceColumn => ({
                            name: columnName,
                            type,
                            decimalComma,
                        }),
                    ),
                    rows: sheet.rows.length,
                    missingColumns: getMissingColumns(sheet),
                });
            }

            setProgress({done: total, total, stage: 'saving'});

            if (props.source) {
                const updated = await replaceSourceFile(props.source.sourceId, {
                    fileName,
                    sheets: uploaded,
                });
                reset();
                props.onReplaced(updated);
            } else {
                const result = await createFileSource({
                    workbookId: props.workbookId,
                    title: name,
                    fileName,
                    sheets: uploaded,
                    createDatasets: target === 'dataset' || createDatasets,
                });
                reset();
                props.onCreated(result);
            }
        } catch (uploadError) {
            // tables that were not taken by the connection
            tables.forEach((table) => deleteUploadTable(table).catch(() => {}));
            setProgress(null);
            setError(getSourceErrorMessage(uploadError));
        }
    };

    const renderDropZone = () => (
        <div
            className={b('drop', {dragging})}
            onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                handleFile(event.dataTransfer.files?.[0]);
            }}
        >
            {reading ? (
                <React.Fragment>
                    <Loader size="m" />
                    <Text color="secondary">{i18n('upload_reading')}</Text>
                </React.Fragment>
            ) : (
                <React.Fragment>
                    <Icon data={ArrowUpFromLine} size={28} className={b('drop-icon')} />
                    <Text variant="subheader-2">{i18n('upload_drop')}</Text>
                    <Button view="action" onClick={() => inputRef.current?.click()}>
                        {i18n('upload_choose')}
                    </Button>
                    <Text color="secondary" className={b('hint')}>
                        {replacing ? i18n('replace_hint') : i18n('upload_hint-connection')}
                    </Text>
                </React.Fragment>
            )}
            <input
                ref={inputRef}
                type="file"
                accept={ACCEPT}
                className={b('input')}
                onChange={(event) => {
                    handleFile(event.target.files?.[0]);
                    event.target.value = '';
                }}
            />
        </div>
    );

    const renderSheets = () => {
        if (!parsed) {
            return null;
        }

        const items: SelectorSheet[] = parsed.sheets.map((sheet) => {
            const known = matches.get(sheet);
            let note: string | undefined;
            if (replacing) {
                note = known
                    ? i18n('replace_sheet-replaces', {name: known.name})
                    : i18n('replace_sheet-new');
            }

            return {
                key: getKey(parsed, sheet),
                name: sheet.name,
                rows: sheet.rows.length,
                columns: sheet.columns,
                preview: sheet.rows
                    .slice(0, PREVIEW_ROWS)
                    .map((row) => sheet.columns.map((_, index) => formatPreviewValue(row[index]))),
                note,
                locked: Boolean(known),
            };
        });
        const missing = replacing?.sheets.filter((sheet) => ![...matches.values()].includes(sheet));

        return (
            <div className={b('sheet')}>
                {!replacing && (
                    <div className={b('row')}>
                        <div className={b('field')}>
                            <Text variant="subheader-1">
                                {target === 'dataset' ? i18n('upload_name') : i18n('source_name')}
                            </Text>
                            <TextInput
                                value={title}
                                onUpdate={setTitle}
                                disabled={busy}
                                autoFocus
                            />
                        </div>
                    </div>
                )}
                {replacing && (
                    <Text color="secondary">{i18n('replace_file', {name: fileName})}</Text>
                )}
                {missing && missing.length > 0 && (
                    <Alert
                        theme="warning"
                        message={i18n('replace_missing', {
                            sheets: missing.map((sheet) => sheet.name).join(', '),
                        })}
                    />
                )}
                <SheetsSelector
                    sheets={items}
                    selected={selected}
                    onSelectedChange={setSelected}
                    types={types}
                    // a new version keeps the columns the connection already has
                    onTypesChange={
                        replacing
                            ? undefined
                            : (key, next) => setTypes((current) => ({...current, [key]: next}))
                    }
                    truncated={parsed.truncated}
                    disabled={busy}
                />
                {target === 'connection' && (
                    <Checkbox
                        checked={createDatasets}
                        onUpdate={setCreateDatasets}
                        disabled={busy}
                        content={i18n('source_create-datasets')}
                    />
                )}
            </div>
        );
    };

    const renderProgress = () => {
        if (!progress) {
            return null;
        }

        const percent =
            progress.stage === 'saving'
                ? 100
                : Math.round((progress.done / Math.max(progress.total, 1)) * 100);

        return (
            <div className={b('progress')}>
                <Text color="secondary">
                    {progress.stage === 'saving'
                        ? i18n('source_saving')
                        : i18n('upload_progress', {
                              done: progress.done.toLocaleString(),
                              total: progress.total.toLocaleString(),
                          })}
                </Text>
                <Progress value={percent} size="s" theme="info" />
            </div>
        );
    };

    let caption = i18n('source_new-file');
    let applyText = i18n('source_button-create');
    if (target === 'dataset') {
        caption = i18n('upload_title');
        applyText = i18n('upload_button');
    } else if (target === 'replace') {
        caption = i18n('replace_title');
        applyText = i18n('replace_button');
    }

    return (
        <Dialog open={open} onClose={handleClose} size="l" className={b()}>
            <Dialog.Header caption={caption} />
            <Dialog.Body className={b('body')}>
                {parsed ? renderSheets() : renderDropZone()}
                {renderProgress()}
                {error && <Alert theme="danger" className={b('alert')} message={error} />}
            </Dialog.Body>
            <Dialog.Footer
                onClickButtonCancel={handleClose}
                onClickButtonApply={handleApply}
                textButtonCancel={i18n('button_cancel')}
                textButtonApply={applyText}
                loading={Boolean(progress)}
                propsButtonApply={{
                    disabled: !parsed || !selected.length || (!replacing && !title.trim()),
                }}
                propsButtonCancel={{disabled: Boolean(progress)}}
            >
                {parsed && !progress && (
                    <Button view="flat" onClick={reset}>
                        {i18n('upload_change-file')}
                    </Button>
                )}
            </Dialog.Footer>
        </Dialog>
    );
};
