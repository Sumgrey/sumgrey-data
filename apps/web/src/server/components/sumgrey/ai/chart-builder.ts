import crypto from 'crypto';

import {GradientType} from '../../../../shared/constants/gradients';
import {createMeasureNames} from '../../../../shared/modules/wizard-helpers';
import {SumgreyError} from '../common';

// Turns a simple chart description (what the assistant writes) into a chart config in the
// same format the chart wizard saves, so the chart can be shown in the chat, saved, opened and
// edited in the wizard like any other.

export const CHART_TYPES = [
    'line',
    'area',
    'column',
    'bar',
    'pie',
    'donut',
    'metric',
    'table',
    'pivot',
    'scatter',
    'treemap',
    'map',
] as const;

export type ChartType = (typeof CHART_TYPES)[number];

export const AGGREGATIONS = ['sum', 'avg', 'min', 'max', 'count', 'countunique'] as const;
export type Aggregation = (typeof AGGREGATIONS)[number];

export const FILTER_OPERATIONS = [
    'IN',
    'NIN',
    'EQ',
    'NE',
    'GT',
    'GTE',
    'LT',
    'LTE',
    'BETWEEN',
    'CONTAINS',
    'ISNULL',
    'ISNOTNULL',
] as const;

export type MeasureSpec = string | {field: string; aggregation?: Aggregation};
export type FilterSpec = {
    field: string;
    operation: (typeof FILTER_OPERATIONS)[number];
    values?: (string | number)[];
};
export type SortSpec = {field: string; direction?: 'asc' | 'desc'};
export type CalculatedFieldSpec = {title: string; formula: string};

// another layer of a map, drawn under the chart's own layer; it can use another dataset
export type MapLayerSpec = {
    datasetId: string;
    title?: string;
    dimensions?: string[];
    measures?: MeasureSpec[];
    color?: string;
    label?: string;
    // points only: the measure that sets their size (left out: all points the same size)
    size?: MeasureSpec;
    filters?: FilterSpec[];
    calculatedFields?: CalculatedFieldSpec[];
};

export type ChartSpec = {
    datasetId: string;
    type: ChartType;
    title?: string;
    dimensions?: string[];
    measures?: MeasureSpec[];
    color?: string;
    // maps: the field written on each zone or next to each point
    label?: string;
    // maps with points: the measure that sets their size
    size?: MeasureSpec;
    filters?: FilterSpec[];
    sort?: SortSpec[];
    calculatedFields?: CalculatedFieldSpec[];
    // maps only
    layers?: MapLayerSpec[];
};

// an extra map layer with the fields of its dataset (and its calculated fields)
export type ExtraMapLayer = {spec: MapLayerSpec; fields: DatasetField[]};

export type DatasetField = {
    guid: string;
    title: string;
    type: string;
    data_type: string;
    aggregation: string;
    calc_mode: string;
    hidden?: boolean;
    description?: string;
    formula?: string;
    [key: string]: unknown;
};

export type BuiltChart = {
    config: Record<string, unknown>;
    // entry type the wizard would use (graph, table, metric or map)
    wizardType: string;
    usedFields: string[];
    // the value items of the chart, in the order of spec.measures (to set their number format)
    measureItems: Record<string, unknown>[];
};

const X_SETTINGS = {
    title: 'off',
    titleValue: '',
    type: 'linear',
    grid: 'on',
    gridStep: 'auto',
    gridStepValue: 50,
    hideLabels: 'no',
    labelsView: 'auto',
    holidays: 'off',
    axisLabelDateFormat: 'DD/MM/YYYY',
    axisLabelFormating: {},
    axisFormatMode: 'auto',
    axisModeMap: {},
    axisVisibility: 'show',
};

