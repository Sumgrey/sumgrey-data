// Sumgrey Data reports: pages of a fixed size (A4, A3 or 16:9) with freely placed widgets.
// Positions and sizes are in pixels of the page at 96 dpi.

export type ReportFormat = 'a4' | 'a3' | '16:9';
export type ReportOrientation = 'portrait' | 'landscape';

export type ReportFooter = {
    enabled: boolean;
    text: string;
    pageNumbers: boolean;
    onFirstPage: boolean;
};

export type ReportSettings = {
    format: ReportFormat;
    orientation: ReportOrientation;
    background: string;
    // corner radius of the widgets, 0–24
    radius: number;
    footer: ReportFooter;
};

// a page can use its own format, orientation and background
export type ReportPageSettings = Partial<
    Pick<ReportSettings, 'format' | 'orientation' | 'background'>
>;

export type ReportWidgetType = 'chart' | 'text' | 'title' | 'image' | 'insight';

export type ReportWidgetData = {
    // chart and insight
    chartId?: string;
    // text (markdown) and title
    text?: string;
    level?: 1 | 2 | 3;
    align?: 'left' | 'center' | 'right';
    // image
    url?: string;
    alt?: string;
    fit?: 'contain' | 'cover';
    // insight: the analysis written by Grey
    insight?: string;
    generatedAt?: string;
};

export type ReportWidget = {
    id: string;
    type: ReportWidgetType;
    x: number;
    y: number;
    w: number;
    h: number;
    z: number;
    background?: string;
    radius?: number;
    data: ReportWidgetData;
};

export type ReportPage = {
    id: string;
    settings?: ReportPageSettings;
    widgets: ReportWidget[];
};

export type ReportData = {
    version: 1;
    settings: ReportSettings;
    pages: ReportPage[];
};

export type ReportEntry = {
    entryId: string;
    key: string;
    workbookId: string | null;
    revId: string;
    savedId: string;
    publishedId: string | null;
    createdAt: string;
    createdBy: string;
    updatedAt: string;
    updatedBy: string;
    data: ReportData;
    isFavorite?: boolean;
    permissions?: Record<string, boolean>;
};

export type CreateReportArgs = {workbookId: string; name: string; data: ReportData};
export type GetReportArgs = {reportId: string; includePermissions?: boolean};
export type UpdateReportArgs = {entryId: string; data: ReportData; revId?: string};
