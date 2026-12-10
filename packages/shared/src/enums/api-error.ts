/** Códigos de error de negocio que el api manda en el cuerpo (`code`) y web interpreta. */

/**
 * `SALDO_INSUFICIENTE`: la acción (borrar o corregir algo ya registrado) dejaría una caja con
 * saldo negativo. El cuerpo trae además `cajas` con el detalle y los últimos egresos de cada una.
 */
export const ApiErrorCode = {
  SALDO_INSUFICIENTE: 'saldo_insuficiente',
} as const;
export type ApiErrorCode = (typeof ApiErrorCode)[keyof typeof ApiErrorCode];
