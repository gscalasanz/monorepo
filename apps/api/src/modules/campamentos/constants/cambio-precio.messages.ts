export const CAMBIO_PRECIO_MESSAGES = {
  SIN_PRECIO: 'Indicá al menos un precio nuevo',
  // Temporal: se elimina cuando el excedente se acredite a la cuenta personal.
  EXCEDENTE_NO_SOPORTADO: (nombres: string[]): string =>
    `No se puede aplicar el cambio: el nuevo precio deja excedente a favor de ${nombres.join(', ')}`,
  BONIFICACION_SIN_MOVIMIENTO: (nombres: string[]): string =>
    `No se encontró el movimiento de la bonificación de: ${nombres.join(', ')}. Revisala antes de cambiar el precio.`,
} as const;
