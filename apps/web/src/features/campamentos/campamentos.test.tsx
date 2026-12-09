import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  campamentoDetalleSchema,
  campamentoSchema,
  type CampamentoDetalle,
} from '@/shared/domain';
import { CAMPAMENTO_FIXTURE } from '@/shared/domain/testing/fixtures';
import {
  CampamentoDetailView,
  CampamentoFormView,
  CampamentosListView,
} from '@/features/campamentos';
import { PagoDialog } from '@/features/campamentos/components/pago-dialog';

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), search: '' }));
const push = nav.push;
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => '/campamentos/cam-1',
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const api = {
  fetchCampamentos: vi.fn(),
  fetchCampamento: vi.fn(),
  fetchCampamentoDetalle: vi.fn(),
  createCampamento: vi.fn(),
  updateCampamento: vi.fn(),
  deleteCampamento: vi.fn(),
  updateAutorizacion: vi.fn(),
  quitarBonificacion: vi.fn(),
  previewCambioPrecio: vi.fn(),
  aplicarCambioPrecio: vi.fn(),
};
vi.mock('@/features/campamentos/services/campamentos-api', () => ({
  fetchCampamentos: (...a: unknown[]) => api.fetchCampamentos(...a),
  fetchCampamento: (...a: unknown[]) => api.fetchCampamento(...a),
  fetchCampamentoDetalle: (...a: unknown[]) => api.fetchCampamentoDetalle(...a),
  createCampamento: (...a: unknown[]) => api.createCampamento(...a),
  updateCampamento: (...a: unknown[]) => api.updateCampamento(...a),
  deleteCampamento: (...a: unknown[]) => api.deleteCampamento(...a),
  updateAutorizacion: (...a: unknown[]) => api.updateAutorizacion(...a),
  quitarBonificacion: (...a: unknown[]) => api.quitarBonificacion(...a),
  previewCambioPrecio: (...a: unknown[]) => api.previewCambioPrecio(...a),
  aplicarCambioPrecio: (...a: unknown[]) => api.aplicarCambioPrecio(...a),
  removeParticipante: vi.fn(),
  eliminarPago: vi.fn(),
  marcarReembolsoPagado: vi.fn(),
  addParticipante: vi.fn(),
  bonificarParticipante: vi.fn(),
  registrarPago: vi.fn(),
  registrarGasto: vi.fn(),
}));

/** Confirm que ejecuta la acción y confirma (el diálogo real se prueba en shared). */
const runDelete = vi.fn(
  async (_entity: string, config: { action: () => Promise<unknown> }) => {
    await config.action();
    return { confirmed: true };
  },
);
vi.mock('@/shared/confirm', () => ({
  confirmDialog: {
    runDelete: (entity: string, config: { action: () => Promise<unknown> }) =>
      runDelete(entity, config),
    run: vi.fn(),
  },
}));

vi.mock('@/shared/queries', () => ({
  fetchPersonasActivas: vi.fn().mockResolvedValue([]),
  fetchSaldoPersonal: vi.fn().mockResolvedValue(0),
}));

const notifySuccess = vi.fn();
vi.mock('@/shared/notifications', () => ({
  notify: { success: (m: string) => notifySuccess(m), error: vi.fn() },
}));

const CAMPAMENTO = campamentoSchema.parse({
  ...CAMPAMENTO_FIXTURE,
  descripcion: 'Sierra de la Ventana',
});
const TS = '2026-03-13T15:00:00.000Z';

