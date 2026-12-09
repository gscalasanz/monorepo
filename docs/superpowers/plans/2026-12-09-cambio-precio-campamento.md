# Cambio de precio de campamento — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un flujo explícito para cambiar el precio de un campamento que, a elección del admin, se aplica solo a los participantes nuevos o también a los ya asignados, ajustando bonificaciones y acreditando excedentes en la cuenta personal.

**Architecture:** Endpoint nuevo `POST /campamentos/:id/cambio-precio` (+ `/preview`, mismo cálculo sin guardar) en un service propio del módulo `campamentos`. El cálculo por participante es una función pura. El dinero se mueve solo con movimientos (libro contable): la bonificación sobrante se revierte/re-otorga con `BonificacionesService`; el excedente se acredita con un par de movimientos `campamento_excedente` (egreso caja grupo → ingreso caja personal). "Lo que pagó" pasa a ser el **aporte neto** (pagos − excedentes devueltos), calculado en un único helper TS + un único fragmento SQL. Por último el `PATCH` deja de aceptar costos.

**Tech Stack:** NestJS 11 + TypeORM 0.3 (Postgres), class-validator, Jest · Next.js 16 + React 19, zod, Vitest · `@scout/shared` (enums).

**Spec:** decisiones acordadas en la conversación del 2026-12-09 (resumidas en "Reglas de negocio" abajo; no hay doc aparte).

## Reglas de negocio (confirmadas por el usuario)

Para un participante afectado: `A` = monto asignado, `B` = bonificado, `T` = aporte neto, `P'` = precio nuevo.

- `bonificadoNuevo = max(0, min(B, P' − T))` → `devueltoAlFondo = B − bonificadoNuevo` (vuelve al fondo solidario).
- `acreditadoACuenta = max(0, T − P')` → va a la **cuenta personal** de la persona.
- Ejemplos que deben pasar como tests: (400, B 200, T 200) → P' 200: fondo +200, cuenta 0 · P' 100: fondo +200, cuenta +100. (400, B 100, T 200) → P' 300: fondo 0, cuenta 0. (400, B 0, T 400) → P' 300: cuenta +100.
- `aplicarA = 'solo_nuevos'`: cambia solo el precio del campamento; nadie existente cambia; sin movimientos.
- `aplicarA = 'todos'`: además, cada participante **del tipo cuyo precio vino en el body** (educador ↔ `costoEducadores`, resto ↔ `costoPorPersona`) y cuyo `montoAsignado` **sea distinto** del precio nuevo pasa a `montoAsignado = P'`. Los que ya tienen ese monto no se tocan (tampoco sus sobrepagos previos).
- Suba de precio: la bonificación no cambia (la fórmula ya lo da).
- Agrupación (sin caja personal posible) con `acreditadoACuenta > 0` → 400, no se aplica nada.

## Global Constraints

- Branch nueva desde `main` vía `/start` (p. ej. `feat/campamento-cambio-precio`); no commitear en `feat/reporte-deudas-saldo-personal`.
- Valores de wire nuevos solo en `packages/shared/src/enums/*` + `packages/shared/test/fixtures/wire-values.snapshot.json` (ADR 0001).
- Copy en español rioplatense; errores con `BadRequestException` y mensaje humano.
- Sin `new Date()`; sin `any`; funciones ≤50 líneas; `campamentos.service.ts` ya tiene 915 líneas → **no crece**: lo nuevo va en archivos propios.
- Montos: los `decimal` llegan como string → `Number()`; todo resultado monetario pasa por `roundCents`.
- Todo cambio de dinero dentro de **una** `dataSource.transaction`; si algo falla no queda nada aplicado.
- e2e del api solo con datos prefijados y con OK explícito del usuario (corre contra la base de `.env.local`, ver `apps/api/test/README.md`).
- Commits convencionales con scope (`shared`, `campamentos`, `web`, `database`).

## Review Focus

