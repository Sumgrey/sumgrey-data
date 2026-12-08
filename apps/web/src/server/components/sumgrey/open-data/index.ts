import {SumgreyError} from '../common';
import type {DatasetFieldHint, UploadColumn, UploadValue} from '../datasets';
import {MAX_IMPORT_ROWS} from '../datasets';

import {COMMUNITY_POINTS, COUNTRIES, PROVINCE_POINTS, formatPoint} from './geo';

// Open data from public European sources, fetched by the server and turned into a flat table:
// one row per observation, the dimensions as text columns, a date and the value.

type Lang = 'es' | 'en';
type Localized = Record<Lang, string>;
type Aggregation = DatasetFieldHint['aggregation'];

type IneSource = {
    source: 'ine';
    tableId: string;
    // INE filter "variableId:valueId", needed for tables too large to download whole
    filter?: string;
    periods?: number;
};

type EurostatSource = {
    source: 'eurostat';
    dataset: string;
    filters?: Record<string, string>;
    since?: string;
};

type EcbSource = {source: 'ecb'; currencies: string[]; since: string};

type SourceRequest = IneSource | EurostatSource | EcbSource;

export type OpenDataPreset = {
    id: string;
    provider: 'INE' | 'Eurostat' | 'ECB';
    title: Localized;
    description: Localized;
    frequency: Localized;
    valueName: Localized;
    aggregation: Aggregation;
    request: SourceRequest;
};

export type OpenDataTable = {
    title: string;
    columns: UploadColumn[];
    rows: UploadValue[][];
    fields: DatasetFieldHint[];
    source: string;
};

const CURRENCIES: Record<string, Localized> = {
    USD: {es: 'Dólar estadounidense', en: 'US dollar'},
    GBP: {es: 'Libra esterlina', en: 'Pound sterling'},
    CHF: {es: 'Franco suizo', en: 'Swiss franc'},
    JPY: {es: 'Yen japonés', en: 'Japanese yen'},
    CNY: {es: 'Yuan chino', en: 'Chinese yuan'},
    SEK: {es: 'Corona sueca', en: 'Swedish krona'},
    NOK: {es: 'Corona noruega', en: 'Norwegian krone'},
    DKK: {es: 'Corona danesa', en: 'Danish krone'},
    PLN: {es: 'Esloti polaco', en: 'Polish zloty'},
    CZK: {es: 'Corona checa', en: 'Czech koruna'},
    HUF: {es: 'Forinto húngaro', en: 'Hungarian forint'},
    RON: {es: 'Leu rumano', en: 'Romanian leu'},
    MXN: {es: 'Peso mexicano', en: 'Mexican peso'},
    BRL: {es: 'Real brasileño', en: 'Brazilian real'},
    CAD: {es: 'Dólar canadiense', en: 'Canadian dollar'},
    AUD: {es: 'Dólar australiano', en: 'Australian dollar'},
    TRY: {es: 'Lira turca', en: 'Turkish lira'},
    INR: {es: 'Rupia india', en: 'Indian rupee'},
};

