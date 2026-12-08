import React from 'react';

import {Eye, EyeSlash} from '@gravity-ui/icons';
import {Button, Icon} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {formatNumber} from 'shared/modules/format-units/formatUnit';

import {i18n} from '../../../modules/i18n/i18n';
import type {PreparedLayer} from './layers';

const b = block('chartkit-maplibre-legend');
const MAX_DICTIONARY_ITEMS = 10;

function format(value: unknown) {
    return typeof value === 'number' ? formatNumber(value, {precision: 'auto', unit: 'auto'}) : '';
}

function LegendLayer(props: {
    layer: PreparedLayer;
    visible: boolean;
    singleLayer: boolean;
    onToggle: (geoObjectId: string, visible: boolean) => void;
}) {
    const {layer, visible, singleLayer, onToggle} = props;
    const {options} = layer;
    const [expanded, setExpanded] = React.useState(false);

    let colorTitle = options.colorTitle;
    let gradientStyle: React.CSSProperties | undefined;

    if (options.mode === 'gradient' && options.gradientData?.colors?.length) {
        const colors = options.gradientData.colors.map(
            ({red, green, blue}) => `rgb(${red}, ${green}, ${blue})`,
        );
        gradientStyle = {background: `linear-gradient(90deg, ${colors.join(', ')})`};
    } else if (layer.kind === 'heatmap') {
        const colors = Object.entries(options.gradient ?? {})
            .sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([, color]) => color);
        gradientStyle = colors.length
            ? {background: `linear-gradient(90deg, ${colors.join(', ')})`}
            : undefined;
        colorTitle = colorTitle || i18n('chartkit-ymap-legend', 'label-heatmap');
    }

    const dictionary = options.mode === 'dictionary' ? options.colorDictionary : undefined;
    const dictionaryKeys = dictionary ? Object.keys(dictionary) : [];
    const shownKeys = expanded ? dictionaryKeys : dictionaryKeys.slice(0, MAX_DICTIONARY_ITEMS);
    const hasSize = typeof options.sizeTitle === 'string';

    if (singleLayer && !colorTitle && !hasSize) {
        return null;
    }

    return (
        <div className={b('layer', {hidden: !visible})}>
            {!singleLayer && (
                <div className={b('header')}>
                    <span className={b('title')} title={options.layerTitle}>
                        {options.layerTitle}
                    </span>
                    <Button
                        view="flat"
                        size="s"
                        onClick={() => onToggle(layer.geoObjectId, !visible)}
                    >
                        <Icon data={visible ? Eye : EyeSlash} size={14} />
                    </Button>
                </div>
            )}
            {colorTitle && (
                <div className={b('subtitle')} title={colorTitle}>
                    {colorTitle}
                </div>
            )}
            {gradientStyle && (
                <React.Fragment>
                    <div className={b('gradient')} style={gradientStyle} />
                    <div className={b('scale')}>
                        {layer.kind === 'heatmap' ? (
                            <React.Fragment>
                                <span>min</span>
                                <span>max</span>
                            </React.Fragment>
                        ) : (
                            <React.Fragment>
                                <span>{format(options.colorMinValue)}</span>
                                {typeof options.colorMidValue === 'number' && (
                                    <span>{format(options.colorMidValue)}</span>
                                )}
                                <span>{format(options.colorMaxValue)}</span>
                            </React.Fragment>
                        )}
                    </div>
                </React.Fragment>
            )}
            {dictionary && (
                <div className={b('list')}>
                    {shownKeys.map((key) => (
                        <div className={b('row')} key={key}>
                            <span className={b('color')} style={{background: dictionary[key]}} />
                            <span className={b('value')} title={key}>
                                {key}
                            </span>
                        </div>
                    ))}
                    {dictionaryKeys.length > MAX_DICTIONARY_ITEMS && (
                        <button
                            type="button"
                            className={b('more')}
                            onClick={() => setExpanded(!expanded)}
                        >
                            {expanded
                                ? i18n('chartkit-ymap-legend', 'label-hide')
                                : i18n('chartkit-ymap-legend', 'label-more', {
                                      count: dictionaryKeys.length - MAX_DICTIONARY_ITEMS,
                                  })}
                        </button>
                    )}
                </div>
            )}
            {hasSize && (
                <React.Fragment>
                    <div className={b('subtitle')} title={options.sizeTitle}>
                        {options.sizeTitle}
                    </div>
                    <div className={b('scale')}>
                        <span>
                            <span className={b('size-dot', {small: true})} />
                            {format(options.sizeMinValue)}
                        </span>
                        <span>
                            <span className={b('size-dot')} />
                            {format(options.sizeMaxValue)}
                        </span>
                    </div>
                </React.Fragment>
            )}
        </div>
    );
}

export function MapLegend(props: {
    layers: PreparedLayer[];
    hidden: Record<string, boolean>;
    onToggle: (geoObjectId: string, visible: boolean) => void;
}) {
    const layers = props.layers.filter((layer) => layer.options.showCustomLegend !== false);

    if (!layers.length) {
        return null;
    }

    return (
        <div className={b()}>
            {layers.map((layer) => (
                <LegendLayer
                    key={layer.geoObjectId}
                    layer={layer}
                    visible={!props.hidden[layer.geoObjectId]}
                    singleLayer={props.layers.length === 1}
                    onToggle={props.onToggle}
                />
            ))}
        </div>
    );
}