1. **Borrar un pago después de acreditar un excedente** (Juan pagó 400, se le acreditaron 100, luego se elimina el pago de 400): el aporte neto queda en −100 y la deuda debe mostrar 400 (300 asignado + 100 que ya recibió), no 300 ni 0. Test en Task 6.
2. **`todos` con el mismo precio actual** → no-op: 0 ajustes, 0 movimientos, respuesta con `ajustes: []`. Test en Task 3.
3. **Educador a `costoEducadores = 0` con bonificación** → la bonificación se revierte entera y queda `EXENTO`; `otorgarConManager` no se llama con 0. Test en Task 3.
4. **Centavos** (`costoPorPersona` 100.10, pagos 33.37 × 3): sin restos tipo `0.0000001` en `acreditadoACuenta`/`devueltoAlFondo`. Test en Task 2.
5. **Agrupación con excedente mezclada con otros participantes válidos** → 400 nombrando a la agrupación y **ningún** participante ni el campamento modificados. Test en Task 7.

---

## Paso 1 — Endpoint con vista previa (excedente bloqueado temporalmente)

### Task 1: Enum `AplicarPrecioCampamento` en `@scout/shared`

**Files:**
- Modify: `packages/shared/src/enums/campamento.ts`
- Modify: `packages/shared/test/fixtures/wire-values.snapshot.json`
- Modify: `apps/api/src/common/enums/index.ts` (si re-exporta por nombre), `apps/web/src/shared/domain/campamento/enums.ts` (o donde web re-exporta los enums de campamento) + labels

**Interfaces:**
- Produces: `AplicarPrecioCampamento = { SOLO_NUEVOS: 'solo_nuevos', TODOS: 'todos' } as const` y su `type`. Web: `APLICAR_PRECIO_LABELS: Record<AplicarPrecioCampamento, string>` = `{ solo_nuevos: 'Solo participantes nuevos', todos: 'Todos los participantes' }`.

- [ ] **Step 1:** Agregar `"AplicarPrecioCampamento": ["solo_nuevos", "todos"]` al snapshot. Run `pnpm --filter @scout/shared test` → FAIL ("no está exportado").
- [ ] **Step 2:** Definir el enum en `campamento.ts`, exportarlo en el index. Re-exportar en api y web siguiendo el patrón de `EstadoPagoCampamento`. Run `pnpm --filter @scout/shared build && pnpm --filter @scout/shared test` → PASS.
- [ ] **Step 3:** `pnpm typecheck` → verde. Commit `feat(shared): agregar AplicarPrecioCampamento`.

### Task 2: Cálculo puro del ajuste

**Files:**
- Create: `apps/api/src/common/utils/money.util.ts` (+ export en `common/utils/index.ts`) · Test: `money.util.spec.ts`
- Create: `apps/api/src/modules/campamentos/helpers/cambio-precio.ts` · Test: `cambio-precio.spec.ts`

**Interfaces:**
- Produces:
  - `roundCents(value: number): number` — `Math.round(value * 100) / 100`.
  - `interface PreciosNuevos { readonly costoPorPersona?: number; readonly costoEducadores?: number }`
  - `resolverPrecioNuevo(tipo: PersonaType, precios: PreciosNuevos): number | null` — educador → `costoEducadores`, resto → `costoPorPersona`; `null` si ese precio no vino.
  - `interface EstadoPrecioParticipante { readonly montoAsignado: number; readonly montoBonificado: number; readonly aporteNeto: number }`
  - `interface AjusteCalculado { readonly montoAsignado: number; readonly montoBonificado: number; readonly devueltoAlFondo: number; readonly acreditadoACuenta: number }`
  - `calcularAjustePrecio(estado: EstadoPrecioParticipante, precioNuevo: number): AjusteCalculado` — fórmulas de "Reglas de negocio", cada valor por `roundCents`.

- [ ] **Step 1: Tests que fallan** (`cambio-precio.spec.ts`), una `it` por fila:

