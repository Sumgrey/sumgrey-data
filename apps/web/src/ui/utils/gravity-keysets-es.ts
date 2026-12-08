// Spanish texts for the built-in strings of the Gravity UI component libraries
// (@gravity-ui/uikit, date-components, components, dashkit), which only ship English and Russian.
// Keys and keyset names must match the libraries' own `en.json` files; anything missing here
// falls back to English (uikit's fallbackLang).

const lastN = (singular: string, plural: string) => [
    `Último {{count}} ${singular}`,
    `Últimos {{count}} ${plural}`,
    `Últimos {{count}} ${plural}`,
];

export const GRAVITY_KEYSETS_ES = {
    ActionsPanel: {
        label_close: 'Cerrar',
        label_more: 'Mostrar más',
    },
    Alert: {
        label_close: 'Cerrar',
    },
    AvatarStack: {
        more: ['y {{count}} más', 'y {{count}} más', 'y {{count}} más'],
    },
    Breadcrumbs: {
        label_more: 'Mostrar más',
    },
    ClipboardButton: {
        startCopy: 'Copiar',
        endCopy: 'Copiado',
    },
    DefinitionList: {
        label_note: 'Nota',
    },
    Dialog: {
        close: 'Cerrar diálogo',
    },
    FilePreview: {
        'label_image-preview-error': 'No se pudo cargar la imagen',
    },
    Modal: {
        close: 'Cerrar',
    },
    NumberInput: {
        label_increment: 'Aumentar',
        label_decrement: 'Disminuir',
    },
    Pagination: {
        button_previous: 'Anterior',
        button_next: 'Siguiente',
        button_first: 'Primera',
        'label_input-placeholder': 'Página n.º',
        'label_page-of': 'de',
        label_select_size: 'Elegir tamaño de página',
    },
    PasswordInput: {
        'label_show-password': 'Mostrar contraseña',
        'label_hide-password': 'Ocultar contraseña',
    },
    PinInput: {
        'label_one-of': '{{number}} de {{count}}, ',
    },
    Popup: {
        close: 'Cerrar',
    },
    Select: {
        label_clear: 'Borrar',
        'label_show-error-info': 'Mostrar el detalle del error',
        label_filter: 'Filtrar',
    },
    Table: {
        label_empty: 'Sin datos',
        'label-actions': 'Acciones',
        'label-row-select': 'Seleccionar',
    },
    TableColumnSetup: {
        button_switcher: 'Columnas',
    },
    TableColumnSetupInner: {
        button_apply: 'Aplicar',
        button_reset: 'Restablecer',
        button_switcher: 'Columnas',
    },
    Toaster: {
        'label_close-button': 'Cerrar',
    },
    withTableSettings: {
        label_settings: 'Ajustes de la tabla',
    },
    'lab/Breadcrumbs': {
        breadcrumbs: 'Ruta de navegación',
        label_more: 'Mostrar más',
    },
    'g-clear-button': {
        'label_clear-button': 'Borrar',
    },
    'g-user-label': {
        'label_remove-button': 'Quitar',
    },
    dashkit: {
        button_retry: 'Reintentar',
        'label_render-markdown-error': 'Error al procesar el Markdown',
        label_settings: 'Ajustes',
        'label_more-options': 'Más opciones',
        label_copy: 'Copiar',
        label_delete: 'Eliminar',
        label_error: 'Error',
    },
    'g-date-calendar': {
        Previous: 'Anterior',
        Next: 'Siguiente',
        'Switch to months view': 'Ver meses',
        'Switch to quarters view': 'Ver trimestres',
        'Switch to years view': 'Ver años',
    },
    'g-date-date-field': {
        year_placeholder: 'A',
        quarter_placeholder: 'T',
        month_placeholder: 'M',
        weekday_placeholder: 'S',
        day_placeholder: 'D',
        hour_placeholder: 'h',
        minute_placeholder: 'm',
        second_placeholder: 's',
        dayPeriod_placeholder: 'aa',
    },
    'g-date-date-picker': {
        Calendar: 'Calendario',
    },
    'g-date-range-date-selection': {
        Range: 'Intervalo',
        'Start of range': 'Inicio del intervalo',
        'End of range': 'Fin del intervalo',
        'Increase range': 'Ampliar intervalo',
        'Decrease range': 'Reducir intervalo',
    },
    'g-date-relative-date-picker': {
        Calendar: 'Calendario',
        'Formula input mode': 'Introducir con fórmula',
    },
    'g-date-relative-range-date-picker': {
        '"From"': '«Desde»',
        '"From" is required.': '«Desde» es obligatorio.',
        '"To"': '«Hasta»',
        '"To" is required.': '«Hasta» es obligatorio.',
        '"From" can\'t be after "To".': '«Desde» no puede ser posterior a «Hasta».',
        to: 'a',
    },
    'g-date-relative-range-date-picker-control': {
        'Range date picker': 'Selector de intervalo de fechas',
    },
    'g-date-relative-range-date-picker-dialog': {
        'Value is incorrect.': 'El valor no es válido.',
        'Value is required.': 'El valor es obligatorio.',
        '"From" can\'t be after "To".': '«Desde» no puede ser posterior a «Hasta».',
        From: 'Desde',
        To: 'Hasta',
        Apply: 'Aplicar',
        'Select the interval': 'Elige el intervalo',
    },
    'g-date-relative-range-date-picker-presets': {
        'Last 5 minutes': 'Últimos 5 minutos',
        'Last 15 minutes': 'Últimos 15 minutos',
        'Last 30 minutes': 'Últimos 30 minutos',
        'Last hour': 'Última hora',
        'Last 3 hours': 'Últimas 3 horas',
        'Last 6 hours': 'Últimas 6 horas',
        'Last 12 hours': 'Últimas 12 horas',
        'Last day': 'Último día',
        'Last 3 days': 'Últimos 3 días',
        'Last week': 'Última semana',
        'Last month': 'Último mes',
        'Last 3 months': 'Últimos 3 meses',
        'Last 6 months': 'Últimos 6 meses',
        'Last year': 'Último año',
        'Last 3 years': 'Últimos 3 años',
        Today: 'Hoy',
        Yesterday: 'Ayer',
        'Day before yesterday': 'Anteayer',
        'This week': 'Esta semana',
        'This month': 'Este mes',
        'This year': 'Este año',
        'From start of day': 'Desde el inicio del día',
        'From start of week': 'Desde el inicio de la semana',
        'From start of month': 'Desde el inicio del mes',
        'From start of year': 'Desde el inicio del año',
        'Previous month': 'Mes anterior',
        'Last second': 'Último segundo',
        'Last minute': 'Último minuto',
        'Last {count} second': lastN('segundo', 'segundos'),
        'Last {count} minute': lastN('minuto', 'minutos'),
        'Last {count} hour': [
            'Última {{count}} hora',
            'Últimas {{count}} horas',
            'Últimas {{count}} horas',
        ],
        'Last {count} day': lastN('día', 'días'),
        'Last {count} week': [
            'Última {{count}} semana',
            'Últimas {{count}} semanas',
            'Últimas {{count}} semanas',
        ],
        'Last {count} month': lastN('mes', 'meses'),
        'Last {count} year': lastN('año', 'años'),
        Main: 'Principales',
        Other: 'Otros',
        Range: 'Intervalo',
        From: 'Desde',
        To: 'Hasta',
    },
    'g-date-relative-range-date-picker-zones': {
        default: 'Predeterminada',
        system: 'Hora del navegador',
    },
    'g-date-validation': {
        'Value must be {minValue} or later.': '{{value}} debe ser {{minValue}} o posterior.',
        'Value must be {maxValue} or earlier.': '{{value}} debe ser {{maxValue}} o anterior.',
        'Selected date unavailable.': 'La fecha elegida no está disponible.',
        'Value is required.': '{{value}} es obligatorio.',
    },
    'gc-adaptive-tabs': {
        label_more: '{{count}} más',
    },
    'gc-form-row': {
        'label_required-field': '(campo obligatorio)',
    },
    'gc-item-selector': {
        'button_select-all': 'Seleccionar todo',
        'button_deselect-all': 'Borrar',
        button_select: 'Seleccionar',
        label_selected: 'Seleccionados',
        placeholder_search: 'Buscar',
    },
};
