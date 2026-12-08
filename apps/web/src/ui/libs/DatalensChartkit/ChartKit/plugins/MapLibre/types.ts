import type {ChartKitOnLoadData, ChartKitProps, ChartKitType} from '@gravity-ui/chartkit';
import type {Language, StringParams} from 'shared';

import type {OnChangeData} from '../../../types';

// [lat, lon], as produced by the wizard map preparers on the server
export type LatLon = [number, number];

export type MapTooltipRow = {
    text?: unknown;
    color?: string;
    key?: string;
    value?: unknown;
    [key: string]: unknown;
};

export type MapFeatureProperties = {
    radius?: number;
    weight?: number;
    data?: (MapTooltipRow | null)[];
    custom?: {actionParams?: StringParams};
    [key: string]: unknown;
};

export type MapPointItem = {
    feature: {
        geometry: {type: 'Point' | 'LineString'; coordinates: LatLon | LatLon[]};
        properties?: MapFeatureProperties;
    };
    options?: {
        iconColor?: string;
        strokeColor?: string;
        strokeWidth?: number;
        active?: boolean;
    };
};

export type MapPolygonItem = {
    type: 'Feature';
    geometry: {type: 'Polygon'; coordinates: LatLon[][]};
    properties?: MapFeatureProperties;
    options?: {fillColor?: string; active?: boolean};
};

export type MapHeatmapItem = {
    type: 'Feature';
    geometry: {type: 'Point'; coordinates: LatLon};
    properties?: {weight?: number};
};

export type MapLayerOptions = {
    geoObjectId?: string;
    layerTitle?: string;
    opacity?: number;
    fillOpacity?: number;
    fillColorEmptyPolygon?: string;
    showCustomLegend?: boolean;
    mode?: 'dictionary' | 'gradient';
    colorTitle?: string;
    colorDictionary?: Record<string, string>;
    gradientData?: {colors: {red: number; green: number; blue: number}[]};
    colorMinValue?: number;
    colorMidValue?: number;
    colorMaxValue?: number;
    sizeTitle?: string;
    sizeMinValue?: number;
    sizeMaxValue?: number;
    radius?: number;
    gradient?: Record<string, string>;
    isCustomPalette?: boolean;
    visible?: boolean;
    [key: string]: unknown;
};

export type MapLayer = {
    collection?: {children: MapPointItem[]};
    clusterer?: MapPointItem[];
    polygonmap?: {polygons: {features: MapPolygonItem[]}};
    heatmap?: MapHeatmapItem[];
    options?: MapLayerOptions;
    bounds?: [LatLon, LatLon];
};

export type MapLibreWidgetData = {
    data: MapLayer[];
    config?: {
        useMarkdown?: boolean;
        events?: {click?: unknown};
        [key: string]: unknown;
    };
    libraryConfig?: {
        state?: {
            center?: LatLon;
            zoom?: number;
            bounds?: [LatLon, LatLon];
        };
    };
    unresolvedParams?: StringParams;
};

export type MapLibreWidgetApi = {
    setOpacity: (geoObjectId: string, value: number) => void;
    setVisibility: (geoObjectId: string, value: boolean) => void;
};

export type MapLibreWidgetProps = {
    data: MapLibreWidgetData;
    lang: Language;
    splitTooltip?: boolean;
    onChange?: (
        data: OnChangeData,
        state: {forceUpdate: boolean},
        callExternalOnChange?: boolean,
        callChangeByClick?: boolean,
    ) => void;
    onLoad?: (data?: ChartKitOnLoadData<'maplibre'>) => void;
    onError?: (data: {error: unknown}) => void;
} & Pick<ChartKitProps<ChartKitType>, 'onRender' | 'onChartLoad'>;