| estado (A, B, T) | P' | esperado (asignado, bonif, fondo, cuenta) |
|---|---|---|
| 400, 200, 200 | 200 | 200, 0, 200, 0 |
| 400, 200, 200 | 100 | 100, 0, 200, 100 |
| 400, 100, 200 | 300 | 300, 100, 0, 0 |
| 400, 0, 400 | 300 | 300, 0, 0, 100 |
| 400, 0, 0 | 300 | 300, 0, 0, 0 |
| 300, 100, 100 | 500 (suba) | 500, 100, 0, 0 |
| 100, 50, 0 | 0 (exento) | 0, 0, 50, 0 |
| 100.10, 0, 100.11 (33.37×3) | 50.05 | 50.05, 0, 0, 50.06 (exacto) |

  Más `resolverPrecioNuevo`: educador sin `costoEducadores` → `null`; protagonista con `costoPorPersona: 300` → `300`. Y `roundCents(0.1 + 0.2) === 0.3`.
- [ ] **Step 2:** `pnpm --filter @scout/api test -- cambio-precio money.util` → FAIL.
- [ ] **Step 3:** Implementar las firmas de arriba.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `feat(campamentos): calculo puro del ajuste por cambio de precio`.

### Task 3: Service + endpoints de cambio de precio (preview y aplicar)

**Files:**
- Create: `apps/api/src/modules/campamentos/dtos/cambiar-precio-campamento.dto.ts` (+ export en `dtos/index.ts`)
- Create: `apps/api/src/modules/campamentos/dtos/cambio-precio-resultado.dto.ts`
- Create: `apps/api/src/modules/campamentos/services/cambio-precio-campamento.service.ts` · Test: `cambio-precio-campamento.service.spec.ts`
- Create: `apps/api/src/modules/campamentos/constants/cambio-precio.messages.ts`
- Modify: `campamentos.controller.ts` (2 rutas), `campamentos.module.ts` (provider), `campamentos.controller.spec.ts`

**Interfaces:**
- Consumes: Task 1 enum; Task 2 `calcularAjustePrecio`, `resolverPrecioNuevo`, `roundCents`; `BonificacionesService.revertirConManager(manager, egresoId)` y `otorgarConManager(manager, { personaId, monto, campamentoId, descripcion, registradoPorId })`.
- Produces:
  - `CambiarPrecioCampamentoDto { costoPorPersona?: number /* @IsPositive, 2 dec */; costoEducadores?: number /* @Min(0), 2 dec */; aplicarA: AplicarPrecioCampamento /* @IsIn */ }`
  - `AjustePrecioParticipanteDto { personaId; nombre; montoAsignadoAnterior; montoAsignadoNuevo; montoBonificadoAnterior; montoBonificadoNuevo; devueltoAlFondo; acreditadoACuenta }` (números)
  - `CambioPrecioResultadoDto { aplicado: boolean; aplicarA; costoPorPersona: number; costoEducadores: number; ajustes: AjustePrecioParticipanteDto[]; totales: { devueltoAlFondo: number; acreditadoACuentas: number; participantesAfectados: number } }`
  - `CambioPrecioCampamentoService.previsualizar(campamentoId: string, dto: CambiarPrecioCampamentoDto): Promise<CambioPrecioResultadoDto>` (`aplicado: false`)
  - `CambioPrecioCampamentoService.aplicar(params: { campamentoId: string; dto: CambiarPrecioCampamentoDto; registradoPorId?: string }): Promise<CambioPrecioResultadoDto>` (`aplicado: true`)
  - Rutas: `POST /campamentos/:id/cambio-precio/preview` y `POST /campamentos/:id/cambio-precio` (`@CurrentUser('id')` para `registradoPorId`), con `@ApiOperation`/`@ApiResponse` y `type: CambioPrecioResultadoDto`.
  - Mensajes: `SIN_PRECIO: 'Indicá al menos un precio nuevo'`, `EXCEDENTE_NO_SOPORTADO(nombres: string[])` (temporal, se borra en Task 7).

