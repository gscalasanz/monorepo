import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CambioPrecioCampamentoService } from './cambio-precio-campamento.service';
import { Campamento } from '../entities/campamento.entity';
import { CampamentoParticipante } from '../entities/campamento-participante.entity';
import { BonificacionesService } from '../../bonificaciones/bonificaciones.service';
import { MovimientosService } from '../../movimientos/movimientos.service';
import { CajasService } from '../../cajas/cajas.service';
import { Movimiento } from '../../movimientos/entities/movimiento.entity';
import {
  AplicarPrecioCampamento,
  ConceptoMovimiento,
  EstadoPago,
  MedioPago,
  PersonaType,
  TipoMovimiento,
} from '../../../common/enums';

const CAMP_ID = 'camp-1';
const { TODOS, SOLO_NUEVOS } = AplicarPrecioCampamento;

interface PartSpec {
  id: string;
  tipo?: PersonaType;
  A: number;
  B: number;
  T: number;
  deletedAt?: Date | null;
  sinEgreso?: boolean;
}

describe('CambioPrecioCampamentoService', () => {
  const lockQb = {
    setLock: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getOne: jest.fn(),
  };
  const manager = {
    findOne: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(() => lockQb),
  };
  const campamentoRepository = { findOne: jest.fn() };
  const bonificaciones = {
    revertirConManager: jest.fn(),
    otorgarConManager: jest.fn(),
  };
  const movimientosService = {
    findByRelatedEntity: jest.fn(),
    createWithManager: jest.fn(),
  };
  const cajasService = {
    findCajaGrupo: jest.fn(),
    getOrCreateCajaPersonalConManager: jest.fn(),
  };
  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };
  const service = new CambioPrecioCampamentoService(
    campamentoRepository as never,
    bonificaciones as unknown as BonificacionesService,
    movimientosService as unknown as MovimientosService,
    cajasService as unknown as CajasService,
    dataSource as unknown as DataSource,
  );

  const armar = (parts: PartSpec[]) => {
    const campamento = {
      id: CAMP_ID,
      nombre: 'Verano',
      costoPorPersona: '400',
      costoEducadores: '100',
      participantes: parts.map((p) => ({
        id: `cp-${p.id}`,
        personaId: p.id,
        montoAsignado: String(p.A),
        montoBonificado: String(p.B),
        deletedAt: p.deletedAt ?? null,
        persona: {
          id: p.id,
          nombre: `Nombre ${p.id}`,
          tipo: p.tipo ?? PersonaType.PROTAGONISTA,
        },
      })),
    };
    const movimientos = parts.flatMap((p) => [
      ...(p.T > 0
        ? [
            {
              id: `pago-${p.id}`,
              tipo: TipoMovimiento.INGRESO,
              concepto: ConceptoMovimiento.CAMPAMENTO_PAGO,
              responsableId: p.id,
              monto: String(p.T),
              deletedAt: null,
            },
          ]
        : []),
      ...(p.B > 0 && !p.sinEgreso
        ? [
            {
              id: `egreso-${p.id}`,
              tipo: TipoMovimiento.EGRESO,
              concepto: ConceptoMovimiento.BONIFICACION_OTORGADA,
              responsableId: p.id,
              monto: String(p.B),
              deletedAt: null,
            },
          ]
        : []),
    ]);
    manager.findOne.mockResolvedValue(campamento);
    manager.find.mockResolvedValue(movimientos);
    campamentoRepository.findOne.mockResolvedValue(campamento);
    movimientosService.findByRelatedEntity.mockResolvedValue(movimientos);
  };

  const aplicar = (dto: Parameters<typeof service.aplicar>[0]['dto']) =>
    service.aplicar({ campamentoId: CAMP_ID, dto, registradoPorId: 'u1' });

  beforeEach(() => {
    jest.clearAllMocks();
    lockQb.getOne.mockResolvedValue({ id: CAMP_ID });
    cajasService.findCajaGrupo.mockResolvedValue({ id: 'caja-grupo' });
    cajasService.getOrCreateCajaPersonalConManager.mockImplementation(
      (_m: unknown, { propietarioId }: { propietarioId: string }) =>
        Promise.resolve({ id: `caja-personal-${propietarioId}` }),
    );
    let seq = 0;
    movimientosService.createWithManager.mockImplementation(() =>
      Promise.resolve({ id: `mov-${++seq}` }),
    );
  });

  it('sin precios lanza SIN_PRECIO', async () => {
    await expect(aplicar({ aplicarA: TODOS })).rejects.toThrow(
      new BadRequestException('Indicá al menos un precio nuevo'),
    );
    await expect(
      service.previsualizar(CAMP_ID, { aplicarA: TODOS }),
    ).rejects.toThrow(BadRequestException);
  });

  it('campamento inexistente lanza NotFound', async () => {
    manager.findOne.mockResolvedValue(null);
    await expect(
      aplicar({ costoPorPersona: 300, aplicarA: TODOS }),
    ).rejects.toThrow(NotFoundException);
  });

  describe('bloqueo del campamento (concurrencia)', () => {
    it('bloquea la fila del campamento antes de leer el estado', async () => {
      armar([{ id: 'p1', A: 400, B: 0, T: 400 }]);
      await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
      expect(lockQb.setLock).toHaveBeenCalledWith('pessimistic_write');
      expect(lockQb.where).toHaveBeenCalledWith('c.id = :id', {
        id: CAMP_ID,
      });
      const lockOrder = lockQb.getOne.mock.invocationCallOrder[0];
      expect(lockOrder).toBeLessThan(
        manager.findOne.mock.invocationCallOrder[0],
      );
      expect(lockOrder).toBeLessThan(manager.find.mock.invocationCallOrder[0]);
    });

    it('si el campamento no existe al bloquear lanza NotFound y no lee más', async () => {
      lockQb.getOne.mockResolvedValue(null);
      await expect(
        aplicar({ costoPorPersona: 300, aplicarA: TODOS }),
      ).rejects.toThrow(
        new NotFoundException(`Campamento con ID ${CAMP_ID} no encontrado`),
      );
      expect(manager.findOne).not.toHaveBeenCalled();
    });
  });

  it('busca la caja grupo una sola vez aunque haya varios excedentes', async () => {
    armar([
      { id: 'p1', A: 400, B: 0, T: 400 },
      { id: 'p2', A: 400, B: 0, T: 400 },
    ]);
    await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
    expect(movimientosService.createWithManager).toHaveBeenCalledTimes(4);
    expect(cajasService.findCajaGrupo).toHaveBeenCalledTimes(1);
  });

  it('solo_nuevos actualiza solo el campamento', async () => {
    armar([{ id: 'p1', A: 400, B: 100, T: 200 }]);
    const r = await aplicar({ costoPorPersona: 300, aplicarA: SOLO_NUEVOS });
    expect(r.ajustes).toEqual([]);
    expect(r.aplicado).toBe(true);
    expect(manager.update).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledWith(Campamento, CAMP_ID, {
      costoPorPersona: 300,
    });
    expect(bonificaciones.revertirConManager).not.toHaveBeenCalled();
    expect(bonificaciones.otorgarConManager).not.toHaveBeenCalled();
  });

  it('todos 400->300 con B100 T200: sin devolución ni cuenta', async () => {
    armar([{ id: 'p1', A: 400, B: 100, T: 200 }]);
    const r = await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
    expect(r.ajustes).toHaveLength(1);
    expect(r.ajustes[0]).toMatchObject({
      devueltoAlFondo: 0,
      acreditadoACuenta: 0,
      montoAsignadoNuevo: 300,
    });
    expect(manager.update).toHaveBeenCalledWith(
      CampamentoParticipante,
      'cp-p1',
      { montoAsignado: 300, montoBonificado: 100 },
    );
    expect(bonificaciones.revertirConManager).not.toHaveBeenCalled();
  });

  it('todos 400->200 con B200 T200: revierte sin re-otorgar', async () => {
    armar([{ id: 'p1', A: 400, B: 200, T: 200 }]);
    const r = await aplicar({ costoPorPersona: 200, aplicarA: TODOS });
    expect(bonificaciones.revertirConManager).toHaveBeenCalledWith(
      manager,
      'egreso-p1',
    );
    expect(bonificaciones.otorgarConManager).not.toHaveBeenCalled();
    expect(manager.update).toHaveBeenCalledWith(
      CampamentoParticipante,
      'cp-p1',
      { montoAsignado: 200, montoBonificado: 0 },
    );
    expect(r.totales).toEqual({
      devueltoAlFondo: 200,
      acreditadoACuentas: 0,
      participantesAfectados: 1,
    });
  });

  it('todos 400->350: B200 T100 no cambia la bonificación', async () => {
    armar([{ id: 'p1', A: 400, B: 200, T: 100 }]);
    await aplicar({ costoPorPersona: 350, aplicarA: TODOS });
    expect(bonificaciones.revertirConManager).not.toHaveBeenCalled();
    expect(bonificaciones.otorgarConManager).not.toHaveBeenCalled();
  });

  it('todos 400->350 con B200 T200: revierte y re-otorga 150', async () => {
    armar([{ id: 'p1', A: 400, B: 200, T: 200 }]);
    await aplicar({ costoPorPersona: 350, aplicarA: TODOS });
    expect(bonificaciones.revertirConManager).toHaveBeenCalledWith(
      manager,
      'egreso-p1',
    );
    expect(bonificaciones.otorgarConManager).toHaveBeenCalledWith(manager, {
      personaId: 'p1',
      monto: 150,
      campamentoId: CAMP_ID,
      descripcion: 'Bonificación campamento "Verano"',
      registradoPorId: 'u1',
    });
  });

  it('todos con el mismo precio no escribe participantes', async () => {
    armar([{ id: 'p1', A: 400, B: 0, T: 0 }]);
    const r = await aplicar({ costoPorPersona: 400, aplicarA: TODOS });
    expect(r.ajustes).toEqual([]);
    expect(manager.update).toHaveBeenCalledTimes(1);
    expect(manager.update).toHaveBeenCalledWith(Campamento, CAMP_ID, {
      costoPorPersona: 400,
    });
  });

  it('educador a costo 0 con B50 revierte, no otorga y asigna 0', async () => {
    armar([{ id: 'e1', tipo: PersonaType.EDUCADOR, A: 100, B: 50, T: 0 }]);
    await aplicar({ costoEducadores: 0, aplicarA: TODOS });
    expect(bonificaciones.revertirConManager).toHaveBeenCalledWith(
      manager,
      'egreso-e1',
    );
    expect(bonificaciones.otorgarConManager).not.toHaveBeenCalled();
    expect(manager.update).toHaveBeenCalledWith(
      CampamentoParticipante,
      'cp-e1',
      { montoAsignado: 0, montoBonificado: 0 },
    );
  });

  it('solo costoPorPersona deja educadores intactos', async () => {
    armar([
      { id: 'p1', A: 400, B: 0, T: 0 },
      { id: 'e1', tipo: PersonaType.EDUCADOR, A: 100, B: 0, T: 0 },
    ]);
    const r = await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
    expect(r.ajustes.map((a) => a.personaId)).toEqual(['p1']);
    expect(r.costoEducadores).toBe(100);
    expect(r.costoPorPersona).toBe(300);
    expect(manager.update).not.toHaveBeenCalledWith(
      CampamentoParticipante,
      'cp-e1',
      expect.anything(),
    );
  });

  it('ignora participantes dados de baja', async () => {
    armar([{ id: 'p1', A: 400, B: 0, T: 0, deletedAt: new Date() }]);
    const r = await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
    expect(r.ajustes).toEqual([]);
  });

  describe('excedente a cuenta personal', () => {
    const movBase = {
      concepto: ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
      medioPago: MedioPago.SALDO_PERSONAL,
      estadoPago: EstadoPago.PAGADO,
      campamentoId: CAMP_ID,
      responsableId: 'p1',
      monto: 100,
      descripcion: 'Excedente campamento "Verano" por cambio de precio',
      requiereComprobante: false,
    };

    it('400->300 con T400: crea egreso grupo e ingreso personal linkeados', async () => {
      armar([{ id: 'p1', A: 400, B: 0, T: 400 }]);
      const r = await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
      expect(r.ajustes[0].acreditadoACuenta).toBe(100);
      expect(movimientosService.createWithManager).toHaveBeenNthCalledWith(
        1,
        manager,
        expect.objectContaining({
          ...movBase,
          cajaId: 'caja-grupo',
          tipo: TipoMovimiento.EGRESO,
        }),
        'u1',
      );
      expect(movimientosService.createWithManager).toHaveBeenNthCalledWith(
        2,
        manager,
        expect.objectContaining({
          ...movBase,
          cajaId: 'caja-personal-p1',
          tipo: TipoMovimiento.INGRESO,
        }),
        'u1',
      );
      expect(manager.update).toHaveBeenCalledWith(Movimiento, 'mov-1', {
        movimientoRelacionadoId: 'mov-2',
      });
      expect(manager.update).toHaveBeenCalledWith(Movimiento, 'mov-2', {
        movimientoRelacionadoId: 'mov-1',
      });
    });

    it('400->100 con B200 T200: revierte, no otorga y acredita 100', async () => {
      armar([{ id: 'p1', A: 400, B: 200, T: 200 }]);
      const r = await aplicar({ costoPorPersona: 100, aplicarA: TODOS });
      expect(bonificaciones.revertirConManager).toHaveBeenCalledWith(
        manager,
        'egreso-p1',
      );
      expect(bonificaciones.otorgarConManager).not.toHaveBeenCalled();
      expect(r.ajustes[0]).toMatchObject({
        devueltoAlFondo: 200,
        acreditadoACuenta: 100,
      });
      expect(movimientosService.createWithManager).toHaveBeenCalledTimes(2);
    });

    it('resuelve la caja personal con el manager (la crea si falta)', async () => {
      armar([{ id: 'p1', A: 400, B: 0, T: 400 }]);
      await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
      expect(
        cajasService.getOrCreateCajaPersonalConManager,
      ).toHaveBeenCalledWith(manager, {
        propietarioId: 'p1',
        nombrePropietario: 'Nombre p1',
      });
    });

    it('sin excedente no crea movimientos', async () => {
      armar([{ id: 'p1', A: 400, B: 100, T: 200 }]);
      await aplicar({ costoPorPersona: 300, aplicarA: TODOS });
      expect(movimientosService.createWithManager).not.toHaveBeenCalled();
    });

    it('ajusta todas las bonificaciones antes de crear cualquier excedente', async () => {
      // p1 (primero en la lista) genera excedente; p2 revierte y re-otorga.
      armar([
        { id: 'p1', A: 400, B: 0, T: 400 },
        { id: 'p2', A: 400, B: 200, T: 200 },
      ]);
      await aplicar({ costoPorPersona: 300, aplicarA: TODOS });

      const ultimaBonificacion = Math.max(
        ...bonificaciones.revertirConManager.mock.invocationCallOrder,
        ...bonificaciones.otorgarConManager.mock.invocationCallOrder,
      );
      const primerExcedente = Math.min(
        ...movimientosService.createWithManager.mock.invocationCallOrder,
      );
      expect(bonificaciones.revertirConManager).toHaveBeenCalledTimes(1);
      expect(movimientosService.createWithManager).toHaveBeenCalledTimes(2);
      expect(ultimaBonificacion).toBeLessThan(primerExcedente);
    });

    describe('agrupación con excedente', () => {
      const dto = { costoPorPersona: 300, aplicarA: TODOS };
      const partes: PartSpec[] = [
        { id: 'a1', tipo: PersonaType.AGRUPACION, A: 400, B: 0, T: 400 },
        { id: 'p2', A: 400, B: 0, T: 400 },
      ];

      it('aplicar lanza 400 con el nombre y no escribe nada', async () => {
        armar(partes);
        await expect(aplicar(dto)).rejects.toThrow(
          new BadRequestException(
            'No se puede acreditar el excedente a Nombre a1: las agrupaciones no tienen cuenta personal.',
          ),
        );
        expect(manager.update).not.toHaveBeenCalled();
        expect(movimientosService.createWithManager).not.toHaveBeenCalled();
        expect(bonificaciones.revertirConManager).not.toHaveBeenCalled();
        expect(
          cajasService.getOrCreateCajaPersonalConManager,
        ).not.toHaveBeenCalled();
      });

      it('previsualizar lanza el mismo error', async () => {
        armar(partes);
        await expect(service.previsualizar(CAMP_ID, dto)).rejects.toThrow(
          /Nombre a1/,
        );
      });

      it('agrupación sin excedente no bloquea', async () => {
        armar([{ id: 'a1', tipo: PersonaType.AGRUPACION, A: 400, B: 0, T: 0 }]);
        const r = await aplicar(dto);
        expect(r.ajustes).toHaveLength(1);
      });
    });
  });

  it('previsualizar devuelve los mismos ajustes que aplicar sin transacción', async () => {
    armar([{ id: 'p1', A: 400, B: 200, T: 200 }]);
    const dto = { costoPorPersona: 350, aplicarA: TODOS };
    const preview = await service.previsualizar(CAMP_ID, dto);
    expect(dataSource.transaction).not.toHaveBeenCalled();
    const real = await aplicar(dto);
    expect(preview.aplicado).toBe(false);
    expect(preview.ajustes).toEqual(real.ajustes);
  });

  describe('bonificación sin movimiento de egreso', () => {
    const dto = { costoPorPersona: 200, aplicarA: TODOS };

    it('aplicar lanza y no escribe nada', async () => {
      armar([{ id: 'p1', A: 400, B: 200, T: 200, sinEgreso: true }]);
      await expect(aplicar(dto)).rejects.toThrow(/Nombre p1/);
      expect(manager.update).not.toHaveBeenCalled();
      expect(bonificaciones.revertirConManager).not.toHaveBeenCalled();
      expect(bonificaciones.otorgarConManager).not.toHaveBeenCalled();
    });

    it('previsualizar lanza el mismo error', async () => {
      armar([{ id: 'p1', A: 400, B: 200, T: 200, sinEgreso: true }]);
      await expect(service.previsualizar(CAMP_ID, dto)).rejects.toThrow(
        /No se encontró el movimiento de la bonificación de: Nombre p1/,
      );
    });

    it('no bloquea si la bonificación no cambia', async () => {
      armar([{ id: 'p1', A: 400, B: 200, T: 100, sinEgreso: true }]);
      const r = await aplicar({ costoPorPersona: 350, aplicarA: TODOS });
      expect(r.ajustes).toHaveLength(1);
      expect(bonificaciones.revertirConManager).not.toHaveBeenCalled();
    });
  });
});
