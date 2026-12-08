import React from 'react';

import {
    pickActionParamsFromParams,
    transformParamsToActionParams,
} from '@gravity-ui/dashkit/helpers';
import {useThemeType} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import escape from 'lodash/escape';
import isEqual from 'lodash/isEqual';
import pick from 'lodash/pick';
import type {GeoJSONSource, MapMouseEvent, StyleSpecification} from 'maplibre-gl';
import {Map as MapLibreMap, Marker, NavigationControl} from 'maplibre-gl';
import type {StringParams} from 'shared';
import {WRAPPED_MARKDOWN_KEY} from 'shared';
import type {WrappedHTML} from 'shared/types/charts';
import {isWrappedHTML} from 'shared/utils/ui-sandbox';
import {DL} from 'ui/constants/common';
import {isMacintosh} from 'ui/utils';

import {getRenderMarkupToStringFn, getRenderYfmFn} from '../../../../../../utils';
import {WrappedHTMLNode} from '../../../components/Widget/components/Table/WrappedHTMLNode';
import {addParams, subtractParameters} from '../../../helpers/action-params-handlers';
import {hasMatchedActionParams} from '../../../helpers/utils';
import {
    ChartKitCustomError,
    ERROR_CODE,
} from '../../../modules/chartkit-custom-error/chartkit-custom-error';
import type {MapLibreWidgetApi, MapLibreWidgetProps, MapTooltipRow} from '../types';

import {MapLegend} from './Legend';
import {BASEMAP_ATTRIBUTION, getBasemapStyle, loadBasemapData} from './basemap';
import {MapLabelsOverlay} from './labels';
import type {PreparedLayer} from './layers';
import {getBounds, getOpacityPaint, prepareLayers} from './layers';

import 'maplibre-gl/dist/maplibre-gl.css';
// after the MapLibre styles: it overrides some of them (the attribution)
// eslint-disable-next-line import/order
import './MapLibreComponent.scss';

const b = block('chartkit-maplibre');

// Madrid, the whole peninsula in view
const DEFAULT_CENTER: [number, number] = [-3.7, 40.2];
const DEFAULT_ZOOM = 4.6;
const TOOLTIP_OFFSET = 14;
const PROVIDER_DATA_FIELDS = ['data', 'config', 'libraryConfig'];

const LOCALE_ES: Record<string, string> = {
    'Map.Title': 'Mapa',
    'NavigationControl.ZoomIn': 'Acercar',
    'NavigationControl.ZoomOut': 'Alejar',
    'NavigationControl.ResetBearing': 'Restablecer orientación',
    'AttributionControl.ToggleAttribution': 'Mostrar u ocultar la atribución',
    'AttributionControl.MapFeedback': 'Comentarios sobre el mapa',
};

type TooltipRow = {color?: string; text?: string; html?: string; wrapped?: WrappedHTML};

type TooltipState = {x: number; y: number; rows: TooltipRow[]};

type Renderers = {
    markup?: (value: unknown) => string;
    markdown?: (value: unknown) => string;
};

type ClickAction = {
    handler?: {type?: string} | {type?: string}[];
    scope?: string;
};

function getStyleUrl(theme: 'light' | 'dark') {
    const settings = DL.CHARTKIT_SETTINGS?.maps;
    return (theme === 'dark' && settings?.styleUrlDark) || settings?.styleUrl;
}

// The OpenStreetMap attribution guidelines let the credit fold on the first interaction (MapLibre
// does it on drag) or after five seconds; then it stays behind the (i) button.
const ATTRIBUTION_FOLD_DELAY = 5000;

function getUnfoldedAttribution(container: HTMLElement | null) {
    return container?.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show') ?? null;
}

