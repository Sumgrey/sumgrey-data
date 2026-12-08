import React from 'react';

import {DL} from 'ui/constants/common';

import type {AiStatus} from './api';
import {getAiStatus} from './api';

// The assistant's status is asked once per page load (and again after the settings change).

let cached: AiStatus | null = null;
let request: Promise<AiStatus> | null = null;
const listeners = new Set<(status: AiStatus) => void>();

const OFF: AiStatus = {enabled: false, provider: null, model: null, canEdit: false};

export function reloadAiStatus() {
    // no session (sign-in pages): nothing to ask
    const signedOut = DL.IS_NOT_AUTHENTICATED || DL.IS_AUTH_PAGE;
    request = (signedOut ? Promise.resolve(OFF) : getAiStatus())
        .catch(() => OFF)
        .then((status) => {
            cached = status;
            listeners.forEach((listener) => listener(status));
            return status;
        });

    return request;
}

export function useAiStatus() {
    const [status, setStatus] = React.useState<AiStatus | null>(cached);

    React.useEffect(() => {
        listeners.add(setStatus);
        if (!request) {
            reloadAiStatus();
        }
        return () => {
            listeners.delete(setStatus);
        };
    }, []);

    return status;
}
