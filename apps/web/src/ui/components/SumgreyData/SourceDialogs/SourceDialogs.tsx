import React from 'react';

import type {DropdownMenuItem} from '@gravity-ui/uikit';
import {Icon} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {useDispatch} from 'react-redux';
import {useHistory} from 'react-router-dom';
import type {SourceKind} from 'shared/types/sumgrey-sources';
import {SOURCE_KINDS} from 'shared/types/sumgrey-sources';
import type {AppDispatch} from 'ui/store';
import {showToast} from 'ui/store/actions/toaster';

import {ConnectSourceDialog} from '../ConnectSourceDialog/ConnectSourceDialog';
import {UploadFileDialog} from '../UploadFileDialog/UploadFileDialog';
import type {CreatedSource} from '../sources';
import {SOURCE_ICONS, getSourceKindTitle} from '../sources';

import './SourceDialogs.scss';

const i18n = I18n.keyset('sumgrey-data');
const b = block('sg-source-dialogs');

export type SourceDialogState = {
    kind: SourceKind;
    workbookId: string;
    // 'dataset': asked for from Datasets, so it opens the dataset afterwards
    target?: 'connection' | 'dataset';
} | null;

type Props = {
    state: SourceDialogState;
    onClose: () => void;
    // called before navigating away (a drawer closes itself)
    onNavigate?: () => void;
};

export function SourceMenuText({kind}: {kind: SourceKind}) {
    return (
        <span className={b('menu-item')}>
            <Icon data={SOURCE_ICONS[kind]} size={18} />
            {getSourceKindTitle(kind)}
        </span>
    );
}

// Menu items to create a connection to a file or a spreadsheet.
export function getSourceMenuItems(onPick: (kind: SourceKind) => void): DropdownMenuItem[] {
    return SOURCE_KINDS.map((kind) => ({
        text: <SourceMenuText kind={kind} />,
        action: () => onPick(kind),
    }));
}

// The dialog that creates a connection to a file or a spreadsheet, then opens it.
export function SourceDialogs({state, onClose, onNavigate}: Props) {
    const dispatch: AppDispatch = useDispatch();
    const history = useHistory();

    if (!state) {
        return null;
    }

    const handleCreated = ({source, connectionId}: CreatedSource) => {
        onClose();
        const rows = source.sheets.reduce((sum, sheet) => sum + sheet.rows, 0);
        dispatch(
            showToast({
                type: 'success',
                title: i18n('source_toast-created'),
                content: i18n('source_toast-created-message', {
                    name: source.title,
                    sheets: source.sheets.length,
                    rows: rows.toLocaleString(),
                }),
            }),
        );
        onNavigate?.();

        const datasetId =
            state.target === 'dataset'
                ? source.sheets.find((sheet) => sheet.datasetId)?.datasetId
                : null;
        history.push(datasetId ? `/datasets/${datasetId}` : `/connections/${connectionId}`);
    };

    if (state.kind === 'file') {
        return (
            <UploadFileDialog
                open
                workbookId={state.workbookId}
                target={state.target}
                onClose={onClose}
                onCreated={handleCreated}
            />
        );
    }

    return (
        <ConnectSourceDialog
            open
            kind={state.kind}
            workbookId={state.workbookId}
            onClose={onClose}
            onCreated={handleCreated}
        />
    );
}