export const OPEN_DATA_PRESETS: OpenDataPreset[] = [
    {
        id: 'ine-population-provinces',
        provider: 'INE',
        title: {es: 'Población por provincias', en: 'Population by province (Spain)'},
        description: {
            es: 'Población residente por provincia y sexo (Estadística continua de población). Filtra Sexo = Total para no sumar dos veces.',
            en: 'Resident population by province and sex (continuous population statistics). Filter Sex = Total to avoid double counting.',
        },
        frequency: {es: 'Trimestral, últimos 10 años', en: 'Quarterly, last 10 years'},
        valueName: {es: 'Población', en: 'Population'},
        aggregation: 'sum',
        request: {source: 'ine', tableId: '56945', filter: '356:15668', periods: 40},
    },
    {
        id: 'ine-cpi',
        provider: 'INE',
        title: {es: 'IPC: índice general y grupos', en: 'Spain CPI: general index and groups'},
        description: {
            es: 'Índice de precios de consumo nacional por grupos ECOICOP: índice, variación mensual, anual y en lo que va de año.',
            en: 'Spanish consumer price index by ECOICOP group: index, monthly, annual and year-to-date change.',
        },
        frequency: {es: 'Mensual, últimos 10 años', en: 'Monthly, last 10 years'},
        valueName: {es: 'Valor', en: 'Value'},
        aggregation: 'avg',
        request: {source: 'ine', tableId: '50902', periods: 120},
    },
    {
        id: 'ine-unemployment-regions',
        provider: 'INE',
        title: {
            es: 'Tasa de paro por comunidad autónoma (EPA)',
            en: 'Unemployment rate by region (Spain, LFS)',
        },
        description: {
            es: 'Encuesta de Población Activa: tasa de paro por comunidad autónoma, sexo y edad.',
            en: 'Labour Force Survey: unemployment rate by autonomous community, sex and age.',
        },
        frequency: {es: 'Trimestral, últimos 10 años', en: 'Quarterly, last 10 years'},
        valueName: {es: 'Tasa de paro (%)', en: 'Unemployment rate (%)'},
        aggregation: 'avg',
        request: {source: 'ine', tableId: '65334', periods: 40},
    },
    {
        id: 'ine-activity-provinces',
        provider: 'INE',
        title: {
            es: 'Actividad, empleo y paro por provincias (EPA)',
            en: 'Activity, employment and unemployment by province (Spain, LFS)',
        },
        description: {
            es: 'Tasas de actividad, empleo y paro por provincia y sexo.',
            en: 'Activity, employment and unemployment rates by province and sex.',
        },
        frequency: {es: 'Trimestral, últimos 10 años', en: 'Quarterly, last 10 years'},
        valueName: {es: 'Tasa (%)', en: 'Rate (%)'},
        aggregation: 'avg',
        request: {source: 'ine', tableId: '3996', periods: 40},
    },
    {
        id: 'eurostat-unemployment',
        provider: 'Eurostat',
        title: {es: 'Tasa de paro en Europa', en: 'Unemployment rate in Europe'},
        description: {
            es: 'Tasa de paro anual (15–74 años) por país de la UE y del resto de Europa.',
            en: 'Annual unemployment rate (15–74 years) by country in the EU and the rest of Europe.',
        },
        frequency: {es: 'Anual, desde 2010', en: 'Annual, since 2010'},
        valueName: {es: 'Tasa de paro (%)', en: 'Unemployment rate (%)'},
        aggregation: 'avg',
        request: {
            source: 'eurostat',
            dataset: 'une_rt_a',
            filters: {age: 'Y15-74', unit: 'PC_ACT', sex: 'T'},
            since: '2010',
        },
    },
    {
        id: 'eurostat-gdp-per-capita',
        provider: 'Eurostat',
        title: {es: 'PIB per cápita en Europa', en: 'GDP per capita in Europe'},
        description: {
            es: 'Producto interior bruto por habitante, en euros a precios corrientes, por país.',
            en: 'Gross domestic product per inhabitant, in euros at current prices, by country.',
        },
        frequency: {es: 'Anual, desde 2010', en: 'Annual, since 2010'},
        valueName: {es: 'PIB per cápita (€)', en: 'GDP per capita (€)'},
        aggregation: 'avg',
        request: {
            source: 'eurostat',
            dataset: 'nama_10_pc',
            filters: {unit: 'CP_EUR_HAB', na_item: 'B1GQ'},
            since: '2010',
        },
    },
    {
        id: 'eurostat-inflation',
        provider: 'Eurostat',
        title: {es: 'Inflación en Europa (IPCA)', en: 'Inflation in Europe (HICP)'},
        description: {
            es: 'Tasa de variación media anual del índice de precios de consumo armonizado, por país.',
            en: 'Annual average rate of change of the harmonised index of consumer prices, by country.',
        },
        frequency: {es: 'Anual, desde 2010', en: 'Annual, since 2010'},
        valueName: {es: 'Inflación anual (%)', en: 'Annual inflation (%)'},
        aggregation: 'avg',
        request: {
            source: 'eurostat',
            dataset: 'prc_hicp_aind',
            filters: {unit: 'RCH_A_AVG', coicop: 'CP00'},
            since: '2010',
        },
    },
    {
        id: 'eurostat-population',
        provider: 'Eurostat',
        title: {es: 'Población de los países europeos', en: 'Population of European countries'},
        description: {
            es: 'Población a 1 de enero por país. Los agregados (UE, zona euro) se distinguen en "Tipo de territorio".',
            en: 'Population on 1 January by country. Aggregates (EU, euro area) are marked in "Territory type".',
        },
        frequency: {es: 'Anual, desde 2010', en: 'Annual, since 2010'},
        valueName: {es: 'Población', en: 'Population'},
        aggregation: 'sum',
        request: {
            source: 'eurostat',
            dataset: 'demo_pjan',
            filters: {age: 'TOTAL', sex: 'T'},
            since: '2010',
        },
    },
    {
        id: 'ecb-exchange-rates',
        provider: 'ECB',
        title: {es: 'Tipos de cambio del euro (BCE)', en: 'Euro exchange rates (ECB)'},
        description: {
            es: 'Tipos de cambio de referencia diarios del Banco Central Europeo: unidades de cada moneda por 1 euro.',
            en: 'Daily euro reference exchange rates of the European Central Bank: units of each currency per euro.',
        },
        frequency: {es: 'Diaria, desde 2018', en: 'Daily, since 2018'},
        valueName: {es: 'Unidades por 1 EUR', en: 'Units per 1 EUR'},
        aggregation: 'avg',
        request: {source: 'ecb', currencies: Object.keys(CURRENCIES), since: '2018-01-01'},
    },
];

