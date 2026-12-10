import { NotFoundException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { nowDate } from '@scout/shared/time';
import { Caja } from '../cajas/entities/caja.entity';
import { Persona } from '../personas/entities/persona.entity';
import { CreateMovimientoDto } from './dtos/create-movimiento.dto';
import { Movimiento } from './entities/movimiento.entity';

/**
 * Movimiento a crear en lote: el id lo genera el llamador para poder
 * insertar pares ya linkeados (`movimientoRelacionadoId`) en un solo INSERT.
 */
export type NuevoMovimiento = CreateMovimientoDto & {
  id: string;
  movimientoRelacionadoId?: string;
};

type EntidadReferenciada = typeof Caja | typeof Persona;
type EtiquetaReferencia = 'Caja' | 'Persona';

export function noEncontrada(
  etiqueta: EtiquetaReferencia,
  id: string,
): NotFoundException {
  return new NotFoundException(`${etiqueta} con ID ${id} no encontrada`);
}

export function buildMovimientoPayload(
  dto: CreateMovimientoDto,
  registradoPorId?: string,
): Partial<Movimiento> {
  return {
    ...dto,
    fecha: dto.fecha ?? nowDate(),
    ...(registradoPorId ? { registradoPorId } : {}),
  };
}

/** Ids distintos que existen (no soft-deleted), en UNA query. */
async function idsExistentes(
  manager: EntityManager,
  params: { entity: EntidadReferenciada; ids: readonly string[] },
): Promise<ReadonlySet<string>> {
  const unicos = [...new Set(params.ids)];
  const filas: { id: string }[] = await manager.find(params.entity, {
    select: { id: true },
    where: { id: In(unicos) },
  });
  return new Set(filas.map((f) => f.id));
}

function personasDe(dto: CreateMovimientoDto): string[] {
  return dto.personaAReembolsarId
    ? [dto.responsableId, dto.personaAReembolsarId]
    : [dto.responsableId];
}

/**
 * Valida en lote las referencias de los dtos con una query por entidad.
 * Lanza el mismo NotFound que la validación individual, para la primera
 * referencia faltante en el mismo orden (caja, responsable, a reembolsar).
 */
export async function validarReferenciasEnLote(
  manager: EntityManager,
  dtos: readonly CreateMovimientoDto[],
): Promise<void> {
  const cajas = await idsExistentes(manager, {
    entity: Caja,
    ids: dtos.map((d) => d.cajaId),
  });
  const personas = await idsExistentes(manager, {
    entity: Persona,
    ids: dtos.flatMap(personasDe),
  });
  for (const dto of dtos) {
    if (!cajas.has(dto.cajaId)) throw noEncontrada('Caja', dto.cajaId);
    const faltante = personasDe(dto).find((id) => !personas.has(id));
    if (faltante) throw noEncontrada('Persona', faltante);
  }
}
