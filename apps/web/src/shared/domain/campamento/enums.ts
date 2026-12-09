/**
 * Enums de campamento. La definición vive en `@scout/shared/enums` (única para web y api);
 * acá se re-exporta con el nombre histórico del front (adaptador). Los `*_LABELS` son copy
 * de UI y se quedan en web.
 */
import {
  AplicarPrecioCampamento as APLICAR_PRECIO_CAMPAMENTO,
  EstadoPagoCampamento as ESTADO_PAGO_CAMPAMENTO,
  type AplicarPrecioCampamento,
  type EstadoPagoCampamento,
} from '@scout/shared/enums';

export { APLICAR_PRECIO_CAMPAMENTO, ESTADO_PAGO_CAMPAMENTO };
export type { AplicarPrecioCampamento, EstadoPagoCampamento };

export const APLICAR_PRECIO_LABELS: Readonly<
  Record<AplicarPrecioCampamento, string>
> = {
  solo_nuevos: 'Solo participantes nuevos',
  todos: 'Todos los participantes',
};

export const ESTADO_PAGO_CAMPAMENTO_LABELS: Readonly<
  Record<EstadoPagoCampamento, string>
> = {
  pendiente: 'Pendiente',
  parcial: 'Pago Parcial',
  pagado: 'Pagado',
  exento: 'Exento',
};
