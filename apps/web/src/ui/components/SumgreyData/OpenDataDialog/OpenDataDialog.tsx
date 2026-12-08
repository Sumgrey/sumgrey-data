import React from 'react';

import {Alert, Dialog, Label, Loader, SegmentedRadioGroup, Text, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import type {CreatedDataset, OpenDataItem, OpenDataRequest} from '../api';
import {getApiErrorMessage, getOpenDataCatalog, importOpenData} from '../api';

import './OpenDataDialog.scss';

const i18n = I18n.keyset('sumgrey-data');
const b = block('sg-open-data-dialog');

type Props = {
    open: boolean;
    workbookId: string;
    onClose: () => void;
    onCreated: (dataset: CreatedDataset & {rows: number}) => void;
};

type Mode = 'catalog' | 'ine' | 'eurostat';

// "unit=PC_ACT, sex=T, geo=ES+FR" → {unit: 'PC_ACT', sex: 'T', geo: 'ES+FR'}
function parseFilters(text: string) {
    const filters: Record<string, string> = {};

    text.split(/[,;\n&]+/)
        .map((part) => part.trim())
        .filter(Boolean)
        .forEach((part) => {
            const [key, ...value] = part.split('=');
            if (key && value.length) {
                filters[key.trim()] = value.join('=').trim();
            }
        });

    return filters;
}

export const OpenDataDialog = ({open, workbookId, onClose, onCreated}: Props) => {
    const [catalog, setCatalog] = React.useState<OpenDataItem[] | null>(null);
    const [mode, setMode] = React.useState<Mode>('catalog');
    const [selected, setSelected] = React.useState<string | null>(null);
    const [ineTable, setIneTable] = React.useState('');
    const [inePeriods, setInePeriods] = React.useState('24');
    const [eurostatCode, setEurostatCode] = React.useState('');
    const [eurostatFilters, setEurostatFilters] = React.useState('');
    const [since, setSince] = React.useState('2015');
    const [title, setTitle] = React.useState('');
    const [importing, setImporting] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (!open || catalog) {
            return;
        }

        getOpenDataCatalog()
            .then(setCatalog)
            .catch((loadError) => setError(getApiErrorMessage(loadError)));
    }, [open, catalog]);

    const getRequest = (): OpenDataRequest | null => {
        if (mode === 'catalog') {
            return selected ? {preset: selected} : null;
        }

        if (mode === 'ine') {
            return /^\d+$/.test(ineTable.trim())
                ? {source: 'ine', tableId: ineTable.trim(), periods: Number(inePeriods) || 24}
                : null;
        }

        return eurostatCode.trim()
            ? {
                  source: 'eurostat',
                  dataset: eurostatCode.trim(),
                  filters: parseFilters(eurostatFilters),
                  since: since.trim() || undefined,
              }
            : null;
    };

    const request = getRequest();

    const handleClose = () => {
        if (!importing) {
            setError(null);
            onClose();
        }
    };

    const handleImport = async () => {
        if (!request) {
            return;
        }

        setImporting(true);
        setError(null);

        try {
            const result = await importOpenData({
                workbookId,
                request,
                title: title.trim() || undefined,
            });
            setSelected(null);
            setTitle('');
            onCreated(result);
        } catch (importError) {
            setError(getApiErrorMessage(importError));
        } finally {
            setImporting(false);
        }
    };

    const renderCatalog = () => {
        if (!catalog) {
            return error ? null : <Loader size="m" className={b('loader')} />;
        }

        return (
            <div className={b('catalog')}>
                {catalog.map((item) => (
                    <button
                        type="button"
                        key={item.id}
                        disabled={importing}
                        className={b('item', {selected: selected === item.id})}
                        onClick={() => setSelected(item.id)}
                    >
                        <div className={b('item-header')}>
                            <Text variant="subheader-2">{item.title}</Text>
                            <Label theme="normal" size="xs">
                                {item.provider}
                            </Label>
                        </div>
                        <Text color="secondary" className={b('item-description')}>
                            {item.description}
                        </Text>
                        <Text color="secondary" variant="caption-2">
                            {item.frequency}
                        </Text>
                    </button>
                ))}
            </div>
        );
    };

    const renderIne = () => (
        <div className={b('form')}>
            <div className={b('field')}>
                <Text variant="subheader-1">{i18n('open-data_ine-table')}</Text>
                <TextInput value={ineTable} onUpdate={setIneTable} placeholder="50902" />
                <Text color="secondary">{i18n('open-data_ine-table-hint')}</Text>
            </div>
            <div className={b('field', {narrow: true})}>
                <Text variant="subheader-1">{i18n('open-data_periods')}</Text>
                <TextInput value={inePeriods} onUpdate={setInePeriods} type="number" />
            </div>
        </div>
    );

    const renderEurostat = () => (
        <div className={b('form')}>
            <div className={b('field')}>
                <Text variant="subheader-1">{i18n('open-data_eurostat-code')}</Text>
                <TextInput
                    value={eurostatCode}
                    onUpdate={setEurostatCode}
                    placeholder="une_rt_a"
                />
                <Text color="secondary">{i18n('open-data_eurostat-code-hint')}</Text>
            </div>
            <div className={b('field')}>
                <Text variant="subheader-1">{i18n('open-data_eurostat-filters')}</Text>
                <TextInput
                    value={eurostatFilters}
                    onUpdate={setEurostatFilters}
                    placeholder="unit=PC_ACT, sex=T, age=Y15-74"
                />
                <Text color="secondary">{i18n('open-data_eurostat-filters-hint')}</Text>
            </div>
            <div className={b('field', {narrow: true})}>
                <Text variant="subheader-1">{i18n('open-data_since')}</Text>
                <TextInput value={since} onUpdate={setSince} placeholder="2015" />
            </div>
        </div>
    );

    return (
        <Dialog open={open} onClose={handleClose} size="l" className={b()}>
            <Dialog.Header caption={i18n('open-data_title')} />
            <Dialog.Body className={b('body')}>
                <Text color="secondary">{i18n('open-data_intro')}</Text>
                <SegmentedRadioGroup
                    value={mode}
                    onUpdate={(value) => setMode(value as Mode)}
                    disabled={importing}
                    options={[
                        {value: 'catalog', content: i18n('open-data_catalog')},
                        {value: 'ine', content: i18n('open-data_ine')},
                        {value: 'eurostat', content: i18n('open-data_eurostat')},
                    ]}
                />
                {mode === 'catalog' && renderCatalog()}
                {mode === 'ine' && renderIne()}
                {mode === 'eurostat' && renderEurostat()}
                <div className={b('field')}>
                    <Text variant="subheader-1">{i18n('open-data_name')}</Text>
                    <TextInput value={title} onUpdate={setTitle} disabled={importing} />
                </div>
                {importing && (
                    <div className={b('importing')}>
                        <Loader size="s" />
                        <Text color="secondary">{i18n('open-data_importing')}</Text>
                    </div>
                )}
                {error && <Alert theme="danger" message={error} />}
            </Dialog.Body>
            <Dialog.Footer
                onClickButtonCancel={handleClose}
                onClickButtonApply={handleImport}
                textButtonCancel={i18n('button_cancel')}
                textButtonApply={i18n('open-data_button')}
                loading={importing}
                propsButtonApply={{disabled: !request}}
                propsButtonCancel={{disabled: importing}}
            />
        </Dialog>
    );
};
