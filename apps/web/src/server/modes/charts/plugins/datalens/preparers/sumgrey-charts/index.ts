import type {
    ChartData,
    HeatmapSeries,
    RadarSeries,
    SankeySeries,
    WaterfallSeries,
} from '@gravity-ui/chartkit/gravity-charts';
import merge from 'lodash/merge';

import type {ServerField} from '../../../../../../../shared';
import {
    PlaceholderId,
    getFakeTitleOrTitle,
    isDateField,
    isNumberField,
} from '../../../../../../../shared';
import {getBaseChartConfig} from '../../gravity-charts/utils';
import {getFieldFormatOptions} from '../../gravity-charts/utils/format';
import type {ColorValue} from '../../utils/color-helpers';
import {getColorsByMeasureField, getThresholdValues} from '../../utils/color-helpers';
import {getColor} from '../../utils/constants';
import {findIndexInOrder} from '../../utils/misc-helpers';
import {getFormattedValue} from '../helpers/get-formatted-value';
import {getLegendColorScale} from '../helpers/legend';
import type {PrepareFunctionArgs, PrepareFunctionDataRow} from '../types';

// Sumgrey Data: wizard preparers for the chart types drawn only with @gravity-ui/charts
// (waterfall, sankey, heatmap table and radar).

const POSITIVE_COLOR = '#2FAD6F';
const NEGATIVE_COLOR = '#E5484D';

function getField(args: PrepareFunctionArgs, placeholderId: string, index = 0) {
    const item = args.placeholders.find((p) => p.id === placeholderId)?.items[index];

    return item ? withDataType(args, item) : undefined;
}

function withDataType(args: PrepareFunctionArgs, field: ServerField): ServerField {
    return {...field, data_type: args.idToDataType[field.guid] ?? field.data_type};
}

function getValueGetter(args: PrepareFunctionArgs, field: ServerField | undefined) {
    if (!field) {
        return () => null;
    }

    const index = findIndexInOrder(args.resultData.order, field, args.idToTitle[field.guid]);

    return (row: PrepareFunctionDataRow) => (index === -1 ? null : row[index]);
}

function getCategory(field: ServerField, value: string | null) {
    const formatted = getFormattedValue(field, value);

    return formatted === null || formatted === undefined ? 'null' : String(formatted);
}

function toNumber(value: string | null) {
    if (value === null) {
        return null;
    }

    const result = Number(value);

    return Number.isNaN(result) ? null : result;
}

// Rows of a date or number dimension come in no particular order when the chart has no sort:
// they are ordered by that dimension, like the axis of a line chart.
function getRowsSortedBy(
    args: PrepareFunctionArgs,
    field: ServerField,
    getValue: (row: PrepareFunctionDataRow) => string | null,
) {
    const rows = args.resultData.data;

    if (args.sort?.length || !(isDateField(field) || isNumberField(field))) {
        return rows;
    }

    const toSortable = (value: string | null) => {
        if (value === null) {
            return Number.POSITIVE_INFINITY;
        }

        return isDateField(field) ? new Date(value).getTime() : Number(value);
    };

    return [...rows].sort((a, b) => toSortable(getValue(a)) - toSortable(getValue(b)));
}

// 1, 2 or 5 times a power of ten, at least the given value
function getNiceMax(value: number) {
    if (value <= 0) {
        return 1;
    }

    const power = Math.pow(10, Math.floor(Math.log10(value)));
    const step = [1, 2, 5, 10].find((factor) => factor * power >= value) ?? 10;

    return step * power;
}

function getBase(args: PrepareFunctionArgs) {
    return getBaseChartConfig({
        shared: args.shared,
        visualization: {placeholders: args.placeholders, id: args.visualizationId},
    });
}

function isLabelsEnabled(args: PrepareFunctionArgs) {
    return Boolean(args.labels?.length);
}

