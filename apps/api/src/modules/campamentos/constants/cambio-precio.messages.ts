export const CAMBIO_PRECIO_MESSAGES = {
  SIN_PRECIO: 'Indicá al menos un precio nuevo',
  AGRUPACION_CON_EXCEDENTE: (nombres: string[]): string =>
    `No se puede acreditar el excedente a ${nombres.join(', ')}: las agrupaciones no tienen cuenta personal.`,
  BONIFICACION_SIN_MOVIMIENTO: (nombres: string[]): string =>
    `No se encontró el movimiento de la bonificación de: ${nombres.join(', ')}. Revisala antes de cambiar el precio.`,
  CUENTA_PERSONAL_NO_RESUELTA: (nombre: string): string =>
    `No se pudo resolver la cuenta personal de ${nombre} para acreditar el excedente.`,
} as const;
