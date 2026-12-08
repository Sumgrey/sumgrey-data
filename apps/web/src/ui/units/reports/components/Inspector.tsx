import React from 'react';

import {
    ArrowDownToSquare,
    ArrowUpFromSquare,
    Copy,
    Sparkles,
    TrashBin,
    Xmark,
} from '@gravity-ui/icons';
import {
    ActionTooltip,
    Button,
    Icon,
    SegmentedRadioGroup,
    Select,
    Text,
    TextArea,
    TextInput,
} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import type {WorkbookChart} from '../api';
import type {ReportWidget} from '../model';

import './Inspector.scss';

const b = block('sg-report-inspector');
const i18n = I18n.keyset('sumgrey-reports');

type Props = {
    widget: ReportWidget;
    charts: WorkbookChart[] | null;
    aiEnabled: boolean;
    generating: boolean;
    onChange: (widget: ReportWidget) => void;
    onGenerate: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    onLayer: (direction: 'front' | 'back') => void;
    onClose: () => void;
};

function Field({label, children}: {label: string; children: React.ReactNode}) {
    return (
        <div className={b('field')} role="group" aria-label={label}>
            <Text variant="caption-2" color="secondary">
                {label}
            </Text>
            {children}
        </div>
    );
}

function NumberInput({value, onChange}: {value: number; onChange: (value: number) => void}) {
    return (
        <TextInput
            size="s"
            type="number"
            value={String(Math.round(value))}
            onUpdate={(text) => {
                const number = Number(text);
                if (Number.isFinite(number)) {
                    onChange(number);
                }
            }}
        />
    );
}

