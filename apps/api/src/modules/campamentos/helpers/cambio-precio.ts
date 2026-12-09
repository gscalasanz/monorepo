import { PersonaType } from '../../../common/enums';
import { roundCents } from '../../../common/utils/money.util';

/** Precios nuevos del campamento que vinieron en el body del cambio. */
export interface PreciosNuevos {
  readonly costoPorPersona?: number;
  readonly costoEducadores?: number;
}

/** Estado actual de un participante antes del cambio de precio. */
export interface EstadoPrecioParticipante {
  /** A: monto asignado. */
  readonly montoAsignado: number;
  /** B: monto bonificado por el fondo solidario. */
  readonly montoBonificado: number;
  /** T: aporte neto (pagos menos excedentes ya acreditados). */
  readonly aporteNeto: number;
}

/** Resultado del ajuste calculado para un participante. */
export interface AjusteCalculado {
  readonly montoAsignado: number;
  readonly montoBonificado: number;
  /** Bonificación que vuelve al fondo solidario. */
  readonly devueltoAlFondo: number;
  /** Excedente que se acredita a la cuenta personal. */
  readonly acreditadoACuenta: number;
}

/**
 * Devuelve el precio nuevo que corresponde al tipo de persona, o `null` si
 * ese precio no vino en el body (educador sin `costoEducadores`, etc.).
 */
export function resolverPrecioNuevo(
  tipo: PersonaType,
  precios: PreciosNuevos,
): number | null {
  const precio =
    tipo === PersonaType.EDUCADOR
      ? precios.costoEducadores
      : precios.costoPorPersona;
  return precio ?? null;
}

/**
 * Calcula el ajuste de un participante según las reglas de negocio:
 * - bonificadoNuevo = max(0, min(B, P' - T)); devueltoAlFondo = B - bonificadoNuevo
 * - acreditadoACuenta = max(0, T - P')
 * El montoAsignado pasa a ser el precio nuevo. No lanza con inputs negativos
 * (vienen de la base): las fórmulas con max/min ya los acotan.
 */
export function calcularAjustePrecio(
  estado: EstadoPrecioParticipante,
  precioNuevo: number,
): AjusteCalculado {
  const { montoBonificado, aporteNeto } = estado;
  const bonificadoNuevo = roundCents(
    Math.max(0, Math.min(montoBonificado, precioNuevo - aporteNeto)),
  );
  return {
    montoAsignado: roundCents(precioNuevo),
    montoBonificado: bonificadoNuevo,
    devueltoAlFondo: roundCents(montoBonificado - bonificadoNuevo),
    acreditadoACuenta: roundCents(Math.max(0, aporteNeto - precioNuevo)),
  };
}
