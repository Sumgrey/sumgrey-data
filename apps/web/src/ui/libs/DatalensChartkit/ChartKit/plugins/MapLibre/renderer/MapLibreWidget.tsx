import React from 'react';

import type {ChartKitWidgetRef} from '@gravity-ui/chartkit';

import type {MapLibreWidgetProps} from '../types';

import {MapLibreComponent} from './MapLibreComponent';

const MapLibreWidget = React.forwardRef<ChartKitWidgetRef | undefined, MapLibreWidgetProps>(
    // _ref avoids the React warning "forwardRef render functions accept exactly two parameters"
    function MapLibreWidgetInner(props, _ref) {
        return <MapLibreComponent {...props} />;
    },
);

export default MapLibreWidget;
