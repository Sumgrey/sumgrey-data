import React from 'react';

import block from 'bem-cn-lite';

import type {ReportData, ReportPage, ReportWidget} from '../model';
import {FOOTER_HEIGHT, clampWidget, getPageSettings, snap} from '../model';

import {WidgetContent} from './WidgetContent';

import './PageView.scss';

const b = block('sg-report-page');

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const HANDLES: Handle[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

type Props = {
    report: ReportData;
    page: ReportPage;
    pageIndex: number;
    pageCount: number;
    scale: number;
    workbookId: string | null;
    editable?: boolean;
    selectedId?: string | null;
    onSelect?: (widgetId: string | null) => void;
    // transient: while dragging (not yet a change worth saving in the history)
    onChangeWidget?: (widget: ReportWidget, transient: boolean) => void;
    onWidgetRendered?: () => void;
    className?: string;
};

function moveWidget(origin: ReportWidget, handle: Handle, dx: number, dy: number): ReportWidget {
    const next = {...origin};
    if (handle === 'move') {
        next.x = snap(origin.x + dx);
        next.y = snap(origin.y + dy);
        return next;
    }
    if (handle.includes('e')) {
        next.w = snap(origin.w + dx);
    }
    if (handle.includes('s')) {
        next.h = snap(origin.h + dy);
    }
    if (handle.includes('w')) {
        next.x = snap(origin.x + dx);
        next.w = origin.w + (origin.x - next.x);
    }
    if (handle.includes('n')) {
        next.y = snap(origin.y + dy);
        next.h = origin.h + (origin.y - next.y);
    }
    return next;
}

// One page of a report at the given scale. In edit mode its widgets can be selected, moved and
// resized on an 8 px grid.
export function PageView({
    report,
    page,
    pageIndex,
    pageCount,
    scale,
    workbookId,
    editable,
    selectedId,
    onSelect,
    onChangeWidget,
    onWidgetRendered,
    className,
}: Props) {
    const size = getPageSettings(report.settings, page);
    const {footer, radius} = report.settings;
    const showFooter = footer.enabled && (pageIndex > 0 || footer.onFirstPage);

    const startDrag = (event: React.PointerEvent, widget: ReportWidget, handle: Handle) => {
        if (!editable || event.button !== 0) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        onSelect?.(widget.id);

        const startX = event.clientX;
        const startY = event.clientY;
        let last = widget;

        const handleMove = (moveEvent: PointerEvent) => {
            const dx = (moveEvent.clientX - startX) / scale;
            const dy = (moveEvent.clientY - startY) / scale;
            last = clampWidget(moveWidget(widget, handle, dx, dy), size);
            onChangeWidget?.(last, true);
        };
        const handleUp = () => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleUp);
            if (last !== widget) {
                onChangeWidget?.(last, false);
            }
        };
        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleUp);
    };

    const ordered = [...page.widgets].sort((a, b2) => a.z - b2.z);

    return (
        <div
            className={b('frame', className)}
            style={{width: size.width * scale, height: size.height * scale}}
        >
            <div
                className={b({editable}, 'g-root g-root_theme_light')}
                style={{
                    width: size.width,
                    height: size.height,
                    background: size.background,
                    transform: `scale(${scale})`,
                }}
                onPointerDown={() => editable && onSelect?.(null)}
            >
                {ordered.map((widget) => {
                    const selected = editable && widget.id === selectedId;
                    return (
                        <div
                            key={widget.id}
                            className={b('widget', {type: widget.type, selected})}
                            style={{
                                left: widget.x,
                                top: widget.y,
                                width: widget.w,
                                height: widget.h,
                                zIndex: widget.z,
                                background: widget.background || undefined,
                                borderRadius: widget.radius ?? radius,
                            }}
                        >
                            <WidgetContent
                                widget={widget}
                                workbookId={workbookId}
                                onRendered={onWidgetRendered}
                            />
                            {editable && (
                                <div
                                    className={b('grab')}
                                    onPointerDown={(event) => startDrag(event, widget, 'move')}
                                />
                            )}
                            {selected &&
                                HANDLES.map((handle) => (
                                    <div
                                        key={handle}
                                        className={b('handle', {side: handle})}
                                        style={{
                                            // handles keep their size whatever the zoom
                                            width: 10 / scale,
                                            height: 10 / scale,
                                        }}
                                        onPointerDown={(event) => startDrag(event, widget, handle)}
                                    />
                                ))}
                        </div>
                    );
                })}
                {showFooter && (
                    <div className={b('footer')} style={{height: FOOTER_HEIGHT}}>
                        <span className={b('footer-text')}>{footer.text}</span>
                        {footer.pageNumbers && (
                            <span className={b('footer-number')}>
                                {pageIndex + 1} / {pageCount}
                            </span>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