- [ ] **Step 1: Tests que fallan** (service spec, mocks como `campamentos.service.spec.ts`):
  - sin `costoPorPersona` ni `costoEducadores` → `BadRequestException(SIN_PRECIO)`.
  - `solo_nuevos` → `ajustes: []`, actualiza solo el campamento, no llama a bonificaciones.
  - `todos` 400→300 con (B 100, T 200) → un ajuste `{ devueltoAlFondo: 0, acreditadoACuenta: 0 }`, `montoAsignado` 300 guardado.
  - `todos` 400→200 con (B 200, T 200) → `revertirConManager` con el egreso previo, **sin** `otorgarConManager`, `montoBonificado` 0.
  - `todos` 400→350 con (B 200, T 100) → bonificación sin cambios (ni revertir ni otorgar). Con (B 200, T 200) → revertir + `otorgarConManager` con `monto: 150`.
  - `todos` con el mismo precio → `ajustes: []`, sin escrituras de participantes (Review Focus 2).
  - educador a `costoEducadores: 0` con B 50 → revierte, no otorga, `montoAsignado` 0 (Review Focus 3).
  - solo `costoPorPersona` enviado → educadores intactos.
  - excedente > 0 → `BadRequestException` que nombra a la persona, sin escrituras (temporal).
  - `previsualizar` con el mismo input que `aplicar` devuelve los mismos `ajustes` y no abre transacción.
- [ ] **Step 2:** `pnpm --filter @scout/api test -- cambio-precio-campamento` → FAIL.
- [ ] **Step 3:** Implementar. El cálculo (`construirAjustes`) se usa en los dos métodos. Leer los participantes con `campamento.participantes` y el aporte por persona con un `Map` armado desde `movimientosService.findByRelatedEntity('campamento', id)`: en este paso, la suma de los `INGRESO`+`CAMPAMENTO_PAGO`; la Task 6 lo reemplaza por `aporteNetoPorPersona`. En `aplicar`, dentro de la transacción: actualizar los costos del campamento; por cada ajuste con `montoBonificado` distinto, revertir el egreso `BONIFICACION_OTORGADA` previo de esa persona (mismo `find` que `bonificarParticipante`) y otorgar el nuevo si es > 0; `manager.update(CampamentoParticipante, id, { montoAsignado, montoBonificado })`.
- [ ] **Step 4:** Test del controller: las 2 rutas delegan con `{ campamentoId, dto, registradoPorId }`. Run `pnpm --filter @scout/api test -- campamentos` → PASS.
- [ ] **Step 5:** `pnpm --filter @scout/api lint typecheck` → verde. Commit `feat(campamentos): endpoint de cambio de precio con vista previa`.

### Task 4: Web — diálogo "Cambiar precio"

**Files:**
- Modify: `apps/web/src/shared/api/endpoints.ts` (`campamentoCambioPrecio(id)`, `campamentoCambioPrecioPreview(id)`)
- Modify: `apps/web/src/shared/domain/campamento/schemas.ts` + `dtos.ts` (`cambioPrecioResultadoSchema`, `CambiarPrecioCampamentoDto`)
- Modify: `apps/web/src/features/campamentos/services/campamentos-api.ts` (`previewCambioPrecio(id, dto)`, `aplicarCambioPrecio(id, dto, opts?: MutationOptions)`)
- Create: `apps/web/src/features/campamentos/helpers/cambio-precio.ts` (schema zod del form + `toCambioPrecioDto`) · Test en `helpers/helpers.test.ts`
- Create: `apps/web/src/features/campamentos/components/cambio-precio-dialog.tsx` (+ `cambio-precio-preview.tsx` si pasa de ~150 líneas)
- Modify: `campamento-detail-header.tsx` (botón "Cambiar precio"), `detail-dialogs.tsx`, `hooks/use-detalle-dialogs.ts`, `constants/copy.ts`

**Interfaces:**
- Consumes: Task 3 rutas y forma de `CambioPrecioResultadoDto`; Task 1 `APLICAR_PRECIO_LABELS`.
- Produces: el diálogo en dos pasos: **1)** form (precio participantes con `MoneyField`, precio educadores, `RadioCardsField` con `aplicarA`, default `todos`) → "Ver cambios" llama al preview; **2)** tabla de ajustes (nombre, asignado anterior → nuevo, vuelve al fondo, a cuenta personal) + totales → "Confirmar" llama a aplicar y refresca el detalle. Con `solo_nuevos`, el paso 2 muestra el texto: "Los participantes actuales conservan su monto asignado." Los errores van inline (`skipGlobalError`).