const DETALLE: CampamentoDetalle = campamentoDetalleSchema.parse({
  campamento: {
    id: 'cam-1',
    nombre: 'Campamento de verano',
    fechaInicio: '2026-01-15',
    fechaFin: '2026-01-20',
    costoPorPersona: 45000,
    costoEducadores: 0,
    cuotasBase: 3,
    descripcion: null,
  },
  participantes: [
    {
      id: 'per-1',
      nombre: 'Juan',
      tipo: 'protagonista',
      rama: 'Manada',
      montoAsignado: 45000,
      montoBonificado: 0,
      totalPagado: 15000,
      saldoPendiente: 30000,
      estadoPago: 'parcial',
      autorizacionEntregada: false,
      fechaInscripcion: TS,
      pagos: [
        {
          movimientoId: 'm',
          fecha: TS,
          monto: 15000,
          medioPago: 'efectivo',
          tipo: 'ingreso',
          concepto: 'campamento_pago',
        },
      ],
    },
    {
      id: 'per-2',
      nombre: 'Lucía',
      tipo: 'educador',
      rama: null,
      montoAsignado: 0,
      montoBonificado: 0,
      totalPagado: 0,
      saldoPendiente: 0,
      estadoPago: 'exento',
      autorizacionEntregada: true,
      fechaInscripcion: TS,
      pagos: [],
    },
  ],
  movimientos: [
    {
      id: 'g1',
      fecha: TS,
      tipo: 'egreso',
      concepto: 'campamento_gasto',
      monto: 5000,
      descripcion: 'Leña',
      medioPago: 'efectivo',
      estadoPago: 'pendiente_reembolso',
      responsableId: 'per-2',
      responsableNombre: 'Lucía',
    },
  ],
  kpis: {
    totalARecaudar: 45000,
    totalRecaudado: 15000,
    totalBonificado: 0,
    totalGastado: 5000,
    totalPendienteReembolso: 5000,
    balance: 10000,
    deudaTotal: 30000,
    cantidadParticipantes: 2,
    participantesPagadosCompleto: 0,
    participantesPagadosParcial: 1,
    participantesPendientes: 0,
    participantesExentos: 1,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  nav.search = '';
});

describe('CampamentosListView', () => {
  it('tabla con link al detalle, chevron, descripción y resumen con hints', async () => {
    api.fetchCampamentos.mockResolvedValue([CAMPAMENTO]);
    render(<CampamentosListView />);
    const tabla = await screen.findByRole('region', {
      name: 'Lista de campamentos',
    });
    expect(
      within(tabla).getByRole('link', { name: 'Campamento de verano' }),
    ).toHaveAttribute('href', '/campamentos/cam-1');
    expect(
      within(tabla).getByRole('link', {
        name: 'Abrir campamento Campamento de verano',
      }),
    ).toHaveAttribute('href', '/campamentos/cam-1');
    expect(within(tabla).getByText('Sierra de la Ventana')).toBeInTheDocument();
    const resumen = screen.getByLabelText('Resumen de campamentos');
    expect(within(resumen).getByText('Finalizados')).toBeInTheDocument();
    expect(
      within(resumen).getByRole('button', {
        name: 'Qué significa Finalizados',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Crear Campamento' }),
    ).toHaveAttribute('href', '/campamentos/crear');
  });

  it('vacío: mensaje de Angular', async () => {
    api.fetchCampamentos.mockResolvedValue([]);
    render(<CampamentosListView />);
    expect(
      await screen.findByText('No hay campamentos registrados'),
    ).toBeInTheDocument();
  });

  it('⋯ de la fila: Editar navega a la edición', async () => {
    api.fetchCampamentos.mockResolvedValue([CAMPAMENTO]);
    render(<CampamentosListView />);
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Acciones para Campamento de verano',
      }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Editar' }),
    );
    expect(push).toHaveBeenCalledWith('/campamentos/cam-1/editar');
  });

  it('⋯ de la fila: Eliminar confirma y lo saca de la lista', async () => {
    api.fetchCampamentos.mockResolvedValue([CAMPAMENTO]);
    api.deleteCampamento.mockResolvedValue(undefined);
    render(<CampamentosListView />);
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Acciones para Campamento de verano',
      }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Eliminar' }),
    );
    expect(runDelete).toHaveBeenCalledWith('campamento', expect.anything());
    expect(api.deleteCampamento).toHaveBeenCalledWith('cam-1', {
      skipGlobalError: true,
    });
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Campamento de verano' }),
      ).toBeNull(),
    );
    expect(notifySuccess).toHaveBeenCalledWith(
      'Campamento eliminado exitosamente',
    );
  });
});

