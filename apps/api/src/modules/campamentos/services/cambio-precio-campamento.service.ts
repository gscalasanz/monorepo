import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Campamento } from '../entities/campamento.entity';
import { CampamentoParticipante } from '../entities/campamento-participante.entity';
import { Movimiento } from '../../movimientos/entities/movimiento.entity';
import { BonificacionesService } from '../../bonificaciones/bonificaciones.service';
import { MovimientosService } from '../../movimientos/movimientos.service';
import { CajasService } from '../../cajas/cajas.service';
import {
  AplicarPrecioCampamento,
  ConceptoMovimiento,
  PersonaType,
  TipoMovimiento,
} from '../../../common/enums';
import { roundCents } from '../../../common/utils/money.util';
import { CambiarPrecioCampamentoDto } from '../dtos/cambiar-precio-campamento.dto';
import {
  AjustePrecioParticipanteDto,
  CambioPrecioResultadoDto,
} from '../dtos/cambio-precio-resultado.dto';
import { CAMBIO_PRECIO_MESSAGES } from '../constants/cambio-precio.messages';
import {
  calcularAjustePrecio,
  resolverPrecioNuevo,
} from '../helpers/cambio-precio';
import { aporteNetoPorPersona } from '../helpers/aporte-campamento';
import { construirMovimientosExcedente } from '../helpers/excedente-movimientos';

interface AplicarCambioPrecioParams {
  campamentoId: string;
  dto: CambiarPrecioCampamentoDto;
  registradoPorId?: string;
}

interface AjusteConParticipante {
  readonly participanteId: string;
  readonly dto: AjustePrecioParticipanteDto;
}

@Injectable()
export class CambioPrecioCampamentoService {
  constructor(
    @InjectRepository(Campamento)
    private readonly campamentoRepository: Repository<Campamento>,
    @Inject(forwardRef(() => BonificacionesService))
    private readonly bonificacionesService: BonificacionesService,
    @Inject(forwardRef(() => MovimientosService))
    private readonly movimientosService: MovimientosService,
    @Inject(forwardRef(() => CajasService))
    private readonly cajasService: CajasService,
    private readonly dataSource: DataSource,
  ) {}

  async previsualizar(
    campamentoId: string,
    dto: CambiarPrecioCampamentoDto,
  ): Promise<CambioPrecioResultadoDto> {
    this.validarPrecios(dto);
    const campamento = await this.campamentoRepository.findOne({
      where: { id: campamentoId },
      relations: ['participantes', 'participantes.persona'],
    });
    if (!campamento) throw this.noEncontrado(campamentoId);
    const movimientos = await this.movimientosService.findByRelatedEntity(
      'campamento',
      campamentoId,
    );
    const ajustes = this.construirAjustes(campamento, movimientos, dto);
    this.validarAjustes(ajustes, movimientos, campamento);
    return this.armarResultado(false, campamento, dto, ajustes);
  }

  async aplicar(
    params: AplicarCambioPrecioParams,
  ): Promise<CambioPrecioResultadoDto> {
    const { campamentoId, dto, registradoPorId } = params;
    this.validarPrecios(dto);
    return this.dataSource.transaction(async (manager) => {
      // Serializa aplicaciones concurrentes sobre el mismo campamento.
      const bloqueado = await manager
        .createQueryBuilder(Campamento, 'c')
        .setLock('pessimistic_write')
        .where('c.id = :id', { id: campamentoId })
        .getOne();
      if (!bloqueado) throw this.noEncontrado(campamentoId);
      const campamento = await manager.findOne(Campamento, {
        where: { id: campamentoId },
        relations: ['participantes', 'participantes.persona'],
      });
      if (!campamento) throw this.noEncontrado(campamentoId);
      const movimientos = await manager.find(Movimiento, {
        where: { campamentoId },
      });
      const ajustes = this.construirAjustes(campamento, movimientos, dto);
      this.validarAjustes(ajustes, movimientos, campamento);

      await this.actualizarCostos(manager, campamento.id, dto);
      const obtenerCajaGrupo = this.memoizar(() =>
        this.cajasService.findCajaGrupo(),
      );
      // Dos pasadas: primero todas las bonificaciones y montos, después los
      // excedentes. Así ningún egreso de excedente de la caja grupo reduce su
      // saldo antes de que se reviertan las bonificaciones (que también le
      // restan a la caja grupo).
      for (const ajuste of ajustes) {
        await this.aplicarAjuste(manager, {
          ajuste,
          campamento,
          movimientos,
          registradoPorId,
        });
      }
      for (const ajuste of ajustes) {
        await this.acreditarExcedenteSiCorresponde(manager, {
          ajuste,
          campamento,
          registradoPorId,
          obtenerCajaGrupo,
        });
      }
      return this.armarResultado(true, campamento, dto, ajustes);
    });
  }