export function prepareWaterfall(args: PrepareFunctionArgs): Partial<ChartData> {
    const xField = getField(args, PlaceholderId.X);
    const yField = getField(args, PlaceholderId.Y);
    const base = getBase(args);

    if (!xField || !yField) {
        return merge(base, {series: {data: []}});
    }

    const getX = getValueGetter(args, xField);
    const getY = getValueGetter(args, yField);
    const categories: string[] = [];
    const series: WaterfallSeries = {
        type: 'waterfall',
        name: getFakeTitleOrTitle(yField),
        color: getColor(0, args.colorsConfig.colors),
        positiveColor: POSITIVE_COLOR,
        negativeColor: NEGATIVE_COLOR,
        data: [],
        dataLabels: {
            enabled: isLabelsEnabled(args),
            format: getFieldFormatOptions({field: yField}),
        },
        tooltip: {valueFormat: getFieldFormatOptions({field: yField})},
        legend: {
            itemText: {
                positive: args.ChartEditor.getTranslation('wizard.prepares', 'label_increase'),
                negative: args.ChartEditor.getTranslation('wizard.prepares', 'label_decrease'),
                totals: args.ChartEditor.getTranslation('wizard.prepares', 'label_total'),
            },
        },
    };

    getRowsSortedBy(args, xField, getX).forEach((row) => {
        categories.push(getCategory(xField, getX(row)));
        series.data.push({x: categories.length - 1, y: toNumber(getY(row))});
    });

    if (series.data.length) {
        categories.push(args.ChartEditor.getTranslation('wizard.prepares', 'label_total'));
        series.data.push({x: categories.length - 1, total: true});
    }

    return merge(base, {
        series: {data: [series]},
        xAxis: {type: 'category', categories},
        legend: {enabled: args.shared.extraSettings?.legendMode !== 'hide'},
        chart: {zoom: {enabled: false}},
    });
}

export function prepareSankey(args: PrepareFunctionArgs): Partial<ChartData> {
    const sourceField = getField(args, 'source');
    const targetField = getField(args, 'target');
    const measureField = getField(args, PlaceholderId.Measures);
    const base = getBase(args);

    if (!sourceField || !targetField || !measureField) {
        return merge(base, {series: {data: []}});
    }

    const getSource = getValueGetter(args, sourceField);
    const getTarget = getValueGetter(args, targetField);
    const getValue = getValueGetter(args, measureField);
    const nodes = new Map<string, Map<string, number>>();
    const ensureNode = (name: string) => {
        if (!nodes.has(name)) {
            nodes.set(name, new Map());
        }

        return nodes.get(name) as Map<string, number>;
    };

    args.resultData.data.forEach((row) => {
        const value = toNumber(getValue(row));
        const source = getCategory(sourceField, getSource(row));
        const target = getCategory(targetField, getTarget(row));

        // a node linked to itself would make a cycle, which a sankey diagram cannot draw
        if (value === null || value <= 0 || source === target) {
            return;
        }

        const links = ensureNode(source);
        ensureNode(target);
        links.set(target, (links.get(target) ?? 0) + value);
    });

    const colors = args.colorsConfig.colors;
    const series: SankeySeries = {
        type: 'sankey',
        name: getFakeTitleOrTitle(measureField),
        data: Array.from(nodes.entries()).map(([name, links], index) => ({
            name,
            color: getColor(index, colors),
            links: Array.from(links.entries()).map(([target, value]) => ({name: target, value})),
        })),
        tooltip: {valueFormat: getFieldFormatOptions({field: measureField})},
    };

    return merge(base, {
        series: {data: [series]},
        legend: {enabled: false},
        chart: {zoom: {enabled: false}, margin: {top: 20, left: 20, right: 20, bottom: 20}},
    });
}

