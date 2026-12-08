// Reads a CSV or Excel file and infers the type of each column. Shared by the browser (uploads)
// and the server (Google Sheets, OneDrive and files by URL), so both read a file the same way.
// Spanish files are common: ";" as separator, decimal comma, DD/MM/YYYY dates, Windows-1252.

export type ColumnType = 'string' | 'integer' | 'float' | 'date' | 'datetime' | 'boolean';
export type CellValue = string | number | boolean | null;

// decimalComma: how the numbers of the column are written (1.234,5 or 1,234.5)
export type ParsedColumn = {name: string; type: ColumnType; decimalComma: boolean};

export type ParsedSheet = {
    name: string;
    columns: ParsedColumn[];
    // raw values as read, converted when the user confirms the types
    rows: unknown[][];
};

// format: a CSV-like text file has a single sheet; a spreadsheet has one per tab
export type ParsedFile = {
    sheets: ParsedSheet[];
    truncated: boolean;
    format: 'text' | 'spreadsheet';
};

export const MAX_ROWS = 200000;
export const MAX_FILE_SIZE = 50 * 1024 * 1024;

const SAMPLE_SIZE = 2000;
const DELIMITERS = [',', ';', '\t', '|'];

type Bytes = ArrayBuffer | Uint8Array;

function decodeText(buffer: Bytes) {
    let text: string;

    try {
        text = new TextDecoder('utf-8', {fatal: true}).decode(buffer);
    } catch {
        // files saved by Excel in Spain are usually Windows-1252
        text = new TextDecoder('windows-1252').decode(buffer);
    }

    return text.replace(/^\uFEFF/, '');
}

function splitCsv(text: string, delimiter: string, limit = Infinity) {
    const rows: string[][] = [];
    let row: string[] = [];
    let value = '';
    let quoted = false;

    for (let index = 0; index < text.length; index++) {
        const char = text[index];

        if (quoted) {
            if (char === '"') {
                if (text[index + 1] === '"') {
                    value += '"';
                    index++;
                } else {
                    quoted = false;
                }
            } else {
                value += char;
            }
            continue;
        }

        if (char === '"' && value === '') {
            quoted = true;
        } else if (char === delimiter) {
            row.push(value);
            value = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[index + 1] === '\n') {
                index++;
            }
            row.push(value);
            value = '';
            if (row.length > 1 || row[0] !== '') {
                rows.push(row);
            }
            row = [];
            if (rows.length >= limit) {
                return rows;
            }
        } else {
            value += char;
        }
    }

    if (value !== '' || row.length) {
        row.push(value);
        rows.push(row);
    }

    return rows;
}

function detectDelimiter(text: string) {
    const sample = text.slice(0, 64 * 1024);
    let best = {delimiter: ',', score: -1};

    DELIMITERS.forEach((delimiter) => {
        const rows = splitCsv(sample, delimiter, 20).slice(0, -1);
        if (rows.length < 1) {
            return;
        }

        const counts = rows.map((row) => row.length);
        const first = counts[0];
        const consistent = counts.filter((count) => count === first).length / counts.length;
        const score = first > 1 ? first * consistent : 0;

        if (score > best.score) {
            best = {delimiter, score};
        }
    });

    return best.delimiter;
}

const MAX_COLUMN_BYTES = 60;

function byteLength(text: string) {
    return new TextEncoder().encode(text).length;
}

// Column names become table columns and field titles: within the PostgreSQL limit and without
// repeated names (the meta service applies the same rule).
export function normalizeColumnNames(names: string[]) {
    const used = new Set<string>();

    return names.map((raw, index) => {
        let name = raw.trim().replace(/\s+/g, ' ') || `Columna ${index + 1}`;

        while (byteLength(name) > MAX_COLUMN_BYTES) {
            name = name.slice(0, -1);
        }

        let unique = name;
        for (let suffix = 2; used.has(unique.toLowerCase()); suffix++) {
            unique = `${name} (${suffix})`;
        }
        used.add(unique.toLowerCase());

        return unique;
    });
}

