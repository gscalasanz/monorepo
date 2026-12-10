import { InternalServerErrorException } from '@nestjs/common';
import {
  AjusteConParticipante,
  agruparUpdatesParticipantes,
  ajustesConExcedente,
  construirExcedentesEnLote,
} from './cambio-precio-lote';
import { TipoMovimiento } from '../../../common/enums';

const ajuste = (
  id: string,
  nuevo: { A: number; B: number; excedente?: number },
): AjusteConParticipante => ({
  participanteId: `cp-${id}`,
  dto: {
    personaId: id,
    nombre: `Nombre ${id}`,
    montoAsignadoAnterior: 400,
    montoAsignadoNuevo: nuevo.A,
    montoBonificadoAnterior: 0,
    montoBonificadoNuevo: nuevo.B,
    devueltoAlFondo: 0,
    acreditadoACuenta: nuevo.excedente ?? 0,
  },
});

describe('agruparUpdatesParticipantes', () => {
  it('agrupa por (montoAsignado, montoBonificado) en orden de aparición', () => {
    const grupos = agruparUpdatesParticipantes([
      ajuste('p1', { A: 300, B: 0 }),
      ajuste('p2', { A: 300, B: 50 }),
      ajuste('p3', { A: 300, B: 0 }),
    ]);
    expect(grupos).toEqual([
      { ids: ['cp-p1', 'cp-p3'], montoAsignado: 300, montoBonificado: 0 },
      { ids: ['cp-p2'], montoAsignado: 300, montoBonificado: 50 },
    ]);
  });

  it('sin ajustes no hay updates', () => {
    expect(agruparUpdatesParticipantes([])).toEqual([]);
  });
});

describe('construirExcedentesEnLote', () => {
  const ajustes = [
    ajuste('p1', { A: 300, B: 0, excedente: 100 }),
    ajuste('p2', { A: 300, B: 0 }),
    ajuste('p3', { A: 300, B: 0, excedente: 40 }),
  ];
  const base = {
    campamento: { id: 'camp-1', nombre: 'Verano' },
    cajaGrupoId: 'caja-grupo',
  };

  it('arma un par linkeado por persona con excedente', () => {
    let seq = 0;
    const movs = construirExcedentesEnLote({
      ...base,
      excedentes: ajustesConExcedente(ajustes),
      cajasPersonales: new Map([
        ['p1', { id: 'cp1' }],
        ['p3', { id: 'cp3' }],
      ]),
      generarId: () => `id-${++seq}`,
    });
    expect(
      movs.map((m) => [m.id, m.tipo, m.cajaId, m.movimientoRelacionadoId]),
    ).toEqual([
      ['id-1', TipoMovimiento.EGRESO, 'caja-grupo', 'id-2'],
      ['id-2', TipoMovimiento.INGRESO, 'cp1', 'id-1'],
      ['id-3', TipoMovimiento.EGRESO, 'caja-grupo', 'id-4'],
      ['id-4', TipoMovimiento.INGRESO, 'cp3', 'id-3'],
    ]);
    expect(movs.map((m) => m.monto)).toEqual([100, 100, 40, 40]);
  });

  it('falla si falta la caja personal de alguien', () => {
    expect(() =>
      construirExcedentesEnLote({
        ...base,
        excedentes: ajustesConExcedente(ajustes),
        cajasPersonales: new Map([['p1', { id: 'cp1' }]]),
        generarId: () => 'x',
      }),
    ).toThrow(InternalServerErrorException);
  });
});