const FETCH_TIMEOUT_MS = 90000;

async function fetchText(url: string) {
    let response: globalThis.Response;

    try {
        response = await fetch(url, {
            headers: {accept: 'application/json, text/csv;q=0.9, */*;q=0.5'},
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
    } catch (error) {
        throw new SumgreyError(
            502,
            'OPEN_DATA_UNREACHABLE',
            `Could not reach ${new URL(url).host}: ${(error as Error).message}`,
        );
    }

    const text = await response.text();

    if (!response.ok) {
        throw new SumgreyError(
            502,
            'OPEN_DATA_ERROR',
            `${new URL(url).host} answered ${response.status}: ${text.slice(0, 300)}`,
        );
    }

    return text;
}

function parseJson<T>(text: string, source: string): T {
    try {
        return JSON.parse(text) as T;
    } catch {
        throw new SumgreyError(502, 'OPEN_DATA_ERROR', `${source} returned an invalid answer`);
    }
}

// Columns built row by row; the ones with a single value across the whole table are dropped
// at the end (they carry no information and clutter the dataset).
class TableBuilder {
    private columns: {name: string; type: UploadColumn['type']; keep?: boolean}[] = [];
    private rows: Record<string, UploadValue>[] = [];

    column(name: string, type: UploadColumn['type'], keep = false) {
        const existing = this.columns.find((column) => column.name === name);

        if (existing) {
            existing.keep = existing.keep || keep;
        } else {
            this.columns.push({name, type, keep});
        }
    }

    add(row: Record<string, UploadValue>) {
        this.rows.push(row);

        if (this.rows.length > MAX_IMPORT_ROWS) {
            throw new SumgreyError(
                400,
                'TOO_MANY_ROWS',
                `More than ${MAX_IMPORT_ROWS} rows: narrow the request with filters or fewer periods`,
            );
        }
    }

    build(dependents: Record<string, string[]> = {}) {
        const dropped = new Set<string>();

        this.columns.forEach((column) => {
            if (column.keep) {
                return;
            }

            const values = new Set(this.rows.map((row) => row[column.name] ?? null));

            if (values.size <= 1) {
                dropped.add(column.name);
                (dependents[column.name] ?? []).forEach((name) => dropped.add(name));
            }
        });

        const columns = this.columns.filter((column) => !dropped.has(column.name));

        return {
            columns: columns.map(({name, type}) => ({name, type})),
            rows: this.rows.map((row) => columns.map((column) => row[column.name] ?? null)),
        };
    }
}

const TEXT = {
    territory: {es: 'Territorio', en: 'Territory'},
    code: {es: 'Código', en: 'Code'},
    territoryType: {es: 'Tipo de territorio', en: 'Territory type'},
    territoryLevel: {es: 'Nivel territorial', en: 'Territory level'},
    country: {es: 'País', en: 'Country'},
    aggregate: {es: 'Agregado', en: 'Aggregate'},
    coordinates: {es: 'Coordenadas', en: 'Coordinates'},
    date: {es: 'Fecha', en: 'Date'},
    age: {es: 'Edad', en: 'Age'},
    unit: {es: 'Unidad', en: 'Unit'},
    currency: {es: 'Moneda', en: 'Currency'},
    currencyCode: {es: 'Código de moneda', en: 'Currency code'},
};

// --- INE (Instituto Nacional de Estadística) ---

type IneSeries = {
    COD: string;
    Nombre: string;
    T3_Unidad?: string;
    MetaData?: {T3_Variable: string; Nombre: string; Codigo?: string}[];
    Data?: {Fecha: string | number; Valor: number | null}[];
};

// "Total Nacional" is a territory, "Nacionalidad" is not
const INE_GEO_RE =
    /provincia|province|comunidad|communit|\bnacional\b|\bnational\b|territori|municipio|municipalit|\bislas?\b|\bislands?\b/i;
const INE_AGE_RE = /edad|\bage\b/i;

function getIneDate(value: string | number) {
    if (typeof value === 'number') {
        // midnight in Madrid, sent as UTC: move to midday before taking the date
        return new Date(value + 12 * 3600 * 1000).toISOString().slice(0, 10);
    }

    return String(value).slice(0, 10);
}

const INE_LEVELS: [RegExp, Localized][] = [
    [/provincia|province/i, {es: 'Provincia', en: 'Province'}],
    [/comunidad|communit/i, {es: 'Comunidad autónoma', en: 'Autonomous community'}],
    [/municipio|municipalit/i, {es: 'Municipio', en: 'Municipality'}],
    [/\bislas?\b|\bislands?\b/i, {es: 'Isla', en: 'Island'}],
];

// lets charts and the assistant avoid adding a national total to its own regions
function getIneLevel(variable: string, lang: Lang) {
    const level = INE_LEVELS.find(([re]) => re.test(variable));

    if (level) {
        return level[1][lang];
    }

    return lang === 'es' ? 'Nacional' : 'National';
}

function getInePoint(variable: string, code?: string) {
    if (!code) {
        return null;
    }

    if (/provincia|province/i.test(variable)) {
        return formatPoint(PROVINCE_POINTS[code]);
    }

    if (/comunidad|communit/i.test(variable)) {
        return formatPoint(COMMUNITY_POINTS[code]);
    }

    return null;
}

async function fetchIne(request: IneSource, lang: Lang, preset?: OpenDataPreset) {
    if (!/^\d{1,8}$/.test(request.tableId)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'The INE table id is a number, e.g. 50902');
    }

    if (request.filter && !/^\d+:\d+$/.test(request.filter)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'The INE filter looks like 356:15668');
    }

    const periods = Math.min(Math.max(Number(request.periods) || 24, 1), 600);
    const url =
        `https://servicios.ine.es/wstempus/js/${lang === 'es' ? 'ES' : 'EN'}/DATOS_TABLA/` +
        `${request.tableId}?nult=${periods}&tip=AM` +
        (request.filter ? `&tv=${request.filter}` : '');

    const data = parseJson<IneSeries[] | {status?: string}>(await fetchText(url), 'INE');

    if (!Array.isArray(data)) {
        const status = data?.status || 'no data';
        throw new SumgreyError(
            400,
            'OPEN_DATA_ERROR',
            /volumen/i.test(status)
                ? 'INE: the table is too large to download whole; ask for fewer periods or use a filter'
                : `INE: ${status}`,
        );
    }

    if (!data.length) {
        throw new SumgreyError(404, 'OPEN_DATA_EMPTY', `INE table ${request.tableId} has no data`);
    }

    const table = new TableBuilder();
    const valueName = preset?.valueName[lang] ?? (lang === 'es' ? 'Valor' : 'Value');
    const territory = TEXT.territory[lang];
    const code = `${TEXT.code[lang]} INE`;
    const coordinates = TEXT.coordinates[lang];
    let hasPoints = false;

    data.forEach((series) => {
        const dims: Record<string, UploadValue> = {};

        (series.MetaData ?? []).forEach((meta) => {
            const variable = meta.T3_Variable;

            if (INE_GEO_RE.test(variable)) {
                table.column(territory, 'string');
                table.column(code, 'string');
                table.column(TEXT.territoryLevel[lang], 'string');
                dims[territory] = meta.Nombre;
                dims[code] = meta.Codigo || null;
                dims[TEXT.territoryLevel[lang]] = getIneLevel(variable, lang);

                const point = getInePoint(variable, meta.Codigo);
                if (point) {
                    hasPoints = true;
                    dims[coordinates] = point;
                }
                return;
            }

            const name = INE_AGE_RE.test(variable) ? TEXT.age[lang] : variable.trim();
            table.column(name, 'string');
            dims[name] = meta.Nombre;
        });

        if (series.T3_Unidad) {
            table.column(TEXT.unit[lang], 'string');
            dims[TEXT.unit[lang]] = series.T3_Unidad.trim();
        }

        (series.Data ?? []).forEach((point) => {
            table.add({
                ...dims,
                [TEXT.date[lang]]: getIneDate(point.Fecha),
                [valueName]: point.Valor ?? null,
            });
        });
    });

    if (hasPoints) {
        table.column(coordinates, 'string');
    }
    table.column(TEXT.date[lang], 'date', true);
    table.column(valueName, 'float', true);

    const built = table.build({[territory]: [code, coordinates, TEXT.territoryLevel[lang]]});

    return {
        ...built,
        title: preset?.title[lang] ?? `INE ${request.tableId}`,
        fields: getFieldHints(built.columns, {valueName, coordinates, preset}),
        source: url,
    };
}