function makeHeader(cells: unknown[]) {
    return normalizeColumnNames(
        cells.map((cell) => (cell === null || cell === undefined ? '' : String(cell))),
    );
}

function buildSheet(name: string, matrix: unknown[][], decimalComma: boolean): ParsedSheet {
    const width = matrix.reduce<number>((max, row) => Math.max(max, row.length), 0);
    const header = makeHeader(Array.from({length: width}, (_, index) => matrix[0]?.[index]));
    const rows = matrix.slice(1).map((row) => header.map((_, index) => row[index] ?? null));
    const columns = header.map((columnName, index) => {
        const sample = rows.slice(0, SAMPLE_SIZE).map((row) => row[index]);
        const texts = sample.filter(
            (value) => typeof value === 'string' && value.trim() !== '',
        ) as string[];
        const columnDecimalComma = guessDecimalComma(texts, decimalComma);

        return {
            name: columnName,
            type: inferType(sample, columnDecimalComma),
            decimalComma: columnDecimalComma,
        };
    });

    return {name, columns, rows};
}

const SPREADSHEET_EXTENSIONS = ['xlsx', 'xls', 'ods', 'xlsm'];

function startsWith(bytes: Uint8Array, signature: number[]) {
    return signature.every((byte, index) => bytes[index] === byte);
}

// xlsx and ods are zip files and xls is an OLE file: the content decides, not the name, because a
// link may serve a spreadsheet under any name
export function isSpreadsheet(buffer: Bytes, fileName = '') {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (
        startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])
    ) {
        return true;
    }
    const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
    return SPREADSHEET_EXTENSIONS.includes(extension) && !looksLikeText(bytes);
}

function looksLikeText(bytes: Uint8Array) {
    const sample = bytes.subarray(0, 512);
    return !sample.some((byte) => byte === 0);
}

export async function parseTableBuffer(buffer: Bytes, fileName: string): Promise<ParsedFile> {
    const extension = fileName.split('.').pop()?.toLowerCase();

    if (isSpreadsheet(buffer, fileName)) {
        const XLSX = (await import('@datalens-tech/xlsx')).default;
        const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        const workbook = XLSX.read(data, {type: 'array', cellDates: true});
        let truncated = false;

        const sheets = workbook.SheetNames.map((sheetName) => {
            const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], {
                header: 1,
                raw: true,
                blankrows: false,
                defval: null,
            });

            if (matrix.length > MAX_ROWS + 1) {
                truncated = true;
                matrix.length = MAX_ROWS + 1;
            }

            return buildSheet(sheetName, matrix, false);
        }).filter((sheet) => sheet.columns.length);

        return {sheets, truncated, format: 'spreadsheet'};
    }

    const text = decodeText(buffer);
    const delimiter = extension === 'tsv' ? '\t' : detectDelimiter(text);
    const matrix = splitCsv(text, delimiter, MAX_ROWS + 1);
    const truncated = matrix.length > MAX_ROWS;

    // a ";" separator almost always comes with a decimal comma
    return {
        sheets: [buildSheet(fileName, matrix.slice(0, MAX_ROWS + 1), delimiter === ';')],
        truncated,
        format: 'text',
    };
}

// The values of a sheet converted with the chosen type of each column.
export function convertSheetRows(
    sheet: ParsedSheet,
    columns: Array<Pick<ParsedColumn, 'type' | 'decimalComma'>>,
    start = 0,
    end = sheet.rows.length,
): CellValue[][] {
    return sheet.rows
        .slice(start, end)
        .map((row) =>
            columns.map((column, index) =>
                convertValue(row[index], column.type, column.decimalComma),
            ),
        );
}

// The key that finds a sheet again when the file is read once more: the tab name in a
// spreadsheet; a text file has a single sheet whatever the file is called.
export const TEXT_SHEET_KEY = '*';

export function getSheetKey(file: ParsedFile, sheet: ParsedSheet) {
    return file.format === 'text' ? TEXT_SHEET_KEY : sheet.name;
}

