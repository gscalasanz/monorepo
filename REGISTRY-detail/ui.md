# REGISTRY-detail — UI (`apps/web/src/shared`)

Primitivas y helpers de UI compartidos entre features. Consumen **solo** tokens del contrato
(`apps/web/src/shared/styles/TOKENS-CONTRACT.md`). Importar por su ruta en `shared`, nunca duplicar.

## `cn` — `shared/lib/utils.ts`

Combina clases con `clsx` + `tailwind-merge`. Es el helper que esperan los componentes de ReUI.

## ReUI / shadcn vendorizado — `shared/components/reui/`

Instalado con `pnpm dlx shadcn@latest add` (style `base-nova`, `@base-ui/react`) y movido acá.
Primitivos: `button`, `input`, `label`, `textarea`, `select`, `combobox`, `checkbox`, `switch`,
`radio-group`, `field`, `input-group`, `dialog`, `alert-dialog`, `sheet`, `popover`, `tooltip`,
`dropdown-menu`, `tabs`, `card`, `separator`, `skeleton`, `spinner`, `table`, `calendar`, `sonner`.
ReUI: `data-grid/*` (TanStack Table **v9**; sin variantes dnd/virtual), `alert`, `badge`,
`icon-tile`, `timeline`. Parches (`PATCH Scout`): `sonner.tsx` usa `@/shared/theme` y tokens de
marca; overlays `bg-black/10` → `bg-ink/30`; un `!` por `noUncheckedIndexedAccess` en
`data-grid-cell-selection.tsx`. `time-picker` de ReUI descartado (no compila con TS strict): se usa
`<input type="time">` nativo. No usar estos archivos directo en features si hay un primitivo de
marca en `shared/components/ui` o un componente en `shared/components/{data,charts,feedback}`.

## `Button` — `shared/components/ui/button.tsx`

Botón de marca sobre el de ReUI. `variant`: `primary` (un CTA por vista) · `secondary` · `ghost` ·
`danger` · `danger-soft` · `link`. `size`: `md` (44px mobile / 38px desktop) · `sm` · `icon` ·
`icon-sm`. `loading` deshabilita y muestra spinner; `icon` antepone un ícono.

## Tema — `shared/theme/`

`useTheme()` → `{ mode, toggle }`; `setThemeMode`, `toggleThemeMode`, `initializeTheme`. Persiste
en `localStorage['scout-theme-preference']` (misma clave que Angular) y aplica `[data-theme]` en
`<html>`. `THEME_INIT_SCRIPT` va inline en `<head>` del root layout (sin flash).

## Notificaciones — `shared/notifications/`

`notify.success|error|warning|info(message)` (fachada de sonner; errores duran el doble).
`<AppToaster/>` va una vez en el root layout y además muestra los errores globales de `apiClient`.

## Confirmación — `shared/confirm/`

`confirmDialog.confirm({ title, message, confirmText?, destructive?, details?, warning? })` →
`Promise<boolean>`; `confirmDialog.confirmDelete(entidad)`; modo async con estados
(confirmar → procesando → éxito/error con pista): `confirmDialog.run({ ..., action })` y
`confirmDialog.runDelete(entidad, { action, warning? })` → `Promise<{ confirmed, error? }>`.
`<ConfirmDialogHost/>` va una vez en el root layout.
Si la acción falla con `saldo_insuficiente` (api), la fase de error lista por caja los últimos
egresos con link a su campamento/inscripción/evento (`saldo-insuficiente/`:
`saldoInsuficienteOf(error)`, `pertenenciaDe`, `SaldoInsuficienteDetails`). Gratis para todo
borrado que use `run`/`runDelete`.

## Layout — `shared/layout/`

`AppShell` (sidebar indigo colapsable ≥md; top bar + drawer + bottom-nav con "+" a nuevo
movimiento en mobile; el bottom-nav se oculta en rutas de formulario, `isFormRoute`),
`SessionGate` (bootstrap de sesión + guard; lo usa `app/(app)/layout.tsx`), `PageHeader`
(`title`, `subtitle`, `actions`, `backHref` = destino de respaldo del "Volver"), `ThemeToggle`, `NAV_GROUPS`, `PAGE_META`,
`pageMetaFor(pathname)`, `isActivePath`.

## Navegación — `shared/navigation/`

