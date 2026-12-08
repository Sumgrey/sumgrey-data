import {GravityChartsPlugin} from '@gravity-ui/chartkit/gravity-charts';
import {HighchartsPlugin} from '@gravity-ui/chartkit/highcharts';
import {IndicatorPlugin} from '@gravity-ui/chartkit/indicator';
import {YagrPlugin} from '@gravity-ui/chartkit/yagr';

import {AdvancedChartPlugin} from './AdvancedChart';
import {HighchartsMapPlugin} from './HighchartsMap';
import {MapLibrePlugin} from './MapLibre';
import {MarkupPlugin} from './Markup';
import {MetricPlugin} from './Metric';
import {TablePlugin} from './Table';

export {MetricPlugin} from './Metric';
export {HighchartsMapPlugin} from './HighchartsMap';
export type {MetricWidgetData, MetricWidgetProps} from './Metric/types';
export type {HighchartsMapWidgetData, HighchartsMapWidgetProps} from './HighchartsMap/types';
export type {MarkupWidgetData, MarkupWidgetProps} from './Markup/types';
export type {MapLibreWidgetData, MapLibreWidgetProps} from './MapLibre/types';

export const getChartkitPlugins = () => [
    YagrPlugin,
    IndicatorPlugin,
    MetricPlugin,
    HighchartsMapPlugin,
    MapLibrePlugin,
    HighchartsPlugin,
    GravityChartsPlugin,
    MarkupPlugin,
    TablePlugin,
    AdvancedChartPlugin,
];
