import React from 'react';

import {Plus} from '@gravity-ui/icons';
import {Button, DropdownMenu, Icon} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import type {ReportData} from '../model';
import {getPageSettings} from '../model';

import './PagesSidebar.scss';

const b = block('sg-report-pages');
const i18n = I18n.keyset('sumgrey-reports');

const THUMB_WIDTH = 132;

type Props = {
    report: ReportData;
    current: number;
    onSelect: (index: number) => void;
    onAdd: () => void;
    onDuplicate: (index: number) => void;
    onDelete: (index: number) => void;
    onMove: (from: number, to: number) => void;
};

// Page thumbnails: pick, add, duplicate, delete and reorder (drag or menu).
export function PagesSidebar({
    report,
    current,
    onSelect,
    onAdd,
    onDuplicate,
    onDelete,
    onMove,
}: Props) {
    const [dragIndex, setDragIndex] = React.useState<number | null>(null);
    const [overIndex, setOverIndex] = React.useState<number | null>(null);
    const count = report.pages.length;

    return (
        <nav className={b()} aria-label={i18n('label_pages')}>
            <div className={b('list')}>
                {report.pages.map((page, index) => {
                    const size = getPageSettings(report.settings, page);
                    const scale = THUMB_WIDTH / size.width;
                    return (
                        <div
                            key={page.id}
                            className={b('item', {
                                current: index === current,
                                over: overIndex === index && dragIndex !== index,
                            })}
                            draggable
                            onDragStart={(event) => {
                                setDragIndex(index);
                                event.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragOver={(event) => {
                                if (dragIndex !== null) {
                                    event.preventDefault();
                                    setOverIndex(index);
                                }
                            }}
                            onDragLeave={() => setOverIndex(null)}
                            onDrop={(event) => {
                                event.preventDefault();
                                if (dragIndex !== null && dragIndex !== index) {
                                    onMove(dragIndex, index);
                                }
                                setDragIndex(null);
                                setOverIndex(null);
                            }}
                            onDragEnd={() => {
                                setDragIndex(null);
                                setOverIndex(null);
                            }}
                        >
                            <button
                                type="button"
                                className={b('thumb')}
                                style={{
                                    width: THUMB_WIDTH,
                                    height: size.height * scale,
                                    background: size.background,
                                }}
                                aria-label={i18n('label_page-number', {number: index + 1})}
                                aria-current={index === current ? 'page' : undefined}
                                onClick={() => onSelect(index)}
                            >
                                {page.widgets.map((widget) => (
                                    <span
                                        key={widget.id}
                                        className={b('box', {type: widget.type})}
                                        style={{
                                            left: widget.x * scale,
                                            top: widget.y * scale,
                                            width: widget.w * scale,
                                            height: widget.h * scale,
                                            zIndex: widget.z,
                                        }}
                                    />
                                ))}
                            </button>
                            <div className={b('meta')}>
                                <span className={b('number')}>{index + 1}</span>
                                <DropdownMenu
                                    size="s"
                                    switcherWrapperClassName={b('menu')}
                                    items={[
                                        {
                                            text: i18n('menu_duplicate-page'),
                                            action: () => onDuplicate(index),
                                        },
                                        {
                                            text: i18n('menu_move-up'),
                                            action: () => onMove(index, index - 1),
                                            disabled: index === 0,
                                        },
                                        {
                                            text: i18n('menu_move-down'),
                                            action: () => onMove(index, index + 1),
                                            disabled: index === count - 1,
                                        },
                                        {
                                            text: i18n('menu_delete-page'),
                                            action: () => onDelete(index),
                                            disabled: count === 1,
                                            theme: 'danger',
                                        },
                                    ]}
                                />
                            </div>
                        </div>
                    );
                })}
            </div>
            <Button view="outlined" size="m" width="max" onClick={onAdd}>
                <Icon data={Plus} size={16} />
                {i18n('button_add-page')}
            </Button>
        </nav>
    );
}
