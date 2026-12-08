import {gray, lab} from 'd3-color';
import type {
    AddLayerObject,
    ExpressionSpecification,
    GeoJSONSourceSpecification,
    LngLatBoundsLike,
} from 'maplibre-gl';
import type {StringParams} from 'shared';

import {hasMatchedActionParams} from '../../../helpers/utils';
import type {LatLon, MapLayer, MapLayerOptions, MapTooltipRow} from '../types';

import type {MapLabel} from './labels';
import {getLabelPosition} from './labels';

// Converts the layers produced by the wizard map preparers ([lat, lon] coordinates, Yandex-like
// structure) into MapLibre sources and layers.

export const DEFAULT_POINT_COLOR = 'rgb(77, 162, 241)';
const DEFAULT_OPACITY = 0.8;

export type LayerKind = 'points' | 'clusters' | 'polygons' | 'heatmap';

export type PreparedItem = {
    data: MapTooltipRow[];
    actionParams?: StringParams;
};

export type PreparedLayer = {
    geoObjectId: string;
    kind: LayerKind;
    options: MapLayerOptions;
    sourceId: string;
    source: GeoJSONSourceSpecification;
    layers: AddLayerObject[];
    // layers that show a tooltip and react to clicks
    interactiveLayerIds: string[];
    items: PreparedItem[];
    coordinates: [number, number][];
    labels: MapLabel[];
};

type GeoJSONFeature = {
    type: 'Feature';
    id?: number;
    geometry: {type: string; coordinates: unknown};
    properties: Record<string, unknown>;
};

function toLonLat([lat, lon]: LatLon): [number, number] {
    return [lon, lat];
}

function isValidLatLon(value: unknown): value is LatLon {
    return (
        Array.isArray(value) &&
        value.length >= 2 &&
        Number.isFinite(Number(value[0])) &&
        Number.isFinite(Number(value[1]))
    );
}

function getSelectionState(actionParams: StringParams | undefined, selected: StringParams) {
    // 0: no selection on the map, 1: selected, 2: not selected (dimmed)
    if (!Object.keys(selected).length) {
        return 0;
    }

    return hasMatchedActionParams(actionParams, selected) ? 1 : 2;
}

export function getPointOpacity(base: number): ExpressionSpecification {
    return ['case', ['==', ['get', 'selection'], 2], base * 0.3, base];
}

export function getPolygonOpacity(base: number): ExpressionSpecification {
    return [
        'case',
        ['boolean', ['feature-state', 'hover'], false],
        Math.min(1, base + 0.15),
        ['==', ['get', 'selection'], 2],
        base * 0.5,
        base,
    ];
}

function getHeatmapColor(gradient: Record<string, string> | undefined): ExpressionSpecification {
    const stops = Object.entries(gradient ?? {})
        .map(([stop, color]) => [Number(stop), color] as const)
        .filter(([stop]) => Number.isFinite(stop) && stop > 0 && stop <= 1)
        .sort((a, b) => a[0] - b[0]);

    const expression: unknown[] = [
        'interpolate',
        ['linear'],
        ['heatmap-density'],
        0,
        'rgba(0,0,0,0)',
    ];

    if (stops.length) {
        stops.forEach(([stop, color]) => expression.push(stop, color));
    } else {
        expression.push(0.2, '#c6e6ff', 0.5, '#4da2f1', 0.8, '#f5a623', 1, '#e5484d');
    }

    return expression as ExpressionSpecification;
}

// The preparers give a radius from 2 (no size field) to 8 (the biggest value). On screen it is
// 4 to 13 px, and it grows only a little when zooming in, so that the points of a city do not pile
// up into one blob.
const BASE_RADIUS = 4;
const RADIUS_STEP = 1.5;
const ZOOM_FACTORS: [number, number][] = [
    [3, 1.1],
    [10, 1],
    [13, 1.15],
    [16, 1.5],
    [19, 2],
];

function getBaseRadius(): ExpressionSpecification {
    return ['+', BASE_RADIUS, ['*', ['-', ['coalesce', ['get', 'radius'], 2], 2], RADIUS_STEP]];
}