- [ ] **Step 1:** Tests de helper: `toCambioPrecioDto` omite el precio vacío; el schema rechaza que los dos precios estén vacíos con el copy "Indicá al menos un precio nuevo". Test del componente en `campamentos.test.tsx`: preview → tabla visible → confirmar llama `aplicarCambioPrecio` con el mismo DTO. Run `pnpm --filter @scout/web test -- campamentos` → FAIL.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** `pnpm --filter @scout/web test lint typecheck` → PASS. Verificar en 390px y 1440px, light y dark (`run` skill o Playwright MCP).
- [ ] **Step 4:** Commit `feat(web): dialogo para cambiar el precio de un campamento`.

---

## Paso 2 — Excedente a la cuenta personal

### Task 5: Concepto `campamento_excedente` (shared + DB + label web)

**Files:**
- Modify: `packages/shared/src/enums/movimiento.ts`, `packages/shared/test/fixtures/wire-values.snapshot.json`
- Create: `apps/api/src/database/migrations/<timestamp mayor a 1780416000100>-AddCampamentoExcedenteConcepto.ts` (copia del patrón de `1780329600001-AddBonificacionConceptos.ts`: `ALTER TYPE "movimientos_concepto_enum" ADD VALUE IF NOT EXISTS 'campamento_excedente'`, `down` vacío)
- Modify: `apps/web/src/shared/domain/movimiento/enums.ts` (`CONCEPTO_MOVIMIENTO_LABELS.campamento_excedente = 'Excedente de Campamento'`)

**Interfaces:**
- Produces: `ConceptoMovimiento.CAMPAMENTO_EXCEDENTE = 'campamento_excedente'`, con este doc: *"Par linkeado: EGRESO caja grupo + INGRESO caja personal, ambos con `campamentoId`. Solo el EGRESO resta del aporte del participante; el INGRESO no es recaudación del campamento."*

- [ ] **Step 1:** Agregar el valor al snapshot → `pnpm --filter @scout/shared test` FAIL. Agregar al enum → PASS (después de `build`).
- [ ] **Step 2:** Migración + label. `pnpm typecheck` verde (el `Record` de labels obliga a agregar el label).
- [ ] **Step 3:** Commit `feat(shared): agregar concepto campamento_excedente` (incluye la migración; **no** correrla contra ninguna base desde acá).

### Task 6: "Aporte neto" en un solo lugar

**Files:**
- Create: `apps/api/src/modules/campamentos/helpers/aporte-campamento.ts` · Test: `aporte-campamento.spec.ts`
- Modify: `campamentos.service.ts` (`bonificarParticipante`, `getPagosPorParticipante`, `buildPagosPorParticipante`, `getDetalle` (filtro del historial), `calculateKpis`, `getTotalDeudaCampamentos`)
- Modify: `apps/api/src/modules/cajas/cajas.service.ts:417-420` (CTE `deuda_camp`)
- Modify: `apps/api/src/modules/reportes/reportes.service.ts:229-246` (`loadCampamentoPayments`) y el lugar donde suma esos pagos
- Modify: `apps/api/src/modules/personas/services/personas-dashboard.service.ts:240-256`
- Modify: `apps/api/src/common/services/deletion-validator.service.ts` (+ `.messages.ts`)
- Modify: `cambio-precio-campamento.service.ts` (usar el helper para `T`)
- Modify: `apps/web/src/features/campamentos/helpers/detalle.ts` (si hace falta para mostrar la fila de excedente en el historial; `isPagoGestionable` sigue siendo solo `campamento_pago`)