  /** Resuelve la promesa una sola vez, recién en el primer uso. */
  private memoizar<T>(fn: () => Promise<T>): () => Promise<T> {
    let pendiente: Promise<T> | undefined;
    return () => (pendiente ??= fn());
  }

  private validarPrecios(dto: CambiarPrecioCampamentoDto): void {
    if (
      dto.costoPorPersona === undefined &&
      dto.costoEducadores === undefined
    ) {
      throw new BadRequestException(CAMBIO_PRECIO_MESSAGES.SIN_PRECIO);
    }
  }

  private noEncontrado(id: string): NotFoundException {
    return new NotFoundException(`Campamento con ID ${id} no encontrado`);
  }

  /** Validaciones previas a escribir, compartidas por preview y aplicar. */
  private validarAjustes(
    ajustes: AjusteConParticipante[],
    movimientos: Movimiento[],
    campamento: Campamento,
  ): void {
    this.validarExcedenteAgrupaciones(ajustes, campamento);
    this.validarEgresosPrevios(ajustes, movimientos);
  }

  private validarEgresosPrevios(
    ajustes: AjusteConParticipante[],
    movimientos: Movimiento[],
  ): void {
    const nombres = ajustes
      .filter(
        (a) =>
          a.dto.montoBonificadoNuevo !== a.dto.montoBonificadoAnterior &&
          a.dto.montoBonificadoAnterior > 0 &&
          !this.buscarEgresoPrevio(movimientos, a.dto.personaId),
      )
      .map((a) => a.dto.nombre);
    if (nombres.length > 0) {
      throw new BadRequestException(
        CAMBIO_PRECIO_MESSAGES.BONIFICACION_SIN_MOVIMIENTO(nombres),
      );
    }
  }

  private buscarEgresoPrevio(
    movimientos: Movimiento[],
    personaId: string,
  ): Movimiento | undefined {
    return movimientos.find(
      (m) =>
        m.tipo === TipoMovimiento.EGRESO &&
        m.concepto === ConceptoMovimiento.BONIFICACION_OTORGADA &&
        m.responsableId === personaId &&
        !m.deletedAt,
    );
  }

  private validarExcedenteAgrupaciones(
    ajustes: AjusteConParticipante[],
    campamento: Campamento,
  ): void {
    const tipoPorPersona = new Map(
      (campamento.participantes ?? []).map((p) => [
        p.personaId,
        p.persona.tipo,
      ]),
    );
    const nombres = ajustes
      .filter(
        (a) =>
          a.dto.acreditadoACuenta > 0 &&
          tipoPorPersona.get(a.dto.personaId) === PersonaType.AGRUPACION,
      )
      .map((a) => a.dto.nombre);
    if (nombres.length > 0) {
      throw new BadRequestException(
        CAMBIO_PRECIO_MESSAGES.AGRUPACION_CON_EXCEDENTE(nombres),
      );
    }
  }

  /** Cálculo puro compartido por la vista previa y la aplicación. */
  private construirAjustes(
    campamento: Campamento,
    movimientos: Movimiento[],
    dto: CambiarPrecioCampamentoDto,
  ): AjusteConParticipante[] {
    if (dto.aplicarA !== AplicarPrecioCampamento.TODOS) return [];
    const aportes = aporteNetoPorPersona(movimientos);
    const ajustes: AjusteConParticipante[] = [];
    for (const p of campamento.participantes ?? []) {
      if (p.deletedAt) continue;
      const precioNuevo = resolverPrecioNuevo(p.persona.tipo, dto);
      const asignado = Number(p.montoAsignado);
      if (precioNuevo === null || roundCents(precioNuevo) === asignado) {
        continue;
      }
      const bonificado = Number(p.montoBonificado);
      const calculo = calcularAjustePrecio(
        {
          montoAsignado: asignado,
          montoBonificado: bonificado,
          aporteNeto: aportes.get(p.personaId) ?? 0,
        },
        precioNuevo,
      );
      ajustes.push({
        participanteId: p.id,
        dto: {
          personaId: p.personaId,
          nombre: p.persona.nombre,
          montoAsignadoAnterior: asignado,
          montoAsignadoNuevo: calculo.montoAsignado,
          montoBonificadoAnterior: bonificado,
          montoBonificadoNuevo: calculo.montoBonificado,
          devueltoAlFondo: calculo.devueltoAlFondo,
          acreditadoACuenta: calculo.acreditadoACuenta,
        },
      });
    }
    return ajustes;
  }

