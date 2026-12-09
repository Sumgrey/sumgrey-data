import {I18n} from 'i18n';
import {ErrorCode} from 'shared';
import type {DataLensApiError} from 'typings';

import {parseError} from './parse';

const i18n = I18n.keyset('common.errors');

// The meta service marks with this reason the validation issues of a name it does not accept
// (characters outside its rule, or a slash).
const INVALID_ENTRY_NAME_REASON = 'INVALID_ENTITY_NAME';

interface EntryIsLockedError extends Error {
    code: ErrorCode.EntryIsLocked;
    details: {
        login: string;
        // TODO: after CHARTS-6891, use loginOrId instead of login
        loginOrId?: string;
        code?: string;
    };
    debug: {
        expiryDate: string;
    };
}

export function isEntryIsLockedError(error: DataLensApiError): error is EntryIsLockedError {
    return parseError(error).code === ErrorCode.EntryIsLocked;
}

export function getLoginOrIdFromLockedError(error: EntryIsLockedError) {
    return error.details.loginOrId || error.details.login;
}

export function isEntryAlreadyExists(error: DataLensApiError) {
    const {code} = parseError(error);
    if (code === ErrorCode.UsUniqViolation || code === ErrorCode.EntryAlreadyExists) {
        return true;
    }
    return false;
}

type ValidationIssue = {params?: {reason?: string}} | null;

// the issues come as the details of the meta service, or inside them when the gateway wraps them
function getValidationIssues(details: unknown): ValidationIssue[] {
    if (Array.isArray(details)) {
        return details;
    }

    const nested = (details as {details?: unknown} | null)?.details;

    return Array.isArray(nested) ? nested : [];
}

// a workbook, collection or entry name rejected for its characters
export function isInvalidEntryNameError(error: DataLensApiError) {
    const {code, details} = parseError(error);

    return (
        code === ErrorCode.UsValidationError &&
        getValidationIssues(details).some(
            (issue) => issue?.params?.reason === INVALID_ENTRY_NAME_REASON,
        )
    );
}

export function getInvalidEntryNameMessage() {
    return i18n('label_error-invalid-entry-name');
}

// the message to show for an error saving a name: the rule when the name is not valid
export function getEntryNameErrorMessage(error: DataLensApiError) {
    return isInvalidEntryNameError(error)
        ? getInvalidEntryNameMessage()
        : parseError(error).message;
}