// Settings of the selected widget: content, position and size, look, layers.
export function Inspector({
    widget,
    charts,
    aiEnabled,
    generating,
    onChange,
    onGenerate,
    onDuplicate,
    onDelete,
    onLayer,
    onClose,
}: Props) {
    const setData = (data: Partial<ReportWidget['data']>) =>
        onChange({...widget, data: {...widget.data, ...data}});
    const align = widget.data.align ?? 'left';

    const alignControl = (
        <Field label={i18n('field_align')}>
            <SegmentedRadioGroup
                size="s"
                value={align}
                onUpdate={(value) => setData({align: value as 'left'})}
                options={[
                    {value: 'left', content: i18n('align_left')},
                    {value: 'center', content: i18n('align_center')},
                    {value: 'right', content: i18n('align_right')},
                ]}
            />
        </Field>
    );

    const chartSelect = (
        <Field label={i18n('field_chart')}>
            <Select
                size="m"
                width="max"
                filterable={(charts?.length ?? 0) > 6}
                loading={charts === null}
                placeholder={i18n('placeholder_choose-chart')}
                value={widget.data.chartId ? [widget.data.chartId] : []}
                options={(charts ?? []).map((chart) => ({
                    value: chart.entryId,
                    content: chart.name,
                }))}
                onUpdate={([chartId]) => {
                    const chart = charts?.find((item) => item.entryId === chartId);
                    setData({
                        chartId,
                        text:
                            widget.type === 'chart' &&
                            (!widget.data.text || widget.data.text === '')
                                ? chart?.name ?? ''
                                : widget.data.text,
                        ...(widget.type === 'insight' ? {insight: '', generatedAt: undefined} : {}),
                    });
                }}
            />
        </Field>
    );

    let content: React.ReactNode = null;
    switch (widget.type) {
        case 'chart':
            content = (
                <React.Fragment>
                    {chartSelect}
                    <Field label={i18n('field_caption')}>
                        <TextInput
                            size="m"
                            value={widget.data.text ?? ''}
                            onUpdate={(text) => setData({text})}
                        />
                    </Field>
                </React.Fragment>
            );
            break;
        case 'title':
            content = (
                <React.Fragment>
                    <Field label={i18n('field_text')}>
                        <TextInput
                            size="m"
                            value={widget.data.text ?? ''}
                            onUpdate={(text) => setData({text})}
                            autoFocus
                        />
                    </Field>
                    <Field label={i18n('field_level')}>
                        <SegmentedRadioGroup
                            size="s"
                            value={String(widget.data.level ?? 1)}
                            onUpdate={(value) => setData({level: Number(value) as 1})}
                            options={[
                                {value: '1', content: 'H1'},
                                {value: '2', content: 'H2'},
                                {value: '3', content: 'H3'},
                            ]}
                        />
                    </Field>
                    {alignControl}
                </React.Fragment>
            );
            break;
        case 'text':
            content = (
                <React.Fragment>
                    <Field label={i18n('field_markdown')}>
                        <TextArea
                            size="m"
                            minRows={8}
                            maxRows={20}
                            value={widget.data.text ?? ''}
                            onUpdate={(text) => setData({text})}
                            autoFocus
                        />
                    </Field>
                    {alignControl}
                </React.Fragment>
            );
            break;
        case 'image':
            content = (
                <React.Fragment>
                    <Field label={i18n('field_image-url')}>
                        <TextInput
                            size="m"
                            value={widget.data.url ?? ''}
                            placeholder="https://"
                            onUpdate={(url) => setData({url: url.trim()})}
                        />
                    </Field>
                    <Field label={i18n('field_image-alt')}>
                        <TextInput
                            size="m"
                            value={widget.data.alt ?? ''}
                            onUpdate={(alt) => setData({alt})}
                        />
                    </Field>
                    <Field label={i18n('field_image-fit')}>
                        <SegmentedRadioGroup
                            size="s"
                            value={widget.data.fit ?? 'contain'}
                            onUpdate={(value) => setData({fit: value as 'contain'})}
                            options={[
                                {value: 'contain', content: i18n('fit_contain')},
                                {value: 'cover', content: i18n('fit_cover')},
                            ]}
                        />
                    </Field>
                </React.Fragment>
            );
            break;
        case 'insight':
            content = (
                <React.Fragment>
                    {chartSelect}
                    <Field label={i18n('field_caption')}>
                        <TextInput
                            size="m"
                            value={widget.data.text ?? ''}
                            placeholder={i18n('label_insight')}
                            onUpdate={(text) => setData({text})}
                        />
                    </Field>
                    <Button
                        view="action"
                        size="m"
                        width="max"
                        loading={generating}
                        disabled={!widget.data.chartId || !aiEnabled}
                        onClick={onGenerate}
                    >
                        <Icon data={Sparkles} size={16} />
                        {widget.data.insight ? i18n('button_regenerate') : i18n('button_generate')}
                    </Button>
                    {!aiEnabled && (
                        <Text variant="caption-1" color="secondary">
                            {i18n('label_ai-off')}
                        </Text>
                    )}
                    <Field label={i18n('field_insight-text')}>
                        <TextArea
                            size="m"
                            minRows={6}
                            maxRows={16}
                            value={widget.data.insight ?? ''}
                            onUpdate={(insight) => setData({insight})}
                        />
                    </Field>
                </React.Fragment>
            );
            break;
    }

    return (
        <aside className={b()} aria-label={i18n(`widget_${widget.type}`)}>
            <div className={b('header')}>
                <Text variant="subheader-2">{i18n(`widget_${widget.type}`)}</Text>
                <Button view="flat" size="s" aria-label={i18n('button_close')} onClick={onClose}>
                    <Icon data={Xmark} size={14} />
                </Button>
            </div>
            <div className={b('body')}>
                {content}

                <div className={b('group')}>
                    <Text variant="caption-2" color="secondary">
                        {i18n('field_position')}
                    </Text>
                    <div className={b('grid')}>
                        <span>X</span>
                        <NumberInput value={widget.x} onChange={(x) => onChange({...widget, x})} />
                        <span>Y</span>
                        <NumberInput value={widget.y} onChange={(y) => onChange({...widget, y})} />
                        <span>{i18n('label_width-short')}</span>
                        <NumberInput value={widget.w} onChange={(w) => onChange({...widget, w})} />
                        <span>{i18n('label_height-short')}</span>
                        <NumberInput value={widget.h} onChange={(h) => onChange({...widget, h})} />
                    </div>
                </div>

                <Field label={i18n('field_background')}>
                    <div className={b('row')}>
                        <input
                            type="color"
                            className={b('color')}
                            value={widget.background || '#ffffff'}
                            onChange={(event) =>
                                onChange({...widget, background: event.target.value})
                            }
                        />
                        <Button
                            view="flat-secondary"
                            size="s"
                            disabled={!widget.background}
                            onClick={() => onChange({...widget, background: undefined})}
                        >
                            {i18n('button_no-background')}
                        </Button>
                    </div>
                </Field>

                <Field label={i18n('field_radius-widget')}>
                    <div className={b('row')}>
                        <input
                            type="range"
                            min={0}
                            max={24}
                            step={2}
                            className={b('range')}
                            value={widget.radius ?? 12}
                            onChange={(event) =>
                                onChange({...widget, radius: Number(event.target.value)})
                            }
                        />
                        <Button
                            view="flat-secondary"
                            size="s"
                            disabled={widget.radius === undefined}
                            onClick={() => onChange({...widget, radius: undefined})}
                        >
                            {i18n('button_as-report')}
                        </Button>
                    </div>
                </Field>

                <div className={b('actions')}>
                    <ActionTooltip title={i18n('button_bring-front')}>
                        <Button
                            view="outlined"
                            size="m"
                            aria-label={i18n('button_bring-front')}
                            onClick={() => onLayer('front')}
                        >
                            <Icon data={ArrowUpFromSquare} size={16} />
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip title={i18n('button_send-back')}>
                        <Button
                            view="outlined"
                            size="m"
                            aria-label={i18n('button_send-back')}
                            onClick={() => onLayer('back')}
                        >
                            <Icon data={ArrowDownToSquare} size={16} />
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip title={i18n('button_duplicate')}>
                        <Button
                            view="outlined"
                            size="m"
                            aria-label={i18n('button_duplicate')}
                            onClick={onDuplicate}
                        >
                            <Icon data={Copy} size={16} />
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip title={i18n('button_delete-widget')}>
                        <Button
                            view="outlined-danger"
                            size="m"
                            aria-label={i18n('button_delete-widget')}
                            onClick={onDelete}
                        >
                            <Icon data={TrashBin} size={16} />
                        </Button>
                    </ActionTooltip>
                </div>
            </div>
        </aside>
    );
}
