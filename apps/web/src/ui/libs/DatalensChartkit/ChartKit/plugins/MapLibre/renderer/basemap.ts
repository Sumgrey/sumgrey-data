import type {GeoJSONSourceSpecification, StyleSpecification} from 'maplibre-gl';
import {feature} from 'topojson-client';

// Default basemap, bundled with the app so that maps work without internet access and without
// any API key: world countries (Natural Earth, public domain) and Spain's autonomous regions and
// provinces (Instituto Geográfico Nacional, via es-atlas). Installations can use a full vector
// basemap instead by setting SG_MAP_STYLE_URL (any MapLibre style, e.g. a self-hosted one).

export const BASEMAP_ATTRIBUTION = '© Natural Earth · © Instituto Geográfico Nacional';

type Topology = Parameters<typeof feature>[0];
type GeoJSONData = GeoJSONSourceSpecification['data'];

export type BasemapData = {
    countries: GeoJSONData;
    regions: GeoJSONData;
    provinces: GeoJSONData;
};

export type BasemapTheme = 'light' | 'dark';

const COLORS: Record<BasemapTheme, Record<'water' | 'land' | 'border' | 'minorBorder', string>> = {
    light: {water: '#dde6ee', land: '#f6f7f8', border: '#aab3bc', minorBorder: '#cfd5db'},
    dark: {water: '#10161b', land: '#22262a', border: '#4b525a', minorBorder: '#363b41'},
};

let basemapPromise: Promise<BasemapData> | undefined;

function toFeatureCollection(topology: Topology, name: string): GeoJSONData {
    return feature(topology, topology.objects[name]) as unknown as GeoJSONData;
}

export function loadBasemapData(): Promise<BasemapData> {
    if (!basemapPromise) {
        basemapPromise = Promise.all([
            import(/* webpackChunkName: "basemap-world" */ 'world-atlas/countries-50m.json'),
            import(/* webpackChunkName: "basemap-es" */ 'es-atlas/es/provinces.json'),
        ])
            .then(([world, spain]) => {
                const worldTopology = (world.default ?? world) as unknown as Topology;
                const spainTopology = (spain.default ?? spain) as unknown as Topology;

                return {
                    countries: toFeatureCollection(worldTopology, 'countries'),
                    regions: toFeatureCollection(spainTopology, 'autonomous_regions'),
                    provinces: toFeatureCollection(spainTopology, 'provinces'),
                };
            })
            .catch((error) => {
                basemapPromise = undefined;
                throw error;
            });
    }

    return basemapPromise;
}

export function getBasemapStyle(data: BasemapData, theme: BasemapTheme): StyleSpecification {
    const colors = COLORS[theme];

    return {
        version: 8,
        sources: {
            'sg-countries': {type: 'geojson', data: data.countries, attribution: BASEMAP_ATTRIBUTION},
            'sg-es-regions': {type: 'geojson', data: data.regions},
            'sg-es-provinces': {type: 'geojson', data: data.provinces},
        },
        layers: [
            {id: 'sg-water', type: 'background', paint: {'background-color': colors.water}},
            {
                id: 'sg-land',
                type: 'fill',
                source: 'sg-countries',
                paint: {'fill-color': colors.land},
            },
            {
                id: 'sg-es-provinces',
                type: 'line',
                source: 'sg-es-provinces',
                minzoom: 5,
                paint: {'line-color': colors.minorBorder, 'line-width': 0.6},
            },
            {
                id: 'sg-es-regions',
                type: 'line',
                source: 'sg-es-regions',
                minzoom: 3.5,
                paint: {'line-color': colors.border, 'line-width': 0.8},
            },
            {
                id: 'sg-country-borders',
                type: 'line',
                source: 'sg-countries',
                paint: {'line-color': colors.border, 'line-width': 0.9},
            },
        ],
    };
}