"Volver" que se comporta como la flecha atrás del navegador (no como una URL fija).
`NavigationTracker` (montado una vez en `app/(app)/layout.tsx`, dentro de `Suspense`) cuenta la
profundidad de navegación interna. `useGoBack(fallbackHref)` → `() => void`: `router.back()` si hay
historial interno, si no `router.push(fallbackHref)` (página abierta directo / recarga).
`BackLink { fallbackHref, children, className? }` es el `<a>` equivalente (ctrl/cmd-click abre el
`fallbackHref` en pestaña nueva). Todo "Volver" de la app debe usar uno de los dos.

## Datos — `shared/components/data/`

Importar de `@/shared/components/data`.

- `AppDataGrid<T>` — tabla densa (DataGrid ReUI, TanStack v9): `{ columns: AppColumnDef<T>[], data, isLoading?, emptyState?, pagination?: 'client' (default, `UI_CONFIG.PAGINATION`) | 'none' | { pageIndex, pageSize, total, onChange }, sorting?: { state, onChange, manual? }, initialSorting?, onRowClick?, getRowId?, mobileRow?: (row) => ReactNode, layout?: 'auto'|'table'|'list', expandable?: { label: (row) => string, render: (row) => ReactNode }, ariaLabel? }`. `expandable` agrega un ▸ (`ExpandToggle`, columna `__expand`) que abre `render(row)` debajo de la fila, en tabla y en lista mobile (sin `onRowClick`, el clic en la fila también la alterna) (campamentos: pagos del participante). <860px → lista (`mobileRow` o primeras dos columnas). Labels en español (`DATA_GRID_I18N_ES`). `sortableHeader('Fecha')` para headers ordenables; `MONEY_CELL_CLASS` en `meta.cellClassName`/`headerClassName` para montos.
- `Money` — `{ amount, sign?: 'in'|'out'|'auto', tone?: 'debt', size?: 'inline'|'figure-md'|'figure', decimals?, placeholder? }`. `+`/`−` (U+2212), `$` subordinado. Helpers puros `toMoneyParts`, `formatSignedMoney`.
- `StatusBadge` — `{ status?, label?, tone?, icon?, hideIcon? }`; tono vía `resolveStatusTone` + estados de pago de DESIGN (parcial, bonificado, a reembolsar, a cobrar); siempre ícono + texto. `resolveBadgeTone`, `BADGE_TONE`.
- `RamaChip` — `{ rama, variant?: 'chip'|'dot' }` (fuera de las 4 ramas: punto burgundy).
- `DirectionTile` — `{ direction: 'in'|'out', decorative? }` tile 28px con flecha.
- `KeyValueList` — `{ items: { label, value, id? }[], columns?: 1|2|3|4 }` (equivale a `readonly-card`).
- `SegmentedTabs` / `ButtonTabs` — `{ items, value, onValueChange, ariaLabel, semantics?: 'tabs'|'toggle', variant?: 'subtle'|'solid', getPanelId? }` (tablist con flechas). `solid` = opción activa en `bg-brand` (selector Ingreso/Egreso del alta).
- `FilterBar` — `{ fields: FilterField[], value: FilterValues, onChange, trailing?, debounceMs? }`; campos `search` (debounce `UI_CONFIG.DEBOUNCE_TIME_MS`), `select` (chip "+ Label" → popover), `chips` (segmentado con "Todos"), `date-range` (`{ from?, to? }` `yyyy-MM-dd`). "Limpiar filtros" emite `{}`. Helpers `setFilterValue`, `hasActiveFilters`, `useDebouncedCommit`.
- `ListPanel` / `ListToolbar` — `{ toolbar?, ariaLabel?, children }` card ÚNICO de toda lista (filtros arriba, tabla/lista mobile y paginador adentro); `ListToolbar` = fila de tabs + `FilterBar` en una línea (`bare` = suelta sobre el fondo, p. ej. dashboard). Movimientos e Inscripciones lo usan: toda lista nueva debe usarlo.
- `TotalsBar` — `{ count, ingresos, egresos, neto?, countLabel? }` barra hundida con `aria-live="polite"`.
- `useMediaQuery(query)` · `MOBILE_LIST_QUERY` — media query SSR-safe.

## Gráficos — `shared/components/charts/`

Importar de `@/shared/components/charts`. Colores solo `var(--color-data-n)` (`SERIES_COLORS`, `seriesColor(i)`) en orden fijo; `role="img"` + `aria-label` con la conclusión.