describe('CampamentoFormView', () => {
  it('alta: el submit queda deshabilitado hasta que el form es válido', async () => {
    api.createCampamento.mockResolvedValue({ ...CAMPAMENTO, id: 'nuevo' });
    render(<CampamentoFormView />);
    const submit = screen.getByRole('button', { name: 'Crear Campamento' });
    expect(submit).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText(/Nombre del Campamento/),
      'Verano',
    );
    await userEvent.type(
      screen.getByLabelText(/Fecha de Inicio/),
      '2026-01-15',
    );
    await userEvent.type(screen.getByLabelText(/Fecha de Fin/), '2026-01-20');
    await userEvent.type(screen.getByLabelText(/Costo por Persona/), '45000');
    await waitFor(() => expect(submit).toBeEnabled());
    await userEvent.click(submit);
    await waitFor(() => expect(api.createCampamento).toHaveBeenCalled());
    expect(api.createCampamento.mock.calls[0]?.[0]).toMatchObject({
      nombre: 'Verano',
      fechaInicio: '2026-01-15',
      fechaFin: '2026-01-20',
      costoPorPersona: 45000,
      costoEducadores: 0,
      cuotasBase: 1,
    });
    expect(notifySuccess).toHaveBeenCalledWith(
      'Campamento creado exitosamente',
    );
    expect(push).toHaveBeenCalledWith('/campamentos/nuevo');
  });

  it('dos tarjetas: datos del campamento y costos', async () => {
    render(<CampamentoFormView />);
    const datos = screen.getByRole('region', { name: 'Datos del campamento' });
    expect(
      within(datos).getByLabelText(/Nombre del Campamento/),
    ).toBeInTheDocument();
    expect(within(datos).getByLabelText(/Fecha de Inicio/)).toBeInTheDocument();
    expect(within(datos).getByLabelText(/Descripción/)).toBeInTheDocument();
    const costos = screen.getByRole('region', { name: 'Costos' });
    expect(
      within(costos).getByLabelText(/Costo por Persona/),
    ).toBeInTheDocument();
    expect(
      within(costos).getByLabelText(/Cantidad de Cuotas/),
    ).toBeInTheDocument();
    expect(
      within(costos).getByLabelText(/Aporte de Educadores/),
    ).toBeInTheDocument();
  });

  it('edición: precarga los datos', async () => {
    api.fetchCampamento.mockResolvedValue(CAMPAMENTO);
    render(<CampamentoFormView id="cam-1" />);
    expect(
      await screen.findByDisplayValue('Campamento de verano'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeEnabled();
  });

  it('edición: los costos son solo lectura, con la pista de «Cambiar precio»', async () => {
    api.fetchCampamento.mockResolvedValue(CAMPAMENTO);
    api.updateCampamento.mockResolvedValue(CAMPAMENTO);
    render(<CampamentoFormView id="cam-1" />);
    await screen.findByDisplayValue('Campamento de verano');
    expect(screen.queryByLabelText(/Costo por Persona/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Aporte de Educadores/)).not.toBeInTheDocument();
    const costos = screen.getByRole('region', { name: 'Costos' });
    expect(within(costos).getByText('Costo por Persona')).toBeInTheDocument();
    expect(within(costos).getByText('Aporte de Educadores')).toBeInTheDocument();
    expect(
      within(costos).getAllByText(
        'Para cambiar el precio usá «Cambiar precio» en el detalle del campamento',
      ).length,
    ).toBeGreaterThan(0);
    expect(within(costos).getByLabelText(/Cantidad de Cuotas/)).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(api.updateCampamento).toHaveBeenCalled());
    const dto = api.updateCampamento.mock.calls[0]?.[1];
    expect(dto).not.toHaveProperty('costoPorPersona');
    expect(dto).not.toHaveProperty('costoEducadores');
  });
});

async function openActionsFor(nombre: string) {
  await userEvent.click(
    await screen.findByRole('button', { name: `Acciones para ${nombre}` }),
  );
}

