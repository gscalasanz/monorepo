const CENTS_FACTOR = 100;

/**
 * Redondea un monto a centavos. Los montos llegan de la base como decimales
 * (strings convertidos a number), así que todo resultado monetario pasa por acá.
 */
export function roundCents(value: number): number {
  return Math.round(value * CENTS_FACTOR) / CENTS_FACTOR;
}
