import { EstadoPago, TipoMovimiento } from '../../../common/enums';
import {
  cajasQueQuedanEnNegativo,
  cambiosDeReversion,
  efectoEnSaldo,
  sumarPorCaja,
} from './saldo.rules';

describe('saldo.rules', () => {
  describe('efectoEnSaldo', () => {
    it('un ingreso cobrado suma su monto', () => {
      expect(
        efectoEnSaldo({
          tipo: TipoMovimiento.INGRESO,
          monto: 1500,
          estadoPago: EstadoPago.PAGADO,
        }),
      ).toBe(1500);
    });

    it('un egreso pagado resta su monto', () => {
      expect(
        efectoEnSaldo({
          tipo: TipoMovimiento.EGRESO,
          monto: 800,
          estadoPago: EstadoPago.PAGADO,
        }),
      ).toBe(-800);
    });

    it('acepta el monto como string decimal (así lo devuelve Postgres)', () => {
      expect(
        efectoEnSaldo({
          tipo: TipoMovimiento.INGRESO,
          monto: '76500.00' as unknown as number,
          estadoPago: EstadoPago.PAGADO,
        }),
      ).toBe(76500);
    });

    it('un ingreso pendiente de cobro no mueve el saldo', () => {
      expect(
        efectoEnSaldo({
          tipo: TipoMovimiento.INGRESO,
          monto: 1500,
          estadoPago: EstadoPago.PENDIENTE_COBRO,
        }),
      ).toBe(0);
    });

    it('un egreso pendiente de reembolso no mueve el saldo', () => {
      expect(
        efectoEnSaldo({
          tipo: TipoMovimiento.EGRESO,
          monto: 800,
          estadoPago: EstadoPago.PENDIENTE_REEMBOLSO,
        }),
      ).toBe(0);
    });
  });

  describe('cambiosDeReversion', () => {
    it('revertir un movimiento aplica el efecto opuesto en su caja', () => {
      expect(
        cambiosDeReversion([
          {
            cajaId: 'personal',
            tipo: TipoMovimiento.INGRESO,
            monto: 76500,
            estadoPago: EstadoPago.PAGADO,
          },
          {
            cajaId: 'grupo',
            tipo: TipoMovimiento.EGRESO,
            monto: 100,
            estadoPago: EstadoPago.PAGADO,
          },
        ]),
      ).toEqual([
        { cajaId: 'personal', delta: -76500 },
        { cajaId: 'grupo', delta: 100 },
      ]);
    });
  });

  describe('sumarPorCaja', () => {
    it('agrupa los cambios por caja sin errores de redondeo', () => {
      const result = sumarPorCaja([
        { cajaId: 'a', delta: -0.1 },
        { cajaId: 'a', delta: -0.2 },
        { cajaId: 'b', delta: 50 },
      ]);
      expect(result.get('a')).toBe(-0.3);
      expect(result.get('b')).toBe(50);
    });
  });

  describe('cajasQueQuedanEnNegativo', () => {
    const saldos = new Map([
      ['personal', 50000],
      ['grupo', 0],
    ]);

    it('permite dejar la caja exactamente en cero', () => {
      expect(
        cajasQueQuedanEnNegativo(new Map([['personal', -50000]]), saldos),
      ).toEqual([]);
    });

    it('marca la caja que quedaría en negativo', () => {
      expect(
        cajasQueQuedanEnNegativo(new Map([['personal', -76500]]), saldos),
      ).toEqual([
        { cajaId: 'personal', saldoActual: 50000, montoADescontar: 76500 },
      ]);
    });

    it('nunca bloquea un cambio que sube el saldo, aunque la caja ya esté en negativo', () => {
      expect(
        cajasQueQuedanEnNegativo(
          new Map([['grupo', 100]]),
          new Map([['grupo', -3000]]),
        ),
      ).toEqual([]);
    });

    it('trata como saldo 0 a una caja sin movimientos', () => {
      expect(
        cajasQueQuedanEnNegativo(new Map([['nueva', -1]]), new Map()),
      ).toEqual([{ cajaId: 'nueva', saldoActual: 0, montoADescontar: 1 }]);
    });
  });
});
