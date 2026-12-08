import React from 'react';

import {ArrowLeft, ArrowRight, ChevronsLeft, ChevronsRight, Xmark} from '@gravity-ui/icons';
import {ActionTooltip, Button, Icon} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import ReactDOM from 'react-dom';

import {useElementSize} from '../hooks';
import type {ReportData} from '../model';
import {getPageSettings} from '../model';

import {PageView} from './PageView';

import './Presentation.scss';

const b = block('sg-report-presentation');
const i18n = I18n.keyset('sumgrey-reports');

const PADDING = 32;

type Props = {
    report: ReportData;
    workbookId: string | null;
    startPage?: number;
    onClose: () => void;
};

// Full screen slideshow: one page at a time, scaled to fit, with arrow keys and a bottom bar.
export function Presentation({report, workbookId, startPage = 0, onClose}: Props) {
    const [index, setIndex] = React.useState(startPage);
    const [stageRef, stage] = useElementSize<HTMLDivElement>();
    const rootRef = React.useRef<HTMLDivElement>(null);
    const count = report.pages.length;
    const page = report.pages[Math.min(index, count - 1)];

    const go = React.useCallback(
        (next: number) => setIndex(Math.max(0, Math.min(count - 1, next))),
        [count],
    );

    React.useEffect(() => {
        const handleKey = (event: KeyboardEvent) => {
            switch (event.key) {
                case 'ArrowRight':
                case 'PageDown':
                case ' ':
                    event.preventDefault();
                    setIndex((current) => Math.min(count - 1, current + 1));
                    break;
                case 'ArrowLeft':
                case 'PageUp':
                    event.preventDefault();
                    setIndex((current) => Math.max(0, current - 1));
                    break;
                case 'Home':
                    event.preventDefault();
                    setIndex(0);
                    break;
                case 'End':
                    event.preventDefault();
                    setIndex(count - 1);
                    break;
                case 'Escape':
                    // the browser leaves full screen by itself; close only when not in it
                    if (!document.fullscreenElement) {
                        onClose();
                    }
                    break;
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [count, onClose]);

    // real full screen when the browser allows it; leaving it closes the presentation
    React.useEffect(() => {
        const node = rootRef.current;
        let entered = false;
        const handleChange = () => {
            if (document.fullscreenElement) {
                entered = true;
            } else if (entered) {
                onClose();
            }
        };
        document.addEventListener('fullscreenchange', handleChange);
        node?.requestFullscreen?.().catch(() => {
            // stays as an overlay
        });
        return () => {
            document.removeEventListener('fullscreenchange', handleChange);
            if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
            }
        };
    }, [onClose]);

    if (!page) {
        return null;
    }

    const size = getPageSettings(report.settings, page);
    const scale =
        stage.width && stage.height
            ? Math.min(
                  (stage.width - PADDING * 2) / size.width,
                  (stage.height - PADDING * 2) / size.height,
              )
            : 0;

    return ReactDOM.createPortal(
        <div
            ref={rootRef}
            className={b()}
            role="dialog"
            aria-modal="true"
            aria-label={i18n('title_presentation')}
        >
            <div className={b('stage')} ref={stageRef}>
                {scale > 0 && (
                    <PageView
                        key={page.id}
                        report={report}
                        page={page}
                        pageIndex={index}
                        pageCount={count}
                        scale={scale}
                        workbookId={workbookId}
                        className={b('page')}
                    />
                )}
            </div>
            <div className={b('bar')}>
                <ActionTooltip title={i18n('button_first-page')}>
                    <Button
                        view="flat-contrast"
                        size="l"
                        disabled={index === 0}
                        aria-label={i18n('button_first-page')}
                        onClick={() => go(0)}
                    >
                        <Icon data={ChevronsLeft} size={18} />
                    </Button>
                </ActionTooltip>
                <ActionTooltip title={i18n('button_previous-page')}>
                    <Button
                        view="flat-contrast"
                        size="l"
                        disabled={index === 0}
                        aria-label={i18n('button_previous-page')}
                        onClick={() => go(index - 1)}
                    >
                        <Icon data={ArrowLeft} size={18} />
                    </Button>
                </ActionTooltip>
                <span className={b('counter')} aria-live="polite">
                    {i18n('label_page-of', {number: index + 1, count})}
                </span>
                <ActionTooltip title={i18n('button_next-page')}>
                    <Button
                        view="flat-contrast"
                        size="l"
                        disabled={index === count - 1}
                        aria-label={i18n('button_next-page')}
                        onClick={() => go(index + 1)}
                    >
                        <Icon data={ArrowRight} size={18} />
                    </Button>
                </ActionTooltip>
                <ActionTooltip title={i18n('button_last-page')}>
                    <Button
                        view="flat-contrast"
                        size="l"
                        disabled={index === count - 1}
                        aria-label={i18n('button_last-page')}
                        onClick={() => go(count - 1)}
                    >
                        <Icon data={ChevronsRight} size={18} />
                    </Button>
                </ActionTooltip>
                <span className={b('divider')} />
                <ActionTooltip title={i18n('button_exit-presentation')}>
                    <Button
                        view="flat-contrast"
                        size="l"
                        aria-label={i18n('button_exit-presentation')}
                        onClick={onClose}
                    >
                        <Icon data={Xmark} size={18} />
                    </Button>
                </ActionTooltip>
            </div>
        </div>,
        document.body,
    );
}
