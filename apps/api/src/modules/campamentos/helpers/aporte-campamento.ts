import {
  ConceptoMovimiento,
  EstadoPago,
  TipoMovimiento,
} from '../../../common/enums';
import { roundCents } from '../../../common/utils/money.util';
import type { Movimiento } from '../../movimientos/entities/movimiento.entity';

/**
 * Aporte neto de un participante a un campamento: lo que pagó menos lo que
 * se le devolvió a su cuenta personal por un cambio de precio.
 *
 *   aporte neto = Σ INGRESO campamento_pago − Σ EGRESO campamento_excedente
 *
 * La pata INGRESO de `campamento_excedente` (entra a la caja personal) no es
 * recaudación del campamento y no cuenta. Única definición del cálculo: TS y
 * SQL salen de acá.
 */

/** Conceptos que intervienen en el aporte (para filtros `concepto IN (...)`). */
export const CONCEPTOS_APORTE_CAMPAMENTO: readonly ConceptoMovimiento[] = [
  ConceptoMovimiento.CAMPAMENTO_PAGO,
  ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
];

type MovimientoAporte = Pick<Movimiento, 'tipo' | 'concepto' | 'monto'>;
type MovimientoAportePersona = MovimientoAporte &
  Partial<Pick<Movimiento, 'responsableId' | 'deletedAt'>>;

/** +1 si suma al aporte, −1 si lo resta, 0 si no interviene. */
export function signoAporteCampamento(
  m: Pick<Movimiento, 'tipo' | 'concepto'>,
): 1 | -1 | 0 {
  if (
    m.tipo === TipoMovimiento.INGRESO &&
    m.concepto === ConceptoMovimiento.CAMPAMENTO_PAGO
  ) {
    return 1;
  }
  if (
    m.tipo === TipoMovimiento.EGRESO &&
    m.concepto === ConceptoMovimiento.CAMPAMENTO_EXCEDENTE
  ) {
    return -1;
  }
  return 0;
}

/** Aporte neto de una lista ya acotada a una persona y un campamento. */
export function aporteNeto(movimientos: readonly MovimientoAporte[]): number {
  return roundCents(
    movimientos.reduce(
      (sum, m) => sum + signoAporteCampamento(m) * Number(m.monto),
      0,
    ),
  );
}

/**
 * Aporte neto por persona (clave `responsableId`) de los movimientos de UN
 * campamento. Ignora movimientos borrados o sin responsable.
 */
export function aporteNetoPorPersona(
  movimientos: readonly MovimientoAportePersona[],
): ReadonlyMap<string, number> {
  const porPersona = movimientos.reduce((acc, m) => {
    const signo = signoAporteCampamento(m);
    if (signo === 0 || m.deletedAt || !m.responsableId) return acc;
    const actual = acc.get(m.responsableId) ?? 0;
    return acc.set(m.responsableId, actual + signo * Number(m.monto));
  }, new Map<string, number>());
  return new Map(
    [...porPersona].map(([persona, total]) => [persona, roundCents(total)]),
  );
}

/** Totales financieros de un campamento (KPIs del detalle y resumen). */
export interface TotalesCampamento {
  readonly totalRecaudado: number;
  readonly totalGastado: number;
  readonly totalPendienteReembolso: number;
}

const sumarMontos = (movimientos: readonly MovimientoAporte[]): number =>
  movimientos.reduce((sum, m) => sum + Number(m.monto), 0);

/**
 * Recaudado = ingresos del campamento sin `campamento_excedente` − egresos
 * `campamento_excedente`. Gastado / pendiente de reembolso = gastos del
 * campamento según su estado de pago.
 */
export function totalesCampamento(
  movimientos: readonly Pick<
    Movimiento,
    'tipo' | 'concepto' | 'monto' | 'estadoPago'
  >[],
): TotalesCampamento {
  const esExcedente = (m: MovimientoAporte): boolean =>
    m.concepto === ConceptoMovimiento.CAMPAMENTO_EXCEDENTE;
  const ingresos = movimientos.filter(
    (m) => m.tipo === TipoMovimiento.INGRESO && !esExcedente(m),
  );
  const excedentes = movimientos.filter(
    (m) => m.tipo === TipoMovimiento.EGRESO && esExcedente(m),
  );
  const gastos = movimientos.filter(
    (m) =>
      m.tipo === TipoMovimiento.EGRESO &&
      m.concepto === ConceptoMovimiento.CAMPAMENTO_GASTO,
  );
  return {
    totalRecaudado: roundCents(sumarMontos(ingresos) - sumarMontos(excedentes)),
    totalGastado: roundCents(
      sumarMontos(gastos.filter((m) => m.estadoPago === EstadoPago.PAGADO)),
    ),
    totalPendienteReembolso: roundCents(
      sumarMontos(
        gastos.filter((m) => m.estadoPago === EstadoPago.PENDIENTE_REEMBOLSO),
      ),
    ),
  };
}

/** Lista SQL `'campamento_pago', 'campamento_excedente'` (valores del enum). */
export const CONCEPTOS_APORTE_CAMPAMENTO_SQL: string =
  CONCEPTOS_APORTE_CAMPAMENTO.map((c) => `'${c}'`).join(', ');

/**
 * Expresión SQL agregada del aporte neto sobre la tabla `movimientos` con el
 * alias dado. Interpola solo constantes de enum, nunca input del usuario.
 */
export function APORTE_NETO_CAMPAMENTO_SQL(alias: string): string {
  const a = alias;
  return (
    `SUM(CASE WHEN ${a}.tipo = '${TipoMovimiento.INGRESO}' AND ${a}.concepto = '${ConceptoMovimiento.CAMPAMENTO_PAGO}' THEN ${a}.monto` +
    ` WHEN ${a}.tipo = '${TipoMovimiento.EGRESO}' AND ${a}.concepto = '${ConceptoMovimiento.CAMPAMENTO_EXCEDENTE}' THEN -${a}.monto` +
    ' ELSE 0 END)'
  );
}
