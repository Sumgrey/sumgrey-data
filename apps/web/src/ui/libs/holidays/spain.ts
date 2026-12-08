import type {ChartKitHolidays} from 'ui/store/toolkit/chartkit/types';

// Spanish national holidays (common to every autonomous community) and weekends, computed locally
// so that charts can highlight them without calling any external service.
export const SPAIN_HOLIDAYS_REGION = 'es';

const FIRST_YEAR = 2000;
const YEARS_AHEAD = 10;

const FIXED_HOLIDAYS: Array<[month: number, day: number, name: string]> = [
    [1, 1, 'Año Nuevo'],
    [1, 6, 'Epifanía del Señor'],
    [5, 1, 'Fiesta del Trabajo'],
    [8, 15, 'Asunción de la Virgen'],
    [10, 12, 'Fiesta Nacional de España'],
    [11, 1, 'Todos los Santos'],
    [12, 6, 'Día de la Constitución'],
    [12, 8, 'Inmaculada Concepción'],
    [12, 25, 'Navidad'],
];

function toKey(date: Date) {
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');

    return `${date.getUTCFullYear()}${month}${day}`;
}

// Easter Sunday (Gregorian calendar, anonymous algorithm)
export function getEasterSunday(year: number) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;

    return new Date(Date.UTC(year, month - 1, day));
}

export function getSpainNationalHolidays(year: number): Record<string, string> {
    const result: Record<string, string> = {};

    FIXED_HOLIDAYS.forEach(([month, day, name]) => {
        result[toKey(new Date(Date.UTC(year, month - 1, day)))] = name;
    });

    const goodFriday = getEasterSunday(year);
    goodFriday.setUTCDate(goodFriday.getUTCDate() - 2);
    result[toKey(goodFriday)] = 'Viernes Santo';

    return result;
}

function getWeekends(year: number): Record<string, string> {
    const result: Record<string, string> = {};
    const date = new Date(Date.UTC(year, 0, 1));

    while (date.getUTCFullYear() === year) {
        const weekDay = date.getUTCDay();
        if (weekDay === 0 || weekDay === 6) {
            result[toKey(date)] = weekDay === 0 ? 'Domingo' : 'Sábado';
        }
        date.setUTCDate(date.getUTCDate() + 1);
    }

    return result;
}

let cache: ChartKitHolidays | undefined;

export function getSpainChartkitHolidays(): ChartKitHolidays {
    if (cache) {
        return cache;
    }

    const holiday: Record<string, string> = {};
    const weekend: Record<string, string> = {};
    const lastYear = new Date().getUTCFullYear() + YEARS_AHEAD;

    for (let year = FIRST_YEAR; year <= lastYear; year++) {
        Object.assign(holiday, getSpainNationalHolidays(year));
        Object.assign(weekend, getWeekends(year));
    }

    cache = {
        holiday: {[SPAIN_HOLIDAYS_REGION]: holiday},
        weekend: {[SPAIN_HOLIDAYS_REGION]: weekend},
    };

    return cache;
}
