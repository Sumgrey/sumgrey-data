import type {
    ReportData,
    ReportFormat,
    ReportOrientation,
    ReportPage,
    ReportSettings,
    ReportWidget,
    ReportWidgetType,
} from 'shared/schema/mix/actions/report/types';

export type {
    ReportData,
    ReportFormat,
    ReportOrientation,
    ReportPage,
    ReportSettings,
    ReportWidget,
    ReportWidgetType,
};

export const GRID = 8;
export const PAGE_MARGIN = 48;
export const FOOTER_HEIGHT = 32;

// page sizes in CSS pixels (96 dpi), portrait
const SIZES: Record<ReportFormat, {width: number; height: number; css: string}> = {
    a4: {width: 794, height: 1123, css: 'A4'},
    a3: {width: 1123, height: 1587, css: 'A3'},
    '16:9': {width: 720, height: 1280, css: '190.5mm 338.67mm'},
};

export const FORMATS: ReportFormat[] = ['a4', 'a3', '16:9'];
export const ORIENTATIONS: ReportOrientation[] = ['portrait', 'landscape'];

export function getPageSettings(settings: ReportSettings, page: ReportPage) {
    const format = page.settings?.format ?? settings.format;
    const orientation = page.settings?.orientation ?? settings.orientation;
    const background = page.settings?.background ?? settings.background;
    const base = SIZES[format] ?? SIZES.a4;
    const landscape = orientation === 'landscape';
    return {
        format,
        orientation,
        background,
        width: landscape ? base.height : base.width,
        height: landscape ? base.width : base.height,
    };
}

// CSS @page size for printing (e.g. "A4 landscape")
export function getCssPageSize(format: ReportFormat, orientation: ReportOrientation) {
    if (format === '16:9') {
        return orientation === 'landscape' ? '338.67mm 190.5mm' : '190.5mm 338.67mm';
    }
    return `${SIZES[format].css} ${orientation}`;
}

export function getPageName(format: ReportFormat, orientation: ReportOrientation) {
    return `sg-${format.replace(':', 'x')}-${orientation}`;
}

export function newId() {
    return Math.random().toString(36).slice(2, 10);
}

export function snap(value: number) {
    return Math.round(value / GRID) * GRID;
}

export function createDefaultReport(): ReportData {
    return {
        version: 1,
        settings: {
            format: 'a4',
            orientation: 'portrait',
            background: '#ffffff',
            radius: 12,
            footer: {enabled: true, text: '', pageNumbers: true, onFirstPage: false},
        },
        pages: [{id: newId(), widgets: []}],
    };
}

const DEFAULT_SIZES: Record<ReportWidgetType, {w: number; h: number; full?: boolean}> = {
    title: {w: 0, h: 64, full: true},
    text: {w: 0, h: 120, full: true},
    chart: {w: 344, h: 264},
    insight: {w: 344, h: 200},
    image: {w: 240, h: 160},
};

export function createWidget(
    type: ReportWidgetType,
    page: {width: number; height: number},
    widgets: ReportWidget[],
    data: ReportWidget['data'] = {},
): ReportWidget {
    const size = DEFAULT_SIZES[type];
    const w = size.full ? page.width - 2 * PAGE_MARGIN : size.w;
    const h = size.h;
    const bottom = widgets.reduce((max, widget) => Math.max(max, widget.y + widget.h), 0);

    // next free row; when the page is full, a little offset from the top so it can be seen
    let x = PAGE_MARGIN;
    let y = bottom ? snap(bottom + 16) : PAGE_MARGIN;
    if (!size.full && bottom) {
        const lastRow = widgets.filter(
            (widget) => widget.y + widget.h === bottom && !isFull(widget, page),
        );
        const right = lastRow.reduce((max, widget) => Math.max(max, widget.x + widget.w), 0);
        if (lastRow.length && right + 16 + w <= page.width - PAGE_MARGIN) {
            x = snap(right + 16);
            y = Math.min(...lastRow.map((widget) => widget.y));
        }
    }
    if (y + h > page.height - PAGE_MARGIN) {
        x = PAGE_MARGIN + GRID * 2;
        y = PAGE_MARGIN + GRID * 2;
    }

    const z = widgets.reduce((max, widget) => Math.max(max, widget.z), 0) + 1;
    const defaults: ReportWidget['data'] =
        type === 'title'
            ? {text: '', level: 1, align: 'left'}
            : type === 'image'
              ? {fit: 'contain'}
              : {};

    return {id: newId(), type, x, y, w, h, z, data: {...defaults, ...data}};
}

function isFull(widget: ReportWidget, page: {width: number}) {
    return widget.w >= page.width - 2 * PAGE_MARGIN;
}

export function clampWidget(widget: ReportWidget, page: {width: number; height: number}) {
    const w = Math.max(GRID * 4, Math.min(widget.w, page.width));
    const h = Math.max(GRID * 3, Math.min(widget.h, page.height));
    return {
        ...widget,
        w,
        h,
        x: Math.max(0, Math.min(widget.x, page.width - w)),
        y: Math.max(0, Math.min(widget.y, page.height - h)),
    };
}

// Rough height an insight needs for its text (13 px font, 1.5 line height, header and padding).
export function estimateInsightHeight(text: string, width: number) {
    const charsPerLine = Math.max(16, Math.floor((width - 48) / 6.6));
    const lines = text
        .split('\n')
        .filter((line) => line.trim())
        .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
    return snap(64 + lines * 20);
}

export function duplicatePage(page: ReportPage): ReportPage {
    return {
        ...page,
        id: newId(),
        widgets: page.widgets.map((widget) => ({...widget, id: newId(), data: {...widget.data}})),
    };
}

export function getChartIds(data: ReportData) {
    const ids = new Set<string>();
    for (const page of data.pages) {
        for (const widget of page.widgets) {
            if (widget.type === 'chart' && widget.data.chartId) {
                ids.add(widget.data.chartId);
            }
        }
    }
    return ids;
}
