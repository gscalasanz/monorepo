import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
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
import { CambioPrecioResultadoDto } from '../dtos/cambio-precio-resultado.dto';
import { CAMBIO_PRECIO_MESSAGES } from '../constants/cambio-precio.messages';
import {
  calcularAjustePrecio,
  resolverPrecioNuevo,
} from '../helpers/cambio-precio';
import { aporteNetoPorPersona } from '../helpers/aporte-campamento';
import {
  AjusteConParticipante,
  agruparUpdatesParticipantes,
  ajustesConExcedente,
  construirExcedentesEnLote,
} from '../helpers/cambio-precio-lote';

interface AplicarCambioPrecioParams {
  campamentoId: string;
  dto: CambiarPrecioCampamentoDto;
  registradoPorId?: string;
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
      // Dos pasadas: primero todas las bonificaciones y montos, después los
      // excedentes. Así ningún egreso de excedente de la caja grupo reduce su
      // saldo antes de que se reviertan las bonificaciones (que también le
      // restan a la caja grupo). Montos y excedentes van en lote: la cantidad
      // de queries no crece con la cantidad de participantes.
      for (const ajuste of ajustes) {
        await this.ajustarBonificacion(manager, {
          ajuste,
          campamento,
          movimientos,
          registradoPorId,
        });
      }
      await this.actualizarParticipantes(manager, ajustes);
      await this.acreditarExcedentes(manager, {
        ajustes,
        campamento,
        registradoPorId,
      });
      return this.armarResultado(true, campamento, dto, ajustes);
    });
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

  /** Revierte/re-otorga la bonificación si cambió (por persona). */
  private async ajustarBonificacion(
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
    if (a.montoBonificadoNuevo === a.montoBonificadoAnterior) return;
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

  /** Un UPDATE por combinación de montos nuevos, no uno por participante. */
  private async actualizarParticipantes(
    manager: EntityManager,
    ajustes: AjusteConParticipante[],
  ): Promise<void> {
    for (const grupo of agruparUpdatesParticipantes(ajustes)) {
      await manager.update(
        CampamentoParticipante,
        { id: In([...grupo.ids]) },
        {
          montoAsignado: grupo.montoAsignado,
          montoBonificado: grupo.montoBonificado,
        },
      );
    }
  }

  /**
   * Mueve los excedentes de la caja grupo a las cuentas personales: cajas
   * personales resueltas en lote y todos los pares (ya linkeados) en un solo
   * INSERT.
   */
  private async acreditarExcedentes(
    manager: EntityManager,
    params: {
      ajustes: AjusteConParticipante[];
      campamento: Campamento;
      registradoPorId?: string;
    },
  ): Promise<void> {
    const { campamento, registradoPorId } = params;
    const excedentes = ajustesConExcedente(params.ajustes);
    if (excedentes.length === 0) return;
    const cajaGrupo = await this.cajasService.findCajaGrupo();
    const cajasPersonales =
      await this.cajasService.getOrCreateCajasPersonalesConManager(
        manager,
        excedentes.map((a) => ({
          propietarioId: a.personaId,
          nombrePropietario: a.nombre,
        })),
      );
    const movimientos = construirExcedentesEnLote({
      excedentes,
      campamento,
      cajaGrupoId: cajaGrupo.id,
      cajasPersonales,
      generarId: randomUUID,
    });
    await this.movimientosService.createManyWithManager(manager, {
      movimientos,
      registradoPorId,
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
