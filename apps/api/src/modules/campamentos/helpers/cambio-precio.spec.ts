import { PersonaType } from '../../../common/enums';
import {
  calcularAjustePrecio,
  resolverPrecioNuevo,
  type EstadoPrecioParticipante,
} from './cambio-precio';

const estado = (
  montoAsignado: number,
  montoBonificado: number,
  aporteNeto: number,
): EstadoPrecioParticipante => ({ montoAsignado, montoBonificado, aporteNeto });

describe('calcularAjustePrecio', () => {
  it('precio igual al aporte: no devuelve nada a cuenta y el fondo recupera lo bonificado', () => {
    expect(calcularAjustePrecio(estado(400, 200, 200), 200)).toEqual({
      montoAsignado: 200,
      montoBonificado: 0,
      devueltoAlFondo: 200,
      acreditadoACuenta: 0,
    });
  });

  it('baja de precio: el fondo recupera lo bonificado y la diferencia va a cuenta', () => {
    expect(calcularAjustePrecio(estado(400, 200, 200), 100)).toEqual({
      montoAsignado: 100,
      montoBonificado: 0,
      devueltoAlFondo: 200,
      acreditadoACuenta: 100,
    });
  });

  it('bonificación parcialmente mantenida: solo vuelve al fondo lo que sobra', () => {
    expect(calcularAjustePrecio(estado(400, 100, 200), 300)).toEqual({
      montoAsignado: 300,
      montoBonificado: 100,
      devueltoAlFondo: 0,
      acreditadoACuenta: 0,
    });
  });

  it('participante sin bonificación que pagó de más: el excedente va a cuenta', () => {
    expect(calcularAjustePrecio(estado(400, 0, 400), 300)).toEqual({
      montoAsignado: 300,
      montoBonificado: 0,
      devueltoAlFondo: 0,
      acreditadoACuenta: 100,
    });
  });

  it('sin aporte y sin bonificación: no hay nada que devolver', () => {
    expect(calcularAjustePrecio(estado(400, 0, 0), 300)).toEqual({
      montoAsignado: 300,
      montoBonificado: 0,
      devueltoAlFondo: 0,
      acreditadoACuenta: 0,
    });
  });

  it('suba de precio: la bonificación no cambia y no hay devoluciones', () => {
    expect(calcularAjustePrecio(estado(300, 100, 100), 500)).toEqual({
      montoAsignado: 500,
      montoBonificado: 100,
      devueltoAlFondo: 0,
      acreditadoACuenta: 0,
    });
  });

  it('campamento exento (precio 0): todo lo bonificado vuelve al fondo', () => {
    expect(calcularAjustePrecio(estado(100, 50, 0), 0)).toEqual({
      montoAsignado: 0,
      montoBonificado: 0,
      devueltoAlFondo: 50,
      acreditadoACuenta: 0,
    });
  });

  it('redondea a centavos sin perder el excedente', () => {
    expect(calcularAjustePrecio(estado(100.1, 0, 100.11), 50.05)).toEqual({
      montoAsignado: 50.05,
      montoBonificado: 0,
      devueltoAlFondo: 0,
      acreditadoACuenta: 50.06,
    });
  });

  it('no lanza con aporte negativo (pago borrado tras acreditar excedente)', () => {
    expect(calcularAjustePrecio(estado(300, 0, -100), 300)).toEqual({
      montoAsignado: 300,
      montoBonificado: 0,
      devueltoAlFondo: 0,
      acreditadoACuenta: 0,
    });
  });
});

describe('resolverPrecioNuevo', () => {
  it('educador usa costoEducadores', () => {
    expect(
      resolverPrecioNuevo(PersonaType.EDUCADOR, {
        costoPorPersona: 300,
        costoEducadores: 150,
      }),
    ).toBe(150);
  });

  it('educador sin costoEducadores devuelve null', () => {
    expect(
      resolverPrecioNuevo(PersonaType.EDUCADOR, { costoPorPersona: 300 }),
    ).toBeNull();
  });

  it('protagonista usa costoPorPersona', () => {
    expect(
      resolverPrecioNuevo(PersonaType.PROTAGONISTA, { costoPorPersona: 300 }),
    ).toBe(300);
  });
});
