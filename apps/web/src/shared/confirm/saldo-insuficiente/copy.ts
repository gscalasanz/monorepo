/** Copy del detalle de "saldo insuficiente" en el diálogo de confirmación. */
export const SALDO_INSUFICIENTE_COPY = {
  VER_CAMPAMENTO: 'Ver campamento',
  VER_INSCRIPCION: 'Ver inscripción',
  VER_EVENTO: 'Ver evento',
  SIN_EGRESOS: 'Esta caja no tiene egresos registrados.',
  SALDO_ACTUAL: 'Saldo actual',
  A_DESCONTAR: 'Se descontaría',
  ultimosEgresos: (cajaNombre: string): string =>
    `Últimos movimientos que usaron el saldo de ${cajaNombre}`,
} as const;