// --- Eurostat (JSON-stat 2.0) ---

type JsonStat = {
    label?: string;
    id: string[];
    size: number[];
    value: Record<string, number | null> | (number | null)[];
    dimension: Record<
        string,
        {
            label?: string;
            category: {index: Record<string, number> | string[]; label?: Record<string, string>};
        }
    >;
    error?: {label?: string} | {label?: string}[];
};

const EUROSTAT_DIMENSIONS: Record<string, Localized> = {
    unit: {es: 'Unidad', en: 'Unit'},
    sex: {es: 'Sexo', en: 'Sex'},
    age: {es: 'Edad', en: 'Age'},
    na_item: {es: 'Indicador', en: 'Indicator'},
    coicop: {es: 'Categoría de gasto', en: 'Spending category'},
    s_adj: {es: 'Ajuste estacional', en: 'Seasonal adjustment'},
    indic: {es: 'Indicador', en: 'Indicator'},
    citizen: {es: 'Nacionalidad', en: 'Citizenship'},
    isced11: {es: 'Nivel educativo', en: 'Education level'},
    nace_r2: {es: 'Sector (NACE)', en: 'Sector (NACE)'},
};

function getEurostatDate(period: string) {
    let match = /^(\d{4})$/.exec(period);
    if (match) {
        return `${match[1]}-01-01`;
    }

    match = /^(\d{4})-(\d{2})$/.exec(period) || /^(\d{4})M(\d{2})$/.exec(period);
    if (match) {
        return `${match[1]}-${match[2]}-01`;
    }

    match = /^(\d{4})-?Q([1-4])$/.exec(period);
    if (match) {
        return `${match[1]}-${String((Number(match[2]) - 1) * 3 + 1).padStart(2, '0')}-01`;
    }

    match = /^(\d{4})-?S([12])$/.exec(period);
    if (match) {
        return `${match[1]}-${match[2] === '1' ? '01' : '07'}-01`;
    }

    match = /^(\d{4}-\d{2}-\d{2})$/.exec(period);

    return match ? match[1] : null;
}

