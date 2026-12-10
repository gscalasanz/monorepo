import { NuevoMovimiento } from '../../movimientos/movimientos-lote';
import {
  ConceptoMovimiento,
  EstadoPago,
  MedioPago,
  TipoMovimiento,
} from '../../../common/enums';

interface ExcedenteMovimientosParams {
  egresoId: string;
  ingresoId: string;
  personaId: string;
  campamentoId: string;
  monto: number;
  descripcion: string;
  cajaGrupoId: string;
  cajaPersonalId: string;
}

/**
 * Par de movimientos que acredita a una persona el excedente de campamento:
 * EGRESO en la caja del grupo e INGRESO en su cuenta personal, ya linkeados
 * entre sí (ids provistos por el llamador) para insertarse en un solo INSERT.
 */
export function construirMovimientosExcedente(
  params: ExcedenteMovimientosParams,
): { egreso: NuevoMovimiento; ingreso: NuevoMovimiento } {
  const base = {
    monto: params.monto,
    concepto: ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
    descripcion: params.descripcion,
    responsableId: params.personaId,
    medioPago: MedioPago.SALDO_PERSONAL,
    estadoPago: EstadoPago.PAGADO,
    requiereComprobante: false,
    campamentoId: params.campamentoId,
  };
  return {
    egreso: {
      ...base,
      id: params.egresoId,
      movimientoRelacionadoId: params.ingresoId,
      cajaId: params.cajaGrupoId,
      tipo: TipoMovimiento.EGRESO,
    },
    ingreso: {
      ...base,
      id: params.ingresoId,
      movimientoRelacionadoId: params.egresoId,
      cajaId: params.cajaPersonalId,
      tipo: TipoMovimiento.INGRESO,
    },
  };
}
