import { construirMovimientosExcedente } from './excedente-movimientos';
import {
  ConceptoMovimiento,
  EstadoPago,
  MedioPago,
  TipoMovimiento,
} from '../../../common/enums';

describe('construirMovimientosExcedente', () => {
  const params = {
    egresoId: 'egr-1',
    ingresoId: 'ing-1',
    personaId: 'p1',
    campamentoId: 'camp-1',
    monto: 150,
    descripcion: 'Excedente',
    cajaGrupoId: 'caja-grupo',
    cajaPersonalId: 'caja-p1',
  };

  it('arma el par egreso grupo / ingreso personal ya linkeado entre sí', () => {
    const { egreso, ingreso } = construirMovimientosExcedente(params);
    const base = {
      monto: 150,
      concepto: ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
      descripcion: 'Excedente',
      responsableId: 'p1',
      medioPago: MedioPago.SALDO_PERSONAL,
      estadoPago: EstadoPago.PAGADO,
      requiereComprobante: false,
      campamentoId: 'camp-1',
    };
    expect(egreso).toEqual({
      ...base,
      id: 'egr-1',
      movimientoRelacionadoId: 'ing-1',
      cajaId: 'caja-grupo',
      tipo: TipoMovimiento.EGRESO,
    });
    expect(ingreso).toEqual({
      ...base,
      id: 'ing-1',
      movimientoRelacionadoId: 'egr-1',
      cajaId: 'caja-p1',
      tipo: TipoMovimiento.INGRESO,
    });
  });
});
