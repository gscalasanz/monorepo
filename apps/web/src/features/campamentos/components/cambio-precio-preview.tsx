import { Money } from '@/shared/components/data';
import {
  APLICAR_PRECIO_CAMPAMENTO,
  type CambioPrecioResultado,
} from '@/shared/domain';
import { CAMBIO_PRECIO_COPY as C } from '@/features/campamentos/constants/copy';

type Ajuste = CambioPrecioResultado['ajustes'][number];

function Cell({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-[13px]">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-ink tabular-nums">{children}</dd>
    </div>
  );
}

/** Tarjeta por participante: legible a 390px sin scroll horizontal. */
function AjusteItem({ ajuste }: { readonly ajuste: Ajuste }) {
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
      <span className="truncate text-sm font-semibold text-ink">
        {ajuste.nombre}
      </span>
      <dl className="flex flex-col gap-1">
        <Cell label={C.ASIGNADO}>
          <Money amount={ajuste.montoAsignadoAnterior} /> →{' '}
          <Money amount={ajuste.montoAsignadoNuevo} />
        </Cell>
        <Cell label={C.AL_FONDO}>
          <Money amount={ajuste.devueltoAlFondo} />
        </Cell>
        <Cell label={C.A_CUENTA}>
          <Money amount={ajuste.acreditadoACuenta} />
        </Cell>
      </dl>
    </li>
  );
}

function Totales({ totales }: { readonly totales: CambioPrecioResultado['totales'] }) {
  return (
    <dl className="flex flex-col gap-1.5 rounded-lg bg-recessed p-3">
      <Cell label={C.TOTAL_AFECTADOS}>{totales.participantesAfectados}</Cell>
      <Cell label={C.TOTAL_FONDO}>
        <Money amount={totales.devueltoAlFondo} />
      </Cell>
      <Cell label={C.TOTAL_CUENTAS}>
        <Money amount={totales.acreditadoACuentas} />
      </Cell>
    </dl>
  );
}

/** Paso 2: lo que pasaría al confirmar (ajustes por participante + totales). */
export function CambioPrecioPreview({ result }: { readonly result: CambioPrecioResultado }) {
  const soloNuevos = result.aplicarA === APLICAR_PRECIO_CAMPAMENTO.SOLO_NUEVOS;
  return (
    <section aria-label={C.PREVIEW_TITLE} className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-ink">{C.PREVIEW_TITLE}</h3>
      {soloNuevos || result.ajustes.length === 0 ? (
        <p className="text-sm text-ink-muted">
          {soloNuevos ? C.APLICAR_SOLO_NUEVOS_HINT : C.SIN_AFECTADOS}
        </p>
      ) : (
        <>
          <ul aria-label={C.listLabel} className="flex flex-col gap-2">
            {result.ajustes.map((ajuste) => (
              <AjusteItem key={ajuste.personaId} ajuste={ajuste} />
            ))}
          </ul>
          <Totales totales={result.totales} />
        </>
      )}
    </section>
  );
}
