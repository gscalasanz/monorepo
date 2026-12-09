export const CAMBIO_PRECIO_MESSAGES = {
  SIN_PRECIO: 'Indicá al menos un precio nuevo',
  // Temporal: se elimina cuando el excedente se acredite a la cuenta personal.
  EXCEDENTE_NO_SOPORTADO: (nombres: string[]): string =>
    `No se puede aplicar el cambio: el nuevo precio deja excedente a favor de ${nombres.join(', ')}`,
} as const;