export function findSheet(file: ParsedFile, key: string, expectedSheets = 1) {
    const found = file.sheets.find((sheet) => getSheetKey(file, sheet) === key);
    if (found) {
        return found;
    }
    // a spreadsheet with a single tab that was renamed is still the same data
    return expectedSheets === 1 && file.sheets.length === 1 ? file.sheets[0] : undefined;
}

type KnownColumn = {name: string; type: ColumnType; decimalComma?: boolean};

// Columns for new data of a sheet that is already in use: the known columns keep their name and
// type (datasets and charts use them), the new ones are added at the end and the ones that are
// gone stay empty, so nothing that uses the table breaks.
export function mergeColumns(known: KnownColumn[], sheet: ParsedSheet) {
    const byName = new Map(
        sheet.columns.map((column, index) => [column.name.toLowerCase(), index]),
    );
    const columns: Array<{name: string; type: ColumnType; decimalComma: boolean; index: number}> =
        [];
    const missing: string[] = [];
    const used = new Set<number>();

    known.forEach((column) => {
        const index = byName.get(column.name.toLowerCase());
        if (index === undefined) {
            missing.push(column.name);
        } else {
            used.add(index);
        }
        columns.push({
            name: column.name,
            type: column.type,
            decimalComma: column.decimalComma ?? sheet.columns[index ?? -1]?.decimalComma ?? false,
            index: index ?? -1,
        });
    });

    const added: string[] = [];
    sheet.columns.forEach((column, index) => {
        if (!used.has(index)) {
            added.push(column.name);
            columns.push({...column, index});
        }
    });

    return {columns, missing, added};
}

export function convertMergedRows(
    sheet: ParsedSheet,
    columns: Array<{type: ColumnType; decimalComma: boolean; index: number}>,
    start = 0,
    end = sheet.rows.length,
): CellValue[][] {
    return sheet.rows
        .slice(start, end)
        .map((row) =>
            columns.map((column) =>
                column.index < 0
                    ? null
                    : convertValue(row[column.index], column.type, column.decimalComma),
            ),
        );
}

export function formatPreviewValue(value: unknown) {
    if (value === null || value === undefined) {
        return '';
    }
    if (value instanceof Date) {
        // the reader builds dates with the wall-clock values of the cell
        return formatDate(value, true).replace(/ 00:00:00$/, '');
    }
    return String(value);
}

// --- types ---

const TRUE_VALUES = ['true', 'verdadero', 'sí', 'si', 'yes'];
const FALSE_VALUES = ['false', 'falso', 'no'];

const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const ISO_DATETIME =
    /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const DMY_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const DMY_DATETIME = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/;

function pad(value: number | string) {
    return String(value).padStart(2, '0');
}

function isValidDate(year: number, month: number, day: number) {
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}

function toDateParts(text: string): {date: string; time?: string} | null {
    let match = ISO_DATE.exec(text);
    if (match) {
        const [, year, month, day] = match.map(Number);
        return isValidDate(year, month, day) ? {date: `${year}-${pad(month)}-${pad(day)}`} : null;
    }

    match = ISO_DATETIME.exec(text);
    if (match) {
        const [, year, month, day, hours, minutes] = match.map(Number);
        const seconds = Number(match[6] || 0);
        return isValidDate(year, month, day)
            ? {
                  date: `${year}-${pad(month)}-${pad(day)}`,
                  time: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
              }
            : null;
    }

    // day first, as written in Spain and most of Europe
    match = DMY_DATE.exec(text) || DMY_DATETIME.exec(text);
    if (match) {
        const [, day, month, year] = match.map(Number);
        if (!isValidDate(year, month, day)) {
            return null;
        }
        const date = `${year}-${pad(month)}-${pad(day)}`;
        return match[4] === undefined
            ? {date}
            : {date, time: `${pad(match[4])}:${pad(match[5])}:${pad(match[6] || 0)}`};
    }

    return null;
}

function cleanNumber(text: string) {
    return text.replace(/[\s\u00A0€$£%]/g, '');
}

