import React from 'react';

import {Star, StarFill} from '@gravity-ui/icons';
import type {ButtonSize} from '@gravity-ui/uikit';
import {ActionTooltip, Button, Icon} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import type {ButtonFavoriteProps} from 'ui/registry/units/common/types/components/ButtonFavorite';

import './FavoriteButton.scss';

const b = block('sg-favorite-button');
const i18n = I18n.keyset('sumgrey-nav');

type Props = ButtonFavoriteProps & {size?: ButtonSize};

// The star that adds an item to the person's favorites (entry header, lists, home).
export function FavoriteButton({className, isFavorite, onClick, size = 'm'}: Props) {
    const label = isFavorite ? i18n('tooltip_remove-favorite') : i18n('tooltip_add-favorite');

    const handleClick = (event: React.MouseEvent) => {
        // rows are links: the star must not open the item
        event.preventDefault();
        event.stopPropagation();
        onClick();
    };

    return (
        <ActionTooltip title={label}>
            <Button
                className={b({active: Boolean(isFavorite)}, className)}
                view="flat"
                size={size}
                aria-label={label}
                aria-pressed={Boolean(isFavorite)}
                onClick={handleClick}
            >
                <Icon data={isFavorite ? StarFill : Star} size={16} />
            </Button>
        </ActionTooltip>
    );
}