const POINT_RADIUS = [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...ZOOM_FACTORS.flatMap(([zoom, factor]) => [zoom, ['*', getBaseRadius(), factor]]),
] as unknown as ExpressionSpecification;

// the radius in px at city zoom, to place the label next to the point
function getRadiusPx(radius: unknown) {
    const value = typeof radius === 'number' ? radius : 2;
    return (BASE_RADIUS + (value - 2) * RADIUS_STEP) * 1.15;
}

function getRingBounds(ring: [number, number][]): [[number, number], [number, number]] {
    let [minLon, minLat] = ring[0];
    let [maxLon, maxLat] = ring[0];
    ring.forEach(([lon, lat]) => {
        minLon = Math.min(minLon, lon);
        maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat);
        maxLat = Math.max(maxLat, lat);
    });

    return [
        [minLon, minLat],
        [maxLon, maxLat],
    ];
}

function getLabelText(value: unknown) {
    if (value === undefined || value === null || value === '') {
        return null;
    }

    return String(value);
}

export function prepareLayers(args: {
    layers: MapLayer[];
    selectedParams: StringParams;
    outlineColor: string;
}): PreparedLayer[] {
    const {layers, selectedParams, outlineColor} = args;

    return layers.map((layer, layerIndex) => {
        const options = layer.options ?? {};
        const geoObjectId = String(options.geoObjectId ?? `layer-${layerIndex}`);
        const sourceId = `sg-data-${layerIndex}`;
        const opacity = typeof options.opacity === 'number' ? options.opacity : DEFAULT_OPACITY;
        const items: PreparedItem[] = [];
        const coordinates: [number, number][] = [];
        const features: GeoJSONFeature[] = [];
        const labels: MapLabel[] = [];
        const addItem = (properties?: {data?: (MapTooltipRow | null)[]; custom?: unknown}) => {
            const custom = properties?.custom as {actionParams?: StringParams} | undefined;
            items.push({
                data: (properties?.data ?? []).filter(Boolean) as MapTooltipRow[],
                actionParams: custom?.actionParams,
            });

            return items.length - 1;
        };

        if (layer.polygonmap) {
            const fillOpacity =
                typeof options.fillOpacity === 'number' ? options.fillOpacity : opacity;

            layer.polygonmap.polygons.features.forEach((polygon) => {
                const rings = (polygon.geometry?.coordinates ?? [])
                    .map((ring) => ring.filter(isValidLatLon).map(toLonLat))
                    .filter((ring) => ring.length >= 3);

                if (!rings.length) {
                    return;
                }

                rings.forEach((ring) => {
                    const [first, last] = [ring[0], ring[ring.length - 1]];
                    if (first[0] !== last[0] || first[1] !== last[1]) {
                        ring.push(first);
                    }
                    coordinates.push(...ring);
                });

                const index = addItem(polygon.properties);
                const actionParams = items[index].actionParams;
                const selection = getSelectionState(actionParams, selectedParams);
                let fillColor =
                    polygon.options?.fillColor ??
                    options.fillColorEmptyPolygon ??
                    DEFAULT_POINT_COLOR;

                if (selection === 2) {
                    fillColor = gray(lab(fillColor).l).formatRgb();
                }

                features.push({
                    type: 'Feature',
                    id: index,
                    geometry: {type: 'Polygon', coordinates: rings},
                    properties: {_i: index, fillColor, selection},
                });

                const text = getLabelText(polygon.properties?.label);
                if (text) {
                    const bounds = getRingBounds(rings[0]);
                    labels.push({
                        text,
                        kind: 'polygon',
                        lngLat: getLabelPosition(rings[0]),
                        bounds,
                        priority: (bounds[1][0] - bounds[0][0]) * (bounds[1][1] - bounds[0][1]),
                        dimmed: selection === 2,
                    });
                }
            });

            const fillId = `${sourceId}-fill`;
            const lineId = `${sourceId}-line`;

            return {
                geoObjectId,
                kind: 'polygons',
                options,
                sourceId,
                source: {type: 'geojson', data: {type: 'FeatureCollection', features}},
                layers: [
                    {
                        id: fillId,
                        type: 'fill',
                        source: sourceId,
                        paint: {
                            'fill-color': ['get', 'fillColor'],
                            'fill-opacity': getPolygonOpacity(fillOpacity),
                        },
                    },
                    {
                        id: lineId,
                        type: 'line',
                        source: sourceId,
                        paint: {
                            'line-color': outlineColor,
                            'line-width': [
                                'case',
                                ['boolean', ['feature-state', 'hover'], false],
                                2.5,
                                1.2,
                            ],
                        },
                    },
                ],
                interactiveLayerIds: [fillId],
                items,
                coordinates,
                labels,
            } as PreparedLayer;
        }

        if (layer.heatmap) {
            layer.heatmap.forEach((point) => {
                if (!isValidLatLon(point.geometry?.coordinates)) {
                    return;
                }

                const lonLat = toLonLat(point.geometry.coordinates);
                coordinates.push(lonLat);
                features.push({
                    type: 'Feature',
                    geometry: {type: 'Point', coordinates: lonLat},
                    properties: {weight: point.properties?.weight ?? 5},
                });
            });

            const radius = typeof options.radius === 'number' ? options.radius : 15;

            return {
                geoObjectId,
                kind: 'heatmap',
                options,
                sourceId,
                source: {type: 'geojson', data: {type: 'FeatureCollection', features}},
                layers: [
                    {
                        id: `${sourceId}-heatmap`,
                        type: 'heatmap',
                        source: sourceId,
                        paint: {
                            'heatmap-weight': ['/', ['get', 'weight'], 10],
                            'heatmap-intensity': [
                                'interpolate',
                                ['linear'],
                                ['zoom'],
                                0,
                                0.6,
                                12,
                                2,
                            ],
                            'heatmap-radius': [
                                'interpolate',
                                ['linear'],
                                ['zoom'],
                                0,
                                radius,
                                12,
                                radius * 2,
                            ],
                            'heatmap-color': getHeatmapColor(options.gradient),
                            'heatmap-opacity': opacity,
                        },
                    },
                ],
                interactiveLayerIds: [],
                items,
                coordinates,
                labels,
            } as PreparedLayer;
        }

        const isClustered = Array.isArray(layer.clusterer);
        const children = (isClustered ? layer.clusterer : layer.collection?.children) ?? [];

        children.forEach((child) => {
            const geometry = child?.feature?.geometry;
            if (!geometry) {
                return;
            }

            const index = addItem(child.feature.properties);
            const selection = getSelectionState(items[index].actionParams, selectedParams);

            if (geometry.type === 'LineString') {
                const line = (geometry.coordinates as LatLon[]).filter(isValidLatLon).map(toLonLat);
                if (line.length < 2) {
                    return;
                }

                coordinates.push(...line);
                features.push({
                    type: 'Feature',
                    geometry: {type: 'LineString', coordinates: line},
                    properties: {
                        _i: index,
                        color: child.options?.strokeColor ?? DEFAULT_POINT_COLOR,
                        width: Math.max(1, (child.options?.strokeWidth ?? 6) / 2),
                        selection,
                    },
                });
                return;
            }

            if (!isValidLatLon(geometry.coordinates)) {
                return;
            }

            const lonLat = toLonLat(geometry.coordinates as LatLon);
            const radius = child.feature.properties?.radius ?? 2;
            coordinates.push(lonLat);
            features.push({
                type: 'Feature',
                geometry: {type: 'Point', coordinates: lonLat},
                properties: {
                    _i: index,
                    color: child.options?.iconColor ?? DEFAULT_POINT_COLOR,
                    radius,
                    selection,
                },
            });

            // in a clustered layer the points hide inside their clusters: no labels
            const text = isClustered ? null : getLabelText(child.feature.properties?.label);
            if (text) {
                labels.push({
                    text,
                    kind: 'point',
                    lngLat: lonLat,
                    offset: getRadiusPx(radius),
                    priority: radius,
                    dimmed: selection === 2,
                });
            }
        });

        const pointsId = `${sourceId}-points`;
        const linesId = `${sourceId}-lines`;
        const clustersId = `${sourceId}-clusters`;
        const preparedLayers: AddLayerObject[] = [
            {
                id: linesId,
                type: 'line',
                source: sourceId,
                filter: ['==', ['geometry-type'], 'LineString'],
                layout: {'line-cap': 'round', 'line-join': 'round'},
                paint: {
                    'line-color': ['get', 'color'],
                    'line-width': ['get', 'width'],
                    'line-opacity': getPointOpacity(opacity),
                },
            },
            {
                id: pointsId,
                type: 'circle',
                source: sourceId,
                filter: isClustered
                    ? ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'point_count']]]
                    : ['==', ['geometry-type'], 'Point'],
                paint: {
                    'circle-color': ['get', 'color'],
                    'circle-radius': POINT_RADIUS,
                    'circle-opacity': getPointOpacity(opacity),
                    'circle-stroke-width': 1,
                    'circle-stroke-color': outlineColor,
                    'circle-stroke-opacity': getPointOpacity(opacity),
                },
            },
        ];

        if (isClustered) {
            preparedLayers.push({
                id: clustersId,
                type: 'circle',
                source: sourceId,
                filter: ['has', 'point_count'],
                paint: {
                    'circle-color': DEFAULT_POINT_COLOR,
                    'circle-opacity': opacity,
                    'circle-radius': [
                        'step',
                        ['get', 'point_count'],
                        14,
                        10,
                        18,
                        100,
                        23,
                        1000,
                        28,
                    ],
                    'circle-stroke-width': 2,
                    'circle-stroke-color': outlineColor,
                },
            });
        }

        return {
            geoObjectId,
            kind: isClustered ? 'clusters' : 'points',
            options,
            sourceId,
            source: {
                type: 'geojson',
                data: {type: 'FeatureCollection', features},
                ...(isClustered ? {cluster: true, clusterRadius: 45, clusterMaxZoom: 13} : {}),
            },
            layers: preparedLayers,
            interactiveLayerIds: [pointsId, linesId],
            items,
            coordinates,
            labels,
        } as PreparedLayer;
    });
}

