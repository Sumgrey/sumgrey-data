import {I18n, lang} from 'i18n';

const i18n = I18n.keyset('component.formula-errors');

type Key = Parameters<typeof i18n>[0];
type Params = Record<string, string>;
type Rule = {
    pattern: RegExp;
    translate: (match: RegExpExecArray) => string;
};

// Formula errors come from the backend as plain English text (they are not part of its gettext
// catalogs). Each rule matches one backend message template, see services/backend/lib/dl_formula
// and dl_query_processing. Messages without a rule are shown as they are.
const simple = (pattern: RegExp, key: Key, names: string[] = []): Rule => ({
    pattern,
    translate: (match) => {
        const params: Params = {};
        names.forEach((name, index) => {
            params[name] = match[index + 1];
        });
        return i18n(key, params);
    },
});

const ARG_TYPES_KEYS: Record<string, Key> = {
    function: 'label_invalid-arg-types-function',
    operator: 'label_invalid-arg-types-operator',
    'window function': 'label_invalid-arg-types-window-function',
    'window operator': 'label_invalid-arg-types-window-operator',
};

const CLAUSE_KEYS: Record<string, Key> = {
    Grouping: 'label_clause-grouping',
    'Level-of-detail': 'label_clause-lod',
};

const RULES: Rule[] = [
    {
        pattern: /^Unknown (\d+)-argument function or operator (.+)$/,
        translate: ([, count, name]) =>
            count === '1'
                ? i18n('label_unknown-function-one', {name})
                : i18n('label_unknown-function-other', {count, name}),
    },
    simple(/^Unknown field found in formula: (.+)$/, 'label_unknown-field', ['name']),
    simple(
        /^Data type inference error: unknown field: (.+)$/,
        'label_type-inference-unknown-field',
        ['name'],
    ),
    simple(
        /^Function "(.+?)" is not implemented for (.+?) dialect and given arguments \((.*)\)$/,
        'label_function-not-implemented',
        ['name', 'dialect', 'types'],
    ),
    {
        pattern:
            /^Invalid argument types for ((?:window )?(?:function|operator)) (.+?); dialect: (.*?); types: \((.*)\); +(?:the (?:window )?(?:function|operator) is only defined for (other databases)|no such (?:window )?(?:function|operator) currently exists)\.$/,
        translate: ([, what, name, dialect, types, otherDatabases]) =>
            [
                i18n(ARG_TYPES_KEYS[what], {name}),
                i18n('label_invalid-arg-types-details', {dialect, types}),
                otherDatabases
                    ? i18n('label_invalid-arg-types-other-databases')
                    : i18n('label_invalid-arg-types-none'),
            ].join('; ') + '.',
    },
    simple(
        /^Invalid quantile value: value must be greater than 0$/,
        'label_quantile-greater-than-zero',
    ),
    simple(/^Invalid quantile value: value must be less than 1$/, 'label_quantile-less-than-one'),
    simple(/^Invalid interval type: '(.*)'$/, 'label_invalid-interval-type', ['type']),
    simple(/^Unknown time unit$/, 'label_unknown-time-unit'),
    simple(
        /^Native data type (.+?) is not supported by function (.+)$/,
        'label_native-type-not-supported',
        ['type', 'name'],
    ),
    simple(/^Data type (.+?) is not supported by function (.+)$/, 'label_type-not-supported', [
        'type',
        'name',
    ]),
    simple(/^Invalid value for direction parameter$/, 'label_invalid-direction'),
    simple(/^Invalid comparison with NULL \(use `<expr> IS \[NOT\] NULL`\)$/, 'label_null-comparison'),
    simple(/^Invalid number of arguments for (CASE|IF): (\d+)$/, 'label_invalid-arg-count', [
        'name',
        'count',
    ]),
    simple(/^Unknown dimension for window$/, 'label_unknown-window-dimension'),
    simple(/^Empty formula( is invalid)?$/, 'label_empty-formula'),
    simple(/^Failed to parse formula: unexpected token$/, 'label_unexpected-token'),
    simple(/^Failed to parse: unexpected end of formula$/, 'label_unexpected-end'),
    simple(/^Failed to parse formula: maximum recursion depth exceeded$/, 'label_recursion-depth'),
    simple(/^Invalid date value: (.*)$/, 'label_invalid-date', ['value']),
    simple(/^Invalid datetime value: (.*)$/, 'label_invalid-datetime', ['value']),
    {
        pattern:
            /^(Grouping|ORDER BY|Level-of-detail|IGNORE DIMENSIONS|BEFORE FILTER BY) clause is not supported by (window|non-window) function (.+)$/,
        translate: ([, clause, kind, name]) => {
            const clauseKey = CLAUSE_KEYS[clause];
            const clauseText = clauseKey ? i18n(clauseKey) : clause;
            return kind === 'window'
                ? i18n('label_clause-not-supported-window', {clause: clauseText, name})
                : i18n('label_clause-not-supported', {clause: clauseText, name});
        },
    },
    simple(/^Double aggregation is forbidden$/, 'label_double-aggregation'),
    simple(/^Inconsistent aggregation among operands$/, 'label_inconsistent-aggregation'),
    simple(
        /^Function's BEFORE FILTER BY clause refers to unknown field (.+)$/,
        'label_bfb-unknown-field',
        ['name'],
    ),
    simple(
        /^Window function (.+) has no aggregated expressions among its arguments$/,
        'label_window-without-aggregation',
        ['name'],
    ),
    simple(/^Nested window functions are not allowed$/, 'label_nested-window'),
    simple(
        /^Window function's BEFORE FILTER BY clause refers to a field that is neither an aggregation nor a dimension in the query\.$/,
        'label_window-bfb-unselected',
    ),
    simple(/^Unknown referenced source column: (.+)$/, 'label_unknown-source-column', ['name']),
    simple(/^Recursion detected in field$/, 'label_field-recursion'),
    simple(/^Unsupported type (.+?) for parameter (.+)$/, 'label_parameter-unsupported-type', [
        'type',
        'name',
    ]),
    simple(/^No value can be found for parameter field (.+)$/, 'label_parameter-no-value', [
        'name',
    ]),
    simple(
        /^Invalid parameter value (.+) for constraint (.+)$/,
        'label_parameter-invalid-constraint',
        ['value', 'constraint'],
    ),
    simple(/^Invalid parameter value (.+) for type (.+)$/, 'label_parameter-invalid-type', [
        'value',
        'type',
    ]),
    simple(/^Unknown type for column$/, 'label_unknown-column-type'),
    simple(/^Invalid literal value (.+) for type (.+)$/, 'label_invalid-literal', [
        'value',
        'type',
    ]),
    simple(
        /^Invalid top-level LOD dimension found in expression$/,
        'label_invalid-lod-dimension',
    ),
    simple(
        /^Inconsistent aggregation status among SELECT items\.$/,
        'label_inconsistent-select-aggregation',
    ),
    simple(/^Data source is not set for the dataset$/, 'label_no-data-source'),
    simple(/^No data sources have been defined$/, 'label_no-data-sources'),
    simple(/^Type conflict: \[(.*)\]$/, 'label_type-conflict', ['types']),
    simple(/^Relation requires at least one condition$/, 'label_relation-without-condition'),
    simple(
        /^Joining over aggregated expressions is not supported$/,
        'label_join-over-aggregation',
    ),
    simple(/^Filter references unknown field: (.+)$/, 'label_filter-unknown-field', ['name']),
];

/** Shows a backend formula error in the interface language (English messages pass through). */
export function translateFormulaError(message: string): string {
    if (lang === 'en' || !message) {
        return message;
    }

    for (const rule of RULES) {
        const match = rule.pattern.exec(message);

        if (match) {
            return rule.translate(match);
        }
    }

    return message;
}
