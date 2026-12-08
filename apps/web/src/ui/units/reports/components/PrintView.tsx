import React from 'react';

import {Button, Loader, Text} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import ReactDOM from 'react-dom';

import type {ReportData} from '../model';
import {getCssPageSize, getPageName, getPageSettings} from '../model';

import {PageView} from './PageView';

import './PrintView.scss';

const b = block('sg-report-print');
const i18n = I18n.keyset('sumgrey-reports');

const BODY_CLASS = 'sg-report-printing';
// charts that never answer do not block the export forever
const RENDER_TIMEOUT = 15000;
// let the charts finish their first animation
const SETTLE_DELAY = 1200;

type Props = {
    report: ReportData;
    title: string;
    workbookId: string | null;
    onDone: () => void;
};

// Every page at real size, one per sheet, then the browser's print dialog ("Save as PDF").
// Pages can mix formats thanks to named CSS pages.
export function PrintView({report, title, workbookId, onDone}: Props) {
    const total = report.pages.reduce((sum, page) => sum + page.widgets.length, 0);
    const rendered = React.useRef(0);
    const [ready, setReady] = React.useState(total === 0);
    const printed = React.useRef(false);

    const handleRendered = React.useCallback(() => {
        rendered.current += 1;
        if (rendered.current >= total) {
            setReady(true);
        }
    }, [total]);

    React.useEffect(() => {
        const timer = window.setTimeout(() => setReady(true), RENDER_TIMEOUT);
        return () => window.clearTimeout(timer);
    }, []);

    React.useEffect(() => {
        document.body.classList.add(BODY_CLASS);
        return () => document.body.classList.remove(BODY_CLASS);
    }, []);

    React.useEffect(() => {
        if (!ready || printed.current) {
            return undefined;
        }
        const timer = window.setTimeout(() => {
            printed.current = true;
            const previousTitle = document.title;
            // the browser suggests the title as the file name
            document.title = title;
            let finished = false;
            const finish = () => {
                if (finished) {
                    return;
                }
                finished = true;
                window.removeEventListener('afterprint', finish);
                document.title = previousTitle;
                onDone();
            };
            window.addEventListener('afterprint', finish);
            window.print();
            // some browsers return from print() without firing afterprint
            window.setTimeout(finish, 0);
        }, SETTLE_DELAY);
        return () => window.clearTimeout(timer);
    }, [ready, title, onDone]);

    const pageRules = React.useMemo(() => {
        const rules = new Map<string, string>();
        for (const page of report.pages) {
            const {format, orientation} = getPageSettings(report.settings, page);
            rules.set(getPageName(format, orientation), getCssPageSize(format, orientation));
        }
        return (
            Array.from(rules.entries())
                // each sheet takes its named page (size and orientation) through its data attribute
                .map(
                    ([name, size]) =>
                        `@page ${name} { size: ${size}; margin: 0; }\n.${b('sheet')}[data-page="${name}"] { page: ${name}; }`,
                )
                .concat('@page { margin: 0; }')
                .join('\n')
        );
    }, [report]);

    return ReactDOM.createPortal(
        <React.Fragment>
            <style>{`@media print {\n${pageRules}\n}`}</style>
            <div className={b()} aria-hidden="true">
                {report.pages.map((page, index) => {
                    const size = getPageSettings(report.settings, page);
                    return (
                        <div
                            key={page.id}
                            className={b('sheet')}
                            data-page={getPageName(size.format, size.orientation)}
                            style={{
                                width: size.width,
                                // a hair shorter than the paper so no blank page sneaks in
                                height: size.height - 1,
                            }}
                        >
                            <PageView
                                report={report}
                                page={page}
                                pageIndex={index}
                                pageCount={report.pages.length}
                                scale={1}
                                workbookId={workbookId}
                                onWidgetRendered={handleRendered}
                            />
                        </div>
                    );
                })}
            </div>
            <div className={b('overlay')} role="status">
                <div className={b('card')}>
                    <Loader size="m" />
                    <Text variant="subheader-2">{i18n('label_preparing-pdf')}</Text>
                    <Text color="secondary">{i18n('label_preparing-pdf-hint')}</Text>
                    <Button view="outlined" size="m" onClick={onDone}>
                        {i18n('button_cancel')}
                    </Button>
                </div>
            </div>
        </React.Fragment>,
        document.body,
    );
}
