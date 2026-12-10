import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { MovimientosService, NuevoMovimiento } from './movimientos.service';
import { Movimiento } from './entities/movimiento.entity';
import { CajasService } from '../cajas/cajas.service';
import { Caja } from '../cajas/entities/caja.entity';
import { Persona } from '../personas/entities/persona.entity';
import { PersonasService } from '../personas/personas.service';
import { DeletionValidatorService } from '../../common/services/deletion-validator.service';
import {
  TipoMovimiento,
  ConceptoMovimiento,
  MedioPago,
  EstadoPago,
  CategoriaMovimiento,
} from '../../common/enums';
import { CreateMovimientoDto } from './dtos/create-movimiento.dto';
import {
  assertNoDejaCajasEnNegativo,
  revertirMovimientos,
} from './saldo/saldo-guard';

jest.mock('./saldo/saldo-guard');
const mockRevertir = jest.mocked(revertirMovimientos);
const mockAssertSaldo = jest.mocked(assertNoDejaCajasEnNegativo);

describe('MovimientosService', () => {
  let service: MovimientosService;
  let movimientoRepository: jest.Mocked<Repository<Movimiento>>;
  let cajasService: jest.Mocked<CajasService>;
  let personasService: jest.Mocked<PersonasService>;
  let dataSource: jest.Mocked<DataSource>;
  let deletionValidator: jest.Mocked<DeletionValidatorService>;
  let txManager: { save: jest.Mock };

  const mockCaja = { id: 'caja-uuid' };
  const mockPersona = { id: 'persona-uuid', nombre: 'Juan Scout' };
  const mockMovimiento: Partial<Movimiento> = {
    id: 'mov-uuid',
    cajaId: 'caja-uuid',
    tipo: TipoMovimiento.INGRESO,
    monto: 1000,
    concepto: ConceptoMovimiento.INSCRIPCION_GRUPO,
    responsableId: 'persona-uuid',
    medioPago: MedioPago.EFECTIVO,
    estadoPago: EstadoPago.PAGADO,
    fecha: new Date(),
    registradoPorId: null,
  };

  beforeEach(async () => {
    const mockMovimientoRepository = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn().mockReturnValue(mockMovimiento),
      save: jest.fn().mockResolvedValue(mockMovimiento),
      softRemove: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    const mockCajasService = {
      findOne: jest.fn().mockResolvedValue(mockCaja),
      findCajaGrupo: jest.fn().mockResolvedValue(mockCaja),
    };

    const mockPersonasService = {
      findOne: jest.fn().mockResolvedValue(mockPersona),
    };

    const mockDataSource = {
      transaction: jest.fn(),
    };
    txManager = {
      save: jest.fn((_target: unknown, entity: unknown) =>
        Promise.resolve(entity),
      ),
    };
    mockDataSource.transaction.mockImplementation(
      async (cb: (m: unknown) => Promise<unknown>) => cb(txManager),
    );
    mockRevertir.mockReset().mockResolvedValue([]);
    mockAssertSaldo.mockReset().mockResolvedValue(undefined);

    const mockDeletionValidator = {
      canDeleteMovimiento: jest.fn().mockResolvedValue({ canDelete: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MovimientosService,
        {
          provide: getRepositoryToken(Movimiento),
          useValue: mockMovimientoRepository,
        },
        { provide: CajasService, useValue: mockCajasService },
        { provide: PersonasService, useValue: mockPersonasService },
        { provide: DataSource, useValue: mockDataSource },
        {
          provide: DeletionValidatorService,
          useValue: mockDeletionValidator,
        },
      ],
    }).compile();

    service = module.get<MovimientosService>(MovimientosService);
    movimientoRepository = module.get(getRepositoryToken(Movimiento));
    cajasService = module.get(CajasService);
    personasService = module.get(PersonasService);
    dataSource = module.get(DataSource);
    deletionValidator = module.get(DeletionValidatorService);
  });

  describe('create', () => {
    const baseDto: CreateMovimientoDto = {
      cajaId: 'caja-uuid',
      tipo: TipoMovimiento.INGRESO,
      monto: 1000,
      concepto: ConceptoMovimiento.INSCRIPCION_GRUPO,
      responsableId: 'persona-uuid',
      estadoPago: EstadoPago.PAGADO,
    };

    it('should create a movimiento without registradoPorId when not provided', async () => {
      await service.create(baseDto);

      expect(movimientoRepository.create).toHaveBeenCalledWith(
        expect.not.objectContaining({ registradoPorId: expect.anything() }),
      );
    });

    it('should set registradoPorId when provided', async () => {
      const registradoPorId = 'educador-uuid';

      await service.create(baseDto, registradoPorId);

      expect(movimientoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ registradoPorId }),
      );
    });

    it('should validate caja exists', async () => {
      await service.create(baseDto, 'user-uuid');

      expect(cajasService.findOne).toHaveBeenCalledWith(baseDto.cajaId);
    });

    it('should validate responsable exists', async () => {
      await service.create(baseDto, 'user-uuid');

      expect(personasService.findOne).toHaveBeenCalledWith(
        baseDto.responsableId,
      );
    });

    it('should save and return the created movimiento', async () => {
      const result = await service.create(baseDto, 'user-uuid');

      expect(movimientoRepository.save).toHaveBeenCalled();
      expect(result).toEqual(mockMovimiento);
    });

    it('debe persistir el campo categoria cuando viene en el DTO', async () => {
      const dtoConCategoria: CreateMovimientoDto = {
        ...baseDto,
        tipo: TipoMovimiento.EGRESO,
        concepto: ConceptoMovimiento.GASTO_GENERAL,
        categoria: CategoriaMovimiento.INSUMOS,
      };

      await service.create(dtoConCategoria);

      expect(movimientoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ categoria: CategoriaMovimiento.INSUMOS }),
      );
    });

    it('debe aceptar movimiento sin categoria (campo opcional)', async () => {
      await service.create(baseDto);

      expect(movimientoRepository.create).toHaveBeenCalled();
    });

    it('rechaza un egreso pendiente_reembolso sin persona a reembolsar', async () => {
      const dto: CreateMovimientoDto = {
        ...baseDto,
        tipo: TipoMovimiento.EGRESO,
        concepto: ConceptoMovimiento.GASTO_GENERAL,
        estadoPago: EstadoPago.PENDIENTE_REEMBOLSO,
      };

      await expect(service.create(dto)).rejects.toThrow(BadRequestException);
      expect(movimientoRepository.save).not.toHaveBeenCalled();
    });
    describe('clock (characterization)', () => {
      const FIXED_NOW = new Date('2026-12-31T23:30:00-03:00');

      beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
        jest.setSystemTime(FIXED_NOW);
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it('defaults fecha to the current instant when the DTO omits it', async () => {
        await service.create(baseDto);

        expect(movimientoRepository.create.mock.calls[0][0]).toEqual(
          expect.objectContaining({ fecha: FIXED_NOW }),
        );
      });
    });
  });

  describe('createWithManager - referencias dentro de la transacción', () => {
    const dto: CreateMovimientoDto = {
      cajaId: 'caja-uuid',
      tipo: TipoMovimiento.INGRESO,
      monto: 100,
      concepto: ConceptoMovimiento.INSCRIPCION_GRUPO,
      responsableId: 'persona-uuid',
      estadoPago: EstadoPago.PAGADO,
    };
    const buildManager = (existentes: Array<'caja' | 'persona'>) => {
      const m = {
        findOne: jest.fn((entity: unknown) => {
          if (entity === Caja)
            return Promise.resolve(
              existentes.includes('caja') ? mockCaja : null,
            );
          if (entity === Persona)
            return Promise.resolve(
              existentes.includes('persona') ? mockPersona : null,
            );
          return Promise.resolve(null);
        }),
        create: jest.fn().mockReturnValue(mockMovimiento),
        save: jest.fn().mockResolvedValue(mockMovimiento),
      };
      return m;
    };

    it('resuelve caja y persona a través del manager, no de los servicios', async () => {
      const m = buildManager(['caja', 'persona']);

      await service.createWithManager(m as unknown as EntityManager, dto);

      expect(m.findOne).toHaveBeenCalledWith(
        Caja,
        expect.objectContaining({ where: { id: 'caja-uuid' } }),
      );
      expect(m.findOne).toHaveBeenCalledWith(
        Persona,
        expect.objectContaining({ where: { id: 'persona-uuid' } }),
      );
      expect(cajasService.findOne).not.toHaveBeenCalled();
      expect(personasService.findOne).not.toHaveBeenCalled();
      expect(m.save).toHaveBeenCalled();
    });

    it('caja inexistente en el manager lanza NotFound con el mismo mensaje', async () => {
      const m = buildManager(['persona']);
      await expect(
        service.createWithManager(m as unknown as EntityManager, dto),
      ).rejects.toThrow(
        new NotFoundException('Caja con ID caja-uuid no encontrada'),
      );
      expect(m.save).not.toHaveBeenCalled();
    });

    it('responsable inexistente lanza NotFound con el mismo mensaje', async () => {
      const m = buildManager(['caja']);
      await expect(
        service.createWithManager(m as unknown as EntityManager, dto),
      ).rejects.toThrow(
        new NotFoundException('Persona con ID persona-uuid no encontrada'),
      );
    });
  });

  describe('createManyWithManager - alta en lote dentro de la transacción', () => {
    const nuevo = (
      id: string,
      overrides: Partial<NuevoMovimiento> = {},
    ): NuevoMovimiento => ({
      id,
      cajaId: 'caja-uuid',
      tipo: TipoMovimiento.INGRESO,
      monto: 100,
      concepto: ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
      responsableId: 'persona-uuid',
      estadoPago: EstadoPago.PAGADO,
      ...overrides,
    });
    const buildManager = (existentes: {
      cajas: string[];
      personas: string[];
    }) => ({
      find: jest.fn((entity: unknown) => {
        const ids = entity === Caja ? existentes.cajas : existentes.personas;
        return Promise.resolve(ids.map((id) => ({ id })));
      }),
      findOne: jest.fn(),
      insert: jest.fn().mockResolvedValue(undefined),
      save: jest.fn(),
    });

    it('valida referencias con una query por entidad e inserta todo en un solo INSERT', async () => {
      const m = buildManager({
        cajas: ['caja-uuid', 'caja-2'],
        personas: ['persona-uuid', 'persona-2'],
      });
      const movimientos = [
        nuevo('m1', { movimientoRelacionadoId: 'm2' }),
        nuevo('m2', {
          cajaId: 'caja-2',
          responsableId: 'persona-2',
          movimientoRelacionadoId: 'm1',
        }),
        nuevo('m3'),
      ];

      await service.createManyWithManager(m as unknown as EntityManager, {
        movimientos,
        registradoPorId: 'user-1',
      });

      expect(m.find).toHaveBeenCalledTimes(2);
      expect(m.find).toHaveBeenCalledWith(
        Caja,
        expect.objectContaining({
          where: {
            id: In(['caja-uuid', 'caja-2']),
          },
        }),
      );
      expect(m.find).toHaveBeenCalledWith(
        Persona,
        expect.objectContaining({
          where: {
            id: In(['persona-uuid', 'persona-2']),
          },
        }),
      );
      expect(m.findOne).not.toHaveBeenCalled();
      expect(m.save).not.toHaveBeenCalled();
      expect(m.insert).toHaveBeenCalledTimes(1);
      const [entity, rows] = m.insert.mock.calls[0] as [
        unknown,
        Array<Partial<Movimiento>>,
      ];
      expect(entity).toBe(Movimiento);
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({
        id: 'm1',
        movimientoRelacionadoId: 'm2',
        registradoPorId: 'user-1',
      });
      expect(rows[1]).toMatchObject({
        id: 'm2',
        movimientoRelacionadoId: 'm1',
      });
      expect(rows.every((r) => r.fecha instanceof Date)).toBe(true);
      expect(cajasService.findOne).not.toHaveBeenCalled();
      expect(personasService.findOne).not.toHaveBeenCalled();
    });

    it('incluye a la persona a reembolsar en la query de personas', async () => {
      const m = buildManager({
        cajas: ['caja-uuid'],
        personas: ['persona-uuid'],
      });
      await expect(
        service.createManyWithManager(m as unknown as EntityManager, {
          movimientos: [
            nuevo('m1', {
              tipo: TipoMovimiento.EGRESO,
              estadoPago: EstadoPago.PENDIENTE_REEMBOLSO,
              personaAReembolsarId: 'acreedor-uuid',
            }),
          ],
        }),
      ).rejects.toThrow(
        new NotFoundException('Persona con ID acreedor-uuid no encontrada'),
      );
      expect(m.insert).not.toHaveBeenCalled();
    });

    it('caja inexistente lanza el mismo NotFound y no inserta nada', async () => {
      const m = buildManager({ cajas: [], personas: ['persona-uuid'] });
      await expect(
        service.createManyWithManager(m as unknown as EntityManager, {
          movimientos: [nuevo('m1')],
        }),
      ).rejects.toThrow(
        new NotFoundException('Caja con ID caja-uuid no encontrada'),
      );
      expect(m.insert).not.toHaveBeenCalled();
    });

    it('responsable inexistente lanza el mismo NotFound y no inserta nada', async () => {
      const m = buildManager({ cajas: ['caja-uuid'], personas: [] });
      await expect(
        service.createManyWithManager(m as unknown as EntityManager, {
          movimientos: [nuevo('m1')],
        }),
      ).rejects.toThrow(
        new NotFoundException('Persona con ID persona-uuid no encontrada'),
      );
      expect(m.insert).not.toHaveBeenCalled();
    });

    it('pendiente de reembolso sin acreedor falla antes de consultar', async () => {
      const m = buildManager({ cajas: [], personas: [] });
      await expect(
        service.createManyWithManager(m as unknown as EntityManager, {
          movimientos: [
            nuevo('m1', { estadoPago: EstadoPago.PENDIENTE_REEMBOLSO }),
          ],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(m.find).not.toHaveBeenCalled();
      expect(m.insert).not.toHaveBeenCalled();
    });

    it('lista vacía no hace ninguna query', async () => {
      const m = buildManager({ cajas: [], personas: [] });
      await service.createManyWithManager(m as unknown as EntityManager, {
        movimientos: [],
      });
      expect(m.find).not.toHaveBeenCalled();
      expect(m.insert).not.toHaveBeenCalled();
    });
  });

  describe('update - persona a reembolsar', () => {
    it('rechaza pasar a pendiente_reembolso si el movimiento no tiene persona a reembolsar', async () => {
      movimientoRepository.findOne.mockResolvedValue({
        ...mockMovimiento,
        personaAReembolsarId: null,
      } as Movimiento);

      await expect(
        service.update('mov-uuid', {
          estadoPago: EstadoPago.PENDIENTE_REEMBOLSO,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(txManager.save).not.toHaveBeenCalled();
    });

    it('acepta pendiente_reembolso cuando el update trae la persona', async () => {
      movimientoRepository.findOne.mockResolvedValue({
        ...mockMovimiento,
        personaAReembolsarId: null,
      } as Movimiento);

      await service.update('mov-uuid', {
        estadoPago: EstadoPago.PENDIENTE_REEMBOLSO,
        personaAReembolsarId: 'persona-uuid',
      });

      expect(txManager.save).toHaveBeenCalled();
    });
  });

  describe('update - guarda de saldo', () => {
    beforeEach(() => {
      movimientoRepository.findOne.mockResolvedValue({
        ...mockMovimiento,
      } as Movimiento);
    });

    it('bajar el monto de un ingreso cobrado resta la diferencia en su caja', async () => {
      await service.update('mov-uuid', { monto: 400 });

      expect(mockAssertSaldo).toHaveBeenCalledWith(txManager, [
        { cajaId: 'caja-uuid', delta: -600 },
      ]);
    });

    it('pasar un ingreso cobrado a pendiente de cobro le saca todo el monto', async () => {
      await service.update('mov-uuid', {
        estadoPago: EstadoPago.PENDIENTE_COBRO,
      });

      expect(mockAssertSaldo).toHaveBeenCalledWith(txManager, [
        { cajaId: 'caja-uuid', delta: -1000 },
      ]);
    });

    it('si la caja quedaría en negativo, propaga el rechazo y no guarda', async () => {
      mockAssertSaldo.mockRejectedValueOnce(
        new BadRequestException('saldo insuficiente'),
      );

      await expect(service.update('mov-uuid', { monto: 1 })).rejects.toThrow(
        BadRequestException,
      );
      expect(txManager.save).not.toHaveBeenCalled();
    });

    it('guarda solo columnas: una relación cargada no pisa el FK que cambió', async () => {
      movimientoRepository.findOne.mockResolvedValue({
        ...mockMovimiento,
        estadoPago: EstadoPago.PENDIENTE_REEMBOLSO,
        personaAReembolsarId: 'persona-a',
        personaAReembolsar: { id: 'persona-a' },
        caja: { id: 'caja-uuid' },
        responsable: { id: 'persona-uuid' },
      } as unknown as Movimiento);

      await service.update('mov-uuid', { personaAReembolsarId: 'persona-b' });

      const [, guardado] = txManager.save.mock.calls[0] as [
        unknown,
        Record<string, unknown>,
      ];
      expect(guardado.personaAReembolsarId).toBe('persona-b');
      expect(guardado).not.toHaveProperty('personaAReembolsar');
      expect(guardado).not.toHaveProperty('caja');
      expect(guardado).not.toHaveProperty('responsable');
    });

    it('no muta el movimiento leído: guarda una copia con los cambios', async () => {
      const original = { ...mockMovimiento } as Movimiento;
      movimientoRepository.findOne.mockResolvedValue(original);

      const result = await service.update('mov-uuid', { monto: 400 });

      expect(original.monto).toBe(1000);
      expect(result.monto).toBe(400);
    });
  });

  describe('findReembolsosPendientes', () => {
    it('agrupa por responsable los registros viejos sin persona a reembolsar', async () => {
      const responsable = { id: 'resp-uuid', nombre: 'Pilón, Bárbara' };
      movimientoRepository.find.mockResolvedValue([
        {
          id: 'mov-legacy',
          monto: 6594,
          estadoPago: EstadoPago.PENDIENTE_REEMBOLSO,
          personaAReembolsarId: null,
          personaAReembolsar: null,
          responsableId: responsable.id,
          responsable,
        } as unknown as Movimiento,
      ]);

      const result = await service.findReembolsosPendientes();

      expect(result).toEqual([
        expect.objectContaining({
          personaId: responsable.id,
          personaNombre: responsable.nombre,
          totalPendiente: 6594,
        }),
      ]);
    });
  });

  describe('findWithFilters - categoria', () => {
    it('debe filtrar movimientos por categoria cuando viene en los filtros', async () => {
      const mockQb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      };
      movimientoRepository.createQueryBuilder.mockReturnValue(mockQb as never);

      await service.findWithFilters({
        categoria: CategoriaMovimiento.COMIDA,
      });

      const andWhereCalls = mockQb.andWhere.mock.calls.map((c) => c[0]);
      expect(andWhereCalls.some((s: string) => s.includes('categoria'))).toBe(
        true,
      );
    });
  });

  describe('calcularSaldo', () => {
    function mockQueryBuilder(saldo: string | null) {
      const mockQb = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        setParameters: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ saldo }),
      };
      movimientoRepository.createQueryBuilder.mockReturnValue(mockQb as any);
      return mockQb;
    }

    it('returns the saldo as a number', async () => {
      mockQueryBuilder('1234.56');

      const result = await service.calcularSaldo('caja-uuid');

      expect(result).toBe(1234.56);
    });

    it('returns 0 when the caja has no movimientos', async () => {
      mockQueryBuilder(null);

      const result = await service.calcularSaldo('caja-uuid');

      expect(result).toBe(0);
    });

    it('filters by cajaId and non-deleted movimientos', async () => {
      const mockQb = mockQueryBuilder('0');

      await service.calcularSaldo('caja-uuid');

      expect(mockQb.where).toHaveBeenCalledWith('m.caja_id = :cajaId', {
        cajaId: 'caja-uuid',
      });
      expect(mockQb.andWhere).toHaveBeenCalledWith('m.deletedAt IS NULL');
    });

    // Regresión F2: un ingreso pendiente_cobro o un egreso pendiente_reembolso
    // no deben sumar/restar al saldo. La regla vive en la expresión SQL
    // (SALDO_SUM_EXPRESSION), no en JS, así que lo que este test protege es
    // que la cláusula CASE que efectivamente viaja a Postgres siga excluyendo
    // ambos estados — si alguien la revierte, este test lo detecta acá en vez
    // de en producción.
    it('excluye pendiente_cobro y pendiente_reembolso en la expresión SQL', async () => {
      const mockQb = mockQueryBuilder('0');

      await service.calcularSaldo('caja-uuid');

      const sqlExpression = mockQb.select.mock.calls[0][0] as string;
      expect(sqlExpression).toContain(':pendienteCobro');
      expect(sqlExpression).toContain(':pendienteReembolso');

      const params = mockQb.setParameters.mock.calls[0][0];
      expect(params.pendienteCobro).toBe(EstadoPago.PENDIENTE_COBRO);
      expect(params.pendienteReembolso).toBe(EstadoPago.PENDIENTE_REEMBOLSO);
    });
  });

  describe('calcularSaldoPersona', () => {
    it('delega en calcularSaldo con la caja personal', async () => {
      const spy = jest.spyOn(service, 'calcularSaldo').mockResolvedValue(500);

      const result = await service.calcularSaldoPersona('caja-personal-uuid');

      expect(spy).toHaveBeenCalledWith('caja-personal-uuid');
      expect(result).toBe(500);
    });
  });

  describe('calcularSaldosCuentaPersonal', () => {
    it('devuelve personaId -> saldo en una consulta, con 0 para quien no tiene cuenta', async () => {
      const mockQb = {
        innerJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        setParameters: jest.fn().mockReturnThis(),
        getRawMany: jest
          .fn()
          .mockResolvedValue([{ persona_id: 'p-1', saldo: '1200' }]),
      };
      movimientoRepository.createQueryBuilder.mockReturnValue(mockQb as any);

      const result = await service.calcularSaldosCuentaPersonal(['p-1', 'p-2']);

      expect(result.get('p-1')).toBe(1200);
      expect(result.get('p-2')).toBe(0);
      expect(movimientoRepository.createQueryBuilder).toHaveBeenCalledTimes(1);
    });

    it('no consulta si no hay personas', async () => {
      const result = await service.calcularSaldosCuentaPersonal([]);

      expect(result.size).toBe(0);
      expect(movimientoRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  describe('calcularSaldosBatch', () => {
    it('should return a map of cajaId -> saldo for multiple cajas', async () => {
      const cajaIds = ['caja-1', 'caja-2', 'caja-3'];
      const rawResults = [
        { caja_id: 'caja-1', saldo: '1500' },
        { caja_id: 'caja-2', saldo: '-200' },
      ];

      const mockQb = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        setParameter: jest.fn().mockReturnThis(),
        setParameters: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue(rawResults),
      };
      movimientoRepository.createQueryBuilder.mockReturnValue(mockQb as any);

      const result = await service.calcularSaldosBatch(cajaIds);

      expect(result).toBeInstanceOf(Map);
      expect(result.get('caja-1')).toBe(1500);
      expect(result.get('caja-2')).toBe(-200);
      expect(result.get('caja-3')).toBe(0);
      expect(movimientoRepository.createQueryBuilder).toHaveBeenCalledWith('m');
    });

    it('should return empty map for empty input', async () => {
      const result = await service.calcularSaldosBatch([]);

      expect(result).toBeInstanceOf(Map);
      expect(result.size).toBe(0);
      expect(movimientoRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  describe('registrarGastoGeneral', () => {
    it('should pass registradoPorId to create', async () => {
      const registradoPorId = 'admin-uuid';
      const createSpy = jest.spyOn(service, 'create');

      await service.registrarGastoGeneral(
        'caja-uuid',
        5000,
        'Materiales',
        'persona-uuid',
        MedioPago.EFECTIVO,
        EstadoPago.PAGADO,
        undefined,
        true,
        registradoPorId,
      );

      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          concepto: ConceptoMovimiento.GASTO_GENERAL,
          monto: 5000,
        }),
        registradoPorId,
      );
    });

    it('should work without registradoPorId (backward compatible)', async () => {
      const createSpy = jest.spyOn(service, 'create');

      await service.registrarGastoGeneral(
        'caja-uuid',
        5000,
        'Materiales',
        'persona-uuid',
        MedioPago.EFECTIVO,
        EstadoPago.PAGADO,
      );

      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ monto: 5000 }),
        undefined,
      );
    });
  });

  describe('crearTransferencia', () => {
    const baseTransferDto = {
      cajaOrigenId: 'caja-origen-uuid',
      cajaDestinoId: 'caja-destino-uuid',
      monto: 500,
      responsableId: 'persona-uuid',
      descripcion: 'Asignacion mensual a Manada',
    };

    const mockEgreso: Partial<Movimiento> = {
      id: 'mov-egreso-uuid',
      cajaId: 'caja-origen-uuid',
      tipo: TipoMovimiento.EGRESO,
      monto: 500,
    };
    const mockIngreso: Partial<Movimiento> = {
      id: 'mov-ingreso-uuid',
      cajaId: 'caja-destino-uuid',
      tipo: TipoMovimiento.INGRESO,
      monto: 500,
    };

    const mockManager = {
      create: jest
        .fn()
        .mockImplementationOnce(() => mockEgreso)
        .mockImplementationOnce(() => mockIngreso),
      save: jest
        .fn()
        .mockImplementationOnce(() => Promise.resolve(mockEgreso))
        .mockImplementationOnce(() => Promise.resolve(mockIngreso)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    beforeEach(() => {
      mockManager.create.mockClear();
      mockManager.save.mockClear();
      mockManager.update.mockClear();
      mockManager.create
        .mockImplementationOnce(() => mockEgreso)
        .mockImplementationOnce(() => mockIngreso);
      mockManager.save
        .mockImplementationOnce(() => Promise.resolve(mockEgreso))
        .mockImplementationOnce(() => Promise.resolve(mockIngreso));

      (dataSource.transaction as unknown as jest.Mock).mockImplementation(
        async (cb: (m: unknown) => Promise<unknown>) => cb(mockManager),
      );

      jest.spyOn(service, 'calcularSaldo').mockResolvedValue(10000);

      cajasService.findOne
        .mockResolvedValueOnce({ id: 'caja-origen-uuid' } as never)
        .mockResolvedValueOnce({ id: 'caja-destino-uuid' } as never);
    });

    it('happy path: crea egreso + ingreso linkeados por movimientoRelacionadoId', async () => {
      const result = await service.crearTransferencia(baseTransferDto);

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(mockManager.create).toHaveBeenCalledTimes(2);
      expect(mockManager.save).toHaveBeenCalledTimes(2);
      expect(mockManager.update).toHaveBeenCalledTimes(2);

      expect(result).toEqual(
        expect.objectContaining({
          egreso: expect.objectContaining({ id: 'mov-egreso-uuid' }),
          ingreso: expect.objectContaining({ id: 'mov-ingreso-uuid' }),
        }),
      );
    });

    it('setea concepto TRANSFERENCIA_ENTRE_CAJAS y medioPago EFECTIVO por default', async () => {
      await service.crearTransferencia(baseTransferDto);

      const egresoPayload = mockManager.create.mock.calls[0][1];
      const ingresoPayload = mockManager.create.mock.calls[1][1];

      expect(egresoPayload).toEqual(
        expect.objectContaining({
          tipo: TipoMovimiento.EGRESO,
          concepto: ConceptoMovimiento.TRANSFERENCIA_ENTRE_CAJAS,
          medioPago: MedioPago.EFECTIVO,
          cajaId: 'caja-origen-uuid',
          responsableId: 'persona-uuid',
          registradoPorId: 'persona-uuid',
        }),
      );
      expect(ingresoPayload).toEqual(
        expect.objectContaining({
          tipo: TipoMovimiento.INGRESO,
          concepto: ConceptoMovimiento.TRANSFERENCIA_ENTRE_CAJAS,
          medioPago: MedioPago.EFECTIVO,
          cajaId: 'caja-destino-uuid',
          responsableId: 'persona-uuid',
          registradoPorId: 'persona-uuid',
        }),
      );
    });

    it('acepta un concepto explicito (override) y lo aplica a ambos movimientos', async () => {
      await service.crearTransferencia(
        baseTransferDto,
        ConceptoMovimiento.TRANSFERENCIA_SALDO_PERSONAL,
      );

      const egresoPayload = mockManager.create.mock.calls[0][1];
      const ingresoPayload = mockManager.create.mock.calls[1][1];

      expect(egresoPayload).toEqual(
        expect.objectContaining({
          concepto: ConceptoMovimiento.TRANSFERENCIA_SALDO_PERSONAL,
          medioPago: MedioPago.EFECTIVO,
        }),
      );
      expect(ingresoPayload).toEqual(
        expect.objectContaining({
          concepto: ConceptoMovimiento.TRANSFERENCIA_SALDO_PERSONAL,
          medioPago: MedioPago.EFECTIVO,
        }),
      );
    });

    it('rechaza cuando cajaOrigenId === cajaDestinoId', async () => {
      cajasService.findOne.mockReset();

      await expect(
        service.crearTransferencia({
          ...baseTransferDto,
          cajaDestinoId: baseTransferDto.cajaOrigenId,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('rechaza cuando monto <= 0', async () => {
      cajasService.findOne.mockReset();

      await expect(
        service.crearTransferencia({ ...baseTransferDto, monto: 0 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('propaga NotFoundException cuando caja origen no existe', async () => {
      cajasService.findOne.mockReset();
      cajasService.findOne.mockRejectedValueOnce(new NotFoundException());

      await expect(
        service.crearTransferencia(baseTransferDto),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('propaga NotFoundException cuando caja destino no existe', async () => {
      cajasService.findOne.mockReset();
      cajasService.findOne
        .mockResolvedValueOnce({ id: 'caja-origen-uuid' } as never)
        .mockRejectedValueOnce(new NotFoundException());

      await expect(
        service.crearTransferencia(baseTransferDto),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('propaga NotFoundException cuando responsable no existe', async () => {
      personasService.findOne.mockRejectedValueOnce(new NotFoundException());

      await expect(
        service.crearTransferencia(baseTransferDto),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('rechaza con BadRequestException cuando saldo origen es insuficiente', async () => {
      jest.spyOn(service, 'calcularSaldo').mockResolvedValue(100);

      await expect(
        service.crearTransferencia({ ...baseTransferDto, monto: 500 }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('si la transaccion falla, no retorna movimientos parciales (rollback)', async () => {
      dataSource.transaction.mockRejectedValueOnce(new Error('DB failure'));

      await expect(service.crearTransferencia(baseTransferDto)).rejects.toThrow(
        'DB failure',
      );
    });
    describe('clock (characterization)', () => {
      const FIXED_NOW = new Date('2026-12-31T23:30:00-03:00');

      beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
        jest.setSystemTime(FIXED_NOW);
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it('defaults fecha of both movimientos to the current instant when the DTO omits it', async () => {
        await service.crearTransferencia(baseTransferDto);

        const payloads = (
          mockManager.create.mock.calls as Array<[unknown, unknown]>
        ).map(([, payload]) => payload);
        expect(payloads).toEqual([
          expect.objectContaining({ fecha: FIXED_NOW }),
          expect.objectContaining({ fecha: FIXED_NOW }),
        ]);
      });
    });
  });

  describe('remove', () => {
    const mockMovimientoNormal: Partial<Movimiento> = {
      id: 'mov-uuid',
      cajaId: 'caja-uuid',
      tipo: TipoMovimiento.INGRESO,
      monto: 1000,
      concepto: ConceptoMovimiento.INSCRIPCION_GRUPO,
      movimientoRelacionadoId: null,
    };

    it('elimina un movimiento normal delegando en el validador de borrado', async () => {
      movimientoRepository.findOne.mockResolvedValue(
        mockMovimientoNormal as Movimiento,
      );

      await service.remove('mov-uuid');

      expect(deletionValidator.canDeleteMovimiento).toHaveBeenCalledWith(
        'mov-uuid',
      );
      expect(mockRevertir).toHaveBeenCalledWith(txManager, ['mov-uuid']);
    });

    it('si la caja quedaría en negativo, propaga el rechazo de la guarda', async () => {
      movimientoRepository.findOne.mockResolvedValue(
        mockMovimientoNormal as Movimiento,
      );
      mockRevertir.mockRejectedValueOnce(
        new BadRequestException('saldo insuficiente'),
      );

      await expect(service.remove('mov-uuid')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rechaza con BadRequestException cuando el validador bloquea el borrado', async () => {
      movimientoRepository.findOne.mockResolvedValue(
        mockMovimientoNormal as Movimiento,
      );
      deletionValidator.canDeleteMovimiento.mockResolvedValueOnce({
        canDelete: false,
        reason: 'bloqueado',
      });

      await expect(service.remove('mov-uuid')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mockRevertir).not.toHaveBeenCalled();
    });

    describe('transferencia entre cajas (par egreso/ingreso)', () => {
      const mockEgresoTransferencia: Partial<Movimiento> = {
        id: 'mov-egreso-uuid',
        cajaId: 'caja-origen-uuid',
        tipo: TipoMovimiento.EGRESO,
        monto: 500,
        concepto: ConceptoMovimiento.TRANSFERENCIA_ENTRE_CAJAS,
        movimientoRelacionadoId: 'mov-ingreso-uuid',
      };
      const mockIngresoTransferencia: Partial<Movimiento> = {
        id: 'mov-ingreso-uuid',
        cajaId: 'caja-destino-uuid',
        tipo: TipoMovimiento.INGRESO,
        monto: 500,
        concepto: ConceptoMovimiento.TRANSFERENCIA_ENTRE_CAJAS,
        movimientoRelacionadoId: 'mov-egreso-uuid',
      };

      it('revierte el par egreso+ingreso junto, con guarda, sin pasar por el validador generico', async () => {
        movimientoRepository.findOne
          .mockResolvedValueOnce(mockEgresoTransferencia as Movimiento) // findOne(id)
          .mockResolvedValueOnce(mockIngresoTransferencia as Movimiento); // sibling lookup

        await service.remove('mov-egreso-uuid');

        expect(deletionValidator.canDeleteMovimiento).not.toHaveBeenCalled();
        expect(mockRevertir).toHaveBeenCalledTimes(1);
        expect(mockRevertir).toHaveBeenCalledWith(txManager, [
          'mov-egreso-uuid',
          'mov-ingreso-uuid',
        ]);
      });

      it('funciona igual si se llama remove() sobre el lado ingreso del par', async () => {
        movimientoRepository.findOne
          .mockResolvedValueOnce(mockIngresoTransferencia as Movimiento)
          .mockResolvedValueOnce(mockEgresoTransferencia as Movimiento);

        await service.remove('mov-ingreso-uuid');

        expect(mockRevertir).toHaveBeenCalledWith(txManager, [
          'mov-ingreso-uuid',
          'mov-egreso-uuid',
        ]);
      });

      it('rechaza si la caja destino ya no tiene fondos (lo decide la guarda)', async () => {
        movimientoRepository.findOne
          .mockResolvedValueOnce(mockEgresoTransferencia as Movimiento)
          .mockResolvedValueOnce(mockIngresoTransferencia as Movimiento);
        mockRevertir.mockRejectedValueOnce(
          new BadRequestException('saldo insuficiente'),
        );

        await expect(service.remove('mov-egreso-uuid')).rejects.toBeInstanceOf(
          BadRequestException,
        );
      });

      it('si el sibling ya fue borrado (soft-deleted), revierte solo el movimiento restante', async () => {
        movimientoRepository.findOne
          .mockResolvedValueOnce(mockEgresoTransferencia as Movimiento)
          .mockResolvedValueOnce(null);

        await service.remove('mov-egreso-uuid');

        expect(mockRevertir).toHaveBeenCalledWith(txManager, [
          'mov-egreso-uuid',
          null,
        ]);
      });
    });
  });
});
