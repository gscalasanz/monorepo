import { EstadoPago, TipoMovimiento } from '../../../common/enums';
import type { Movimiento } from '../entities/movimiento.entity';

/**
 * THE balance rule, defined once.
 *
 * A movimiento only moves the caja when the money actually changed hands, so
 * both pending states are excluded — they are mirror images of each other:
 *
 * - INGRESO PENDIENTE_COBRO: a receivable. The sale is recorded but not
 *   collected (e.g. a WhatsApp order), so the money is NOT in the caja yet.
 * - EGRESO PENDIENTE_REEMBOLSO: a liability. Someone paid a group expense out
 *   of pocket, so the money is STILL in the caja until the refund is issued.
 *
 * `SALDO_SUM_EXPRESSION` (SQL) and `efectoEnSaldo` (TS) are the same rule in
 * two languages: keep them in sync. Two copies of a money rule are a defect
 * waiting for someone to update only one of them, so they live side by side.
 */
export const SALDO_SUM_EXPRESSION = `SUM(CASE
  WHEN m.tipo = :ingreso AND m.estadoPago != :pendienteCobro THEN m.monto
  WHEN m.tipo = :egreso AND m.estadoPago != :pendienteReembolso THEN -m.monto
  ELSE 0
END)`;

export const SALDO_PARAMS = {
  ingreso: TipoMovimiento.INGRESO,
  egreso: TipoMovimiento.EGRESO,
  pendienteCobro: EstadoPago.PENDIENTE_COBRO,
  pendienteReembolso: EstadoPago.PENDIENTE_REEMBOLSO,
} as const;

const CENTAVOS_POR_PESO = 100;

export type MovimientoConEfecto = Pick<
  Movimiento,
  'tipo' | 'monto' | 'estadoPago'
>;

/** Un cambio de saldo en una caja: positivo suma, negativo resta. */
export interface CambioSaldo {
  readonly cajaId: string;
  readonly delta: number;
}

/** Una caja que quedaría en negativo si se aplicaran los cambios. */
export interface CajaEnNegativo {
  readonly cajaId: string;
  readonly saldoActual: number;
  readonly montoADescontar: number;
}

const aCentavos = (monto: number): number =>
  Math.round(monto * CENTAVOS_POR_PESO);

const aPesos = (centavos: number): number => centavos / CENTAVOS_POR_PESO;

/** Cuánto mueve un movimiento el saldo de su caja (ver SALDO_SUM_EXPRESSION). */
export function efectoEnSaldo(mov: MovimientoConEfecto): number {
  // Postgres devuelve los decimal como string: se normaliza acá.
  const monto = Number(mov.monto);
  if (
    mov.tipo === TipoMovimiento.INGRESO &&
    mov.estadoPago !== EstadoPago.PENDIENTE_COBRO
  ) {
    return monto;
  }
  if (
    mov.tipo === TipoMovimiento.EGRESO &&
    mov.estadoPago !== EstadoPago.PENDIENTE_REEMBOLSO
  ) {
    return -monto;
  }
  return 0;
}

/** Borrar movimientos = aplicar en cada caja el efecto opuesto al que tenían. */
export function cambiosDeReversion(
  movimientos: readonly (MovimientoConEfecto & Pick<Movimiento, 'cajaId'>)[],
): CambioSaldo[] {
  return movimientos.map((mov) => ({
    cajaId: mov.cajaId,
    delta: -efectoEnSaldo(mov),
  }));
}

/** Suma los cambios por caja (en centavos, para no arrastrar errores de float). */
export function sumarPorCaja(
  cambios: readonly CambioSaldo[],
): ReadonlyMap<string, number> {
  const centavos = cambios.reduce(
    (acc, { cajaId, delta }) =>
      new Map(acc).set(cajaId, (acc.get(cajaId) ?? 0) + aCentavos(delta)),
    new Map<string, number>(),
  );
  return new Map(
    [...centavos].map(([cajaId, total]) => [cajaId, aPesos(total)]),
  );
}

/**
 * Cajas que quedarían por debajo de cero. Solo cuenta lo que resta: un cambio
 * que sube el saldo nunca se bloquea, aunque la caja ya esté en negativo
 * (justamente es lo que la arregla).
 */
export function cajasQueQuedanEnNegativo(
  deltas: ReadonlyMap<string, number>,
  saldos: ReadonlyMap<string, number>,
): CajaEnNegativo[] {
  return [...deltas]
    .filter(([, delta]) => delta < 0)
    .map(([cajaId, delta]) => ({
      cajaId,
      saldoActual: saldos.get(cajaId) ?? 0,
      montoADescontar: -delta,
    }))
    .filter(
      ({ saldoActual, montoADescontar }) =>
        aCentavos(saldoActual) - aCentavos(montoADescontar) < 0,
    );
}
