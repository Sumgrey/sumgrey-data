import {z} from 'zod';

import {
    INVALID_NAME_REASON,
    KEY_REG,
    symbolsValidateMessage,
} from '../../validation-schema-compiler';

export const entityName = () =>
    z
        .string()
        .refine((value) => !value.includes('/'), {
            error: 'String should not contain the symbol /',
            params: {reason: INVALID_NAME_REASON},
        })
        .refine((value) => KEY_REG.test(value), {
            error: `String ${symbolsValidateMessage}`,
            params: {reason: INVALID_NAME_REASON},
        });
