import React from 'react';

import {ChartColumn, Picture, Sparkles} from '@gravity-ui/icons';
import {Icon, Text} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {ChartWrapper} from 'ui/components/Widgets/Chart/ChartWidgetWithProvider';
import {useMarkdown} from 'ui/hooks/useMarkdown';

import type {ReportWidget} from '../model';

import './WidgetContent.scss';

const b = block('sg-report-widget');
const i18n = I18n.keyset('sumgrey-reports');

const SAFE_IMAGE_RE = /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml);)/i;

function Placeholder({icon, text}: {icon: typeof ChartColumn; text: string}) {
    return (
        <div className={b('placeholder')}>
            <Icon data={icon} size={20} />
            <Text variant="caption-2" color="secondary">
                {text}
            </Text>
        </div>
    );
}

function Markdown({value, className}: {value: string; className?: string}) {
    const {markdown} = useMarkdown({value, className});
    return markdown;
}

function ChartContent({
    chartId,
    workbookId,
    title,
    onRendered,
}: {
    chartId: string;
    workbookId: string | null;
    title?: string;
    onRendered?: () => void;
}) {
    const ref = React.useRef<{reflow?: () => void} | null>(null);
    const bodyRef = React.useRef<HTMLDivElement>(null);
    const rendered = React.useRef(false);

    // charts draw for the size they had: redraw when the widget is resized
    React.useEffect(() => {
        const node = bodyRef.current;
        if (!node || typeof ResizeObserver === 'undefined') {
            return undefined;
        }
        let frame = 0;
        const observer = new ResizeObserver(() => {
            window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(() => {
                ref.current?.reflow?.();
            });
        });
        observer.observe(node);
        return () => {
            window.cancelAnimationFrame(frame);
            observer.disconnect();
        };
    }, []);

    const handleRendered = React.useCallback(() => {
        if (!rendered.current) {
            rendered.current = true;
            onRendered?.();
        }
    }, [onRendered]);

    return (
        <div className={b('chart')}>
            {title ? <div className={b('chart-title')}>{title}</div> : null}
            <div className={b('chart-body')} ref={bodyRef}>
                <ChartWrapper
                    usageType="chart"
                    id={chartId}
                    params={{}}
                    workbookId={workbookId}
                    menuType="none"
                    forwardedRef={ref as never}
                    onChartRender={handleRendered}
                    onChartLoad={({status}) => {
                        if (status === 'error') {
                            handleRendered();
                        }
                    }}
                />
            </div>
        </div>
    );
}

type Props = {
    widget: ReportWidget;
    workbookId: string | null;
    onRendered?: () => void;
};

// What a widget shows. Memoized on its content (not its position) so moving it does not redraw
// charts.
export const WidgetContent = React.memo(WidgetContentView, (prev, next) => {
    return (
        prev.widget.type === next.widget.type &&
        prev.widget.data === next.widget.data &&
        prev.workbookId === next.workbookId &&
        prev.onRendered === next.onRendered
    );
});

function WidgetContentView({widget, workbookId, onRendered}: Props) {
    const {type, data} = widget;

    React.useEffect(() => {
        if (type !== 'chart' || !data.chartId) {
            onRendered?.();
        }
        // only once, when it appears
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    switch (type) {
        case 'chart':
            return data.chartId ? (
                <ChartContent
                    chartId={data.chartId}
                    workbookId={workbookId}
                    title={data.text}
                    onRendered={onRendered}
                />
            ) : (
                <Placeholder icon={ChartColumn} text={i18n('placeholder_chart')} />
            );
        case 'title': {
            const Tag = `h${data.level ?? 1}` as 'h1';
            return (
                <Tag
                    className={b('title', {
                        level: String(data.level ?? 1),
                        align: data.align ?? 'left',
                    })}
                >
                    {data.text || (
                        <span className={b('empty-text')}>{i18n('placeholder_title')}</span>
                    )}
                </Tag>
            );
        }
        case 'text':
            return data.text ? (
                <div className={b('text', {align: data.align ?? 'left'})}>
                    <Markdown value={data.text} />
                </div>
            ) : (
                <div className={b('text')}>
                    <span className={b('empty-text')}>{i18n('placeholder_text')}</span>
                </div>
            );
        case 'image':
            return data.url && SAFE_IMAGE_RE.test(data.url) ? (
                <img
                    className={b('image', {fit: data.fit ?? 'contain'})}
                    src={data.url}
                    alt={data.alt || ''}
                    referrerPolicy="no-referrer"
                    draggable={false}
                />
            ) : (
                <Placeholder icon={Picture} text={i18n('placeholder_image')} />
            );
        case 'insight':
            return (
                <div className={b('insight')}>
                    <div className={b('insight-header')}>
                        <Icon data={Sparkles} size={14} />
                        <span>{data.text || i18n('label_insight')}</span>
                    </div>
                    {data.insight ? (
                        <div className={b('insight-body')}>
                            <Markdown value={data.insight} />
                        </div>
                    ) : (
                        <span className={b('empty-text')}>{i18n('placeholder_insight')}</span>
                    )}
                </div>
            );
        default:
            return null;
    }
}
