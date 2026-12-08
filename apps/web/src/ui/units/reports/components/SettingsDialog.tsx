import React from 'react';

import {Checkbox, Dialog, SegmentedRadioGroup, Select, Text, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';

import type {ReportFormat, ReportOrientation, ReportPage, ReportSettings} from '../model';
import {FORMATS} from '../model';

import './SettingsDialog.scss';

const b = block('sg-report-settings');
const i18n = I18n.keyset('sumgrey-reports');

type Props = {
    open: boolean;
    settings: ReportSettings;
    page: ReportPage;
    pageNumber: number;
    onApply: (settings: ReportSettings, pageSettings: ReportPage['settings']) => void;
    onClose: () => void;
};

const INHERIT = 'inherit';

function Row({label, children}: {label: string; children: React.ReactNode}) {
    return (
        <div className={b('row')}>
            <Text className={b('label')} color="secondary">
                {label}
            </Text>
            <div className={b('control')}>{children}</div>
        </div>
    );
}

function formatOptions() {
    return FORMATS.map((format) => ({
        value: format,
        content: i18n(`format_${format.replace(':', 'x')}` as 'format_a4'),
    }));
}

export function SettingsDialog({open, settings, page, pageNumber, onApply, onClose}: Props) {
    const [draft, setDraft] = React.useState(settings);
    const [pageDraft, setPageDraft] = React.useState(page.settings ?? {});

    React.useEffect(() => {
        if (open) {
            setDraft(settings);
            setPageDraft(page.settings ?? {});
        }
    }, [open, settings, page]);

    const setFooter = (footer: Partial<ReportSettings['footer']>) =>
        setDraft((current) => ({...current, footer: {...current.footer, ...footer}}));

    const setFormat = (format: ReportFormat) =>
        setDraft((current) => ({
            ...current,
            format,
            // slides are wide
            orientation: format === '16:9' ? 'landscape' : current.orientation,
        }));

    const orientationOptions = [
        {value: 'portrait', content: i18n('orientation_portrait')},
        {value: 'landscape', content: i18n('orientation_landscape')},
    ];

    return (
        <Dialog open={open} onClose={onClose} size="m" className={b()}>
            <Dialog.Header caption={i18n('title_settings')} />
            <Dialog.Body>
                <div className={b('section')}>
                    <Text variant="subheader-2">{i18n('section_report')}</Text>
                    <Row label={i18n('field_format')}>
                        <Select
                            size="m"
                            width={200}
                            value={[draft.format]}
                            options={formatOptions()}
                            onUpdate={([value]) => setFormat(value as ReportFormat)}
                        />
                    </Row>
                    <Row label={i18n('field_orientation')}>
                        <SegmentedRadioGroup
                            size="m"
                            value={draft.orientation}
                            options={orientationOptions}
                            onUpdate={(value) =>
                                setDraft({...draft, orientation: value as ReportOrientation})
                            }
                        />
                    </Row>
                    <Row label={i18n('field_background')}>
                        <input
                            type="color"
                            className={b('color')}
                            value={draft.background}
                            onChange={(event) =>
                                setDraft({...draft, background: event.target.value})
                            }
                        />
                    </Row>
                    <Row label={i18n('field_radius')}>
                        <input
                            type="range"
                            min={0}
                            max={24}
                            step={2}
                            className={b('range')}
                            value={draft.radius}
                            onChange={(event) =>
                                setDraft({...draft, radius: Number(event.target.value)})
                            }
                        />
                        <span className={b('value')}>{draft.radius} px</span>
                    </Row>
                    <Row label={i18n('field_footer')}>
                        <div className={b('stack')}>
                            <Checkbox
                                checked={draft.footer.enabled}
                                onUpdate={(enabled) => setFooter({enabled})}
                            >
                                {i18n('label_footer-show')}
                            </Checkbox>
                            <TextInput
                                size="m"
                                disabled={!draft.footer.enabled}
                                placeholder={i18n('placeholder_footer')}
                                value={draft.footer.text}
                                onUpdate={(text) => setFooter({text})}
                            />
                            <Checkbox
                                disabled={!draft.footer.enabled}
                                checked={draft.footer.pageNumbers}
                                onUpdate={(pageNumbers) => setFooter({pageNumbers})}
                            >
                                {i18n('label_footer-numbers')}
                            </Checkbox>
                            <Checkbox
                                disabled={!draft.footer.enabled}
                                checked={draft.footer.onFirstPage}
                                onUpdate={(onFirstPage) => setFooter({onFirstPage})}
                            >
                                {i18n('label_footer-first-page')}
                            </Checkbox>
                        </div>
                    </Row>
                </div>

                <div className={b('section')}>
                    <Text variant="subheader-2">{i18n('section_page', {number: pageNumber})}</Text>
                    <Row label={i18n('field_format')}>
                        <Select
                            size="m"
                            width={200}
                            value={[pageDraft.format ?? INHERIT]}
                            options={[
                                {value: INHERIT, content: i18n('label_as-report')},
                                ...formatOptions(),
                            ]}
                            onUpdate={([value]) =>
                                setPageDraft({
                                    ...pageDraft,
                                    format: value === INHERIT ? undefined : (value as ReportFormat),
                                    orientation:
                                        value === '16:9' ? 'landscape' : pageDraft.orientation,
                                })
                            }
                        />
                    </Row>
                    <Row label={i18n('field_orientation')}>
                        <Select
                            size="m"
                            width={200}
                            value={[pageDraft.orientation ?? INHERIT]}
                            options={[
                                {value: INHERIT, content: i18n('label_as-report')},
                                ...orientationOptions,
                            ]}
                            onUpdate={([value]) =>
                                setPageDraft({
                                    ...pageDraft,
                                    orientation:
                                        value === INHERIT
                                            ? undefined
                                            : (value as ReportOrientation),
                                })
                            }
                        />
                    </Row>
                    <Row label={i18n('field_background')}>
                        <input
                            type="color"
                            className={b('color')}
                            value={pageDraft.background ?? draft.background}
                            onChange={(event) =>
                                setPageDraft({...pageDraft, background: event.target.value})
                            }
                        />
                        {pageDraft.background !== undefined && (
                            <button
                                type="button"
                                className={b('link')}
                                onClick={() => setPageDraft({...pageDraft, background: undefined})}
                            >
                                {i18n('label_as-report')}
                            </button>
                        )}
                    </Row>
                </div>
            </Dialog.Body>
            <Dialog.Footer
                textButtonApply={i18n('button_apply')}
                textButtonCancel={i18n('button_cancel')}
                onClickButtonApply={() => onApply(draft, pageDraft)}
                onClickButtonCancel={onClose}
            />
        </Dialog>
    );
}
