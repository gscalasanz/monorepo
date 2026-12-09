import {
  ConceptoMovimiento,
  EstadoPago,
  TipoMovimiento,
} from '../../../common/enums';
import { Movimiento } from '../../movimientos/entities/movimiento.entity';
import {
  APORTE_NETO_CAMPAMENTO_SQL,
  CONCEPTOS_APORTE_CAMPAMENTO,
  aporteNeto,
  aporteNetoPorPersona,
  signoAporteCampamento,
  totalesCampamento,
} from './aporte-campamento';

const mov = (over: Partial<Movimiento>): Movimiento =>
  ({
    id: 'mov',
    responsableId: 'persona-1',
    deletedAt: null,
    ...over,
  }) as Movimiento;

const pago = (monto: number, responsableId = 'persona-1'): Movimiento =>
  mov({
    tipo: TipoMovimiento.INGRESO,
    concepto: ConceptoMovimiento.CAMPAMENTO_PAGO,
    monto,
    responsableId,
  });

const excedenteEgreso = (monto: number): Movimiento =>
  mov({
    tipo: TipoMovimiento.EGRESO,
    concepto: ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
    monto,
  });

const excedenteIngreso = (monto: number): Movimiento =>
  mov({
    tipo: TipoMovimiento.INGRESO,
    concepto: ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
    monto,
  });

const bonificacionRecibida = (monto: number): Movimiento =>
  mov({
    tipo: TipoMovimiento.INGRESO,
    concepto: ConceptoMovimiento.BONIFICACION_RECIBIDA,
    monto,
  });

describe('signoAporteCampamento', () => {
  it('pago de campamento suma, egreso de excedente resta, el resto no cuenta', () => {
    expect(signoAporteCampamento(pago(1))).toBe(1);
    expect(signoAporteCampamento(excedenteEgreso(1))).toBe(-1);
    expect(signoAporteCampamento(excedenteIngreso(1))).toBe(0);
    expect(signoAporteCampamento(bonificacionRecibida(1))).toBe(0);
    expect(
      signoAporteCampamento({
        tipo: TipoMovimiento.EGRESO,
        concepto: ConceptoMovimiento.CAMPAMENTO_PAGO,
      }),
    ).toBe(0);
  });
});

describe('aporteNetoPorPersona', () => {
  const movimientos = [
    pago(400),
    excedenteEgreso(100),
    excedenteIngreso(100),
    bonificacionRecibida(50),
  ];

  it('pago 400 − excedente egreso 100 = 300 (la pata de ingreso y la bonificación no cuentan)', () => {
    expect(aporteNetoPorPersona(movimientos).get('persona-1')).toBe(300);
  });

  it('agrupa por responsable, redondea a centavos e ignora borrados y sin responsable', () => {
    const result = aporteNetoPorPersona([
      pago(0.1, 'a'),
      pago(0.2, 'a'),
      pago(500, 'b'),
      { ...pago(999, 'b'), deletedAt: new Date('2026-01-01') },
      { ...pago(999), responsableId: undefined },
    ]);
    expect(result.get('a')).toBe(0.3);
    expect(result.get('b')).toBe(500);
    expect(result.size).toBe(2);
  });

  it('el aporte puede quedar negativo si se borró el pago después del excedente', () => {
    expect(aporteNetoPorPersona([excedenteEgreso(100)]).get('persona-1')).toBe(
      -100,
    );
  });
});

describe('aporteNeto', () => {
  it('suma con signo sin agrupar', () => {
    expect(
      aporteNeto([pago(400), excedenteEgreso(100), excedenteIngreso(100)]),
    ).toBe(300);
    expect(aporteNeto([])).toBe(0);
  });
});

describe('totalesCampamento', () => {
  it('recaudado = ingresos sin excedente − egresos de excedente; gastos por estado', () => {
    const gasto = (monto: number, estadoPago: EstadoPago): Movimiento =>
      mov({
        tipo: TipoMovimiento.EGRESO,
        concepto: ConceptoMovimiento.CAMPAMENTO_GASTO,
        monto,
        estadoPago,
      });
    expect(
      totalesCampamento([
        pago(400),
        bonificacionRecibida(50),
        excedenteEgreso(100),
        excedenteIngreso(100),
        gasto(30, EstadoPago.PAGADO),
        gasto(20, EstadoPago.PENDIENTE_REEMBOLSO),
      ]),
    ).toEqual({
      totalRecaudado: 350,
      totalGastado: 30,
      totalPendienteReembolso: 20,
    });
  });
});

describe('APORTE_NETO_CAMPAMENTO_SQL', () => {
  it('arma la expresión con signo usando el alias y los valores del enum', () => {
    expect(APORTE_NETO_CAMPAMENTO_SQL('m')).toBe(
      "SUM(CASE WHEN m.tipo = 'ingreso' AND m.concepto = 'campamento_pago' THEN m.monto" +
        " WHEN m.tipo = 'egreso' AND m.concepto = 'campamento_excedente' THEN -m.monto" +
        ' ELSE 0 END)',
    );
  });

  it('expone los conceptos que intervienen en el aporte', () => {
    expect(CONCEPTOS_APORTE_CAMPAMENTO).toEqual([
      ConceptoMovimiento.CAMPAMENTO_PAGO,
      ConceptoMovimiento.CAMPAMENTO_EXCEDENTE,
    ]);
  });
});