function getTerritoryName(geoCode: string, label: string, lang: Lang) {
    const country = COUNTRIES[geoCode];

    if (country) {
        return country[lang];
    }

    if (lang === 'es') {
        const members = /(\d+)/.exec(geoCode)?.[1];
        if (geoCode.startsWith('EU')) {
            return members ? `Unión Europea (${members})` : 'Unión Europea';
        }
        if (geoCode.startsWith('EA')) {
            return members ? `Zona euro (${members})` : 'Zona euro';
        }
    }

    return label;
}

function getCategoryCodes(index: Record<string, number> | string[]) {
    if (Array.isArray(index)) {
        return index;
    }

    const codes: string[] = [];
    Object.entries(index).forEach(([key, position]) => {
        codes[position] = key;
    });

    return codes;
}

async function fetchEurostat(request: EurostatSource, lang: Lang, preset?: OpenDataPreset) {
    if (!/^[A-Za-z0-9_]{2,40}$/.test(request.dataset)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'The Eurostat dataset code looks like une_rt_a');
    }

    const query = new URLSearchParams({format: 'JSON', lang: 'EN'});

    Object.entries(request.filters ?? {}).forEach(([key, value]) => {
        if (!/^[A-Za-z0-9_]{1,30}$/.test(key)) {
            throw new SumgreyError(400, 'BAD_REQUEST', `Invalid Eurostat filter: ${key}`);
        }

        String(value)
            .split(/[+,]/)
            .map((item) => item.trim())
            .filter(Boolean)
            .forEach((item) => {
                if (!/^[A-Za-z0-9_\-.]{1,40}$/.test(item)) {
                    throw new SumgreyError(400, 'BAD_REQUEST', `Invalid Eurostat value: ${item}`);
                }
                query.append(key, item);
            });
    });

    if (request.since) {
        if (!/^\d{4}$|^\d{4}-\d{2}$|^\d{4}-?[QS]\d$/.test(request.since)) {
            throw new SumgreyError(
                400,
                'BAD_REQUEST',
                'The start period looks like 2015 or 2015-01',
            );
        }
        query.set('sinceTimePeriod', request.since);
    }

    const url = `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${request.dataset}?${query}`;
    const data = parseJson<JsonStat>(await fetchText(url), 'Eurostat');

    if (data.error || !data.id) {
        const error = Array.isArray(data.error) ? data.error[0] : data.error;
        throw new SumgreyError(400, 'OPEN_DATA_ERROR', `Eurostat: ${error?.label || 'no data'}`);
    }

    const total = data.size.reduce((product, size) => product * size, 1);
    if (!total) {
        throw new SumgreyError(404, 'OPEN_DATA_EMPTY', 'Eurostat returned no data for this filter');
    }

    const codes = data.id.map((dimension) =>
        getCategoryCodes(data.dimension[dimension].category.index),
    );
    const strides = data.size.map((_, position) =>
        data.size.slice(position + 1).reduce((product, size) => product * size, 1),
    );

    const table = new TableBuilder();
    const valueName = preset?.valueName[lang] ?? (lang === 'es' ? 'Valor' : 'Value');
    const territory = TEXT.territory[lang];
    const code = TEXT.code[lang];
    const territoryType = TEXT.territoryType[lang];
    const coordinates = TEXT.coordinates[lang];
    let hasPoints = false;

    const columnNames = data.id.map((dimension) => {
        if (dimension === 'geo' || dimension === 'time' || dimension === 'freq') {
            return dimension;
        }

        return (
            EUROSTAT_DIMENSIONS[dimension]?.[lang] ?? data.dimension[dimension].label ?? dimension
        );
    });

    columnNames.forEach((name) => {
        if (name === 'geo') {
            table.column(territory, 'string');
            table.column(code, 'string');
            table.column(territoryType, 'string');
        } else if (name !== 'time' && name !== 'freq') {
            table.column(name, 'string');
        }
    });

    const entries: [number, number | null][] = Array.isArray(data.value)
        ? data.value.map((value, index) => [index, value])
        : Object.entries(data.value).map(([index, value]) => [Number(index), value]);

    entries.forEach(([index, value]) => {
        const row: Record<string, UploadValue> = {[valueName]: value ?? null};

        data.id.forEach((dimension, position) => {
            const categoryCode =
                codes[position][Math.floor(index / strides[position]) % data.size[position]];
            const label = data.dimension[dimension].category.label?.[categoryCode] ?? categoryCode;

            if (dimension === 'geo') {
                const point = formatPoint(COUNTRIES[categoryCode]?.point);
                row[territory] = getTerritoryName(categoryCode, label, lang);
                row[code] = categoryCode;
                row[territoryType] = /^(EU|EA|EEA|EFTA)/.test(categoryCode)
                    ? TEXT.aggregate[lang]
                    : TEXT.country[lang];
                if (point) {
                    hasPoints = true;
                    row[coordinates] = point;
                }
            } else if (dimension === 'time') {
                row[TEXT.date[lang]] = getEurostatDate(categoryCode);
            } else if (dimension !== 'freq') {
                row[columnNames[position]] = label;
            }
        });

        table.add(row);
    });

    if (hasPoints) {
        table.column(coordinates, 'string');
    }
    table.column(TEXT.date[lang], 'date', true);
    table.column(valueName, 'float', true);

    const built = table.build({[territory]: [code, territoryType, coordinates]});

    return {
        ...built,
        title: preset?.title[lang] ?? `Eurostat ${request.dataset}: ${data.label ?? ''}`.trim(),
        fields: getFieldHints(built.columns, {valueName, coordinates, preset}),
        source: url,
    };
}