- `BarChartCard` — `{ title, ariaLabel, data: { label, values: Record<key, number> }[], series: { key, label, color? }[], orientation?: 'vertical'|'horizontal', format?, height?, action? }` (recharts; serie única o pareada con leyenda).
- `DonutChart` — `{ data: { label, value, color? }[], ariaLabel, format? (default `formatMoney`), centerLabel?, size? }` con total al centro + leyenda con montos.
- `ProgressTrack` — `{ value, max, color?, ariaLabel? }` pista de 4px (fondos de rama, obligaciones, desglose de deuda); decorativa sin `ariaLabel`, con él es `progressbar`. Acota 0–100 % y tolera `max` 0.
- `Sparkline` — `{ values, color?, ariaLabel? }` SVG 96×32 (decorativa si no hay `ariaLabel`).
- `KpiStrip` — `{ items: { id, label, value, delta?: { direction, value, comparison?, tone? }, sparkline?, sparklineColor?, footer?, href?, hint? }[], ariaLabel? }`: un panel, celdas con hairlines (`footer` = contenido bajo la cifra, p. ej. barra apilada; `href` = la celda entera navega, con chevron; `hint` = texto que explica el número, con ⓘ `InfoHint`). `KpiDelta` suelto.
- `StatCard` — `{ icon, title, value, variant?, format?: 'number'|'currency' }` (paridad `stat-card`).
- `DistributionBar` — `{ segments: { label, value, color?, href? }[], format?, ariaLabel?, showLegend?, legendClassName? }` barra segmentada 2px + leyenda.
- `ChartLegend`, `ChartTooltip` — piezas reutilizables para gráficos propios. `LegendItem.href?`: la fila entera pasa a ser un link con chevron (los `href` de `DistributionBar` llegan acá).

## Feedback — `shared/components/feedback/`

Importar de `@/shared/components/feedback`.

- `EmptyState` — `{ title?, hint?, icon?, action? }` tile hundido 36px + frase + pista.
- `LoadingState` — `{ variant?: 'spinner'|'skeleton', rows?, label? }` con `role="status"` y "Cargando…".
- `ErrorState` — `{ message?, title?, onRetry?, retryLabel? }` (`role="alert"` + "Reintentar").
- `NotFoundView` — `{ homeHref? }` contenido 404 (copy de Angular, link a `/dashboard`).

## Formularios — `shared/forms` + `shared/components/ui/form`

Lógica en `@/shared/forms` (port de mi-tienda); campos de marca en `@/shared/components/ui/form`.
Todos los campos son **controlados** (`value` + `onChange(value)` tipado, `onBlur?`) y comparten
`FieldBaseProps`: `{ label, id?, name?, helper?, error?, valid?, required?, disabled?, className?, onBlur? }`.
Cableado a11y automático (label↔control, `aria-invalid`, `aria-describedby` a ayuda/error, error con
ícono + `role="alert"`, check de válido y candado de deshabilitado dentro del control). Copy en `FORM_COPY`.

**Lógica (`@/shared/forms`)**
- `useFieldValidation(schema)` → `{ errors, valid, onBlur(name, v), onChange(name, v), validateAll(values), reset }`: error al salir del campo, se limpia al tipear, válido en vivo.
- `collectFieldErrors(zodError)` → `Record<campo, primerMensaje>`. `SaveResult` = `{ ok: true } | { ok: false, message }`.
- `useFormState(initial)` → `{ values, setField(name, v), setValues(patch), reset(next?), isDirty }` (inmutable).
- `useNumericDraft({ value, onChange, parse, format, sanitize? })` borrador texto ↔ `number | null` (nunca `NaN`).
- `parseMoneyInput` (`'1.234,56'`/`'1234.5'` → número | null) · `formatMoneyInput` (es-AR) · `parseNumberInput`.
- `maskPhone` (`(11) 1234-5678`) · `phoneValueFromInput({ input, format: 'E164'|'digits' })` · `phoneDisplayFromValue`.
- `toggleDay(selected, day)` alterna manteniendo lunes→domingo.

