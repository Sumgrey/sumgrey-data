import {
    Book,
    ChartColumn,
    CirclesIntersection,
    DisplayPulse,
    LayoutHeaderCellsLarge,
    Star,
    Thunderbolt,
} from '@gravity-ui/icons';
import type {IconData} from '@gravity-ui/uikit';

export type ItemKind = 'workbook' | 'connection' | 'dataset' | 'chart' | 'dashboard' | 'report';

export type SectionId =
    | 'workbooks'
    | 'connections'
    | 'datasets'
    | 'charts'
    | 'dashboards'
    | 'reports';

export type SectionConfig = {
    id: SectionId;
    kind: ItemKind;
    // the storage scope listed by the section (workbooks are not entries)
    scope?: string;
    path: string;
    icon: IconData;
};

export const SECTIONS: SectionConfig[] = [
    {id: 'workbooks', kind: 'workbook', path: '/workbooks', icon: Book},
    {
        id: 'connections',
        kind: 'connection',
        scope: 'connection',
        path: '/connections',
        icon: Thunderbolt,
    },
    {
        id: 'datasets',
        kind: 'dataset',
        scope: 'dataset',
        path: '/datasets',
        icon: CirclesIntersection,
    },
    {id: 'charts', kind: 'chart', scope: 'widget', path: '/charts', icon: ChartColumn},
    {
        id: 'dashboards',
        kind: 'dashboard',
        scope: 'dash',
        path: '/dashboards',
        icon: LayoutHeaderCellsLarge,
    },
    {id: 'reports', kind: 'report', scope: 'report', path: '/reports', icon: DisplayPulse},
];

export const FAVORITES_PATH = '/favorites';
export const FAVORITES_ICON = Star;

export const SCOPE_TO_KIND: Record<string, ItemKind | undefined> = {
    connection: 'connection',
    dataset: 'dataset',
    widget: 'chart',
    dash: 'dashboard',
    report: 'report',
};

// entry kinds that can be filtered on (favorites, recents, attachments)
export const ENTRY_KINDS: ItemKind[] = ['dashboard', 'chart', 'dataset', 'connection', 'report'];

export const KIND_TO_SCOPE: Record<ItemKind, string | undefined> = {
    workbook: undefined,
    connection: 'connection',
    dataset: 'dataset',
    chart: 'widget',
    dashboard: 'dash',
    report: 'report',
};

export function getSection(id: SectionId) {
    return SECTIONS.find((section) => section.id === id) as SectionConfig;
}

export function getSectionByPath(pathname: string) {
    return SECTIONS.find((section) => section.path === pathname.replace(/\/+$/, ''));
}
