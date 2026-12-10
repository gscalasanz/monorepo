import { EstadoPago, TipoMovimiento } from '../../../common/enums';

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
 * Shared by calcularSaldo and calcularSaldosBatch on purpose: this used to be
 * copy-pasted in both, and two copies of a money rule are a defect waiting for
 * someone to update only one of them.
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
