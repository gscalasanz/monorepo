import { CreateMovimientoDto } from '../../movimientos/dtos';
import {
  ConceptoMovimiento,
  EstadoPago,
  MedioPago,
  TipoMovimiento,
} from '../../../common/enums';

interface ExcedenteMovimientosParams {
  personaId: string;
  campamentoId: string;
  monto: number;
  descripcion: string;
  cajaGrupoId: string;
  cajaPersonalId: string;
}

/**
 * Par de movimientos que acredita a una persona el excedente de campamento:
 * EGRESO en la caja del grupo e INGRESO en su cuenta personal.
 */
export function construirMovimientosExcedente(
  params: ExcedenteMovimientosParams,
): { egreso: CreateMovimientoDto; ingreso: CreateMovimientoDto } {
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
      cajaId: params.cajaGrupoId,
      tipo: TipoMovimiento.EGRESO,
    },
    ingreso: {
      ...base,
      cajaId: params.cajaPersonalId,
      tipo: TipoMovimiento.INGRESO,
    },
  };
}