// names of cities and neighbourhoods in a basemap with streets (OpenMapTiles schema)
function getBasemapPlaceLayers(map: MapLibreMap) {
    return (map.getStyle()?.layers ?? [])
        .filter(
            (layer) =>
                layer.type === 'symbol' &&
                'source-layer' in layer &&
                layer['source-layer'] === 'place',
        )
        .map((layer) => layer.id);
}

function getMapCenter(state?: {center?: [number, number]}): [number, number] {
    const center = state?.center;
    if (Array.isArray(center) && center.length === 2 && center.every(Number.isFinite)) {
        // the server sends [lat, lon]
        return [center[1], center[0]];
    }

    return DEFAULT_CENTER;
}

function toTooltipRows(data: MapTooltipRow[], renderers: Renderers): TooltipRow[] {
    return data.map((row) => {
        const result: TooltipRow = {color: typeof row.color === 'string' ? row.color : undefined};

        if (typeof row.key === 'string' && row.value && renderers.markup) {
            const markup = renderers.markup(row.value);
            result.html = row.key ? `${escape(row.key)}: ${markup}` : markup;
        } else if (row[WRAPPED_MARKDOWN_KEY] && renderers.markdown) {
            result.html = renderers.markdown(row[WRAPPED_MARKDOWN_KEY]);
        } else if (isWrappedHTML(row.text)) {
            result.wrapped = row.text as WrappedHTML;
        } else if (row.text !== undefined && row.text !== null) {
            result.text = String(row.text);
        }

        return result;
    });
}

function hasSetActionParamsHandler(clickConfig: unknown) {
    const actions = (Array.isArray(clickConfig) ? clickConfig : [clickConfig]) as ClickAction[];

    return actions.some((action) => {
        if (!action || (action.scope && action.scope !== 'point')) {
            return false;
        }

        const handlers = Array.isArray(action.handler) ? action.handler : [action.handler];
        return handlers.some((handler) => handler?.type === 'setActionParams');
    });
}

function getNewActionParams(args: {
    layers: PreparedLayer[];
    current: StringParams;
    clicked: StringParams;
    multiSelect: boolean;
}) {
    const {layers, current, clicked, multiSelect} = args;
    const allParams = layers.flatMap((layer) =>
        layer.items.map((item) => item.actionParams).filter(Boolean),
    ) as StringParams[];
    const hasSelection = allParams.some((params) => hasMatchedActionParams(params, current));
    let result: StringParams = current;

    if (!hasSelection) {
        return addParams(result, clicked);
    }

    if (hasMatchedActionParams(clicked, current)) {
        if (!multiSelect) {
            return {};
        }

        result = subtractParameters(result, clicked);
        allParams.forEach((params) => {
            if (hasMatchedActionParams(params, result)) {
                result = addParams(result, params);
            }
        });

        return result;
    }

    if (!multiSelect) {
        allParams.forEach((params) => {
            if (hasMatchedActionParams(params, result)) {
                result = subtractParameters(result, params);
            }
        });
    }

    return addParams(result, clicked);
}

