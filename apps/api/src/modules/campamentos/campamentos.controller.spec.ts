import { CampamentosController } from './campamentos.controller';
import { CampamentosService } from './campamentos.service';
import { CambioPrecioCampamentoService } from './services/cambio-precio-campamento.service';
import {
  AplicarPrecioCampamento,
  EstadoPago,
  MedioPago,
} from '../../common/enums';

/**
 * Caracterización del parseo de `fecha` en POST /campamentos/:id/gastos: el body trae un
 * string y el controller lo convierte a Date antes de llamar al service.
 */
describe('CampamentosController.registrarGasto (fecha)', () => {
  const registrarGasto = jest
    .fn<Promise<object>, unknown[]>()
    .mockResolvedValue({});
  const controller = new CampamentosController(
    { registrarGasto } as unknown as CampamentosService,
    {} as unknown as CambioPrecioCampamentoService,
  );

  const llamarCon = (fecha?: string) =>
    controller.registrarGasto(
      'camp-uuid',
      5000,
      'Compra de alimentos',
      'resp-uuid',
      MedioPago.EFECTIVO,
      EstadoPago.PAGADO,
      'user-uuid',
      undefined,
      fecha,
    );
  /** Posición del argumento `fecha` en CampamentosService.registrarGasto. */
  const FECHA_ARG = 7;
  const fechaEnviada = (): unknown => registrarGasto.mock.calls[0]?.[FECHA_ARG];

  beforeEach(() => {
    registrarGasto.mockClear();
  });

  it('YYYY-MM-DD (lo que manda web: todayBsAs) llega como medianoche UTC', async () => {
    await llamarCon('2026-10-20');
    expect(fechaEnviada()).toEqual(new Date('2026-10-20T00:00:00.000Z'));
  });

  it('un ISO con offset llega como su instante UTC', async () => {
    await llamarCon('2026-12-31T23:30:00-03:00');
    expect(fechaEnviada()).toEqual(new Date('2027-01-01T02:30:00.000Z'));
  });

  it('sin fecha llega undefined (el service usa la fecha actual)', async () => {
    await llamarCon();
    expect(fechaEnviada()).toBeUndefined();
  });
});

describe('CampamentosController cambio de precio', () => {
  const previsualizar = jest.fn().mockResolvedValue({ aplicado: false });
  const aplicar = jest.fn().mockResolvedValue({ aplicado: true });
  const controller = new CampamentosController(
    {} as unknown as CampamentosService,
    { previsualizar, aplicar } as unknown as CambioPrecioCampamentoService,
  );
  const dto = {
    costoPorPersona: 300,
    aplicarA: AplicarPrecioCampamento.TODOS,
  };

  it('preview delega con id y dto', async () => {
    await controller.previsualizarCambioPrecio('camp-uuid', dto);
    expect(previsualizar).toHaveBeenCalledWith('camp-uuid', dto);
  });

  it('aplicar delega con campamentoId, dto y registradoPorId', async () => {
    await controller.cambiarPrecio('camp-uuid', dto, 'user-uuid');
    expect(aplicar).toHaveBeenCalledWith({
      campamentoId: 'camp-uuid',
      dto,
      registradoPorId: 'user-uuid',
    });
  });
});
