import React from 'react';

import type {ChartKitPlugin} from '@gravity-ui/chartkit';

// Sumgrey Data: maps of the chart wizard (points, clusters, polygons, heatmap, polylines)
// drawn with MapLibre GL JS. Works without any API key: the default basemap is bundled.
export const MapLibrePlugin: ChartKitPlugin = {
    type: 'maplibre',
    renderer: React.lazy(() => import('./renderer/MapLibreWidget')),
};
