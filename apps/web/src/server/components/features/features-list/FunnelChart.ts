import {Feature} from '../../../../shared';
import {createFeatureConfig} from '../utils';

export default createFeatureConfig({
    name: Feature.FunnelChart,
    // Drawn with the bundled open-source chart renderer, no external library needed.
    state: {
        development: true,
        production: true,
    },
});
