import { InternalServerErrorException } from '@nestjs/common';
import { NuevoMovimiento } from '../../movimientos/movimientos-lote';
import { AjustePrecioParticipanteDto } from '../dtos/cambio-precio-resultado.dto';
import { CAMBIO_PRECIO_MESSAGES } from '../constants/cambio-precio.messages';
import { construirMovimientosExcedente } from './excedente-movimientos';

/** Ajuste calculado junto con el id de la fila de participante a actualizar. */
export interface AjusteConParticipante {
  readonly participanteId: string;
  readonly dto: AjustePrecioParticipanteDto;
}

/** Un UPDATE de participantes: todas las filas que quedan con los mismos montos. */
export interface UpdateParticipantes {
  readonly ids: readonly string[];
  readonly montoAsignado: number;
  readonly montoBonificado: number;
}

/**
 * Agrupa los ajustes por `(montoAsignadoNuevo, montoBonificadoNuevo)` para
 * actualizar a todos los participantes con un UPDATE por combinación.
 * Mantiene el orden de primera aparición.
 */
export function agruparUpdatesParticipantes(
  ajustes: readonly AjusteConParticipante[],
): UpdateParticipantes[] {
  // Map local: se muta mientras se arma, pero nunca sale de la función.
  const grupos = new Map<
    string,
    { ids: string[]; montoAsignado: number; montoBonificado: number }
  >();
  for (const { participanteId, dto } of ajustes) {
    const clave = `${dto.montoAsignadoNuevo}|${dto.montoBonificadoNuevo}`;
    const grupo = grupos.get(clave);
    if (grupo) {
      grupo.ids.push(participanteId);
    } else {
      grupos.set(clave, {
        ids: [participanteId],
        montoAsignado: dto.montoAsignadoNuevo,
        montoBonificado: dto.montoBonificadoNuevo,
      });
    }
  }
  return [...grupos.values()];
}

/** Ajustes que generan excedente a acreditar en la cuenta personal. */
export function ajustesConExcedente(
  ajustes: readonly AjusteConParticipante[],
): AjustePrecioParticipanteDto[] {
  return ajustes.map((a) => a.dto).filter((a) => a.acreditadoACuenta > 0);
}

interface ExcedentesLoteParams {
  readonly excedentes: readonly AjustePrecioParticipanteDto[];
  readonly campamento: { readonly id: string; readonly nombre: string };
  readonly cajaGrupoId: string;
  /** Caja personal por personaId. */
  readonly cajasPersonales: ReadonlyMap<string, { readonly id: string }>;
  readonly generarId: () => string;
}

/**
 * Todos los pares EGRESO grupo / INGRESO personal de los excedentes, ya
 * linkeados entre sí, listos para un único alta en lote.
 */
export function construirExcedentesEnLote(
  params: ExcedentesLoteParams,
): NuevoMovimiento[] {
  const { excedentes, campamento, cajaGrupoId, cajasPersonales } = params;
  return excedentes.flatMap((a) => {
    const cajaPersonal = cajasPersonales.get(a.personaId);
    if (!cajaPersonal) {
      throw new InternalServerErrorException(
        CAMBIO_PRECIO_MESSAGES.CUENTA_PERSONAL_NO_RESUELTA(a.nombre),
      );
    }
    const { egreso, ingreso } = construirMovimientosExcedente({
      egresoId: params.generarId(),
      ingresoId: params.generarId(),
      personaId: a.personaId,
      campamentoId: campamento.id,
      monto: a.acreditadoACuenta,
      descripcion: `Excedente campamento "${campamento.nombre}" por cambio de precio`,
      cajaGrupoId,
      cajaPersonalId: cajaPersonal.id,
    });
    return [egreso, ingreso];
  });
}