function toNumber(text: string, decimalComma: boolean) {
    let value = cleanNumber(text);

    if (!/^[-+]?[\d.,]+$/.test(value) || !/\d/.test(value)) {
        return null;
    }

    if (decimalComma) {
        value = value.replace(/\./g, '').replace(',', '.');
    } else {
        value = value.replace(/,/g, '');
    }

    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function guessDecimalComma(values: string[], fallback: boolean) {
    let comma = 0;
    let dot = 0;

    values.forEach((raw) => {
        const value = cleanNumber(raw);
        if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(value) || /^[-+]?\d+,\d+$/.test(value)) {
            comma++;
        } else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(value) || /^[-+]?\d+\.\d+$/.test(value)) {
            dot++;
        }
    });

    if (comma === dot) {
        return fallback;
    }

    return comma > dot;
}

export function inferType(values: unknown[], decimalComma: boolean): ColumnType {
    const present = values.filter(
        (value) => value !== null && value !== undefined && String(value).trim() !== '',
    );

    if (!present.length) {
        return 'string';
    }

    if (present.every((value) => typeof value === 'boolean')) {
        return 'boolean';
    }

    if (present.every((value) => value instanceof Date)) {
        const hasTime = (present as Date[]).some(
            (date) => date.getHours() || date.getMinutes() || date.getSeconds(),
        );
        return hasTime ? 'datetime' : 'date';
    }

    if (present.every((value) => typeof value === 'number')) {
        return (present as number[]).every(Number.isInteger) ? 'integer' : 'float';
    }

    const texts = present.map((value) =>
        value instanceof Date ? value.toISOString() : String(value).trim(),
    );
    const lower = texts.map((text) => text.toLowerCase());

    if (lower.every((text) => TRUE_VALUES.includes(text) || FALSE_VALUES.includes(text))) {
        return 'boolean';
    }

    // codes such as postal codes keep their leading zeros: they stay text
    const hasLeadingZero = texts.some((text) => /^[-+]?0\d/.test(cleanNumber(text)));
    const numbers = texts.map((text) => toNumber(text, decimalComma));

    if (!hasLeadingZero && numbers.every((number) => number !== null)) {
        const separator = decimalComma ? ',' : '.';
        const hasDecimals = texts.some((text) => cleanNumber(text).includes(separator));
        return !hasDecimals && (numbers as number[]).every(Number.isInteger) ? 'integer' : 'float';
    }

    const dates = texts.map(toDateParts);
    if (dates.every(Boolean)) {
        return dates.some((parts) => parts?.time && parts.time !== '00:00:00')
            ? 'datetime'
            : 'date';
    }

    return 'string';
}

function formatDate(date: Date, withTime: boolean) {
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

    return withTime
        ? `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
        : day;
}

export function convertValue(value: unknown, type: ColumnType, decimalComma: boolean): CellValue {
    if (value === null || value === undefined) {
        return null;
    }

    if (value instanceof Date) {
        if (type === 'date' || type === 'datetime') {
            return formatDate(value, type === 'datetime');
        }
        return formatDate(value, true);
    }

    const text = typeof value === 'string' ? value.trim() : value;

    if (text === '') {
        return null;
    }

    switch (type) {
        case 'integer':
        case 'float': {
            const number = typeof text === 'number' ? text : toNumber(String(text), decimalComma);
            if (number === null) {
                return null;
            }
            return type === 'integer' ? Math.round(number) : number;
        }
        case 'boolean': {
            if (typeof text === 'boolean') {
                return text;
            }
            const lower = String(text).toLowerCase();
            if (TRUE_VALUES.includes(lower) || lower === '1') {
                return true;
            }
            if (FALSE_VALUES.includes(lower) || lower === '0') {
                return false;
            }
            return null;
        }
        case 'date':
        case 'datetime': {
            if (typeof text === 'number') {
                return null;
            }
            const parts = toDateParts(String(text));
            if (!parts) {
                return null;
            }
            return type === 'date' ? parts.date : `${parts.date} ${parts.time ?? '00:00:00'}`;
        }
        default:
            return String(text);
    }
}