**Interfaces:**
- Produces:
  - `signoAporteCampamento(m: Pick<Movimiento, 'tipo' | 'concepto'>): 1 | -1 | 0` — `INGRESO`+`CAMPAMENTO_PAGO` → 1; `EGRESO`+`CAMPAMENTO_EXCEDENTE` → −1; resto → 0.
  - `aporteNetoPorPersona(movimientos: readonly Movimiento[]): ReadonlyMap<string, number>` (clave `responsableId`, con `roundCents`).
  - `APORTE_NETO_CAMPAMENTO_SQL(alias: string): string` — `SUM(CASE WHEN ${a}.tipo='ingreso' AND ${a}.concepto='campamento_pago' THEN ${a}.monto WHEN ${a}.tipo='egreso' AND ${a}.concepto='campamento_excedente' THEN -${a}.monto ELSE 0 END)`, con los valores tomados de los enums (no literales). Las subqueries que hoy filtran `concepto = 'campamento_pago'` pasan a `concepto IN ('campamento_pago','campamento_excedente')` + esta expresión.
  - `totalPagado` del detalle = aporte neto. Historial del participante: además incluye el `EGRESO CAMPAMENTO_EXCEDENTE`. KPI `totalRecaudado` = ingresos del campamento **sin** `campamento_excedente` − egresos `campamento_excedente` (con eso `balance` baja).
  - Deletion validator: un movimiento `campamento_excedente` no se puede borrar suelto. Mensaje: "El excedente de campamento es parte de un cambio de precio y no se puede eliminar".

- [ ] **Step 1: Tests que fallan:**
  - `aporte-campamento.spec.ts`: pago 400 + excedente egreso 100 + excedente ingreso 100 (caja personal) + `bonificacion_recibida` 50 → aporte 300.
  - `campamentos.service.spec.ts` (`getDetalle`): con esos movimientos y asignado 300 → `totalPagado` 300, `saldoPendiente` 0, `estadoPago` `PAGADO`, `kpis.totalRecaudado` descuenta el excedente.
  - **Review Focus 1:** sin el pago de 400 (borrado) y con el excedente → `totalPagado` −100, `saldoPendiente` 400, `estadoPago` `PENDIENTE`.
  - `bonificarParticipante`: el máximo bonificable usa el aporte neto.
  - `deletion-validator`: bloquea `campamento_excedente`.
  - personas-dashboard / reportes: un caso cada uno con excedente → deuda correcta.
- [ ] **Step 2:** `pnpm --filter @scout/api test` → FAIL en los nuevos.
- [ ] **Step 3:** Implementar y reemplazar los 7 usos. Comprobación: `grep -rn "campamento_pago\|CAMPAMENTO_PAGO" apps/api/src --include='*.ts' | grep -v spec` solo debería devolver el helper, `registrarPago`/`eliminarPagoCampamento`, el validator y los DTOs de Swagger.
- [ ] **Step 4:** `pnpm --filter @scout/api test lint typecheck` → PASS. Si el usuario da el OK explícito, correr `test:e2e -- deuda-campamentos-consistencia` (detalle, consolidado y reporte tienen que coincidir).
- [ ] **Step 5:** Commit `refactor(campamentos): centralizar el aporte neto del participante`.

### Task 7: Acreditar el excedente en la cuenta personal

**Files:**
- Modify: `cambio-precio-campamento.service.ts` (+ spec), `constants/cambio-precio.messages.ts`
- Create (opcional, con OK del usuario): `apps/api/test/campamentos-cambio-precio.e2e-spec.ts` con prefijo `TEST_PRECIO_` y limpieza en el mismo spec, según `test/README.md`

**Interfaces:**
- Consumes: Task 5 concepto; Task 6 helper; `CajasService.getOrCreateCajaPersonal(personaId, nombre)` (lanza 400 si es agrupación); `CajasService.findCajaGrupo()`; `MovimientosService.createWithManager`.
- Produces: `acreditarExcedenteConManager(manager, params: { personaId: string; campamentoId: string; monto: number; descripcion: string; registradoPorId?: string }): Promise<void>` (privado). Crea el EGRESO en la caja grupo y el INGRESO en la caja personal, los dos con `CAMPAMENTO_EXCEDENTE`, `medioPago: SALDO_PERSONAL`, `estadoPago: PAGADO`, `campamentoId`, `responsableId: personaId`, con `movimientoRelacionadoId` cruzado (mismo patrón que `otorgarConManager`). Descripción: `Excedente campamento "<nombre>" por cambio de precio`. Mensaje `AGRUPACION_CON_EXCEDENTE(nombres: string[])`.

