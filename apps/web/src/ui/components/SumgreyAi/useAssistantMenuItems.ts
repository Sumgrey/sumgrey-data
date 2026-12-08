import React from 'react';

import {Sparkles} from '@gravity-ui/icons';
import type {MenuItem} from '@gravity-ui/navigation';
import {I18n} from 'i18n';
import {DL} from 'ui/constants/common';

import {toggleChat, useChatState} from './store';
import {useAiStatus} from './useAiStatus';

const i18n = I18n.keyset('sumgrey-ai');

// The assistant's entry in the side menu: shown when the assistant is on, and to administrators
// (so they find where to turn it on).
export function useAssistantMenuItems(): MenuItem[] {
    const status = useAiStatus();
    const {open} = useChatState();
    const visible = Boolean(status?.enabled) || DL.IS_NATIVE_AUTH_ADMIN;

    return React.useMemo(
        () =>
            visible
                ? [
                      {
                          id: 'sumgrey-ai',
                          title: i18n('menu_assistant'),
                          icon: Sparkles,
                          iconSize: 18,
                          current: open,
                          onItemClick: () => toggleChat(),
                      },
                  ]
                : [],
        [visible, open],
    );
}