// paint properties to update when the wizard changes the opacity of a layer
export function getOpacityPaint(layer: PreparedLayer, value: number) {
    const sourceId = layer.sourceId;

    switch (layer.kind) {
        case 'polygons':
            return [
                {
                    layerId: `${sourceId}-fill`,
                    name: 'fill-opacity',
                    value: getPolygonOpacity(value),
                },
            ];
        case 'heatmap':
            return [{layerId: `${sourceId}-heatmap`, name: 'heatmap-opacity', value}];
        default: {
            const result: {layerId: string; name: string; value: unknown}[] = [
                {
                    layerId: `${sourceId}-points`,
                    name: 'circle-opacity',
                    value: getPointOpacity(value),
                },
                {
                    layerId: `${sourceId}-points`,
                    name: 'circle-stroke-opacity',
                    value: getPointOpacity(value),
                },
                {layerId: `${sourceId}-lines`, name: 'line-opacity', value: getPointOpacity(value)},
            ];

            if (layer.kind === 'clusters') {
                result.push({layerId: `${sourceId}-clusters`, name: 'circle-opacity', value});
            }

            return result;
        }
    }
}

export function getBounds(
    layers: PreparedLayer[],
    stateBounds?: [LatLon, LatLon],
): LngLatBoundsLike | undefined {
    if (stateBounds && isValidLatLon(stateBounds[0]) && isValidLatLon(stateBounds[1])) {
        const [[minLat, minLon], [maxLat, maxLon]] = stateBounds;
        return [
            [Math.max(-180, minLon), Math.max(-85, minLat)],
            [Math.min(180, maxLon), Math.min(85, maxLat)],
        ];
    }

    const coordinates = layers.flatMap((layer) => layer.coordinates);
    if (!coordinates.length) {
        return undefined;
    }

    // a loop instead of Math.min(...list): layers can have tens of thousands of points
    let [minLon, minLat] = coordinates[0];
    let [maxLon, maxLat] = coordinates[0];
    coordinates.forEach(([lon, lat]) => {
        minLon = Math.min(minLon, lon);
        maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat);
        maxLat = Math.max(maxLat, lat);
    });

    return [
        [minLon, minLat],
        [maxLon, maxLat],
    ];
}
