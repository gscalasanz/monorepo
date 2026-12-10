import { EntityManager, In, Not } from 'typeorm';
import { EstadoPago, TipoMovimiento } from '../../../common/enums';
import { Caja } from '../../cajas/entities/caja.entity';
import { Movimiento } from '../entities/movimiento.entity';
import {
  CajaEnNegativo,
  CambioSaldo,
  SALDO_PARAMS,
  SALDO_SUM_EXPRESSION,
  cajasQueQuedanEnNegativo,
  cambiosDeReversion,
  sumarPorCaja,
} from './saldo.rules';
import {
  CajaSinSaldo,
  EgresoReciente,
  SaldoInsuficienteException,
} from './saldo-insuficiente.exception';

const ULTIMOS_EGRESOS_LIMIT = 5;
const CAJA_SIN_NOMBRE = 'Caja';

/**
 * Guarda de "ninguna corrección deja una caja en negativo".
 *
 * Todo camino que borra o corrige plata ya registrada (eliminar una venta, un
 * evento, un pago de campamento/inscripción, una bonificación, un movimiento)
 * pasa por acá, DENTRO de su transacción y ANTES de escribir:
 *
 *  1. Bloquea las cajas afectadas (`FOR UPDATE`, en orden de id para no
 *     generar deadlocks): dos admins borrando a la vez no pueden pasar ambos
 *     el chequeo con el mismo saldo.
 *  2. Lee el saldo con el manager de la transacción (ve lo ya hecho en ella;
 *     ver la nota de BonificacionesService).
 *  3. Si alguna caja quedaría bajo cero, rechaza con sus últimos egresos.
 *
 * Solo frena lo que RESTA: subir el saldo nunca se bloquea.
 */
export async function assertNoDejaCajasEnNegativo(
  manager: EntityManager,
  cambios: readonly CambioSaldo[],
): Promise<void> {
  const deltas = sumarPorCaja(cambios);
  const cajasQueRestan = [...deltas]
    .filter(([, delta]) => delta < 0)
    .map(([cajaId]) => cajaId)
    .sort();
  if (cajasQueRestan.length === 0) return;

  await bloquearCajas(manager, cajasQueRestan);
  const saldos = await leerSaldos(manager, cajasQueRestan);
  const enNegativo = cajasQueQuedanEnNegativo(deltas, saldos);
  if (enNegativo.length === 0) return;

  const detalle = await Promise.all(
    enNegativo.map((caja) => detallarCaja(manager, caja)),
  );
  throw new SaldoInsuficienteException(detalle);
}

/**
 * Borra (soft) los movimientos vivos con esos ids, previo chequeo de saldo.
 * Acepta ids nulos para que el que llama pase "movimiento y su relacionado"
 * sin filtrar. Devuelve los movimientos borrados.
 */
export async function revertirMovimientos(
  manager: EntityManager,
  ids: readonly (string | null | undefined)[],
): Promise<Movimiento[]> {
  const idsValidos = [...new Set(ids)].filter(
    (id): id is string => typeof id === 'string' && id.length > 0,
  );
  if (idsValidos.length === 0) return [];

  const movimientos = await manager.find(Movimiento, {
    where: { id: In(idsValidos) },
  });
  if (movimientos.length === 0) return [];

  await assertNoDejaCajasEnNegativo(manager, cambiosDeReversion(movimientos));
  return manager.softRemove(movimientos);
}

async function bloquearCajas(
  manager: EntityManager,
  cajaIds: readonly string[],
): Promise<void> {
  await manager.query(
    `SELECT id FROM cajas WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
    [cajaIds],
  );
}

async function leerSaldos(
  manager: EntityManager,
  cajaIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const rows: { caja_id: string; saldo: string | null }[] = await manager
    .createQueryBuilder(Movimiento, 'm')
    .select('m.caja_id', 'caja_id')
    .addSelect(SALDO_SUM_EXPRESSION, 'saldo')
    .where('m.caja_id IN (:...cajaIds)', { cajaIds })
    .andWhere('m.deletedAt IS NULL')
    .groupBy('m.caja_id')
    .setParameters(SALDO_PARAMS)
    .getRawMany();
  return new Map(rows.map((row) => [row.caja_id, Number(row.saldo ?? 0)]));
}

async function detallarCaja(
  manager: EntityManager,
  caja: CajaEnNegativo,
): Promise<CajaSinSaldo> {
  const [entidad, egresos] = await Promise.all([
    manager.findOne(Caja, {
      where: { id: caja.cajaId },
      relations: { propietario: true },
    }),
    manager.find(Movimiento, {
      where: {
        cajaId: caja.cajaId,
        tipo: TipoMovimiento.EGRESO,
        estadoPago: Not(EstadoPago.PENDIENTE_REEMBOLSO),
      },
      order: { fecha: 'DESC' },
      take: ULTIMOS_EGRESOS_LIMIT,
    }),
  ]);
  return {
    ...caja,
    cajaNombre:
      entidad?.nombre ?? entidad?.propietario?.nombre ?? CAJA_SIN_NOMBRE,
    ultimosEgresos: egresos.map(toEgresoReciente),
  };
}

function toEgresoReciente(mov: Movimiento): EgresoReciente {
  return {
    id: mov.id,
    fecha: mov.fecha,
    monto: Number(mov.monto),
    concepto: mov.concepto,
    descripcion: mov.descripcion,
    campamentoId: mov.campamentoId,
    inscripcionId: mov.inscripcionId,
    eventoId: mov.eventoId,
  };
}