**Campos (`@/shared/components/ui/form`)**
- `FormField` — `{ ids, label, helper?, error?, required?, as?: 'div'|'fieldset', hideLabel? }` envoltorio base; ids con `useFieldIds({ id, hasHelper, hasError })` o `useFieldChrome(props)` + `controlAria(ids, props)`.
- `TextField` — `type?: 'text'|'email'|'search'|'url'`, `placeholder`, `autoComplete`, `maxLength`.
- `PasswordField` — toggle mostrar/ocultar (`aria-label` + `aria-pressed`), `autoComplete?: 'current-password'|'new-password'`.
- `PhoneField` — máscara AR; `valueFormat?: 'E164'|'digits'` (default E.164 como Angular).
- `NumberField` — `value: number | null`, `min`, `max`, `step`.
- `MoneyField` — `value: number | null`, prefijo `$`, input grande 24px/600 (`size?: 'lg'|'md'`), reformatea es-AR al salir.
- `TextareaField` — `rows?`, `maxLength?` (muestra contador `n/max`).
- `SelectField<T>` — `options: { value, label, disabled? }[]`, `value: T | null`, `placeholder?` (Base UI Select: teclado + táctil).
- `ComboboxField<T>` — igual que Select pero con búsqueda (listas largas: personas); `emptyText?`.
- `CheckboxField` / `SwitchField` — `value: boolean`, `description?`; fila táctil ≥44px.
- `RadioCardsField<T>` — `options` con `description`, `columns?: 1|2|3` (medio de pago).
- `DateField` (`YYYY-MM-DD`) · `DateTimeField` (`YYYY-MM-DDTHH:mm`, `step` 60) · `TimeField` (`HH:mm`, `step` 60) — pickers nativos; convertir con `@/shared/time`.
- `DaysOfWeekField` — `value: readonly DayOfWeek[]`, toggles con `aria-pressed` + "Todos"/"Ninguno".
- `FormActions` — `{ onCancel?, onSave?, saveLabel?, cancelLabel?, saving?, saveDisabled?, form?, extra? }`: barra fija abajo en mobile, estática desde `md`. Sin `onSave` el botón es `type="submit"`.
- Piezas: `InputControl` (input de marca con `prefix`/`suffix`/`size`), `FieldMessage`, `FieldLabelText`, `ControlStatusIcon`, `ChoiceRow`, `RadioCard`, `DayToggle`, `PasswordToggle`, `CONTROL_SURFACE`/`CONTROL_SIZE`.

## `MovimientoConcepto` — `shared/components/finanzas/movimiento-concepto.tsx`

`{ movimiento: { tipo, concepto, descripcion, comprobanteEntregado } }`: primera columna rica de una tabla de movimientos: `DirectionTile` + nombre del concepto + descripción como sub-línea (reemplaza las columnas «Tipo» y «Descripción») + clip si el comprobante está entregado. La usan Movimientos y Cajas.

## `NavChevron` — `shared/components/ui/nav-chevron.tsx`

`{ className? }`: chevron decorativo (`aria-hidden`) que indica "esto navega". Se desplaza y oscurece con `group-hover:` (el link padre lleva `group`). Lo usan el `action` de `Panel`, `KpiStrip`, `ChartLegend` y las filas navegables del dashboard.

## `FormCard` — `shared/components/ui/form/form-card.tsx`

`{ label, children }`: tarjeta de formulario con la misma superficie que las de movimientos, sin título visible (`label` es el nombre accesible). Siempre dos `FormCard` lado a lado desde `lg` (`grid lg:grid-cols-2 lg:items-start`), página a todo el ancho y `FormActions` sticky: es el patrón de TODOS los formularios.

## `ButtonLink` — `shared/components/ui/button-link.tsx`

- `{ href, children, icon?, variant?: 'primary'|'secondary', size?: 'md'|'sm', className? }`: link con la apariencia de `Button` (navega, no acciona). Usado en eventos y campamentos (alta, "Ver reporte").

## `InfoHint` — `shared/components/ui/info-hint.tsx`

`{ label, text }`: ⓘ que explica un dato (Popover con `openOnHover`: hover en desktop, tap en mobile, teclado). Botón con nombre "Qué significa {label}". Lo usa `KpiStrip` vía `hint`.

## `Panel` — `shared/components/ui/panel.tsx`

Panel de contenido con header (título + `meta` + link `action` o `headerExtra`). `flush` quita el
padding para listas/tablas a sangre. Es el contenedor estándar de las secciones de cada pantalla.

## `useAsyncData` — `shared/hooks/use-async-data.ts`

`useAsyncData({ key, load, enabled? })` → `{ data, error, isLoading, reload, setData }`. Aborta la
request anterior al cambiar `key`, ignora respuestas viejas, `isLoading` derivado (sin setState en
efectos). Patrón de carga de todas las pantallas (no hay react-query).

## Finanzas — `shared/components/finanzas`

Piezas de dinero que comparten campamentos y eventos (port de los componentes compartidos de Angular). Copy exacto en `copy.ts`.

