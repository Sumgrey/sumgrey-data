import type {ParsedFile} from '../../../shared/modules/sumgrey/table-file';
import {parseTableBuffer} from '../../../shared/modules/sumgrey/table-file';

export type {
    CellValue,
    ColumnType,
    ParsedColumn,
    ParsedFile,
    ParsedSheet,
} from '../../../shared/modules/sumgrey/table-file';
export {
    MAX_FILE_SIZE,
    MAX_ROWS,
    TEXT_SHEET_KEY,
    convertMergedRows,
    convertSheetRows,
    convertValue,
    findSheet,
    formatPreviewValue,
    getSheetKey,
    inferType,
    mergeColumns,
} from '../../../shared/modules/sumgrey/table-file';

// Reads a file chosen in the browser.
export async function parseFile(file: File): Promise<ParsedFile> {
    return parseTableBuffer(await file.arrayBuffer(), file.name);
}