export function prepareMatrixHeatmap(args: PrepareFunctionArgs): Partial<ChartData> {
    const xField = getField(args, PlaceholderId.X);
    const yField = getField(args, PlaceholderId.Y);
    const colorItem = args.colors?.[0];
    const colorField = colorItem ? withDataType(args, colorItem) : undefined;
    const base = getBase(args);

    if (!xField || !yField || !colorField) {
        return merge(base, {series: {data: []}});
    }

    const getX = getValueGetter(args, xField);
    const getY = getValueGetter(args, yField);
    const getValue = getValueGetter(args, colorField);
    const xCategories: string[] = [];
    const yCategories: string[] = [];
    const xIndexes = new Map<string, number>();
    const yIndexes = new Map<string, number>();
    const indexOf = (map: Map<string, number>, list: string[], value: string) => {
        if (!map.has(value)) {
            map.set(value, list.length);
            list.push(value);
        }

        return map.get(value) as number;
    };

    const series: HeatmapSeries = {
        type: 'heatmap',
        name: getFakeTitleOrTitle(colorField),
        data: [],
        borderWidth: 1,
        borderColor: 'var(--g-color-base-background)',
        dataLabels: {
            enabled: isLabelsEnabled(args),
            format: getFieldFormatOptions({field: colorField}),
        },
        tooltip: {valueFormat: getFieldFormatOptions({field: colorField})},
    };

    // stable sorts: by y first and then by x, so both axes follow a date or number order
    const rowsByY = getRowsSortedBy(args, yField, getY);
    const rows = getRowsSortedBy(
        {...args, resultData: {...args.resultData, data: rowsByY}},
        xField,
        getX,
    );

    rows.forEach((row) => {
        const x = indexOf(xIndexes, xCategories, getCategory(xField, getX(row)));
        const y = indexOf(yIndexes, yCategories, getCategory(yField, getY(row)));
        series.data.push({x, y, value: toNumber(getValue(row))});
    });

    const colorValues = series.data
        .map((d) => d.value)
        .filter((value): value is number => typeof value === 'number') as ColorValue[];
    const gradientColors = getColorsByMeasureField({
        values: colorValues,
        colorsConfig: args.colorsConfig,
        gradientThresholdValues: getThresholdValues(args.colorsConfig, colorValues),
    });

    series.data.forEach((d) => {
        if (typeof d.value === 'number' && gradientColors[String(d.value)]) {
            d.color = gradientColors[String(d.value)];
        }
    });

    const legend: ChartData['legend'] = {
        enabled: args.shared.extraSettings?.legendMode !== 'hide',
        type: 'continuous',
        title: {text: getFakeTitleOrTitle(colorField), style: {fontWeight: '500'}},
        colorScale: getLegendColorScale({
            colorsConfig: args.colorsConfig,
            points: colorValues.map((colorValue) => ({colorValue})),
        }),
    };

    return merge(base, {
        series: {data: [series]},
        xAxis: {type: 'category', categories: xCategories, grid: {enabled: false}},
        yAxis: [{type: 'category', categories: yCategories, grid: {enabled: false}}],
        legend,
        chart: {zoom: {enabled: false}},
    });
}

export function prepareRadar(args: PrepareFunctionArgs): Partial<ChartData> {
    const dimensionField = getField(args, PlaceholderId.Dimensions);
    const measureFields = (
        args.placeholders.find((p) => p.id === PlaceholderId.Measures)?.items ?? []
    ).map((item) => withDataType(args, item));
    const base = getBase(args);

    if (!dimensionField || !measureFields.length) {
        return merge(base, {series: {data: []}});
    }

    const getDimension = getValueGetter(args, dimensionField);
    const rows = getRowsSortedBy(args, dimensionField, getDimension);
    const categories = rows.map((row) => getCategory(dimensionField, getDimension(row)));
    const colors = args.colorsConfig.colors;
    const values = measureFields.map((measureField) => {
        const getValue = getValueGetter(args, measureField);

        return rows.map((row) => toNumber(getValue(row)) ?? 0);
    });
    // every axis gets the same scale: without maxValue each category is scaled to its own maximum
    const maxValue = getNiceMax(Math.max(0, ...values.flat()));

    const series: RadarSeries[] = measureFields.map((measureField, index) => ({
        type: 'radar',
        name: getFakeTitleOrTitle(measureField),
        color: getColor(index, colors),
        categories: categories.map((key) => ({key, maxValue})),
        data: values[index].map((value) => ({value})),
        tooltip: {valueFormat: getFieldFormatOptions({field: measureField})},
    }));

    return merge(base, {
        series: {data: series},
        legend: {enabled: args.shared.extraSettings?.legendMode !== 'hide'},
        chart: {zoom: {enabled: false}, margin: {top: 20, left: 20, right: 20, bottom: 20}},
    });
}
