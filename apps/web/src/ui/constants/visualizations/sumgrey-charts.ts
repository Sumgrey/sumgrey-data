import {
    ArrowRight,
    ArrowRightFromLine,
    ArrowRightToLine,
    ArrowUp,
    LayoutColumns3,
    SquareHashtag,
} from '@gravity-ui/icons';
import type {Field, GraphShared, Placeholder} from 'shared';
import {AxisAutoScaleModes, PlaceholderId, WizardVisualizationId} from 'shared';
import {prepareFieldToMeasureTransformation} from 'units/wizard/utils/visualization';

import {
    DEFAULT_DATE_FORMAT,
    ITEM_TYPES,
    PRIMITIVE_DATA_TYPES,
    PRIMITIVE_DATA_TYPES_AND_HIERARCHY,
} from '../misc';

import {prepareFieldToDimensionTransformation} from './utils';

// Sumgrey Data: chart types drawn with @gravity-ui/charts (waterfall, sankey, heatmap table, radar).

const X_AXIS_SETTINGS = {
    title: 'off',
    titleValue: '',
    type: 'linear',
    grid: 'on',
    gridStep: 'auto',
    gridStepValue: 50,
    hideLabels: 'no',
    labelsView: 'auto',
    axisLabelDateFormat: DEFAULT_DATE_FORMAT,
    axisLabelFormating: {},
    axisFormatMode: 'auto',
    axisModeMap: {},
    axisVisibility: 'show',
};

const Y_AXIS_SETTINGS = {
    scale: 'auto',
    scaleValue: AxisAutoScaleModes.Auto,
    title: 'off',
    titleValue: '',
    type: 'linear',
    grid: 'on',
    gridStep: 'auto',
    gridStepValue: 50,
    hideLabels: 'no',
    labelsView: 'auto',
    axisLabelDateFormat: DEFAULT_DATE_FORMAT,
    axisLabelFormating: {},
    axisFormatMode: 'auto',
    axisVisibility: 'show',
};

function checkAllowedSelectedSort(item: Field, visualization: GraphShared['visualization']) {
    if (item.type === 'MEASURE') {
        return true;
    }

    const selectedItems = (visualization.placeholders as Placeholder[]).reduce(
        (acc: Field[], placeholder) => acc.concat(placeholder.items),
        [],
    );

    return selectedItems.some((selectedItem) => selectedItem.guid === item.guid);
}

function dimensionPlaceholder(args: {
    id: string;
    title: string;
    iconProps: Placeholder['iconProps'];
    settings?: Record<string, unknown>;
}) {
    return {
        allowedTypes: ITEM_TYPES.DIMENSIONS,
        allowedFinalTypes: ITEM_TYPES.DIMENSIONS,
        allowedDataTypes: PRIMITIVE_DATA_TYPES_AND_HIERARCHY,
        id: args.id,
        type: args.id,
        title: args.title,
        iconProps: args.iconProps,
        items: [],
        required: true,
        capacity: 1,
        settings: args.settings,
        transform: prepareFieldToDimensionTransformation,
    };
}

function measurePlaceholder(args: {
    id: string;
    title: string;
    iconProps: Placeholder['iconProps'];
    capacity?: number;
    settings?: Record<string, unknown>;
}) {
    return {
        allowedTypes: ITEM_TYPES.DIMENSIONS_AND_MEASURES,
        allowedFinalTypes: ITEM_TYPES.MEASURES,
        allowedDataTypes: PRIMITIVE_DATA_TYPES,
        id: args.id,
        type: args.id,
        title: args.title,
        iconProps: args.iconProps,
        items: [],
        required: true,
        capacity: args.capacity ?? 1,
        settings: args.settings,
        transform: prepareFieldToMeasureTransformation,
    };
}

export const WATERFALL_VISUALIZATION: GraphShared['visualization'] = {
    id: WizardVisualizationId.Waterfall,
    type: 'waterfall',
    name: 'label_visualization-waterfall',
    iconProps: {id: 'visWaterfall', width: '24'},
    allowFilters: true,
    allowSort: true,
    allowLabels: true,
    checkAllowedSort: checkAllowedSelectedSort,
    checkAllowedLabels: (item: Field) => ITEM_TYPES.MEASURES_AND_PSEUDO.has(item.type),
    placeholders: [
        dimensionPlaceholder({
            id: PlaceholderId.X,
            title: 'section_x',
            iconProps: {data: ArrowRight},
            settings: X_AXIS_SETTINGS,
        }),
        measurePlaceholder({
            id: PlaceholderId.Y,
            title: 'section_y',
            iconProps: {data: ArrowUp},
            settings: Y_AXIS_SETTINGS,
        }),
    ],
};

export const SANKEY_VISUALIZATION: GraphShared['visualization'] = {
    id: WizardVisualizationId.Sankey,
    type: 'sankey',
    name: 'label_visualization-sankey',
    iconProps: {id: 'visSankey', width: '24'},
    allowFilters: true,
    allowSort: true,
    checkAllowedSort: checkAllowedSelectedSort,
    placeholders: [
        dimensionPlaceholder({
            id: 'source',
            title: 'section_source',
            iconProps: {data: ArrowRightFromLine},
        }),
        dimensionPlaceholder({
            id: 'target',
            title: 'section_target',
            iconProps: {data: ArrowRightToLine},
        }),
        measurePlaceholder({
            id: PlaceholderId.Measures,
            title: 'section_measure',
            iconProps: {data: SquareHashtag},
        }),
    ],
};

export const MATRIX_HEATMAP_VISUALIZATION: GraphShared['visualization'] = {
    id: WizardVisualizationId.MatrixHeatmap,
    type: 'matrix-heatmap',
    name: 'label_visualization-matrix-heatmap',
    iconProps: {id: 'visMatrixHeatmap', width: '24'},
    allowFilters: true,
    allowSort: true,
    allowLabels: true,
    allowColors: true,
    colorsRequired: true,
    colorsCapacity: 1,
    checkAllowedSort: checkAllowedSelectedSort,
    checkAllowedDesignItems: ({item}) => ITEM_TYPES.MEASURES.has(item.type),
    checkAllowedLabels: (item: Field) => ITEM_TYPES.MEASURES_AND_PSEUDO.has(item.type),
    placeholders: [
        dimensionPlaceholder({
            id: PlaceholderId.X,
            title: 'section_x',
            iconProps: {data: ArrowRight},
            settings: X_AXIS_SETTINGS,
        }),
        dimensionPlaceholder({
            id: PlaceholderId.Y,
            title: 'section_y',
            iconProps: {data: ArrowUp},
            settings: X_AXIS_SETTINGS,
        }),
    ],
};

export const RADAR_VISUALIZATION: GraphShared['visualization'] = {
    id: WizardVisualizationId.Radar,
    type: 'radar',
    name: 'label_visualization-radar',
    iconProps: {id: 'visRadar', width: '24'},
    allowFilters: true,
    allowSort: true,
    checkAllowedSort: checkAllowedSelectedSort,
    placeholders: [
        dimensionPlaceholder({
            id: PlaceholderId.Dimensions,
            title: 'section_categories',
            iconProps: {data: LayoutColumns3},
        }),
        measurePlaceholder({
            id: PlaceholderId.Measures,
            title: 'section_measures',
            iconProps: {data: SquareHashtag},
            capacity: 5,
        }),
    ],
};
