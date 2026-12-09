'use strict';

import Ajv from 'ajv';

import {
    MAX_BRANDING_OBJECT_SYMBOLS,
    MAX_META_OBJECT_SYMBOLS,
    MAX_UNVERSIONED_DATA_OBJECT_SYMBOLS,
} from '../const';

import {UsValidationError} from './errors';

const ajv = new Ajv({
    allErrors: true,
    verbose: true,
});

// unicode spaces https://jkorpela.fi/chars/spaces.html
// letters with accents (Spanish and other European languages) are allowed: À-ÖØ-öø-ÿĀ-ž
// the middle dot is allowed inside a name, as in Catalan "col·lecció" or "Ventas · 2026"
export const KEY_REG =
    /^[\wÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё_@()%¿¡]([\wÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё_@().,:;'·\u00A0\u180E\u2000-\u200B\u202F\u205F\u3000\uFEFF| \-–—−$*&%¿?¡!]*[\wÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁё_@()%?!]+)?$/;

export const symbolsValidateMessage =
    "should start with a letter, a digit or _@()%¿¡, end with a letter, a digit or _@()%?! and can contain only letters, digits, spaces and the symbols _@()%.,:;'·|-–—−$*&?!¿¡";

// reported with the error, so clients can explain the rule instead of a generic message
export const INVALID_NAME_REASON = 'INVALID_ENTITY_NAME';

ajv.addKeyword('verifyEntryKey', {
    validate: function validate(schema: object | string | boolean, data: any) {
        if (data.startsWith('/')) {
            // @ts-ignore
            validate.errors = [
                {
                    format: 'string',
                    message: 'should not start with /',
                    params: {
                        keyword: 'verifyEntryKey',
                    },
                },
            ];
            return false;
        }

        const isAllowed = data.split('/').every((part: string): boolean => KEY_REG.test(part));

        // @ts-ignore
        validate.errors = [
            {
                format: 'string',
                message: symbolsValidateMessage,
                params: {
                    keyword: 'verifyEntryKey',
                },
            },
        ];

        return isAllowed;
    },
    errors: true,
});

ajv.addKeyword('verifyEntryName', {
    validate: function validate(schema: object | string | boolean, data: any) {
        const isAllowedBySlash = /^[^/]*$/.test(data);

        if (!isAllowedBySlash) {
            // @ts-ignore
            validate.errors = [
                {
                    format: 'string',
                    message: 'should not contain the symbol /',
                    params: {
                        keyword: 'verifyEntryName',
                    },
                },
            ];
            return false;
        }

        const isAllowed = KEY_REG.test(data);

        // @ts-ignore
        validate.errors = [
            {
                format: 'string',
                message: symbolsValidateMessage,
                params: {
                    keyword: 'verifyEntryName',
                },
            },
        ];

        return isAllowed;
    },
    errors: true,
});

ajv.addKeyword('restrictMetaSize', {
    validate: function validate(schema: object | string | boolean, data: any) {
        if (data === null) {
            return true;
        } else {
            const dataStringified = JSON.stringify(data);

            // @ts-ignore
            validate.errors = [
                {
                    format: 'string',
                    message: `meta jsonb object can contain not greater ${MAX_META_OBJECT_SYMBOLS} symbols`,
                    params: {
                        keyword: 'restrictMetaSize',
                    },
                },
            ];

            return dataStringified.length <= MAX_META_OBJECT_SYMBOLS;
        }
    },
    errors: true,
});

ajv.addKeyword('restrictBrandingSize', {
    validate: function validate(schema: object | string | boolean, data: any) {
        if (data === null) {
            return true;
        } else {
            const dataStringified = JSON.stringify(data);

            // @ts-ignore
            validate.errors = [
                {
                    format: 'string',
                    message: `branding jsonb object can contain not greater ${MAX_BRANDING_OBJECT_SYMBOLS} symbols`,
                    params: {
                        keyword: 'restrictBrandingSize',
                    },
                },
            ];

            return dataStringified.length <= MAX_BRANDING_OBJECT_SYMBOLS;
        }
    },
    errors: true,
});

ajv.addKeyword('restrictUnversionedDataSize', {
    validate: function validate(schema: object | string | boolean, data: any) {
        if (data === null) {
            return true;
        } else {
            const dataStringified = JSON.stringify(data);

            // @ts-ignore
            validate.errors = [
                {
                    format: 'string',
                    message: `unversionedData jsonb object can contain not greater ${MAX_UNVERSIONED_DATA_OBJECT_SYMBOLS} symbols`,
                    params: {
                        keyword: 'restrictUnversionedDataSize',
                    },
                },
            ];

            return dataStringified.length <= MAX_UNVERSIONED_DATA_OBJECT_SYMBOLS;
        }
    },
    errors: true,
});

const compileSchema = (schema: object) => {
    const validate = ajv.compile(schema);

    return (data: object) => {
        const isValid = validate(data);

        return {
            isValid,
            validationErrors: ajv.errorsText(validate.errors),
        };
    };
};

export default compileSchema;

export const makeSchemaValidator = (schema: object) => {
    const preparedSchema = compileSchema(schema);
    return <T extends object>(data: T): T => {
        const {isValid, validationErrors} = preparedSchema(data);
        if (!isValid) {
            throw new UsValidationError({details: {validationErrors}});
        }
        return data;
    };
};