// --- ECB exchange rates (CSV) ---

function parseCsvLine(line: string) {
    const values: string[] = [];
    let current = '';
    let quoted = false;

    for (let index = 0; index < line.length; index++) {
        const char = line[index];

        if (quoted) {
            if (char === '"' && line[index + 1] === '"') {
                current += '"';
                index++;
            } else if (char === '"') {
                quoted = false;
            } else {
                current += char;
            }
        } else if (char === '"') {
            quoted = true;
        } else if (char === ',') {
            values.push(current);
            current = '';
        } else {
            current += char;
        }
    }

    values.push(current);

    return values;
}

async function fetchEcb(request: EcbSource, lang: Lang, preset?: OpenDataPreset) {
    const currencies = request.currencies.filter((currency) => /^[A-Z]{3}$/.test(currency));

    if (!currencies.length || !/^\d{4}-\d{2}-\d{2}$/.test(request.since)) {
        throw new SumgreyError(400, 'BAD_REQUEST', 'Invalid exchange rate request');
    }

    const url =
        `https://data-api.ecb.europa.eu/service/data/EXR/D.${currencies.join('+')}.EUR.SP00.A` +
        `?format=csvdata&startPeriod=${request.since}`;
    const lines = (await fetchText(url)).split(/\r?\n/).filter(Boolean);
    const header = parseCsvLine(lines[0] ?? '');
    const currencyIndex = header.indexOf('CURRENCY');
    const dateIndex = header.indexOf('TIME_PERIOD');
    const valueIndex = header.indexOf('OBS_VALUE');

    if (currencyIndex < 0 || dateIndex < 0 || valueIndex < 0) {
        throw new SumgreyError(502, 'OPEN_DATA_ERROR', 'ECB returned an unexpected format');
    }

    const valueName =
        preset?.valueName[lang] ?? (lang === 'es' ? 'Unidades por 1 EUR' : 'Units per 1 EUR');
    const table = new TableBuilder();
    table.column(TEXT.currency[lang], 'string', true);
    table.column(TEXT.currencyCode[lang], 'string', true);
    table.column(TEXT.date[lang], 'date', true);
    table.column(valueName, 'float', true);

    lines.slice(1).forEach((line) => {
        const values = parseCsvLine(line);
        const currency = values[currencyIndex];
        const value = Number(values[valueIndex]);

        table.add({
            [TEXT.currency[lang]]: CURRENCIES[currency]?.[lang] ?? currency,
            [TEXT.currencyCode[lang]]: currency,
            [TEXT.date[lang]]: values[dateIndex],
            [valueName]: values[valueIndex] === '' || !Number.isFinite(value) ? null : value,
        });
    });

    const built = table.build();

    return {
        ...built,
        title:
            preset?.title[lang] ??
            (lang === 'es' ? 'Tipos de cambio del euro' : 'Euro exchange rates'),
        fields: getFieldHints(built.columns, {valueName, coordinates: '', preset}),
        source: url,
    };
}