  private async actualizarCostos(
    manager: EntityManager,
    campamentoId: string,
    dto: CambiarPrecioCampamentoDto,
  ): Promise<void> {
    const costos: Partial<
      Pick<Campamento, 'costoPorPersona' | 'costoEducadores'>
    > = {
      ...(dto.costoPorPersona !== undefined && {
        costoPorPersona: dto.costoPorPersona,
      }),
      ...(dto.costoEducadores !== undefined && {
        costoEducadores: dto.costoEducadores,
      }),
    };
    await manager.update(Campamento, campamentoId, costos);
  }

  private async aplicarAjuste(
    manager: EntityManager,
    params: {
      ajuste: AjusteConParticipante;
      campamento: Campamento;
      movimientos: Movimiento[];
      registradoPorId?: string;
    },
  ): Promise<void> {
    const { ajuste, campamento, movimientos, registradoPorId } = params;
    const a = ajuste.dto;
    if (a.montoBonificadoNuevo !== a.montoBonificadoAnterior) {
      const egresoPrevio = this.buscarEgresoPrevio(movimientos, a.personaId);
      if (egresoPrevio) {
        await this.bonificacionesService.revertirConManager(
          manager,
          egresoPrevio.id,
        );
      }
      if (a.montoBonificadoNuevo > 0) {
        await this.bonificacionesService.otorgarConManager(manager, {
          personaId: a.personaId,
          monto: a.montoBonificadoNuevo,
          campamentoId: campamento.id,
          descripcion: `Bonificación campamento "${campamento.nombre}"`,
          registradoPorId,
        });
      }
    }
    await manager.update(CampamentoParticipante, ajuste.participanteId, {
      montoAsignado: a.montoAsignadoNuevo,
      montoBonificado: a.montoBonificadoNuevo,
    });
  }

  private async acreditarExcedenteSiCorresponde(
    manager: EntityManager,
    params: {
      ajuste: AjusteConParticipante;
      campamento: Campamento;
      registradoPorId?: string;
      obtenerCajaGrupo: () => Promise<{ id: string }>;
    },
  ): Promise<void> {
    const { ajuste, campamento, registradoPorId, obtenerCajaGrupo } = params;
    const a = ajuste.dto;
    if (a.acreditadoACuenta > 0) {
      await this.acreditarExcedenteConManager(manager, {
        personaId: a.personaId,
        nombrePersona: a.nombre,
        campamentoId: campamento.id,
        monto: a.acreditadoACuenta,
        descripcion: `Excedente campamento "${campamento.nombre}" por cambio de precio`,
        registradoPorId,
        obtenerCajaGrupo,
      });
    }
  }

  /** Mueve el excedente de la caja grupo a la cuenta personal (par linkeado). */
  private async acreditarExcedenteConManager(
    manager: EntityManager,
    params: {
      personaId: string;
      nombrePersona: string;
      campamentoId: string;
      monto: number;
      descripcion: string;
      registradoPorId?: string;
      obtenerCajaGrupo: () => Promise<{ id: string }>;
    },
  ): Promise<void> {
    const { obtenerCajaGrupo, ...datos } = params;
    const cajaGrupo = await obtenerCajaGrupo();
    const cajaPersonal =
      await this.cajasService.getOrCreateCajaPersonalConManager(manager, {
        propietarioId: datos.personaId,
        nombrePropietario: datos.nombrePersona,
      });
    const { egreso, ingreso } = construirMovimientosExcedente({
      ...datos,
      cajaGrupoId: cajaGrupo.id,
      cajaPersonalId: cajaPersonal.id,
    });
    const egresoCreado = await this.movimientosService.createWithManager(
      manager,
      egreso,
      datos.registradoPorId,
    );
    const ingresoCreado = await this.movimientosService.createWithManager(
      manager,
      ingreso,
      datos.registradoPorId,
    );
    await manager.update(Movimiento, egresoCreado.id, {
      movimientoRelacionadoId: ingresoCreado.id,
    });
    await manager.update(Movimiento, ingresoCreado.id, {
      movimientoRelacionadoId: egresoCreado.id,
    });
  }

  private armarResultado(
    aplicado: boolean,
    campamento: Campamento,
    dto: CambiarPrecioCampamentoDto,
    ajustes: AjusteConParticipante[],
  ): CambioPrecioResultadoDto {
    const lista = ajustes.map((a) => a.dto);
    const suma = (campo: 'devueltoAlFondo' | 'acreditadoACuenta'): number =>
      roundCents(lista.reduce((total, a) => total + a[campo], 0));
    return {
      aplicado,
      aplicarA: dto.aplicarA,
      costoPorPersona:
        dto.costoPorPersona ?? Number(campamento.costoPorPersona),
      costoEducadores:
        dto.costoEducadores ?? Number(campamento.costoEducadores),
      ajustes: lista,
      totales: {
        devueltoAlFondo: suma('devueltoAlFondo'),
        acreditadoACuentas: suma('acreditadoACuenta'),
        participantesAfectados: lista.length,
      },
    };
  }
}