- `MovimientosTable({ movimientos: MovimientoCardData[], ariaLabel, deletable?, onDelete?, onPagarReembolso? })`: tabla densa (Fecha · Concepto con tile · Responsable · Medio · Estado · Monto · ⋯ Eliminar), lista en mobile. Reemplaza a las cards en pantallas nuevas (eventos y campamentos). En mobile la fila muestra el estado solo si no es "Pagado" y conserva el ⋯ si es `deletable`.
- `MovimientoCard({ movimiento: MovimientoCardData, deletable?, deleting?, onDelete?, onPagarReembolso? })`: tarjeta de un movimiento con badge de estado de pago.
- `EstadoPagoBadge({ movimiento, onPagarReembolso? })`: muestra "Pagado", "Pendiente de Reembolso" o "A cobrar". El de reembolso es un botón ("Marcar como pagado") solo cuando se pasa `onPagarReembolso`.
- `MovimientoFilterTabs({ value, onValueChange })`: Todos / Ingresos / Egresos / Gastos. `filterMovimientosBy({ movimientos, filtro, isGasto })` devuelve una lista nueva.
- `confirmPagarReembolso({ monto, descripcion?, responsableNombre?, action })`: confirmación con carga y error dentro del diálogo.
- `GastoFormDialog` / `IngresoFormDialog({ open, onOpenChange, personas, onSubmit(values) })`:
  - `onSubmit` recibe valores ya validados. Si resuelve, el diálogo se cierra; si rechaza, queda abierto con el error inline. El caller solo muestra el toast de éxito.
  - "Persona a reembolsar" sigue al responsable salvo que se elija a mano.
- Mappers:
  - `toGastoDto` (campamentos, con `fecha`);
  - `toGastoEventoDto` (sin `fecha`: el backend la rechaza con 400);
  - `toIngresoDto`.
- Schemas: `gastoFormSchema` e `ingresoFormSchema`, más las listas de opciones de medio y estado de pago.
- `FormDialogShell({ …, footerExtra?, submitDisabled? })` + `useDialogSubmit`: el armazón de diálogo de formulario que usan los diálogos de gasto e ingreso. Muestra el error inline y no se cierra mientras guarda. Lo reutilizan los diálogos de pago y bonificación de inscripciones y campamentos.

## Transferencia — `shared/components/transferencia`

Diálogo "Transferir entre Cajas" (`POST /movimientos/transferencia`). Lo usan Caja de Grupo, Fondo Solidario y la ficha de Personas ("Transferir fondos").

- `TransferenciaDialog({ open, onOpenChange, origen, title?, incluirPersonales?, onSuccess })`:
  - `origen: TransferenciaOrigen` (`{ id, saldo, nombre }`) es la caja fija de donde sale la plata. `nombre` se muestra como "Origen".
  - Destinos: todas las cajas menos el origen. Las cuentas personales solo aparecen con `incluirPersonales`.
  - `title` reemplaza el título por defecto ("Transferir entre Cajas"); la ficha usa "Transferir fondos".
  - Botón "Todo el saldo" bajo el monto: completa con `origen.saldo` (`fillMax`); deshabilitado si el saldo es ≤ 0.
  - Responsable = usuario logueado; fecha = hoy (BsAs). Valida el saldo en el cliente antes del POST.
  - `onSuccess` se llama con el diálogo ya cerrado: el caller recarga los datos y decide si muestra un toast.
- Lógica pura: `destinoOptions({ cajas, origenId, incluirPersonales? })`, `transferenciaPrecheck`, `buildTransferenciaDto`.
- `DialogActions` / `FormError` / `ReadonlyInfo` viven en `shared/components/ui/form` y los reutiliza el movimiento rápido de cajas.

### `ActionsMenu` — `shared/components/data/actions-menu.tsx`
- `{ label, items: { key, label, href, icon? }[], variant?: 'primary' | 'secondary', className? }`: botón (`primary` = CTA de la vista) con etiqueta + chevron que abre un menú de **links reales** (Base UI Menu, `render={<Link/>}`). Para accesos directos a rutas; para acciones por fila usar `RowActionsMenu`.

### `InitialsAvatar` — `shared/components/data/initials-avatar.tsx`
- `{ name, size?: 'sm' | 'lg', className? }`: círculo con iniciales (`initialsOf`), decorativo (`aria-hidden`). `sm` = 32px sobre `recessed` (listas densas); `lg` = 56px tono de marca (cabeceras).

### `RowActionsMenu` — `shared/components/data/row-actions-menu.tsx`

Menú "⋯" de acciones por fila, sobre el DropdownMenu de ReUI: target táctil de 44px y soporte para ítems destructivos. Recibe `actions: RowAction[]` (`{ key, label, icon?, description?, destructive?, onSelect }`) y `ariaLabel`. Lo usa la lista de personas.
