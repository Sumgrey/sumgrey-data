import React from 'react';

import {I18n} from 'i18n';
import PageTitle from 'ui/components/PageTitle/PageTitle';

import {SectionList} from '../SectionList/SectionList';
import type {SectionId} from '../sections';
import {getSection} from '../sections';

const i18n = I18n.keyset('sumgrey-nav');

// Full page of a section (/workbooks, /connections, /datasets, /charts, /dashboards, /reports).
export function SectionPage({sectionId}: {sectionId: SectionId}) {
    const section = getSection(sectionId);
    return (
        <React.Fragment>
            <PageTitle title={i18n(`section_${sectionId}`)} />
            <SectionList key={sectionId} section={section} mode="page" />
        </React.Fragment>
    );
}

export default SectionPage;
