/** Form de "Cambiar precio": validación por campo y mapeo a DTO. */
import {
  APLICAR_PRECIO_CAMPAMENTO,
  type AplicarPrecioCampamento,
  type CambiarPrecioCampamentoDto,
} from '@/shared/domain';
import { CAMBIO_PRECIO_COPY as C } from '@/features/campamentos/constants/copy';
import { decimalPlaces } from '@/shared/validators';

const MONEY_DECIMALS = 2;

export interface PreciosActuales {
  readonly costoPorPersona: number;
  readonly costoEducadores: number;
}

export interface CambioPrecioDraft {
  readonly costoPorPersona: number | null;
  readonly costoEducadores: number | null;
  readonly aplicarA: AplicarPrecioCampamento;
}

export interface CambioPrecioErrors {
  readonly costoPorPersona?: string;
  readonly costoEducadores?: string;
  /** Error de formulario (ningún precio nuevo). */
  readonly form?: string;
}

/** Ambos precios arrancan con el valor vigente: editar uno no pisa el otro. */
export function initialCambioPrecioDraft(actual: PreciosActuales): CambioPrecioDraft {
  return { ...actual, aplicarA: APLICAR_PRECIO_CAMPAMENTO.TODOS };
}

/** Un precio cuenta como "nuevo" si no está vacío y difiere del vigente. */
function changed(value: number | null, current: number): value is number {
  return value !== null && value !== current;
}

export function toCambioPrecioDto(
  draft: CambioPrecioDraft,
  actual: PreciosActuales,
): CambiarPrecioCampamentoDto {
  return {
    ...(changed(draft.costoPorPersona, actual.costoPorPersona) && {
      costoPorPersona: draft.costoPorPersona,
    }),
    ...(changed(draft.costoEducadores, actual.costoEducadores) && {
      costoEducadores: draft.costoEducadores,
    }),
    aplicarA: draft.aplicarA,
  };
}

function priceError(value: number | null, min: { readonly exclusive: boolean; readonly message: string }): string | undefined {
  if (value === null) return undefined;
  const belowMin = min.exclusive ? value <= 0 : value < 0;
  if (belowMin || decimalPlaces(MONEY_DECIMALS)(value) !== null) return min.message;
  return undefined;
}

/** Errores por campo; `form` si, válidos los campos, no queda ningún precio nuevo. */
export function cambioPrecioErrors(
  draft: CambioPrecioDraft,
  actual: PreciosActuales,
): CambioPrecioErrors {
  const costoPorPersona = priceError(draft.costoPorPersona, {
    exclusive: true,
    message: C.COSTO_PERSONA_INVALIDO,
  });
  const costoEducadores = priceError(draft.costoEducadores, {
    exclusive: false,
    message: C.COSTO_EDUCADORES_INVALIDO,
  });
  const fieldErrors = {
    ...(costoPorPersona && { costoPorPersona }),
    ...(costoEducadores && { costoEducadores }),
  };
  if (Object.keys(fieldErrors).length > 0) return fieldErrors;
  const dto = toCambioPrecioDto(draft, actual);
  const hasPrice = dto.costoPorPersona !== undefined || dto.costoEducadores !== undefined;
  return hasPrice ? {} : { form: C.SIN_PRECIO };
}
