import React from 'react';

import {FloppyDisk} from '@gravity-ui/icons';
import {Alert, Button, Icon, Select, Text, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {Link} from 'react-router-dom';
import {ChartWrapper} from 'ui/components/Widgets/Chart/ChartWidgetWithProvider';
import type {ConfigNode} from 'ui/libs/DatalensChartkit/modules/data-provider/charts';

import type {ChatChart as ChatChartData} from '../api';
import {getApiErrorMessage, listWorkbooks, saveChatChart} from '../api';
import {markChartSaved} from '../store';

import './ChatChart.scss';

const b = block('sg-ai-chat-chart');
const i18n = I18n.keyset('sumgrey-ai');

type Props = {
    chart: ChatChartData;
    canSave: boolean;
};

type Workbook = {workbookId: string; title: string};

// A chart the assistant showed in the chat: drawn from its config (nothing saved), with the
// option to save it in a workbook.
export function ChatChart({chart, canSave}: Props) {
    const [saving, setSaving] = React.useState(false);
    const [formOpen, setFormOpen] = React.useState(false);
    const [workbooks, setWorkbooks] = React.useState<Workbook[] | null>(null);
    const [workbookId, setWorkbookId] = React.useState(chart.workbookId || '');
    const [name, setName] = React.useState(chart.title || '');
    const [error, setError] = React.useState('');
    const saved = chart.saved;

    const config = React.useMemo(
        () => ({type: chart.wizardType, data: {shared: chart.config}}) as unknown as ConfigNode,
        // saving the chart must not redraw it
        [chart.wizardType, chart.config],
    );

    const openForm = async () => {
        setFormOpen(true);
        setError('');
        if (!workbooks) {
            try {
                const list = await listWorkbooks();
                setWorkbooks(list);
                if (!workbookId && list.length) {
                    setWorkbookId(list[0].workbookId);
                }
            } catch (loadError) {
                setError(getApiErrorMessage(loadError));
            }
        }
    };

    const handleSave = async () => {
        if (!workbookId) {
            return;
        }
        setSaving(true);
        setError('');
        try {
            const result = await saveChatChart({
                workbookId,
                name: name.trim() || i18n('label_chart-default-name'),
                config: chart.config,
            });
            markChartSaved(chart.id, {url: result.url, name: result.name});
            setFormOpen(false);
        } catch (saveError) {
            setError(getApiErrorMessage(saveError));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={b()}>
            <div className={b('header')}>
                <Text variant="subheader-1" className={b('title')}>
                    {chart.title}
                </Text>
                {canSave && !saved && !formOpen && (
                    <Button view="flat-secondary" size="s" onClick={openForm}>
                        <Icon data={FloppyDisk} size={14} />
                        {i18n('button_save-chart')}
                    </Button>
                )}
                {saved && (
                    <Link to={saved.url} className={b('saved')}>
                        {i18n('toast_chart-saved')} · {i18n('button_open')}
                    </Link>
                )}
            </div>
            <div className={b('body', {type: chart.wizardType})}>
                <ChartWrapper
                    usageType="chart"
                    id=""
                    config={config}
                    params={{}}
                    workbookId={chart.workbookId}
                    menuType="none"
                />
            </div>
            {formOpen && (
                <div className={b('form')}>
                    <div className={b('field')}>
                        <Text variant="caption-2" color="secondary">
                            {i18n('label_workbook')}
                        </Text>
                        <Select
                            size="m"
                            width="max"
                            filterable={(workbooks?.length ?? 0) > 6}
                            value={workbookId ? [workbookId] : []}
                            options={(workbooks ?? []).map((item) => ({
                                value: item.workbookId,
                                content: item.title,
                            }))}
                            onUpdate={([value]) => setWorkbookId(value)}
                            loading={!workbooks && !error}
                        />
                    </div>
                    <div className={b('field')}>
                        <Text variant="caption-2" color="secondary">
                            {i18n('label_chart-name')}
                        </Text>
                        <TextInput size="m" value={name} onUpdate={setName} />
                    </div>
                    <div className={b('actions')}>
                        <Button view="flat" size="m" onClick={() => setFormOpen(false)}>
                            {i18n('button_cancel')}
                        </Button>
                        <Button
                            view="action"
                            size="m"
                            loading={saving}
                            disabled={!workbookId}
                            onClick={handleSave}
                        >
                            {i18n('button_save')}
                        </Button>
                    </div>
                </div>
            )}
            {error && <Alert theme="danger" message={error} className={b('error')} />}
        </div>
    );
}
