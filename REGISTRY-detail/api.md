# REGISTRY-detail — api

Dos lados: **backend** (`apps/api/src/common` + auth) y **cliente HTTP de web**
(`apps/web/src/shared/{api,auth,cache,queries}`). Solo lo que existe y se reusa.

## Backend: common

`apps/api/src/common/` (barrel `src/common/index.ts`; `CommonModule` es `@Global`).

| Símbolo | Ubicación | Para qué | Consumidores |
| --- | --- | --- | --- |
| `BaseEntity` | `entities/base.entity.ts` | `id` UUID, `createdAt`/`updatedAt` `timestamptz`, `deletedAt` (soft delete). Toda entidad la extiende. | 12 entidades |
| `DeletionValidatorService` · `DeletionCheckResult` | `services/deletion-validator.service.ts` (+ `deletion-validator.messages.ts`) | `canDeletePersona/Inscripcion/Campamento/Caja/Evento/Movimiento`, `canRemoveParticipanteCampamento` → `{ canDelete, reason?, movementCount? }`. Regla: lo que tiene movimientos no se borra (libro contable); excepción: movimientos derivados de ventas de un evento. | personas, cajas, movimientos, inscripciones, campamentos, eventos |
| `escapeLikePattern(input)` | `utils/sql-like.utils.ts` | Escapa `% _ \` para `LIKE`/`ILIKE`. Usarlo en todo filtro por nombre. | eventos, entregas |
| `roundCents(value)` | `utils/money.util.ts` | Redondea a centavos (2 decimales). Todo resultado monetario pasa por acá. | campamentos (aporte neto, cambio de precio) |
| `dateOnlyTransformer` | `utils/date-only.transformer.ts` | `ValueTransformer` de columnas `date`: guarda el día calendario UTC (no depende de la zona del proceso). | `Evento`, `Campamento` |
| `esMayorDeEdad(tipo, rama)` | `utils/papeles.util.ts` | Educador o Rovers → exento de documentación personal. | reportes, personas-dashboard |
| `APP_TIMEZONE` | `constants/app.constants.ts` | Alias de `BSAS_TIME_ZONE` (`@scout/shared/time`). | reportes, eventos/reporte |
| Enums (`CajaType`, `ConceptoMovimiento`…) | `enums/index.ts` | Re-export de `@scout/shared/enums` → [domain](./domain.md#scoutsharedenums). | todo el api |

Existe con **un solo consumidor** (reusar antes de crear otro): `PaginationQueryDto` ·
`PaginatedResponseDto<T>` · `PaginationMeta` (`dtos/`, hoy solo `movimientos`) y
`resolveAllowedOrigins` · `DEFAULT_ALLOWED_ORIGINS` (`utils/cors-origins.util.ts`, `main.ts`).

## Backend: aporte neto de campamento

`apps/api/src/modules/campamentos/helpers/aporte-campamento.ts` — **única definición** de
"cuánto aportó un participante a un campamento": `Σ INGRESO campamento_pago − Σ EGRESO
campamento_excedente` (la pata INGRESO del excedente, en la caja personal, no cuenta).

| Símbolo | Para qué | Consumidores |
| --- | --- | --- |
| `signoAporteCampamento(m)` | `1` / `-1` / `0` según tipo + concepto. | campamentos |
| `aporteNeto(movs)` · `aporteNetoPorPersona(movs)` | Suma con signo (lista ya acotada) / por `responsableId`, con `roundCents`. | campamentos, cambio de precio, reportes, personas-dashboard |
| `APORTE_NETO_CAMPAMENTO_SQL(alias)` · `CONCEPTOS_APORTE_CAMPAMENTO(_SQL)` | Misma regla en SQL agregado + lista de conceptos para `concepto IN (...)`. | campamentos (`getTotalDeudaCampamentos`), cajas (`deuda_camp`), reportes |
| `totalesCampamento(movs)` | KPIs `totalRecaudado` (ingresos sin excedente − egresos excedente) / `totalGastado` / `totalPendienteReembolso`. | campamentos (detalle y resumen) |

## Backend: cambio de precio de campamento

`apps/api/src/modules/campamentos/services/cambio-precio-campamento.service.ts` — **única vía**
para cambiar `costoPorPersona`/`costoEducadores` (`PATCH /campamentos/:id` los rechaza con 400).

| Símbolo | Para qué | Consumidores |
| --- | --- | --- |
| `CambioPrecioCampamentoService.previsualizar(id, dto)` | `POST /campamentos/:id/cambio-precio/preview`: calcula devoluciones al fondo solidario y excedentes a cuenta personal sin escribir nada. | `CampamentosController` |
| `CambioPrecioCampamentoService.aplicar({ campamentoId, dto, registradoPorId })` | `POST /campamentos/:id/cambio-precio`: aplica precio nuevo (`aplicarA`: `solo_nuevos` / `todos`) y los movimientos de ajuste en **una** transacción; agrupación con excedente → 400. | `CampamentosController` |
| `CajasService.getOrCreateCajaPersonalConManager(manager, { propietarioId, nombrePropietario? })` | Caja personal dentro de una transacción abierta (si falla, la caja creada se revierte con el resto). | cambio de precio |
| `CajasService.getOrCreateCajasPersonalesConManager(manager, personas)` | Versión en lote: devuelve `Map<propietarioId, Caja>` con 1 lectura + 1 chequeo de agrupaciones + 1 save (solo las faltantes), sin importar cuántas personas. | cambio de precio |
| `MovimientosService.createManyWithManager(manager, { movimientos, registradoPorId? })` · `NuevoMovimiento` | Alta en lote dentro de una transacción: valida referencias con 1 query por entidad (mismos NotFound que `createWithManager`) y persiste en **un** INSERT; los ids vienen del llamador para insertar pares ya linkeados (`movimientoRelacionadoId`). | cambio de precio (excedentes) |
## Backend: guarda de saldo

`apps/api/src/modules/movimientos/saldo/`. Regla: **ninguna corrección (borrar o editar plata ya
registrada) deja una caja con saldo negativo.** Todo camino que borra movimientos pasa por acá.

| Símbolo | Archivo | Qué hace | Consumidores |
| --- | --- | --- | --- |
| `MovimientosService.revertirConManager(manager, ids)` | `movimientos.service.ts` | **Único** camino para borrar movimientos dentro de una transacción: bloquea las cajas (`FOR UPDATE`), chequea saldo y recién ahí hace soft delete. Pasar juntos todos los movimientos de una operación; ignora ids nulos o ya borrados. Reemplaza a `softRemoveWithManager`. | ventas, eventos, campamentos, inscripciones, bonificaciones |
| `revertirMovimientos` · `assertNoDejaCajasEnNegativo(manager, cambios)` | `saldo-guard.ts` | Funciones detrás de lo anterior; `assertNoDejaCajasEnNegativo` sirve para correcciones (`update`): recibe `{ cajaId, delta }[]`. Solo bloquea lo que resta. | `MovimientosService` |
| `efectoEnSaldo` · `SALDO_SUM_EXPRESSION` · `SALDO_PARAMS` · `cajasQueQuedanEnNegativo` | `saldo.rules.ts` | LA regla de saldo (pendientes no cuentan), en TS y en SQL, lado a lado. | `MovimientosService`, guarda |
| `SaldoInsuficienteException` | `saldo-insuficiente.exception.ts` | 400 con `code: saldo_insuficiente` (`ApiErrorCode`) + `cajas[]` con los últimos egresos de cada una. Web lo muestra en el diálogo de confirmación. | guarda |

## Backend: auth

`apps/api/src/modules/auth/`.

- **`JwtAuthGuard`** (`guards/jwt-auth.guard.ts`) está registrado como `APP_GUARD` en
  `src/app.module.ts`: **todo endpoint es privado por defecto**.
- **`@Public()`** · `IS_PUBLIC_KEY` (`decorators/public.decorator.ts`): abre un endpoint. Hoy:
  `GET /` (keep-alive), `auth/register|login|refresh`, reporte público de un evento y
  `GET /reportes/deudas`.
- **`@CurrentUser()`** (`decorators/current-user.decorator.ts`): inyecta la `Persona` autenticada
  (hoy solo en `auth.controller.ts`).
- `JwtRefreshGuard` (`guards/jwt-refresh.guard.ts`) existe pero hoy no se usa en ningún
  controller (el refresh valida el token en `AuthService`).
- `TokenService` / `PasswordService` (`services/`) son internos del módulo.

## cliente

`apps/web/src/shared/api/` — `import { apiClient, API_ENDPOINTS } from '@/shared/api'`.

```ts
const cajas = await apiClient.get(API_ENDPOINTS.CAJAS, { schema: cajasResponseSchema, params: { tipo } });
await apiClient.post(API_ENDPOINTS.campamento(id) + '/gastos', { body: dto });           // → void
const venta = await apiClient.post(url, { body: dto, schema: ventaSchema });              // → Venta
const reporte = await apiClient.get(API_ENDPOINTS.eventoReportePublico(id), { schema: reporteEventoSchema, skipGlobalError: true });
const zip = await apiClient.getBlob(API_ENDPOINTS.BACKUPS_DOWNLOAD);
```

- **Lecturas exigen `schema`** (zod en el borde). Respuesta que no cumple → `ApiError` `kind: 'contract'`
  con `issues: { path, message }[]` (p. ej. `{ path: '1.monto', … }`); en dev además se loguea
  `[api] Respuesta fuera de contrato en GET <endpoint>` con los issues en la consola.
- Mutaciones sin `schema` resuelven `undefined` aunque el backend mande body (si se necesita la
  respuesta, pasar `schema`).
- Params `undefined`/`null`/`''` se descartan (como `HttpService`).
- Orden de capas = interceptores de Angular: **keep-alive → error global → auth → retry → fetch**.
  - **Error global:** todo error final se publica en el bus (salvo `skipGlobalError` o abort del caller).
  - **Auth:** agrega `Bearer` (salvo `auth/login|register|refresh` y `skipAuth`); ante 401 con token
    pide token nuevo al `AuthBridge` registrado por `@/shared/auth` (cola de refresh) y reintenta una vez.
    Un 401 resuelto así **no** dispara error global.
  - **Retry:** GET/HEAD/OPTIONS ante 502/503/504/0; mutaciones ante 503/0; nunca `auth/refresh`; nunca
    offline. 3 reintentos, backoff `1s·2^n + jitter(≤300ms)`.
  - **Keep-alive:** cada request (salvo `isKeepAlive`) avisa actividad al listener registrado.
- `registerAuthBridge` / `setActivityListener` (`registry.ts`): los usan `auth/register.ts` y el
  keep-alive; no usarlos desde features.
- `createApiClient(deps)` para tests (inyectar `fetchFn`, `sleep`, `random`, `isOnline`…).
- `bearerHeaders(token | null)`: único armado del `Authorization: Bearer` (lo reusa `logoutRequest`
  con `skipAuth`); `{}` sin token.

## endpoints

`API_ENDPOINTS` (constantes + builders con id: `persona(id)`, `saldoPersonal(personaId)`,
`eventoReportePublico(id)`, `producto(productoId)`…), `QUERY_PARAMS.SOLO_ACTIVOS`, `HTTP_CONFIG`.
**Todo id interpolado en un path pasa por `pathSegment(id)`** (`encodeURIComponent`; rechaza `''`,
`.`, `..`): un id de la URL como `../backups/download` no puede saltar a otro endpoint con el Bearer
del usuario. Además `buildUrl` rechaza endpoints con segmentos `.`/`..` o que resuelvan fuera de la base.
`API_BASE_URL` sale de `API_URL`, validada con zod al importar (fail fast).

## errores

`ApiError { kind: 'http' | 'network' | 'contract', status, method, url, body, message }`.
`message` ya es el texto para el usuario: el `message` de NestJS (string o array unido con `". "`), o
el fallback en español por status (port literal de `ErrorHandlerService`). `extractErrorMessage(e,
fallback?)` para cualquier valor lanzado.

## errores globales

Store zustand vanilla: `publishGlobalError(msg)`, `dismissGlobalError(id)`, `useGlobalErrors()` (hook
para la futura UI de toasts), `globalErrorStore` (fuera de React / tests).

## keep-alive

`useKeepAlive()` — ya lo monta `useSessionBootstrap()`; no montarlo aparte. Mientras está montado, cada
request real reinicia una cuenta de **14 min** (`KEEP_ALIVE_MS`); al vencer hace `GET /` (público)
con `isKeepAlive` (no reinicia el timer) y reprograma, haya funcionado o no. Al desmontar cancela.
`createKeepAlive({ ping, delayMs? })` es el módulo puro (tests/composición).

## cache

`appCache` (`@/shared/cache`): `set({ key, data, ttlMs? })`, `get(key): unknown` (validar con schema/type guard al leer), `has`, `delete`, `clear`,
`invalidate(pattern)` (claves que contienen el patrón), `cleanup()`, `getStats()`. TTL 5 min, 100
entradas. Paridad con `CacheService`: desaloja por orden de inserción (un `get` no refresca) y
`ttl` 0 = default. Sin timer global: los vencidos se borran al leerlos o con `cleanup()`.
Claves namespaced (`'movimientos:caja:<id>'`). `clearSession`/`logout` lo vacían (no mostrar
datos de otro usuario).

## auth

`@/shared/auth` — sesión JWT propia del backend. El refresh reactivo se cablea solo en `apiClient`
(`api-client.ts` importa `@/shared/auth/register`): cualquier uso de `apiClient` adjunta el token.
No toca `window` al importarse.

**Montaje:** en el layout `(app)`, una vez: `useSessionBootstrap()` (initializeSession + keep-alive +
`router.replace` como navegador de la sesión) y `const { status } = useRequireSession()`.

- **Tokens:** `localStorage` con las claves de Angular (`accessToken`, `refreshToken`). Storage no
  disponible = sin sesión (no rompe). `decodeJwt` valida `{sub,email,tipo,iat,exp}` con zod.
- **Operaciones** (`session.ts`): `login`, `register` (guardan tokens + usuario), `logout()` (POST
  `auth/logout` fire-and-forget con Bearer + refreshToken actuales, limpia, va a `/login`),
  `changePassword` (invalida sesiones → limpia y a `/login`), `changeEmail` (actualiza el email del
  usuario), `initializeSession()` (llamar al montar la app: restaura con `auth/me`, refrescando si el
  access venció; cualquier fallo → anónimo), `refreshSession()` (single-flight).
- **Refresh ante 401:** N requests concurrentes → **un** `auth/refresh`, luego se reintentan todas
  con el token nuevo; un 401 que llega después de otro refresh reusa el token vigente; si el refresh
  falla → **un** `logout()` y todas rechazan (en Angular quedaban colgadas). Con la sesión ya
  cerrada (sin refresh token) un 401 rechaza con `AUTH_COPY.NO_REFRESH_TOKEN` sin repetir logout.
- `setTokens` devuelve `boolean`; si no se pueden guardar, login/register/refresh fallan con
  `AUTH_COPY.STORAGE_UNAVAILABLE`.
- **Guards:** `useRequireSession()` en el layout `(app)` → `{ status: 'checking'|'allowed'|'redirecting' }`,
  re-evaluado en cada navegación (`usePathname`) como `canActivate` (pasa con access **o** refresh válido; si no guarda `redirectUrl` en sessionStorage y va a
  `/login`). `useRedirectIfAuthenticated()` en `/login`. Post-login: `router.replace(consumeRedirectUrl())` (default `/dashboard`,
  solo paths internos).
- **Estado:** `useSession()` → `{ user, isAuthenticated, isLoading, initialized }`; `sessionStore` fuera de React.

## Lecturas transversales — `shared/queries/`

`fetchPersonasActivas` (`?soloActivos=true`, para selectores), `fetchPersonasTodas`, `fetchCajas`,
`fetchFondoSolidario`, `fetchSaldoFondoSolidario`, `fetchSaldoPersonal(personaId)`. Etiquetas:
`cajaLabel(caja)` ("Cuenta de X", "Fondo Manada", "Caja {id8}"), `cajaOptions`, `personaOptions`.
Cada feature mantiene en sus `services/` lo que es solo suyo.

### Builders de endpoints agregados en la migración de módulos

`API_ENDPOINTS` suma builders por id:
- inscripciones: `inscripcionPagar`, `inscripcionBonificacion`, `inscripcionPago({ id, movimientoId })`;
- campamentos: `campamentoParticipantes`, `campamentoParticipante`, `campamentoBonificacion`, `campamentoPagos`, `campamentoGastos`;
- eventos: `eventoKpis`, `eventoProductos`, `eventoVentas`, `eventoEntregas`, `eventoReportePublicoToggle`… (ver `endpoints.ts`).

Usarlos en lugar de concatenar strings.