describe('CampamentoDetailView', () => {
  it('encabezado, un solo panel de KPIs con hints y barra de recaudación', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Campamento de verano',
      }),
    ).toBeInTheDocument();
    const kpis = screen.getByLabelText('Resumen Financiero');
    for (const label of [
      'Costo por persona',
      'Cuotas sugeridas',
      'Participantes',
      'Total a Recaudar',
      'Balance',
    ]) {
      expect(
        within(kpis).getByRole('button', { name: `Qué significa ${label}` }),
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole('progressbar', { name: 'Recaudación' }),
    ).toHaveAttribute('aria-valuenow', '33');
    expect(api.fetchCampamentoDetalle.mock.calls[0]?.[0]).toEqual({
      id: 'cam-1',
      filtroMovimientos: 'todos',
    });
  });

  it('pestañas con contador', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    expect(
      await screen.findByRole('tab', { name: /Participantes.*2/ }),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('tab', { name: /Movimientos.*1/ }),
    ).toBeInTheDocument();
  });

  it('participantes en tabla: link a la ficha, estado y autorización', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    const tabla = await screen.findByRole('region', {
      name: 'Participantes del campamento',
    });
    expect(within(tabla).getByRole('link', { name: 'Juan' })).toHaveAttribute(
      'href',
      '/personas/protagonistas/per-1',
    );
    const juan = within(tabla).getByRole('row', { name: /Juan/ });
    expect(within(juan).getByText('Pendiente')).toBeInTheDocument();
    expect(within(juan).getByText('pendiente')).toBeInTheDocument();
    const lucia = within(tabla).getByRole('row', { name: /Lucía/ });
    expect(within(lucia).getByText('Exento')).toBeInTheDocument();
    expect(within(lucia).getByText('Entregada')).toBeInTheDocument();
  });

  it('mobile: la fila muestra la autorización solo si falta', async () => {
    const spy = vi
      .spyOn(window, 'matchMedia')
      .mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    const lista = await screen.findByRole('list', {
      name: 'Participantes del campamento',
    });
    expect(within(lista).getByRole('link', { name: 'Juan' })).toHaveAttribute(
      'href',
      '/personas/protagonistas/per-1',
    );
    expect(
      within(lista).getByRole('link', { name: 'Abrir ficha de Juan' }),
    ).toHaveAttribute('href', '/personas/protagonistas/per-1');
    expect(within(lista).getAllByText('Pendiente')).toHaveLength(1);
    expect(within(lista).queryByText('Entregada')).not.toBeInTheDocument();
    spy.mockRestore();
  });

  it('⋯ del participante: acciones según su estado', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await openActionsFor('Juan');
    const items = (await screen.findAllByRole('menuitem')).map(
      (i) => i.textContent,
    );
    expect(items).toEqual([
      'Registrar pago',
      'Bonificar',
      'Marcar autorización entregada',
      'Quitar participante',
    ]);
  });

  it('⋯ del exento: sin pago ni bonificación', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await openActionsFor('Lucía');
    const items = (await screen.findAllByRole('menuitem')).map(
      (i) => i.textContent,
    );
    expect(items).toEqual([
      'Marcar autorización pendiente',
      'Quitar participante',
    ]);
  });

  it('marcar autorización recarga y avisa', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    api.updateAutorizacion.mockResolvedValue(undefined);
    render(<CampamentoDetailView id="cam-1" />);
    await openActionsFor('Juan');
    await userEvent.click(
      await screen.findByRole('menuitem', {
        name: 'Marcar autorización entregada',
      }),
    );
    expect(api.updateAutorizacion).toHaveBeenCalledWith(
      { campamentoId: 'cam-1', personaId: 'per-1' },
      true,
    );
    await waitFor(() =>
      expect(notifySuccess).toHaveBeenCalledWith(
        'Autorización actualizada exitosamente',
      ),
    );
    expect(api.fetchCampamentoDetalle).toHaveBeenCalledTimes(2);
  });

  it('la fila se expande y muestra los pagos con su eliminar', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    expect(screen.queryByRole('button', { name: 'Eliminar pago' })).toBeNull();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ver pagos de Juan' }),
    );
    const historial = screen.getByRole('list', { name: 'Historial de pagos' });
    expect(
      within(historial).getByRole('button', { name: 'Eliminar pago' }),
    ).toBeInTheDocument();
  });

  it('clic en la fila la expande; el nombre sigue siendo el link a la ficha', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    const tabla = await screen.findByRole('region', {
      name: 'Participantes del campamento',
    });
    const fila = within(tabla).getByRole('row', { name: /Juan/ });
    await userEvent.click(
      within(fila).getByText('Inscripto el 13 mar', { exact: false }),
    );
    expect(
      screen.getByRole('list', { name: 'Historial de pagos' }),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(within(fila).getByRole('link', { name: 'Juan' })).toHaveAttribute(
      'href',
      '/personas/protagonistas/per-1',
    );
  });

  it('tab Movimientos: tabla compartida y filtro en el servidor', async () => {
    nav.search = 'tab=movimientos';
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    expect(
      await screen.findByRole('region', { name: 'Movimientos del campamento' }),
    ).toHaveTextContent('Leña');
    expect(
      screen.getByRole('button', { name: 'Registrar gasto' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gastos' }));
    await waitFor(() =>
      expect(api.fetchCampamentoDetalle).toHaveBeenLastCalledWith(
        { id: 'cam-1', filtroMovimientos: 'gastos' },
        expect.anything(),
      ),
    );
  });

  it('cambiar de pestaña actualiza la URL', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(
      await screen.findByRole('tab', { name: /Movimientos/ }),
    );
    expect(nav.replace).toHaveBeenCalledWith(
      '/campamentos/cam-1?tab=movimientos',
      {
        scroll: false,
      },
    );
  });

  it('⋯ del encabezado: Editar navega a la edición', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Más acciones del campamento',
      }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Editar campamento' }),
    );
    expect(push).toHaveBeenCalledWith('/campamentos/cam-1/editar');
  });

  it('⋯ del encabezado: Eliminar borra y vuelve a la lista', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    api.deleteCampamento.mockResolvedValue(undefined);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Más acciones del campamento',
      }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Eliminar campamento' }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/campamentos'));
    expect(api.deleteCampamento).toHaveBeenCalledWith('cam-1', {
      skipGlobalError: true,
    });
  });

  it('acción principal: Agregar participante abre el diálogo', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Agregar participante' }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Agregar Participante' }),
    ).toBeInTheDocument();
  });
});

