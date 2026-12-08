import React from 'react';

import {Alert, Checkbox, Select, Text} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import type {ColumnType} from '../parseFile';
import {MAX_ROWS} from '../parseFile';

import './SheetsSelector.scss';

const i18n = I18n.keyset('sumgrey-data');
const b = block('sg-sheets-selector');

const TYPES: ColumnType[] = ['string', 'integer', 'float', 'date', 'datetime', 'boolean'];

export type SelectorSheet = {
    key: string;
    name: string;
    rows: number;
    columns: Array<{name: string; type: ColumnType}>;
    // first rows, already formatted as text
    preview: string[][];
    // short text next to the name ("already in the connection", "replaces ...")
    note?: string;
    // shown, but its checkbox cannot change
    locked?: boolean;
};

type Props = {
    sheets: SelectorSheet[];
    selected: string[];
    onSelectedChange: (keys: string[]) => void;
    // column types per sheet key; without onTypesChange they cannot be changed
    types: Record<string, ColumnType[]>;
    onTypesChange?: (key: string, types: ColumnType[]) => void;
    truncated?: boolean;
    disabled?: boolean;
};

// The sheets of a file: which ones to take, the type of each column and their first rows.
export const SheetsSelector = ({
    sheets,
    selected,
    onSelectedChange,
    types,
    onTypesChange,
    truncated,
    disabled,
}: Props) => {
    const [focusedKey, setFocusedKey] = React.useState<string | null>(null);
    const focused =
        sheets.find((sheet) => sheet.key === focusedKey) ??
        sheets.find((sheet) => selected.includes(sheet.key)) ??
        sheets[0];

    if (!focused) {
        return null;
    }

    const toggle = (key: string, checked: boolean) => {
        onSelectedChange(
            checked ? [...selected, key] : selected.filter((selectedKey) => selectedKey !== key),
        );
        if (checked) {
            setFocusedKey(key);
        }
    };

    const focusedTypes = types[focused.key] ?? focused.columns.map((column) => column.type);

    const renderList = () => (
        <div className={b('list')}>
            <Text variant="subheader-1">{i18n('sheets_title')}</Text>
            {sheets.map((sheet) => (
                <div
                    key={sheet.key}
                    className={b('item', {focused: sheet.key === focused.key})}
                    onClick={() => setFocusedKey(sheet.key)}
                >
                    <Checkbox
                        checked={selected.includes(sheet.key)}
                        disabled={disabled || sheet.locked || !sheet.rows}
                        onUpdate={(checked) => toggle(sheet.key, checked)}
                    />
                    <div className={b('item-text')}>
                        <div className={b('item-name')} title={sheet.name}>
                            {sheet.name}
                        </div>
                        <Text color="secondary" variant="caption-2">
                            {sheet.note ||
                                i18n('sheets_rows', {count: sheet.rows.toLocaleString()})}
                        </Text>
                    </div>
                </div>
            ))}
        </div>
    );

    return (
        <div className={b({single: sheets.length === 1})}>
            {sheets.length > 1 && renderList()}
            <div className={b('preview')}>
                <Text variant="subheader-1">
                    {sheets.length > 1
                        ? i18n('sheets_preview-title', {name: focused.name})
                        : i18n('upload_columns')}
                </Text>
                <Text color="secondary" className={b('hint')}>
                    {i18n('upload_preview-note', {
                        count: Math.min(focused.preview.length, focused.rows),
                        total: focused.rows.toLocaleString(),
                    })}
                </Text>
                {truncated && (
                    <Alert
                        theme="warning"
                        message={i18n('upload_truncated', {max: MAX_ROWS.toLocaleString()})}
                    />
                )}
                {focused.columns.length ? (
                    <div className={b('table-wrapper')}>
                        <table className={b('table')}>
                            <thead>
                                <tr>
                                    {focused.columns.map((column, index) => (
                                        <th key={index}>
                                            <div className={b('column-name')} title={column.name}>
                                                {column.name}
                                            </div>
                                            {onTypesChange && !focused.locked ? (
                                                <Select
                                                    size="s"
                                                    width="max"
                                                    disabled={disabled}
                                                    value={[focusedTypes[index] ?? column.type]}
                                                    onUpdate={([value]) => {
                                                        const next = [...focusedTypes];
                                                        next[index] = value as ColumnType;
                                                        onTypesChange(focused.key, next);
                                                    }}
                                                    options={TYPES.map((type) => ({
                                                        value: type,
                                                        content: i18n(`type_${type}`),
                                                    }))}
                                                />
                                            ) : (
                                                <Text color="secondary" variant="caption-2">
                                                    {i18n(
                                                        `type_${focusedTypes[index] ?? column.type}`,
                                                    )}
                                                </Text>
                                            )}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {focused.preview.map((row, rowIndex) => (
                                    <tr key={rowIndex}>
                                        {focused.columns.map((_, index) => (
                                            <td key={index} title={row[index] ?? ''}>
                                                {row[index] ?? ''}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <Text color="secondary">{i18n('sheets_empty')}</Text>
                )}
            </div>
        </div>
    );
};
