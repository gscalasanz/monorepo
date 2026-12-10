import { ApiError } from '@/shared/api';
import {
  pertenenciaDe,
  saldoInsuficienteOf,
} from '@/shared/confirm/saldo-insuficiente/saldo-insuficiente';

const egreso = {
  id: 'mov-1',
  fecha: '2026-09-26T16:48:50.633Z',
  monto: 83428,
  concepto: 'uso_saldo_personal',
  descripcion: 'Pago campamento "verano 2026"',
  campamentoId: 'camp-1',
  inscripcionId: null,
  eventoId: null,
};

const body = {
  statusCode: 400,
  error: 'Bad Request',
  code: 'saldo_insuficiente',
  message: 'No se puede completar la acción.',
  cajas: [
    {
      cajaId: 'caja-1',
      cajaNombre: 'Cuenta Personal - Lull, Paulina',
      saldoActual: 0,
      montoADescontar: 76500,
      ultimosEgresos: [egreso],
    },
  ],
};

function httpError(responseBody: unknown): ApiError {
  return new ApiError({
    kind: 'http',
    status: 400,
    body: responseBody,
    method: 'DELETE',
    url: '/x',
  });
}

describe('saldoInsuficienteOf', () => {
  it('extrae el detalle de un 400 con code saldo_insuficiente', () => {
    const cajas = saldoInsuficienteOf(httpError(body));
    expect(cajas).toHaveLength(1);
    expect(cajas?.[0]?.cajaNombre).toBe('Cuenta Personal - Lull, Paulina');
    expect(cajas?.[0]?.ultimosEgresos[0]?.concepto).toBe('uso_saldo_personal');
  });

  it('devuelve null para otros errores de la API', () => {
    expect(
      saldoInsuficienteOf(httpError({ statusCode: 400, message: 'otro' })),
    ).toBeNull();
  });

  it('devuelve null si no es un ApiError', () => {
    expect(saldoInsuficienteOf(new Error('x'))).toBeNull();
  });

  it('devuelve null si el detalle viene con forma inesperada', () => {
    expect(
      saldoInsuficienteOf(httpError({ ...body, cajas: [{ cajaId: 1 }] })),
    ).toBeNull();
  });
});

describe('pertenenciaDe', () => {
  it('un egreso de campamento apunta al campamento', () => {
    expect(pertenenciaDe(egreso)).toEqual({
      label: 'Ver campamento',
      href: '/campamentos/camp-1',
    });
  });

  it('un egreso de inscripción apunta a la inscripción', () => {
    expect(
      pertenenciaDe({ ...egreso, campamentoId: null, inscripcionId: 'ins-1' }),
    ).toEqual({ label: 'Ver inscripción', href: '/inscripciones/ins-1' });
  });

  it('un egreso de evento apunta al evento', () => {
    expect(
      pertenenciaDe({ ...egreso, campamentoId: null, eventoId: 'ev-1' }),
    ).toEqual({ label: 'Ver evento', href: '/eventos/ev-1' });
  });

  it('un egreso suelto no tiene a dónde ir', () => {
    expect(pertenenciaDe({ ...egreso, campamentoId: null })).toBeNull();
  });
});