const Y_SETTINGS = {
    scale: 'auto',
    scaleValue: 'min-max',
    title: 'off',
    titleValue: '',
    type: 'linear',
    grid: 'on',
    gridStep: 'auto',
    gridStepValue: 50,
    hideLabels: 'no',
    labelsView: 'auto',
    nulls: 'connect',
    axisLabelDateFormat: 'DD/MM/YYYY',
    axisLabelFormating: {},
    axisFormatMode: 'auto',
    axisVisibility: 'show',
};

const NUMERIC_TYPES = ['integer', 'uinteger', 'float'];

export function normalizeTitle(value: string) {
    return value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function findField(fields: DatasetField[], name: string) {
    const wanted = normalizeTitle(String(name ?? ''));

    return (
        fields.find((field) => field.title === name) ||
        fields.find((field) => normalizeTitle(field.title) === wanted) ||
        fields.find((field) => field.guid === name)
    );
}

export function requireField(fields: DatasetField[], name: string) {
    const field = findField(fields, name);

    if (!field) {
        const available = fields
            .filter((item) => !item.hidden)
            .map((item) => item.title)
            .join(', ');
        throw new SumgreyError(
            400,
            'UNKNOWN_FIELD',
            `Field "${name}" does not exist in the dataset. Available fields: ${available}`,
        );
    }

    return field;
}

// Local fields defined by formulas, in the format the wizard keeps in "updates".
export function makeCalculatedFields(datasetId: string, specs: CalculatedFieldSpec[] = []) {
    return specs.map((spec) => {
        if (!spec?.title || !spec?.formula) {
            throw new SumgreyError(
                400,
                'BAD_REQUEST',
                'A calculated field needs a title and a formula',
            );
        }

        return {
            guid: crypto.randomUUID(),
            title: spec.title,
            formula: spec.formula,
            calc_mode: 'formula',
            source: '',
            hidden: false,
            aggregation: 'none',
            managed_by: 'user',
            description: '',
            local: true,
            datasetId,
        };
    });
}

function toItem(field: DatasetField, datasetId: string) {
    return {...field, datasetId};
}

function toDimension(field: DatasetField, datasetId: string) {
    return toItem(field, datasetId);
}

// The aggregation a field needs as a value, when it differs from the dataset's: null keeps the
// field as it is. Formulas that already aggregate (SUM(...)/COUNT(...)) cannot change it.
export function getAggregationOverride(field: DatasetField, aggregation?: string) {
    const requested = aggregation ? String(aggregation).toLowerCase() : undefined;

    if (requested && !AGGREGATIONS.includes(requested as Aggregation)) {
        throw new SumgreyError(
            400,
            'BAD_REQUEST',
            `Unknown aggregation "${aggregation}". Use one of: ${AGGREGATIONS.join(', ')}`,
        );
    }

    if (field.type === 'MEASURE' && field.aggregation === 'none') {
        return null;
    }

    if (requested && requested !== field.aggregation) {
        return requested as Aggregation;
    }

    if (field.type !== 'MEASURE') {
        // a dimension used as a value: add up numbers, count distinct text
        return (NUMERIC_TYPES.includes(field.data_type) ? 'sum' : 'countunique') as Aggregation;
    }

    return null;
}

// A local copy of a field with another aggregation, as the chart wizard makes them: it travels
// in the chart's updates, with a technical title and the original one shown. Like the wizard's
// own copies it is a quick formula, so the wizard keeps it out of the list of dataset fields.
export function makeAggregatedField(
    field: DatasetField,
    datasetId: string,
    aggregation: Aggregation,
): DatasetField {
    const guid = crypto.randomUUID();

    return {
        ...field,
        guid,
        title: `title-${guid}`,
        originalTitle: field.title,
        fakeTitle: field.title,
        type: 'MEASURE',
        aggregation,
        local: true,
        quickFormula: true,
        datasetId,
    };
}

function toMeasure(
    field: DatasetField,
    datasetId: string,
    aggregation: Aggregation | undefined,
    copies: DatasetField[],
) {
    const override = getAggregationOverride(field, aggregation);

    if (!override) {
        return toItem(field, datasetId);
    }

    const copy = makeAggregatedField(field, datasetId, override);
    copies.push(copy);

    return copy;
}

function getMeasureSpec(spec: MeasureSpec) {
    return typeof spec === 'string' ? {field: spec} : spec;
}

function getWizardType(visualizationId: string) {
    switch (visualizationId) {
        case 'flatTable':
        case 'pivotTable':
            return 'table_wizard_node';
        case 'metric':
            return 'metric_wizard_node';
        case 'geolayer':
            return 'ymap_wizard_node';
        default:
            return 'graph_wizard_node';
    }
}

function toFilterItems(filterSpecs: FilterSpec[], fields: DatasetField[], datasetId: string) {
    return filterSpecs.map((filter) => {
        const field = requireField(fields, filter.field);
        const operation = String(filter.operation || 'IN').toUpperCase();

        if (!FILTER_OPERATIONS.includes(operation as FilterSpec['operation'])) {
            throw new SumgreyError(400, 'BAD_REQUEST', `Unknown filter operation ${operation}`);
        }

        const values = (filter.values ?? []).map(String);

        return {
            ...toItem(field, datasetId),
            filter: {
                operation: {code: operation},
                value: ['IN', 'NIN', 'BETWEEN'].includes(operation) ? values : values[0] ?? '',
            },
        };
    });
}

type MapLayerItems = {
    title: string;
    dimensions: Record<string, unknown>[];
    measures: Record<string, unknown>[];
    color: Record<string, unknown> | null;
    label: Record<string, unknown> | null;
    size: Record<string, unknown> | null;
    filters: Record<string, unknown>[];
    // the map has other layers
    layered: boolean;
};

const NUMERIC_DATA_TYPES = ['integer', 'uinteger', 'float'];

// from pale yellow (low) to dark red (high): easier to read on a map than shades of one blue
const ZONE_GRADIENT = {
    gradientMode: GradientType.TWO_POINT,
    gradientPalette: 'golden',
    reversed: true,
    thresholdsMode: 'auto',
    polygonBorders: 'show',
};

function isNumericItem(item: Record<string, unknown> | null) {
    return Boolean(item && NUMERIC_DATA_TYPES.includes(String(item.data_type)));
}

// One layer of the wizard's map ("geolayer"): zones colored by the color field or the first
// measure, or points (sized only by the size measure). Measures and the other dimensions go to
// the tooltip.
function buildMapLayer(items: MapLayerItems, alphaFor: (type: string) => number) {
    const geo = items.dimensions.find((item) =>
        ['geopoint', 'geopolygon'].includes(String(item.data_type)),
    );
    if (!geo) {
        throw new SumgreyError(
            400,
            'BAD_REQUEST',
            `Map layer "${items.title}" needs a field of type geopoint or geopolygon in dimensions`,
        );
    }

    const layerType = geo.data_type === 'geopolygon' ? 'geopolygon' : 'geopoint';
    const layerId = crypto.randomUUID();
    const tooltips = items.dimensions.filter((item) => item !== geo);
    let color = items.color;
    if (!color && layerType === 'geopolygon') {
        color = items.measures[0] ?? null;
    }
    // zones under other layers: one color per zone name would compete with their colors, so
    // they stay neutral gray unless a number colors them
    if (color && items.layered && layerType === 'geopolygon' && !isNumericItem(color)) {
        color = null;
    }
    const colors = color ? [color] : [];
    const colorsConfig = layerType === 'geopolygon' && isNumericItem(color) ? ZONE_GRADIENT : {};
    const tooltipMeasures = [...items.measures];
    if (items.size && !tooltipMeasures.some((item) => item.title === items.size?.title)) {
        tooltipMeasures.push(items.size);
    }

    return {
        id: layerType,
        type: 'geo',
        layerSettings: {
            id: layerId,
            name: items.title,
            type: layerType,
            alpha: alphaFor(layerType),
            valid: true,
        },
        placeholders: [
            {id: layerType, items: [geo]},
            ...(layerType === 'geopoint'
                ? [{id: 'size', items: items.size ? [items.size] : []}]
                : []),
        ],
        commonPlaceholders: {
            colors,
            colorsConfig,
            filters: items.filters,
            geopointsConfig: {},
            sort: [],
            labels: items.label ? [items.label] : [],
            tooltips: [...tooltips, ...tooltipMeasures],
            segments: [],
        },
    };
}

// fields: the dataset fields plus the calculated fields (already validated, with their types)
export function buildChartConfig(
    spec: ChartSpec,
    fields: DatasetField[],
    extraLayers: ExtraMapLayer[] = [],
): BuiltChart {
    if (!CHART_TYPES.includes(spec.type)) {
        throw new SumgreyError(
            400,
            'BAD_REQUEST',
            `Unknown chart type "${spec.type}". Use one of: ${CHART_TYPES.join(', ')}`,
        );
    }

    const datasetId = spec.datasetId;
    const used = new Set<string>();
    const copies: DatasetField[] = [];
    const dimension = (name: string) => {
        const field = requireField(fields, name);
        used.add(field.title);
        return toDimension(field, datasetId);
    };
    const measure = (value: MeasureSpec) => {
        const {field: name, aggregation} = getMeasureSpec(value);
        const field = requireField(fields, name);
        used.add(field.title);
        return toMeasure(field, datasetId, aggregation, copies);
    };

    const dimensions = (spec.dimensions ?? []).map(dimension);
    const measures = (spec.measures ?? []).map(measure);
    const color = spec.color ? dimension(spec.color) : null;

    const needMeasures = (count = 1) => {
        if (measures.length < count) {
            throw new SumgreyError(
                400,
                'BAD_REQUEST',
                `A ${spec.type} chart needs ${count === 1 ? 'a measure' : `${count} measures`}`,
            );
        }
    };
    const needDimension = () => {
        if (!dimensions.length) {
            throw new SumgreyError(400, 'BAD_REQUEST', `A ${spec.type} chart needs a dimension`);
        }
    };

    let visualization: Record<string, unknown>;
    let colors: unknown[] = color ? [color] : [];
    // Several measures and no field to color by: each measure gets its own color, as the wizard
    // does with "Measure Names" in Colors. Without it every series would share one color.
    const colorsOrMeasureNames = () =>
        !color && measures.length > 1 ? [createMeasureNames()] : colors;

    switch (spec.type) {
        case 'line':
        case 'area':
            needMeasures();
            visualization = {
                id: spec.type,
                placeholders: [
                    {id: 'x', settings: X_SETTINGS, items: dimensions.slice(0, 1)},
                    {id: 'y', settings: Y_SETTINGS, items: measures},
                    ...(spec.type === 'line' ? [{id: 'y2', settings: Y_SETTINGS, items: []}] : []),
                ],
            };
            colors = colorsOrMeasureNames();
            break;
        case 'column':
            needMeasures();
            visualization = {
                id: 'column',
                placeholders: [
                    {id: 'x', settings: X_SETTINGS, items: dimensions.slice(0, 2)},
                    {id: 'y', settings: Y_SETTINGS, items: measures},
                ],
            };
            colors = colorsOrMeasureNames();
            break;
        case 'bar':
            needMeasures();
            visualization = {
                id: 'bar',
                placeholders: [
                    {id: 'y', settings: X_SETTINGS, items: dimensions.slice(0, 2)},
                    {id: 'x', settings: Y_SETTINGS, items: measures},
                ],
            };
            colors = colorsOrMeasureNames();
            break;
        case 'pie':
        case 'donut': {
            needMeasures();
            // The slices take their colors from the Color section, as in the wizard, so the
            // category goes there. When a color field is given as well, it colors the slices and
            // the category (in Categories) splits them.
            const category = color ?? dimensions[0];
            if (!category) {
                throw new SumgreyError(
                    400,
                    'BAD_REQUEST',
                    `A ${spec.type} chart needs a dimension`,
                );
            }
            const split = color ? dimensions.find((item) => item.guid !== color.guid) : undefined;
            visualization = {
                id: spec.type,
                placeholders: [
                    {id: 'dimensions', items: split ? [split] : []},
                    {id: 'colors', items: [category]},
                    {id: 'measures', items: measures.slice(0, 1)},
                ],
            };
            colors = [];
            break;
        }
        case 'metric':
            needMeasures();
            visualization = {
                id: 'metric',
                placeholders: [
                    {id: 'measures', items: measures.slice(0, 1)},
                    {id: 'colors', items: []},
                ],
            };
            colors = [];
            break;
        case 'table':
            if (!dimensions.length && !measures.length) {
                throw new SumgreyError(400, 'BAD_REQUEST', 'A table needs at least one field');
            }
            visualization = {
                id: 'flatTable',
                placeholders: [
                    {
                        id: 'flat-table-columns',
                        settings: {groupping: 'on'},
                        items: [...dimensions, ...measures],
                    },
                ],
            };
            colors = [];
            break;
        case 'pivot':
            needMeasures();
            visualization = {
                id: 'pivotTable',
                placeholders: [
                    {id: 'pivot-table-columns', items: color ? [color] : []},
                    {id: 'rows', items: dimensions},
                    {id: 'measures', items: measures},
                ],
            };
            colors = [];
            break;
        case 'scatter':
            needMeasures(2);
            visualization = {
                id: 'scatter',
                placeholders: [
                    {id: 'x', settings: X_SETTINGS, items: [measures[0]]},
                    {id: 'y', settings: Y_SETTINGS, items: [measures[1]]},
                    {id: 'points', items: dimensions.slice(0, 1)},
                    {id: 'size', items: measures.slice(2, 3)},
                ],
            };
            break;
        case 'treemap':
            needMeasures();
            needDimension();
            visualization = {
                id: 'treemap',
                placeholders: [
                    {id: 'dimensions', items: dimensions},
                    {id: 'measures', items: measures.slice(0, 1)},
                ],
            };
            colors = [];
            break;
        case 'map': {
            // zones under points: the points stay readable on top of the colored zones
            const layered = extraLayers.length > 0;
            const alphaFor = (type: string) => {
                if (type === 'geopolygon') {
                    return layered ? 55 : 70;
                }
                return 85;
            };
            // a field for the label or the color: measures keep their aggregation
            const fieldItem = (
                layerFields: DatasetField[],
                layerDatasetId: string,
                name: string | undefined,
            ) => {
                if (!name) {
                    return null;
                }
                const field = requireField(layerFields, name);
                used.add(field.title);
                return field.type === 'MEASURE'
                    ? toMeasure(field, layerDatasetId, undefined, copies)
                    : toDimension(field, layerDatasetId);
            };
            const sizeItem = (
                layerFields: DatasetField[],
                layerDatasetId: string,
                value: MeasureSpec | undefined,
            ) => {
                if (!value) {
                    return null;
                }
                const {field: name, aggregation} = getMeasureSpec(value);
                const field = requireField(layerFields, name);
                used.add(field.title);
                return toMeasure(field, layerDatasetId, aggregation, copies);
            };

            const mapLayers = [
                buildMapLayer(
                    {
                        title: spec.title || 'Capa 1',
                        dimensions,
                        measures,
                        color: fieldItem(fields, datasetId, spec.color),
                        label: fieldItem(fields, datasetId, spec.label),
                        size: sizeItem(fields, datasetId, spec.size),
                        layered,
                        // with several datasets each layer keeps its own filters
                        filters: layered
                            ? toFilterItems(spec.filters ?? [], fields, datasetId)
                            : [],
                    },
                    alphaFor,
                ),
                ...extraLayers.map(({spec: layerSpec, fields: layerFields}, index) => {
                    const layerDatasetId = layerSpec.datasetId;
                    const layerDimension = (name: string) => {
                        const field = requireField(layerFields, name);
                        used.add(field.title);
                        return toDimension(field, layerDatasetId);
                    };

                    return buildMapLayer(
                        {
                            title: layerSpec.title || `Capa ${index + 2}`,
                            dimensions: (layerSpec.dimensions ?? []).map(layerDimension),
                            measures: (layerSpec.measures ?? []).map((value) => {
                                const {field: name, aggregation} = getMeasureSpec(value);
                                const field = requireField(layerFields, name);
                                used.add(field.title);
                                return toMeasure(field, layerDatasetId, aggregation, copies);
                            }),
                            color: fieldItem(layerFields, layerDatasetId, layerSpec.color),
                            label: fieldItem(layerFields, layerDatasetId, layerSpec.label),
                            size: sizeItem(layerFields, layerDatasetId, layerSpec.size),
                            layered,
                            filters: toFilterItems(
                                layerSpec.filters ?? [],
                                layerFields,
                                layerDatasetId,
                            ),
                        },
                        alphaFor,
                    );
                }),
            ];

            visualization = {
                id: 'geolayer',
                type: 'geo',
                selectedLayerId: mapLayers[0].layerSettings.id,
                placeholders: [],
                layers: mapLayers,
            };
            colors = [];
            break;
        }
        default:
            throw new SumgreyError(400, 'BAD_REQUEST', 'Unknown chart type');
    }

    const filters =
        spec.type === 'map' && extraLayers.length
            ? []
            : toFilterItems(spec.filters ?? [], fields, datasetId);

    const sort = (spec.sort ?? []).map((item) => {
        const placed = [...dimensions, ...measures].find(
            (field) =>
                normalizeTitle(String((field as {fakeTitle?: string}).fakeTitle ?? field.title)) ===
                normalizeTitle(item.field),
        );
        const field = placed ?? toItem(requireField(fields, item.field), datasetId);

        return {...field, direction: item.direction === 'desc' ? 'DESC' : 'ASC'};
    });

    const isLocal = (field: DatasetField) => Boolean((field as {local?: boolean}).local);
    const sources = [{datasetId, fields}];
    if (spec.type === 'map') {
        extraLayers.forEach((layer) => {
            const known = sources.find((source) => source.datasetId === layer.spec.datasetId);
            if (known) {
                // the same dataset twice: keep the calculated fields of both layers
                known.fields = [
                    ...known.fields,
                    ...layer.fields.filter(
                        (field) => isLocal(field) && !known.fields.includes(field),
                    ),
                ];
            } else {
                sources.push({datasetId: layer.spec.datasetId, fields: layer.fields});
            }
        });
    }
    const calculated = sources.flatMap((source) => source.fields.filter(isLocal));

    const config = {
        title: spec.title,
        type: 'datalens',
        version: '15',
        datasetsIds: sources.map((source) => source.datasetId),
        datasetsPartialFields: sources.map((source) =>
            source.fields
                .filter((field) => !isLocal(field))
                .map((field) => ({
                    guid: field.guid,
                    title: field.title,
                    calc_mode: field.calc_mode,
                })),
        ),
        visualization,
        colors,
        colorsConfig: {},
        extraSettings: {
            title: spec.title || '',
            // the title is shown by the dashboard widget or the chat card around the chart
            titleMode: 'hide',
            legendMode: 'show',
            tooltipSum: 'on',
            pagination: 'off',
            limit: 100,
        },
        filters,
        hierarchies: [],
        labels: [],
        links: [],
        sort,
        tooltips: [],
        updates: [...calculated, ...copies].map((field) => ({
            action: 'add_field',
            field,
        })),
        shapes: [],
        shapesConfig: {},
        segments: [],
        geopointsConfig: {},
    };

    return {
        config,
        wizardType: getWizardType(String(visualization.id)),
        usedFields: Array.from(used),
        measureItems: measures as Record<string, unknown>[],
    };
}