export function MapLibreComponent(props: MapLibreWidgetProps) {
    const {data: widgetData, lang} = props;
    const theme = useThemeType() === 'dark' ? 'dark' : 'light';
    const containerRef = React.useRef<HTMLDivElement>(null);
    const mapRef = React.useRef<MapLibreMap | null>(null);
    const preparedRef = React.useRef<PreparedLayer[]>([]);
    const hiddenRef = React.useRef<Record<string, boolean>>({});
    const renderersRef = React.useRef<Renderers>({});
    const drawnDataRef = React.useRef<unknown>(null);
    const clusterMarkersRef = React.useRef(new Map<string, Marker>());
    const labelsRef = React.useRef<MapLabelsOverlay | null>(null);
    const hoveredPolygonRef = React.useRef<{source: string; id: number} | null>(null);
    const loadedOnceRef = React.useRef(false);
    const propsRef = React.useRef(props);
    propsRef.current = props;

    const [mapReady, setMapReady] = React.useState(0);
    const [prepared, setPrepared] = React.useState<PreparedLayer[]>([]);
    const [hidden, setHidden] = React.useState<Record<string, boolean>>({});
    const [tooltip, setTooltip] = React.useState<TooltipState | null>(null);

    const reportError = React.useCallback((error: unknown) => {
        propsRef.current.onError?.({error});
    }, []);

    // API for the wizard (layer opacity and visibility), stable across renders
    const widgetApi = React.useMemo<MapLibreWidgetApi>(
        () => ({
            setOpacity: (geoObjectId, value) => {
                const map = mapRef.current;
                const layer = preparedRef.current.find((item) => item.geoObjectId === geoObjectId);
                if (!map || !layer) {
                    return;
                }

                getOpacityPaint(layer, value).forEach((paint) => {
                    if (map.getLayer(paint.layerId)) {
                        map.setPaintProperty(paint.layerId, paint.name, paint.value);
                    }
                });
            },
            setVisibility: (geoObjectId, value) => {
                const map = mapRef.current;
                const layer = preparedRef.current.find((item) => item.geoObjectId === geoObjectId);
                hiddenRef.current = {...hiddenRef.current, [geoObjectId]: !value};
                setHidden(hiddenRef.current);
                labelsRef.current?.setHidden(hiddenRef.current);

                if (map && layer) {
                    layer.layers.forEach(({id}) => {
                        if (map.getLayer(id)) {
                            map.setLayoutProperty(id, 'visibility', value ? 'visible' : 'none');
                        }
                    });
                }

                propsRef.current.onChange?.(
                    {type: 'YMAP_GEOOBJECT_VISIBILITY_CHANGED', data: {geoObjectId, value}},
                    {forceUpdate: false},
                    true,
                );
            },
        }),
        [],
    );

    const updateClusterMarkers = React.useCallback(() => {
        const map = mapRef.current;
        if (!map) {
            return;
        }

        const markers = clusterMarkersRef.current;
        const visibleKeys = new Set<string>();

        preparedRef.current
            .filter((layer) => layer.kind === 'clusters' && !hiddenRef.current[layer.geoObjectId])
            .forEach((layer) => {
                if (!map.getSource(layer.sourceId)) {
                    return;
                }

                map.querySourceFeatures(layer.sourceId).forEach((feature) => {
                    const properties = feature.properties ?? {};
                    if (!properties.cluster) {
                        return;
                    }

                    const key = `${layer.sourceId}:${properties.cluster_id}`;
                    if (visibleKeys.has(key)) {
                        return;
                    }

                    visibleKeys.add(key);
                    if (!markers.has(key)) {
                        const element = document.createElement('div');
                        element.className = b('cluster-count');
                        element.textContent = String(properties.point_count_abbreviated ?? '');
                        const geometry = feature.geometry as unknown as {
                            coordinates: [number, number];
                        };
                        markers.set(
                            key,
                            new Marker({element}).setLngLat(geometry.coordinates).addTo(map),
                        );
                    }
                });
            });

        markers.forEach((marker, key) => {
            if (!visibleKeys.has(key)) {
                marker.remove();
                markers.delete(key);
            }
        });
    }, []);

    const clearHover = React.useCallback(() => {
        const map = mapRef.current;
        const hovered = hoveredPolygonRef.current;
        if (map && hovered && map.getSource(hovered.source)) {
            map.setFeatureState(hovered, {hover: false});
        }
        hoveredPolygonRef.current = null;
    }, []);

    const findFeature = React.useCallback((event: MapMouseEvent) => {
        const map = mapRef.current;
        if (!map) {
            return null;
        }

        const layerIds = preparedRef.current
            .filter((layer) => !hiddenRef.current[layer.geoObjectId])
            .flatMap((layer) => layer.interactiveLayerIds)
            .filter((id) => map.getLayer(id));

        if (!layerIds.length) {
            return null;
        }

        const [feature] = map.queryRenderedFeatures(event.point, {layers: layerIds});
        if (!feature) {
            return null;
        }

        const layer = preparedRef.current.find((item) => item.sourceId === feature.source);
        const index = Number(feature.properties?._i);
        const item = layer?.items[index];

        return layer && item ? {feature, layer, item, index} : null;
    }, []);

    const handleMouseMove = React.useCallback(
        (event: MapMouseEvent) => {
            const map = mapRef.current;
            if (!map) {
                return;
            }

            const found = findFeature(event);
            map.getCanvas().style.cursor = found ? 'pointer' : '';

            const hovered = hoveredPolygonRef.current;
            if (
                hovered &&
                (!found || found.layer.sourceId !== hovered.source || found.index !== hovered.id)
            ) {
                clearHover();
            }

            if (!found) {
                setTooltip(null);
                return;
            }

            if (found.layer.kind === 'polygons' && !hoveredPolygonRef.current) {
                hoveredPolygonRef.current = {source: found.layer.sourceId, id: found.index};
                map.setFeatureState(hoveredPolygonRef.current, {hover: true});
            }

            const rows = toTooltipRows(found.item.data, renderersRef.current);
            setTooltip(rows.length ? {x: event.point.x, y: event.point.y, rows} : null);
        },
        [clearHover, findFeature],
    );

    const handleClick = React.useCallback(
        (event: MapMouseEvent) => {
            const map = mapRef.current;
            if (!map) {
                return;
            }

            // zoom into a cluster
            const clusterLayers = preparedRef.current
                .filter((layer) => layer.kind === 'clusters')
                .map((layer) => `${layer.sourceId}-clusters`)
                .filter((id) => map.getLayer(id));
            if (clusterLayers.length) {
                const [cluster] = map.queryRenderedFeatures(event.point, {layers: clusterLayers});
                if (cluster) {
                    const source = map.getSource(cluster.source) as GeoJSONSource | undefined;
                    const geometry = cluster.geometry as unknown as {coordinates: [number, number]};
                    source
                        ?.getClusterExpansionZoom(Number(cluster.properties?.cluster_id))
                        .then((zoom) => map.easeTo({center: geometry.coordinates, zoom}))
                        .catch(() => {});
                    return;
                }
            }

            const {data, onChange} = propsRef.current;
            if (!hasSetActionParamsHandler(data.config?.events?.click)) {
                return;
            }

            const found = findFeature(event);
            if (!found?.item.actionParams) {
                return;
            }

            const current = pickActionParamsFromParams(data.unresolvedParams) as StringParams;
            const original = event.originalEvent;
            const multiSelect = Boolean(isMacintosh() ? original?.metaKey : original?.ctrlKey);
            const next = getNewActionParams({
                layers: preparedRef.current,
                current,
                clicked: found.item.actionParams,
                multiSelect,
            });

            if (isEqual(current, next)) {
                return;
            }

            onChange?.(
                {type: 'PARAMS_CHANGED', data: {params: transformParamsToActionParams(next)}},
                {forceUpdate: true},
                true,
                true,
            );
        },
        [findFeature],
    );

    // 1. the map itself: created again when the theme or the basemap changes
    React.useEffect(() => {
        let cancelled = false;
        let foldTimer: number | undefined;
        const styleUrl = getStyleUrl(theme);

        const create = async () => {
            let style: StyleSpecification | string;
            if (styleUrl) {
                style = styleUrl;
            } else {
                style = getBasemapStyle(await loadBasemapData(), theme);
            }

            if (cancelled || !containerRef.current) {
                return;
            }

            const map = new MapLibreMap({
                container: containerRef.current,
                style,
                center: DEFAULT_CENTER,
                zoom: DEFAULT_ZOOM,
                attributionControl: {
                    compact: true,
                    customAttribution: styleUrl ? undefined : BASEMAP_ATTRIBUTION,
                },
                dragRotate: false,
                pitchWithRotate: false,
                touchPitch: false,
                locale: lang === 'es' ? LOCALE_ES : undefined,
            });

            map.addControl(new NavigationControl({showCompass: false}), 'top-left');
            map.touchZoomRotate.disableRotation();
            map.on('mousemove', handleMouseMove);
            map.on('mouseout', () => {
                clearHover();
                setTooltip(null);
            });
            map.on('click', handleClick);
            map.on('moveend', updateClusterMarkers);
            map.on('sourcedata', (event) => {
                if (event.isSourceLoaded) {
                    updateClusterMarkers();
                }
            });
            map.on('load', () => {
                if (!cancelled) {
                    labelsRef.current = new MapLabelsOverlay(map, b('labels'));
                    mapRef.current = map;
                    drawnDataRef.current = null;
                    setMapReady((value) => value + 1);
                }
            });
            // the attribution appears when the style and its sources are read
            const scheduleFold = () => {
                const attribution = getUnfoldedAttribution(containerRef.current);
                if (attribution) {
                    map.off('idle', scheduleFold);
                    foldTimer = window.setTimeout(
                        () => attribution.classList.remove('maplibregl-compact-show'),
                        ATTRIBUTION_FOLD_DELAY,
                    );
                }
            };
            map.on('idle', scheduleFold);
            map.on('error', (event) => {
                // a broken custom style or tile server must not break the whole widget
                console.warn('Map error', event.error);
            });
        };

        create().catch(reportError);

        const resizeObserver = new ResizeObserver(() => mapRef.current?.resize());
        if (containerRef.current) {
            resizeObserver.observe(containerRef.current);
        }

        return () => {
            cancelled = true;
            window.clearTimeout(foldTimer);
            resizeObserver.disconnect();
            clusterMarkersRef.current.forEach((marker) => marker.remove());
            clusterMarkersRef.current.clear();
            labelsRef.current?.destroy();
            labelsRef.current = null;
            mapRef.current?.remove();
            mapRef.current = null;
        };
    }, [theme, lang, handleClick, handleMouseMove, clearHover, updateClusterMarkers, reportError]);

    // 2. the data layers: drawn again when the data, the config or the selection changes
    React.useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) {
            return;
        }

        const drawKey = {
            data: pick(widgetData, PROVIDER_DATA_FIELDS),
            actionParams: pickActionParamsFromParams(widgetData.unresolvedParams),
        };
        if (isEqual(drawnDataRef.current, drawKey)) {
            return;
        }

        const isFirstDraw = drawnDataRef.current === null;
        drawnDataRef.current = drawKey;
        const startedAt = performance.now();

        const draw = async () => {
            renderersRef.current = {
                markup: (await getRenderMarkupToStringFn()) as Renderers['markup'],
                markdown: widgetData.config?.useMarkdown
                    ? ((await getRenderYfmFn()) as unknown as Renderers['markdown'])
                    : undefined,
            };

            // remove the previous data layers
            preparedRef.current.forEach((layer) => {
                layer.layers.forEach(({id}) => map.getLayer(id) && map.removeLayer(id));
                if (map.getSource(layer.sourceId)) {
                    map.removeSource(layer.sourceId);
                }
            });
            clusterMarkersRef.current.forEach((marker) => marker.remove());
            clusterMarkersRef.current.clear();
            hoveredPolygonRef.current = null;
            setTooltip(null);

            const selectedParams = pickActionParamsFromParams(
                widgetData.unresolvedParams,
            ) as StringParams;
            const layers = prepareLayers({
                layers: Array.isArray(widgetData.data) ? widgetData.data : [],
                selectedParams,
                outlineColor: theme === 'dark' ? '#1b1d1f' : '#ffffff',
            });

            preparedRef.current = layers;
            setPrepared(layers);

            const isEmpty = layers.every((layer) => !layer.coordinates.length);
            if (isEmpty) {
                throw new ChartKitCustomError(null, {code: ERROR_CODE.NO_DATA});
            }

            // polygons go under the street names of the basemap, points on top of everything
            const firstSymbolId = map
                .getStyle()
                ?.layers?.find(
                    (spec) => spec.type === 'symbol' && !spec.id.startsWith('sg-data-'),
                )?.id;

            // the first layer of the list is drawn on top
            [...layers].reverse().forEach((layer) => {
                map.addSource(layer.sourceId, layer.source);
                layer.layers.forEach((spec) => {
                    map.addLayer(spec, layer.kind === 'polygons' ? firstSymbolId : undefined);
                    if (hiddenRef.current[layer.geoObjectId]) {
                        map.setLayoutProperty(spec.id, 'visibility', 'none');
                    }
                });
            });

            // with names on the zones, the basemap names of neighbourhoods would only get in the way
            const hasZoneLabels = layers.some(
                (layer) => layer.kind === 'polygons' && layer.labels.length,
            );
            getBasemapPlaceLayers(map).forEach((id) => {
                map.setLayoutProperty(id, 'visibility', hasZoneLabels ? 'none' : 'visible');
            });

            labelsRef.current?.setLabels(
                layers.map((layer) => ({geoObjectId: layer.geoObjectId, labels: layer.labels})),
                hiddenRef.current,
            );

            const state = widgetData.libraryConfig?.state;
            const bounds = getBounds(layers, state?.bounds);
            if (bounds) {
                map.fitBounds(bounds, {padding: 30, maxZoom: 13, animate: false});
            } else {
                map.jumpTo({
                    center: getMapCenter(state),
                    // the server zoom follows the previous map engine (256 px tiles)
                    zoom:
                        typeof state?.zoom === 'number'
                            ? Math.max(0, state.zoom - 1)
                            : DEFAULT_ZOOM,
                });
            }

            map.once('idle', () => {
                const widgetRendering = performance.now() - startedAt;
                const {onChartLoad, onRender, onLoad} = propsRef.current;

                if (!loadedOnceRef.current) {
                    loadedOnceRef.current = true;
                    onChartLoad?.({widget: widgetApi});
                } else if (!isFirstDraw) {
                    onRender?.({renderTime: widgetRendering});
                }

                onLoad?.({widget: widgetApi, widgetRendering});
                updateClusterMarkers();
            });
        };

        draw().catch(reportError);
    }, [mapReady, widgetData, theme, widgetApi, updateClusterMarkers, reportError]);

    const renderTooltip = () => {
        if (!tooltip) {
            return null;
        }

        const width = containerRef.current?.clientWidth ?? 0;
        const toLeft = tooltip.x > width / 2;
        const style: React.CSSProperties = {
            top: tooltip.y + TOOLTIP_OFFSET,
            ...(toLeft
                ? {right: width - tooltip.x + TOOLTIP_OFFSET}
                : {left: tooltip.x + TOOLTIP_OFFSET}),
        };

        return (
            <div className={b('tooltip')} style={style}>
                {tooltip.rows.map((row, index) => (
                    <div className={b('tooltip-row')} key={index}>
                        {row.color && (
                            <span className={b('tooltip-color')} style={{background: row.color}} />
                        )}
                        {row.html !== undefined && (
                            // markup and markdown, rendered and sanitized by their renderers
                            <span dangerouslySetInnerHTML={{__html: row.html}} />
                        )}
                        {row.wrapped && <WrappedHTMLNode value={row.wrapped} />}
                        {row.text !== undefined && <span>{row.text}</span>}
                    </div>
                ))}
            </div>
        );
    };

    return (
        <div className={b()}>
            <div className={b('map')} ref={containerRef} />
            {renderTooltip()}
            <MapLegend layers={prepared} hidden={hidden} onToggle={widgetApi.setVisibility} />
        </div>
    );
}
