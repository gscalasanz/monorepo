import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  ApiErrorCode,
  CajaType,
  ConceptoMovimiento,
  EstadoPago,
  TipoMovimiento,
} from '../../../common/enums';
import { Caja } from '../../cajas/entities/caja.entity';
import { Movimiento } from '../entities/movimiento.entity';
import {
  assertNoDejaCajasEnNegativo,
  revertirMovimientos,
} from './saldo-guard';

const CAJA_PERSONAL = 'caja-personal';
const CAJA_GRUPO = 'caja-grupo';

const ingresoVenta = {
  id: 'mov-venta',
  cajaId: CAJA_PERSONAL,
  tipo: TipoMovimiento.INGRESO,
  monto: '76500.00',
  estadoPago: EstadoPago.PAGADO,
} as unknown as Movimiento;

const pagoCampamento = {
  id: 'mov-uso-saldo',
  cajaId: CAJA_PERSONAL,
  tipo: TipoMovimiento.EGRESO,
  monto: '83428.00',
  estadoPago: EstadoPago.PAGADO,
  concepto: ConceptoMovimiento.USO_SALDO_PERSONAL,
  descripcion: 'Pago campamento "verano 2026"',
  fecha: new Date('2026-09-26T16:48:50.633Z'),
  campamentoId: 'camp-1',
  inscripcionId: null,
  eventoId: null,
} as unknown as Movimiento;

interface Escenario {
  readonly saldos: Record<string, number>;
  readonly movimientosPorId?: readonly Movimiento[];
}

function crearManager(escenario: Escenario): jest.Mocked<EntityManager> {
  const rawSaldos = Object.entries(escenario.saldos).map(
    ([caja_id, saldo]) => ({ caja_id, saldo: String(saldo) }),
  );
  const qb = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    setParameters: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(rawSaldos),
  };
  return {
    query: jest.fn().mockResolvedValue([]),
    createQueryBuilder: jest.fn().mockReturnValue(qb),
    find: jest.fn().mockImplementation((entity: unknown) => {
      if (entity !== Movimiento) return Promise.resolve([]);
      return Promise.resolve(escenario.movimientosPorId ?? [pagoCampamento]);
    }),
    findOne: jest.fn().mockImplementation((entity: unknown) =>
      Promise.resolve(
        entity === Caja
          ? ({
              id: CAJA_PERSONAL,
              tipo: CajaType.PERSONAL,
              nombre: 'Cuenta Personal - Lull, Paulina',
            } as Caja)
          : null,
      ),
    ),
    softRemove: jest
      .fn()
      .mockImplementation((e: unknown) => Promise.resolve(e)),
  } as unknown as jest.Mocked<EntityManager>;
}

async function capturar(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba que la promesa fallara');
}

describe('saldo-guard', () => {
  describe('assertNoDejaCajasEnNegativo', () => {
    it('deja pasar un cambio que deja la caja en cero', async () => {
      const manager = crearManager({ saldos: { [CAJA_PERSONAL]: 50000 } });
      await expect(
        assertNoDejaCajasEnNegativo(manager, [
          { cajaId: CAJA_PERSONAL, delta: -50000 },
        ]),
      ).resolves.toBeUndefined();
    });

    it('bloquea las cajas con FOR UPDATE en orden antes de leer el saldo', async () => {
      const manager = crearManager({
        saldos: { [CAJA_PERSONAL]: 100, [CAJA_GRUPO]: 100 },
      });
      await assertNoDejaCajasEnNegativo(manager, [
        { cajaId: CAJA_PERSONAL, delta: -1 },
        { cajaId: CAJA_GRUPO, delta: -1 },
      ]);
      const [sql, params] = manager.query.mock.calls[0] as [string, string[][]];
      expect(sql).toContain('FOR UPDATE');
      expect(params[0]).toEqual([CAJA_GRUPO, CAJA_PERSONAL]);
    });

    it('no toca la base si ningún cambio resta saldo', async () => {
      const manager = crearManager({ saldos: {} });
      await assertNoDejaCajasEnNegativo(manager, [
        { cajaId: CAJA_GRUPO, delta: 500 },
      ]);
      expect(manager.query).not.toHaveBeenCalled();
    });

    it('rechaza con el detalle de la caja y sus últimos egresos', async () => {
      const manager = crearManager({ saldos: { [CAJA_PERSONAL]: 0 } });

      const error = await capturar(
        assertNoDejaCajasEnNegativo(manager, [
          { cajaId: CAJA_PERSONAL, delta: -76500 },
        ]),
      );

      expect(error).toBeInstanceOf(BadRequestException);
      const body = (error as BadRequestException).getResponse() as Record<
        string,
        unknown
      >;
      expect(body.code).toBe(ApiErrorCode.SALDO_INSUFICIENTE);
      expect(body.message).toContain('Cuenta Personal - Lull, Paulina');
      expect(body.message).toContain('$76.500');
      expect(body.cajas).toEqual([
        {
          cajaId: CAJA_PERSONAL,
          cajaNombre: 'Cuenta Personal - Lull, Paulina',
          saldoActual: 0,
          montoADescontar: 76500,
          ultimosEgresos: [
            {
              id: 'mov-uso-saldo',
              fecha: pagoCampamento.fecha,
              monto: 83428,
              concepto: ConceptoMovimiento.USO_SALDO_PERSONAL,
              descripcion: 'Pago campamento "verano 2026"',
              campamentoId: 'camp-1',
              inscripcionId: null,
              eventoId: null,
            },
          ],
        },
      ]);
    });
  });

  describe('revertirMovimientos', () => {
    it('borra los movimientos cuando el saldo alcanza', async () => {
      const manager = crearManager({
        saldos: { [CAJA_PERSONAL]: 80000 },
        movimientosPorId: [ingresoVenta],
      });
      await revertirMovimientos(manager, ['mov-venta']);
      expect(manager.softRemove).toHaveBeenCalledWith([ingresoVenta]);
    });

    it('no borra nada si alguna caja quedaría en negativo', async () => {
      const manager = crearManager({
        saldos: { [CAJA_PERSONAL]: 0 },
        movimientosPorId: [ingresoVenta],
      });
      const findMock = manager.find as jest.Mock;
      findMock
        .mockResolvedValueOnce([ingresoVenta])
        .mockResolvedValueOnce([pagoCampamento]);

      await expect(
        revertirMovimientos(manager, ['mov-venta']),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.softRemove).not.toHaveBeenCalled();
    });

    it('ignora ids nulos o vacíos y no hace nada si no queda ninguno', async () => {
      const manager = crearManager({ saldos: {} });
      await revertirMovimientos(manager, [null, undefined]);
      expect(manager.find).not.toHaveBeenCalled();
      expect(manager.softRemove).not.toHaveBeenCalled();
    });
  });
});