function getFieldHints(
    columns: UploadColumn[],
    {
        valueName,
        coordinates,
        preset,
    }: {valueName: string; coordinates: string; preset?: OpenDataPreset},
): DatasetFieldHint[] {
    const hints: DatasetFieldHint[] = [];

    if (columns.some((column) => column.name === valueName)) {
        hints.push({name: valueName, aggregation: preset?.aggregation ?? 'avg'});
    }

    if (coordinates && columns.some((column) => column.name === coordinates)) {
        hints.push({name: coordinates, cast: 'geopoint'});
    }

    return hints;
}

export type OpenDataRequest =
    | {preset: string}
    | {source: 'ine'; tableId: string; periods?: number; filter?: string; title?: string}
    | {
          source: 'eurostat';
          dataset: string;
          filters?: Record<string, string>;
          since?: string;
          title?: string;
      };

export function getOpenDataCatalog(lang: Lang) {
    return OPEN_DATA_PRESETS.map((preset) => ({
        id: preset.id,
        provider: preset.provider === 'ECB' && lang === 'es' ? 'BCE' : preset.provider,
        title: preset.title[lang],
        description: preset.description[lang],
        frequency: preset.frequency[lang],
    }));
}

export async function fetchOpenData(request: OpenDataRequest, lang: Lang): Promise<OpenDataTable> {
    if ('preset' in request) {
        const preset = OPEN_DATA_PRESETS.find((item) => item.id === request.preset);

        if (!preset) {
            throw new SumgreyError(404, 'NOT_FOUND', `Unknown open data set: ${request.preset}`);
        }

        switch (preset.request.source) {
            case 'ine':
                return fetchIne(preset.request, lang, preset);
            case 'eurostat':
                return fetchEurostat(preset.request, lang, preset);
            default:
                return fetchEcb(preset.request, lang, preset);
        }
    }

    const result =
        request.source === 'ine'
            ? await fetchIne(request, lang)
            : await fetchEurostat(request, lang);

    return request.title ? {...result, title: request.title} : result;
}