- [ ] **Step 1: Tests que fallan:**
  - 400→300 con T 400 → se crean los dos movimientos por 100, linkeados; ajuste `acreditadoACuenta: 100`.
  - 400→100 con (B 200, T 200) → revierte la bonificación (fondo +200), no otorga y acredita 100.
  - persona sin caja personal → `getOrCreateCajaPersonal` la crea.
  - **Review Focus 5:** agrupación con excedente + otro participante válido → 400 con el nombre y sin ninguna escritura. Las cajas personales se resuelven **antes** de abrir la transacción, así que la validación corta antes de escribir.
  - Se borra el test de "excedente bloqueado" de la Task 3 y el mensaje `EXCEDENTE_NO_SOPORTADO`.
- [ ] **Step 2:** `pnpm --filter @scout/api test -- cambio-precio` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → PASS. `pnpm --filter @scout/api lint typecheck` verde. e2e solo con OK.
- [ ] **Step 5:** En web, la columna "A cuenta personal" del preview ya existe (Task 4): confirmar que se ve un caso con excedente y que la fila "Excedente de Campamento" aparece en el historial del participante y en la cuenta personal. Commit `feat(campamentos): acreditar excedente en cuenta personal al bajar el precio`.

---

## Paso 3 — Sacar los costos del `PATCH`

### Task 8: `PATCH /campamentos/:id` ya no cambia precios

**Files:**
- Modify: `apps/api/src/modules/campamentos/dtos/update-campamento.dto.ts` (quitar `costoPorPersona` y `costoEducadores`), `campamentos.controller.spec.ts` / `campamentos.service.spec.ts` (si los usan)
- Modify: `apps/web/src/shared/domain/campamento/dtos.ts` (`UpdateCampamentoDto` sin costos), `features/campamentos/helpers/campamento-form.ts` (el mapper de edición no manda costos), `components/campamento-form-fields.tsx` (en modo edición, costos solo lectura + texto "Para cambiar el precio usá «Cambiar precio» en el detalle del campamento")
- Modify: `apps/api/src/modules/campamentos/dtos/campamento-detalle.dto.ts` (descripción de `totalARecaudar`: "Suma de montoAsignado de los participantes")

**Interfaces:**
- Produces: `PATCH` con `costoPorPersona` → 400 (`forbidNonWhitelisted`). La creación (`CreateCampamentoDto`) no cambia.

- [ ] **Step 1:** Tests: api — un `PATCH` con `costoPorPersona` falla la validación (test del DTO con `validate()` de class-validator, `forbidNonWhitelisted`). Web — `toUpdateCampamentoDto` no incluye costos; el form en edición muestra los costos deshabilitados. Run → FAIL.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** `pnpm typecheck lint test` (raíz) → verde. Verificar el form de edición en 390/1440, light/dark.
- [ ] **Step 4:** Actualizar `REGISTRY.md` + `REGISTRY-detail/api.md` (`CambioPrecioCampamentoService`, `aporte-campamento` helpers, `roundCents`) y `REGISTRY-detail/domain.md` (`AplicarPrecioCampamento`). Commit `refactor(campamentos): el precio solo se cambia con el flujo de cambio de precio`.

---

## Antes de mergear

- [ ] **Datos existentes:** consulta **de solo lectura** (con OK del usuario) para encontrar participantes con aporte > asignado o con montos distintos dentro del mismo campamento y tipo. Solo se informa; no se corrige nada sin decisión del usuario.
- [ ] **Deploy:** la migración de la Task 5 tiene que correr en producción antes de que alguien use el excedente. El api la aplica sola al levantar (`migrationsRun: true`); confirmarlo en el deploy.
- [ ] `/done` + revisión de toda la branch.
