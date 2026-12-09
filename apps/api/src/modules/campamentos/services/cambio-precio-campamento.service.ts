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
import {
  AplicarPrecioCampamento,
  ConceptoMovimiento,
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
    this.validarAjustes(ajustes, movimientos);
    return this.armarResultado(false, campamento, dto, ajustes);
  }

  async aplicar(
    params: AplicarCambioPrecioParams,
  ): Promise<CambioPrecioResultadoDto> {
    const { campamentoId, dto, registradoPorId } = params;
    this.validarPrecios(dto);
    return this.dataSource.transaction(async (manager) => {
      const campamento = await manager.findOne(Campamento, {
        where: { id: campamentoId },
        relations: ['participantes', 'participantes.persona'],
      });
      if (!campamento) throw this.noEncontrado(campamentoId);
      const movimientos = await manager.find(Movimiento, {
        where: { campamentoId },
      });
      const ajustes = this.construirAjustes(campamento, movimientos, dto);
      this.validarAjustes(ajustes, movimientos);

      await this.actualizarCostos(manager, campamento.id, dto);
      for (const ajuste of ajustes) {
        await this.aplicarAjuste(manager, {
          ajuste,
          campamento,
          movimientos,
          registradoPorId,
        });
      }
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
  ): void {
    this.validarSinExcedente(ajustes);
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

  private validarSinExcedente(ajustes: AjusteConParticipante[]): void {
    const nombres = ajustes
      .filter((a) => a.dto.acreditadoACuenta > 0)
      .map((a) => a.dto.nombre);
    if (nombres.length > 0) {
      throw new BadRequestException(
        CAMBIO_PRECIO_MESSAGES.EXCEDENTE_NO_SOPORTADO(nombres),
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
    const aportes = this.aportePorPersona(movimientos);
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

  /**
   * Aporte T por persona. Provisorio: suma de pagos de campamento; se
   * reemplaza por el helper compartido `aporteNetoPorPersona`.
   */
  private aportePorPersona(movimientos: Movimiento[]): Map<string, number> {
    const aportes = new Map<string, number>();
    for (const m of movimientos) {
      if (
        m.deletedAt ||
        m.tipo !== TipoMovimiento.INGRESO ||
        m.concepto !== ConceptoMovimiento.CAMPAMENTO_PAGO ||
        !m.responsableId
      ) {
        continue;
      }
      const actual = aportes.get(m.responsableId) ?? 0;
      aportes.set(m.responsableId, roundCents(actual + Number(m.monto)));
    }
    return aportes;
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
