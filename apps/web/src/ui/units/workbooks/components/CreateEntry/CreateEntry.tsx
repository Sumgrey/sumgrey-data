import React from 'react';

import {ChevronDown} from '@gravity-ui/icons';
import type {ButtonSize, ButtonView} from '@gravity-ui/uikit';
import {Button, DropdownMenu, Icon} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n} from 'i18n';
import {useDispatch, useSelector} from 'react-redux';
import {useHistory} from 'react-router-dom';
import {CollectionItemEntities, CreateEntityButton, EntryScope, Feature} from 'shared';
import type {SharedWorkbookEntry, WorkbookWithPermissions} from 'shared/schema';
import {SOURCE_KINDS} from 'shared/types/sumgrey-sources';
import {DIALOG_SELECT_SHARED_ENTRY} from 'ui/components/DialogSelectSharedEntry/DialogSelectSharedEntry';
import {DIALOG_SHARED_ENTRY_PERMISSIONS} from 'ui/components/DialogSharedEntryPermissions/DialogSharedEntryPermissions';
import {EntityIcon} from 'ui/components/EntityIcon/EntityIcon';
import {OpenDataDialog} from 'ui/components/SumgreyData/OpenDataDialog/OpenDataDialog';
import type {SourceDialogState} from 'ui/components/SumgreyData/SourceDialogs/SourceDialogs';
import {SourceDialogs, SourceMenuText} from 'ui/components/SumgreyData/SourceDialogs/SourceDialogs';
import type {CreatedDataset} from 'ui/components/SumgreyData/api';
import {registry} from 'ui/registry';
import type {AppDispatch} from 'ui/store';
import {closeDialog, openDialog} from 'ui/store/actions/dialog';
import {showToast} from 'ui/store/actions/toaster';
import {getSharedEntriesMenuItems} from 'ui/units/collections/components/CollectionActions/utils';
import Utils from 'ui/utils';
import {isEnabledFeature} from 'ui/utils/isEnabledFeature';

import type {CreateEntryActionType} from '../../constants';
import {
    bindSharedEntryToWorkbook,
    getWorkbookSharedEntries,
    setCreateWorkbookEntryType,
} from '../../store/actions';
import {selectWorkbookFilters} from '../../store/selectors';

import './CreateEntry.scss';

type Props = {
    scope?: EntryScope;
    className?: string;
    workbook?: WorkbookWithPermissions;
    size?: ButtonSize;
    view?: ButtonView;
};

const i18nSharedEntry = I18n.keyset('shared-entry');
const i18nData = I18n.keyset('sumgrey-data');
const b = block('dl-workbook-create-entry');

