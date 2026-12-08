import React from 'react';

import {Icon, TextInput} from '@gravity-ui/uikit';
import block from 'bem-cn-lite';
import {I18n, i18n} from 'i18n';
import type {SourceKind} from 'shared/types/sumgrey-sources';
import {SOURCE_KINDS} from 'shared/types/sumgrey-sources';
import type {SourceDialogState} from 'ui/components/SumgreyData/SourceDialogs/SourceDialogs';
import {SourceDialogs} from 'ui/components/SumgreyData/SourceDialogs/SourceDialogs';
import {SOURCE_ICONS, getSourceKindTitle} from 'ui/components/SumgreyData/sources';

import type {
    ConnectorItem,
    ConnectorItemSection,
    GetConnectorsResponse,
} from '../../../../../shared/schema';

import {ListItem} from './ListItem';
import {getFilteredConnectors, getVisibleConnectors} from './utils';

const b = block('conn-list');
const i18nData = I18n.keyset('sumgrey-data');
const MIN_CONNECTORS_COUNT = 20; // CHARTS-4770
const ICON_SIZE = 56;

type ListProps = {
    flattenConnectors: ConnectorItem[];
    groupedConnectors: GetConnectorsResponse;
    workbookId?: string;
    collectionId?: string;
};

const UncategorizedList = (props: {
    connectors: ConnectorItem[];
    workbookId?: string;
    collectionId?: string;
}) => {
    const {connectors, workbookId, collectionId} = props;

    if (!connectors.length) {
        return null;
    }

    return (
        <div className={b('list')}>
            {connectors.map((connector) => (
                <ListItem
                    key={connector.conn_type}
                    connector={connector}
                    workbookId={workbookId}
                    collectionId={collectionId}
                />
            ))}
        </div>
    );
};

// Sumgrey Data: files and spreadsheets, copied to its own database.
const SourcesList = ({workbookId}: {workbookId: string}) => {
    const [dialog, setDialog] = React.useState<SourceDialogState>(null);
    const open = (kind: SourceKind) => setDialog({kind, workbookId});

    return (
        <React.Fragment>
            <h3 className={b('list-title')}>{i18nData('connectors_sources-title')}</h3>
            <div className={b('list')}>
                {SOURCE_KINDS.map((kind) => (
                    <div key={kind} className={b('item')}>
                        <button type="button" className={b('item-link')} onClick={() => open(kind)}>
                            <Icon data={SOURCE_ICONS[kind]} size={ICON_SIZE} />
                            <div className={b('item-title')}>{getSourceKindTitle(kind)}</div>
                        </button>
                    </div>
                ))}
            </div>
            <h3 className={b('list-title')}>{i18nData('connectors_databases-title')}</h3>
            <SourceDialogs state={dialog} onClose={() => setDialog(null)} />
        </React.Fragment>
    );
};

const GroupedList = (props: {
    filter: string;
    sections?: ConnectorItemSection[];
    workbookId?: string;
    collectionId?: string;
}) => {
    const {filter, sections, workbookId, collectionId} = props;

    if (!sections || !sections.length) {
        return null;
    }

    return (
        <React.Fragment>
            {sections.map((section) => {
                const filteredConnectors = getFilteredConnectors(section.connectors, filter);

                if (!filteredConnectors.length) {
                    return null;
                }

                return (
                    <React.Fragment key={section.title}>
                        <h3 className={b('list-title')}>{section.title}</h3>
                        <UncategorizedList
                            connectors={filteredConnectors}
                            workbookId={workbookId}
                            collectionId={collectionId}
                        />
                    </React.Fragment>
                );
            })}
        </React.Fragment>
    );
};

export const ConnectorsList = ({
    flattenConnectors,
    groupedConnectors,
    workbookId,
    collectionId,
}: ListProps) => {
    const [filter, setFilter] = React.useState('');
    const showFilter = getVisibleConnectors(flattenConnectors).length >= MIN_CONNECTORS_COUNT;

    const inputHandler = (nextFilter: string) => setFilter(nextFilter);

    return (
        <div className={b()}>
            {showFilter && (
                <TextInput
                    className={b('filter')}
                    placeholder={i18n('connections.form', 'button_connection-name')}
                    value={filter}
                    autoFocus={true}
                    hasClear={true}
                    onUpdate={inputHandler}
                />
            )}
            {workbookId && !filter && <SourcesList workbookId={workbookId} />}
            {(Object.keys(groupedConnectors) as Array<keyof GetConnectorsResponse>).map(
                (key, i) => {
                    switch (key) {
                        case 'uncategorized': {
                            const filteredConnectors = getFilteredConnectors(
                                groupedConnectors[key],
                                filter,
                            );

                            return (
                                <UncategorizedList
                                    key={`uncategorized-list-${i}`}
                                    connectors={filteredConnectors}
                                    workbookId={workbookId}
                                    collectionId={collectionId}
                                />
                            );
                        }
                        case 'sections': {
                            return (
                                <GroupedList
                                    key={`grouped-list-${i}`}
                                    filter={filter}
                                    sections={groupedConnectors[key]}
                                    workbookId={workbookId}
                                    collectionId={collectionId}
                                />
                            );
                        }
                        case 'result': {
                            // In case of using old API without uncategorized & sections properties
                            if (Object.keys(groupedConnectors).length === 1) {
                                return (
                                    <UncategorizedList
                                        key={`old-uncategorized-list-${i}`}
                                        connectors={groupedConnectors[key]}
                                        workbookId={workbookId}
                                        collectionId={collectionId}
                                    />
                                );
                            }

                            return null;
                        }
                        default: {
                            return null;
                        }
                    }
                },
            )}
        </div>
    );
};
