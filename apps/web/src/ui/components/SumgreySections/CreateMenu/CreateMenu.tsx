import React from 'react';

import {Plus} from '@gravity-ui/icons';
import type {ButtonSize, DropdownMenuItem, DropdownMenuItemMixed} from '@gravity-ui/uikit';
import {Button, DropdownMenu, Icon} from '@gravity-ui/uikit';
import {I18n} from 'i18n';
import {useDispatch} from 'react-redux';
import {useHistory} from 'react-router-dom';
import {DIALOG_CREATE_ENTRY_IN_WORKBOOK} from 'ui/components/CollectionsStructure';
import type {CreateEntryInWorkbookDialogProps} from 'ui/components/CollectionsStructure/CreateEntryInWorkbookDialog';
import {DIALOG_CREATE_WORKBOOK} from 'ui/components/CollectionsStructure/CreateWorkbookDialog/CreateWorkbookDialog';
import {OpenDataDialog} from 'ui/components/SumgreyData/OpenDataDialog/OpenDataDialog';
import type {SourceDialogState} from 'ui/components/SumgreyData/SourceDialogs/SourceDialogs';
import {
    SourceDialogs,
    getSourceMenuItems,
} from 'ui/components/SumgreyData/SourceDialogs/SourceDialogs';
import type {CreatedDataset} from 'ui/components/SumgreyData/api';
import type {AppDispatch} from 'ui/store';
import {closeDialog, openDialog} from 'ui/store/actions/dialog';
import {showToast} from 'ui/store/actions/toaster';

import type {SectionId} from '../sections';

const i18n = I18n.keyset('sumgrey-nav');
const i18nData = I18n.keyset('sumgrey-data');

type EntryType = CreateEntryInWorkbookDialogProps['entryType'];
type DataDialog = {kind: 'open-data'; workbookId: string};

type Props = {
    // 'all': every kind in one menu (home page)
    section: SectionId | 'all';
    size?: ButtonSize;
    // called before navigating away (the drawer closes itself)
    onNavigate?: () => void;
};

// "Create" in a section: asks for the workbook, then opens the page that creates the item.
export function CreateMenu({section, size = 'm', onNavigate}: Props) {
    const dispatch: AppDispatch = useDispatch();
    const history = useHistory();
    const [dataDialog, setDataDialog] = React.useState<DataDialog | null>(null);
    const [sourceDialog, setSourceDialog] = React.useState<SourceDialogState>(null);

    const pickWorkbook = React.useCallback(
        (entryType: EntryType, onPicked?: (workbookId: string) => void) => {
            dispatch(
                openDialog({
                    id: DIALOG_CREATE_ENTRY_IN_WORKBOOK,
                    props: {
                        entryType,
                        disableHistoryPush: Boolean(onPicked),
                        closeDialogAfterSuccessfulApply: false,
                        onApply: (workbookId) => {
                            dispatch(closeDialog());
                            if (onPicked) {
                                onPicked(workbookId);
                            } else {
                                onNavigate?.();
                            }
                        },
                        onClose: () => dispatch(closeDialog()),
                    },
                }),
            );
        },
        [dispatch, onNavigate],
    );

    const createWorkbook = React.useCallback(() => {
        dispatch(
            openDialog({
                id: DIALOG_CREATE_WORKBOOK,
                props: {
                    open: true,
                    collectionId: null,
                    onCreateWorkbook: ({workbookId}) => {
                        if (workbookId) {
                            onNavigate?.();
                            history.push(`/workbooks/${workbookId}`);
                        }
                    },
                    onClose: () => dispatch(closeDialog()),
                },
            }),
        );
    }, [dispatch, history, onNavigate]);

    const handleDatasetCreated = (dataset: CreatedDataset & {rows: number}) => {
        setDataDialog(null);
        dispatch(
            showToast({
                type: 'success',
                title: i18nData('toast_created'),
                content: i18nData('toast_created-message', {
                    name: dataset.name,
                    rows: dataset.rows.toLocaleString(),
                }),
            }),
        );
        onNavigate?.();
        history.push(`/datasets/${dataset.datasetId}`);
    };

    let items: DropdownMenuItemMixed<unknown>[] = [];
    let direct: (() => void) | null = null;

    const datasetItems: DropdownMenuItem[] = [
        {text: i18n('create_dataset'), action: () => pickWorkbook('dataset')},
        {
            text: i18n('create_upload'),
            action: () =>
                pickWorkbook('dataset', (workbookId) =>
                    setSourceDialog({kind: 'file', workbookId, target: 'dataset'}),
                ),
        },
        {
            text: i18n('create_open-data'),
            action: () =>
                pickWorkbook('dataset', (workbookId) =>
                    setDataDialog({kind: 'open-data', workbookId}),
                ),
        },
    ];
    // a database (the usual form) or a file or spreadsheet copied by Sumgrey Data
    const connectionItems: DropdownMenuItem[] = [
        {text: i18n('create_connection-database'), action: () => pickWorkbook('connection')},
        ...getSourceMenuItems((kind) =>
            pickWorkbook('connection', (workbookId) => setSourceDialog({kind, workbookId})),
        ),
    ];
    const chartItems: DropdownMenuItem[] = [
        {text: i18n('create_wizard-chart'), action: () => pickWorkbook('wizard')},
        {text: i18n('create_ql-chart'), action: () => pickWorkbook('ql')},
    ];

    switch (section) {
        case 'workbooks':
            direct = createWorkbook;
            break;
        case 'connections':
            items = connectionItems;
            break;
        case 'dashboards':
            direct = () => pickWorkbook('dashboard');
            break;
        case 'reports':
            direct = () => pickWorkbook('report');
            break;
        case 'charts':
            items = chartItems;
            break;
        case 'datasets':
            items = datasetItems;
            break;
        case 'all':
            items = [
                [
                    {text: i18n('create_dashboard'), action: () => pickWorkbook('dashboard')},
                    ...chartItems,
                    {text: i18n('create_report'), action: () => pickWorkbook('report')},
                ],
                datasetItems,
                connectionItems,
                [{text: i18n('create_workbook'), action: createWorkbook}],
            ];
            break;
    }

    const button = (props?: React.ComponentProps<typeof Button>) => (
        <Button view="action" size={size} {...props}>
            <Icon data={Plus} size={16} />
            {i18n('button_create')}
        </Button>
    );

    return (
        <React.Fragment>
            {direct ? (
                button({onClick: direct})
            ) : (
                <DropdownMenu
                    size="m"
                    items={items}
                    renderSwitcher={(props) => button({onClick: props.onClick})}
                />
            )}
            {dataDialog && (
                <OpenDataDialog
                    open
                    workbookId={dataDialog.workbookId}
                    onClose={() => setDataDialog(null)}
                    onCreated={handleDatasetCreated}
                />
            )}
            <SourceDialogs
                state={sourceDialog}
                onClose={() => setSourceDialog(null)}
                onNavigate={onNavigate}
            />
        </React.Fragment>
    );
}