export const CreateEntry = React.memo<Props>(
    ({className, workbook, scope, size = 'm', view = 'normal'}) => {
        const dispatch = useDispatch<AppDispatch>();
        const history = useHistory();
        const filters = useSelector(selectWorkbookFilters);
        const [dataDialog, setDataDialog] = React.useState<'open-data' | null>(null);
        const [sourceDialog, setSourceDialog] = React.useState<SourceDialogState>(null);
        const handleAction = (type: CreateEntryActionType) => {
            dispatch(setCreateWorkbookEntryType(type));
        };

        const handleSharedEntryAction = React.useCallback(
            ({
                scope,
                collectionId,
                workbookId,
            }: {
                scope: EntryScope.Dataset | EntryScope.Connection;
                collectionId: string | null;
                workbookId: string;
            }) =>
                () =>
                    dispatch(
                        openDialog({
                            id: DIALOG_SELECT_SHARED_ENTRY,
                            props: {
                                open: true,
                                onClose: () => dispatch(closeDialog()),
                                collectionId,
                                dialogTitle: i18nSharedEntry(
                                    `title-select-shared-entry-dialog-${scope}`,
                                ),
                                onSelectEntry: (entry) => {
                                    dispatch(
                                        openDialog({
                                            id: DIALOG_SHARED_ENTRY_PERMISSIONS,
                                            props: {
                                                open: true,
                                                onClose: () => dispatch(closeDialog()),
                                                delegation: entry.permissions?.createEntryBinding,
                                                entry,
                                                onApply: async (delegation) => {
                                                    const success = await dispatch(
                                                        bindSharedEntryToWorkbook({
                                                            sourceId: entry.entryId,
                                                            targetId: workbookId,
                                                            delegation,
                                                        }),
                                                    );
                                                    if (success) {
                                                        dispatch(closeDialog());
                                                        dispatch(closeDialog());

                                                        const entries = await dispatch(
                                                            getWorkbookSharedEntries({
                                                                scope,
                                                                workbookId,
                                                                filters,
                                                            }),
                                                        );

                                                        const addedEntry = entries?.entries.find(
                                                            (item): item is SharedWorkbookEntry =>
                                                                item.entryId === entry.entryId,
                                                        );

                                                        dispatch(
                                                            showToast({
                                                                type: 'success',
                                                                title: i18nSharedEntry(
                                                                    `add-entry-workbook-toast-title-${scope}`,
                                                                ),
                                                                content: i18nSharedEntry(
                                                                    'add-entry-workbook-toast-message',
                                                                    {
                                                                        name: Utils.getEntryNameFromKey(
                                                                            addedEntry?.key ?? '',
                                                                        ),
                                                                    },
                                                                ),
                                                            }),
                                                        );
                                                    }
                                                },
                                            },
                                        }),
                                    );
                                },
                                getIsInactiveEntity: (entry) => {
                                    if (entry.entity !== CollectionItemEntities.ENTRY) {
                                        return false;
                                    }

                                    const canCreateBinding =
                                        entry.permissions?.createEntryBinding ||
                                        entry.permissions?.createLimitedEntryBinding;

                                    return entry.scope !== scope || !canCreateBinding;
                                },
                            },
                        }),
                    ),
            [dispatch, filters],
        );

        const {useCreateEntryOptions} = registry.workbooks.functions.getAll();

        const createOptions = useCreateEntryOptions({
            scope,
            handleAction,
        });
        const {buttonText, items} = createOptions;
        let {handleClick, hasMenu} = createOptions;

        // Sumgrey Data: datasets from a file or from open data, stored by the app itself
        const workbookId = workbook?.workbookId;
        if (workbookId && (!scope || scope === EntryScope.Dataset)) {
            if (scope === EntryScope.Dataset && !hasMenu && handleClick) {
                const createDataset = handleClick;
                items.push({
                    action: createDataset,
                    text: (
                        <div className={b('dropdown-item')}>
                            <EntityIcon type="dataset" />
                            <div className={b('dropdown-text')}>{buttonText}</div>
                        </div>
                    ),
                });
                hasMenu = true;
                handleClick = undefined;
            }

            items.push([
                {
                    action: () => setSourceDialog({kind: 'file', workbookId, target: 'dataset'}),
                    text: (
                        <div className={b('dropdown-item')}>
                            <EntityIcon type="dataset" />
                            <div className={b('dropdown-text')}>{i18nData('menu_upload')}</div>
                        </div>
                    ),
                },
                {
                    action: () => setDataDialog('open-data'),
                    text: (
                        <div className={b('dropdown-item')}>
                            <EntityIcon type="dataset" />
                            <div className={b('dropdown-text')}>{i18nData('menu_open-data')}</div>
                        </div>
                    ),
                },
            ]);
        }

        // Sumgrey Data: connections to files and spreadsheets
        if (workbookId && (!scope || scope === EntryScope.Connection)) {
            if (scope === EntryScope.Connection && !hasMenu && handleClick) {
                const createConnection = handleClick;
                items.push({
                    action: createConnection,
                    text: (
                        <div className={b('dropdown-item')}>
                            <EntityIcon type="connection" />
                            <div className={b('dropdown-text')}>
                                {i18nData('menu_connection-database')}
                            </div>
                        </div>
                    ),
                });
                hasMenu = true;
                handleClick = undefined;
            }

            items.push(
                SOURCE_KINDS.map((kind) => ({
                    action: () => setSourceDialog({kind, workbookId}),
                    text: (
                        <div className={b('dropdown-item')}>
                            <SourceMenuText kind={kind} />
                        </div>
                    ),
                })),
            );
        }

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
            history.push(`/datasets/${dataset.datasetId}`);
        };

        if (isEnabledFeature(Feature.EnableSharedEntries) && workbook?.workbookId) {
            items.push(
                getSharedEntriesMenuItems({
                    datasetAction: handleSharedEntryAction({
                        scope: EntryScope.Dataset,
                        collectionId: workbook.collectionId,
                        workbookId: workbook.workbookId,
                    }),
                    connectionAction: handleSharedEntryAction({
                        scope: EntryScope.Connection,
                        collectionId: workbook.collectionId,
                        workbookId: workbook.workbookId,
                    }),
                    noticeClassName: b('shared-entry-notice'),
                }),
            );
        }

        return (
            <div className={className}>
                {hasMenu ? (
                    <DropdownMenu
                        size="s"
                        items={items}
                        popupProps={{qa: CreateEntityButton.Popup}}
                        renderSwitcher={({onClick}) => (
                            <Button
                                view={view}
                                size={size}
                                qa={CreateEntityButton.Button}
                                onClick={onClick}
                            >
                                {buttonText}
                                <Icon data={ChevronDown} size="16" />
                            </Button>
                        )}
                    />
                ) : (
                    <Button view={view} onClick={handleClick} size={size}>
                        {buttonText}
                    </Button>
                )}
                {workbookId && (
                    <OpenDataDialog
                        open={dataDialog === 'open-data'}
                        workbookId={workbookId}
                        onClose={() => setDataDialog(null)}
                        onCreated={handleDatasetCreated}
                    />
                )}
                <SourceDialogs state={sourceDialog} onClose={() => setSourceDialog(null)} />
            </div>
        );
    },
);

CreateEntry.displayName = 'CreateEntry';
