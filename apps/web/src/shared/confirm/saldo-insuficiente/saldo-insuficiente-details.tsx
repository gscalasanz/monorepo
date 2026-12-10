import Link from 'next/link';

import { SALDO_INSUFICIENTE_COPY as C } from '@/shared/confirm/saldo-insuficiente/copy';
import {
  pertenenciaDe,
  type CajaSinSaldo,
  type EgresoReciente,
} from '@/shared/confirm/saldo-insuficiente/saldo-insuficiente';
import { CONCEPTO_MOVIMIENTO_LABELS } from '@/shared/domain';
import { formatMoney } from '@/shared/format';
import { formatDate } from '@/shared/time';

interface DetailsProps {
  readonly cajas: readonly CajaSinSaldo[];
  /** Al seguir un link se cierra el diálogo (la navegación saca al usuario de acá). */
  readonly onNavigate: () => void;
}

interface EgresoRowProps {
  readonly egreso: EgresoReciente;
  readonly onNavigate: () => void;
}

function EgresoRow({ egreso, onNavigate }: EgresoRowProps) {
  const pertenencia = pertenenciaDe(egreso);
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-ink font-medium">
          {CONCEPTO_MOVIMIENTO_LABELS[egreso.concepto]}
        </p>
        {egreso.descripcion && (
          <p className="text-ink-muted break-words">{egreso.descripcion}</p>
        )}
        <p className="text-ink-subtle text-xs">{formatDate(egreso.fecha)}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-ink font-medium tabular-nums">
          {formatMoney(egreso.monto)}
        </span>
        {pertenencia && (
          <Link
            href={pertenencia.href}
            onClick={onNavigate}
            className="text-brand inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline"
          >
            {pertenencia.label}
          </Link>
        )}
      </div>
    </li>
  );
}

function CajaBlock({
  caja,
  onNavigate,
}: { readonly caja: CajaSinSaldo } & Pick<DetailsProps, 'onNavigate'>) {
  return (
    <section className="bg-recessed rounded-lg p-3 text-sm">
      <h3 className="text-ink mb-1 font-semibold">
        {C.ultimosEgresos(caja.cajaNombre)}
      </h3>
      <dl className="text-ink-muted mb-1 grid grid-cols-[auto_1fr] gap-x-4">
        <dt>{C.SALDO_ACTUAL}</dt>
        <dd className="text-right tabular-nums">
          {formatMoney(caja.saldoActual)}
        </dd>
        <dt>{C.A_DESCONTAR}</dt>
        <dd className="text-right tabular-nums">
          {formatMoney(caja.montoADescontar)}
        </dd>
      </dl>
      {caja.ultimosEgresos.length === 0 ? (
        <p className="text-ink-muted">{C.SIN_EGRESOS}</p>
      ) : (
        <ul className="divide-border divide-y">
          {caja.ultimosEgresos.map((egreso) => (
            <EgresoRow
              key={egreso.id}
              egreso={egreso}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Detalle de "saldo insuficiente": por caja, los últimos egresos y a qué pertenecen. */
export function SaldoInsuficienteDetails({ cajas, onNavigate }: DetailsProps) {
  return (
    <div className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto">
      {cajas.map((caja) => (
        <CajaBlock key={caja.cajaId} caja={caja} onNavigate={onNavigate} />
      ))}
    </div>
  );
}