describe('PagoDialog', () => {
  it('"Solo Efectivo" completa lo pendiente y envía el DTO', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const participante = DETALLE.participantes[0];
    if (!participante) throw new Error('fixture');
    render(
      <PagoDialog
        participante={participante}
        saldoCuentaPersonal={0}
        onOpenChange={vi.fn()}
        onSubmit={onSubmit}
      />,
    );
    const submit = screen.getByRole('button', { name: 'Registrar Pago' });
    expect(submit).toBeDisabled();
    await userEvent.click(
      screen.getByRole('button', { name: /Solo Efectivo/ }),
    );
    await userEvent.click(submit);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        personaId: 'per-1',
        dto: { montoPagado: 30000, medioPago: 'efectivo' },
      }),
    );
  });
});

describe('CambiarPrecioDialog', () => {
  const PREVIEW = {
    aplicado: false,
    aplicarA: 'todos',
    costoPorPersona: 30000,
    costoEducadores: 0,
    ajustes: [
      {
        personaId: 'per-1',
        nombre: 'Juan',
        montoAsignadoAnterior: 45000,
        montoAsignadoNuevo: 30000,
        montoBonificadoAnterior: 10000,
        montoBonificadoNuevo: 0,
        devueltoAlFondo: 10000,
        acreditadoACuenta: 5000,
      },
    ],
    totales: { devueltoAlFondo: 10000, acreditadoACuentas: 5000, participantesAfectados: 1 },
  };
  const DTO = { costoPorPersona: 30000, costoEducadores: 0, aplicarA: 'todos' };

  async function openAndPreview() {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar precio' }));
    const dialog = await screen.findByRole('dialog');
    const price = within(dialog).getByLabelText(/Precio por participante/);
    await userEvent.clear(price);
    await userEvent.type(price, '30000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ver cambios' }));
    return dialog;
  }

  it('preview muestra los ajustes y confirmar aplica el mismo DTO', async () => {
    api.previewCambioPrecio.mockResolvedValue(PREVIEW);
    api.aplicarCambioPrecio.mockResolvedValue({ ...PREVIEW, aplicado: true });
    const dialog = await openAndPreview();
    expect(api.previewCambioPrecio).toHaveBeenCalledWith('cam-1', DTO);
    const list = await within(dialog).findByRole('list', { name: 'Ajustes por participante' });
    expect(within(list).getByText('Juan')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(api.aplicarCambioPrecio).toHaveBeenCalledWith('cam-1', DTO));
    await waitFor(() => expect(notifySuccess).toHaveBeenCalledWith('Precio actualizado'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.fetchCampamentoDetalle).toHaveBeenCalledTimes(2);
  });

  it('editar un campo tras la vista previa vuelve al paso 1', async () => {
    api.previewCambioPrecio.mockResolvedValue(PREVIEW);
    const dialog = await openAndPreview();
    await within(dialog).findByRole('list', { name: 'Ajustes por participante' });
    await userEvent.type(within(dialog).getByLabelText(/Precio por participante/), '1');
    expect(within(dialog).queryByRole('list', { name: 'Ajustes por participante' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Ver cambios' })).toBeInTheDocument();
  });

  it('muestra inline el error del preview y no avanza', async () => {
    api.previewCambioPrecio.mockRejectedValue(new Error('Falta el movimiento de la bonificación'));
    const dialog = await openAndPreview();
    expect(await within(dialog).findByText('Falta el movimiento de la bonificación')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Confirmar' })).toBeNull();
  });

  it('muestra inline el error al confirmar y deja el diálogo abierto', async () => {
    api.previewCambioPrecio.mockResolvedValue(PREVIEW);
    api.aplicarCambioPrecio.mockRejectedValue(new Error('Excedente no soportado'));
    const dialog = await openAndPreview();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Confirmar' }));
    expect(await within(dialog).findByText('Excedente no soportado')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('con todos y precios sin cambios alinea y avisa si ningún monto cambia', async () => {
    api.previewCambioPrecio.mockResolvedValue({ ...PREVIEW, ajustes: [] });
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar precio' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ver cambios' }));
    expect(api.previewCambioPrecio).toHaveBeenCalledWith(
      'cam-1',
      expect.objectContaining({ aplicarA: 'todos', costoPorPersona: DETALLE.campamento.costoPorPersona }),
    );
    expect(
      await within(dialog).findByText('Ningún participante cambia su monto asignado.'),
    ).toBeInTheDocument();
  });

  it('con solo_nuevos aclara que los actuales conservan su monto', async () => {
    api.previewCambioPrecio.mockResolvedValue({ ...PREVIEW, aplicarA: 'solo_nuevos', ajustes: [] });
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar precio' }));
    const dialog = await screen.findByRole('dialog');
    const price = within(dialog).getByLabelText(/Precio por participante/);
    await userEvent.clear(price);
    await userEvent.type(price, '30000');
    await userEvent.click(within(dialog).getByRole('radio', { name: /Solo participantes nuevos/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ver cambios' }));
    expect(api.previewCambioPrecio).toHaveBeenCalledWith('cam-1', { costoPorPersona: 30000, aplicarA: 'solo_nuevos' });
    expect(
      (await within(dialog).findAllByText('Los participantes actuales conservan su monto asignado.')).length,
    ).toBeGreaterThan(0);
  });

  it('editar con un preview pendiente: al resolver sigue en el paso 1', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    api.previewCambioPrecio.mockReturnValue(new Promise((r) => (resolve = r)));
    const dialog = await openAndPreview();
    await userEvent.type(within(dialog).getByLabelText(/Precio por participante/), '1');
    resolve(PREVIEW);
    await waitFor(() => expect(api.previewCambioPrecio).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(within(dialog).queryByRole('list', { name: 'Ajustes por participante' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Confirmar' })).toBeNull();
    expect(api.aplicarCambioPrecio).not.toHaveBeenCalled();
  });

  it('tras un error al confirmar, editar y previsualizar no deja el error viejo', async () => {
    api.previewCambioPrecio.mockResolvedValue(PREVIEW);
    api.aplicarCambioPrecio.mockRejectedValue(new Error('Excedente no soportado'));
    const dialog = await openAndPreview();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Confirmar' }));
    await within(dialog).findByText('Excedente no soportado');
    const price = within(dialog).getByLabelText(/Precio por participante/);
    await userEvent.clear(price);
    await userEvent.type(price, '31000');
    expect(within(dialog).queryByText('Excedente no soportado')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ver cambios' }));
    await within(dialog).findByRole('list', { name: 'Ajustes por participante' });
    expect(within(dialog).queryByText('Excedente no soportado')).toBeNull();
  });

  it('confirmar envía exactamente el dto de la vista previa mostrada', async () => {
    api.previewCambioPrecio.mockResolvedValue(PREVIEW);
    api.aplicarCambioPrecio.mockResolvedValue({ ...PREVIEW, aplicado: true });
    const dialog = await openAndPreview();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(api.aplicarCambioPrecio).toHaveBeenCalled());
    expect(api.aplicarCambioPrecio.mock.calls[0]?.[1]).toBe(api.previewCambioPrecio.mock.calls[0]?.[1]);
  });

  it('sin ningún precio nuevo no llama al preview', async () => {
    api.fetchCampamentoDetalle.mockResolvedValue(DETALLE);
    render(<CampamentoDetailView id="cam-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar precio' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: /Solo participantes nuevos/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ver cambios' }));
    expect(await within(dialog).findByText('Indicá al menos un precio nuevo')).toBeInTheDocument();
    expect(api.previewCambioPrecio).not.toHaveBeenCalled();
  });
});
