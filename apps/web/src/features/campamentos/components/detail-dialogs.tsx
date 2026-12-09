'use client';

import { GastoFormDialog } from '@/shared/components/finanzas';
import type { CampamentoDetalle } from '@/shared/domain';
import { AgregarParticipanteDialog } from '@/features/campamentos/components/agregar-participante-dialog';
import { BonificarDialog } from '@/features/campamentos/components/bonificar-dialog';
import { CambioPrecioDialog } from '@/features/campamentos/components/cambio-precio-dialog';
import { PagoDialog } from '@/features/campamentos/components/pago-dialog';
import type { DetalleDialogs } from '@/features/campamentos/hooks/use-detalle-dialogs';

export interface DetailDialogsProps {
  readonly detalle: CampamentoDetalle;
  readonly dialogs: DetalleDialogs;
}

type ParticipanteDialog = Extract<
  NonNullable<DetalleDialogs['dialog']>,
  { kind: 'pago' | 'bonificar' }
>;

function ParticipanteDialogs({
  dialog,
  dialogs,
  onOpenChange,
}: {
  readonly dialog: ParticipanteDialog;
  readonly dialogs: DetalleDialogs;
  readonly onOpenChange: (open: boolean) => void;
}) {
  if (dialog.kind === 'pago') {
    return (
      <PagoDialog
        participante={dialog.participante}
        saldoCuentaPersonal={dialog.saldo}
        onOpenChange={onOpenChange}
        onSubmit={dialogs.submitPago}
      />
    );
  }
  return (
    <BonificarDialog
      participante={dialog.participante}
      onOpenChange={onOpenChange}
      onSubmit={dialogs.submitBonificar}
    />
  );
}

/** Monta el diálogo abierto (cada apertura arranca con el form limpio). */
export function DetailDialogs({ detalle, dialogs }: DetailDialogsProps) {
  const { dialog } = dialogs;
  const onOpenChange = (open: boolean) => {
    if (!open) dialogs.close();
  };
  switch (dialog?.kind) {
    case 'agregar':
      return (
        <AgregarParticipanteDialog
          campamento={detalle.campamento}
          inscriptosIds={detalle.participantes.map((p) => p.id)}
          onOpenChange={onOpenChange}
          onSubmit={dialogs.submitAgregar}
        />
      );
    case 'cambio-precio':
      return (
        <CambioPrecioDialog
          actual={detalle.campamento}
          onOpenChange={onOpenChange}
          onPreview={dialogs.previewCambioPrecio}
          onSubmit={dialogs.submitCambioPrecio}
        />
      );
    case 'gasto':
      return (
        <GastoFormDialog
          open
          personas={dialog.personas}
          onOpenChange={onOpenChange}
          onSubmit={dialogs.submitGasto}
        />
      );
    case 'pago':
    case 'bonificar':
      return (
        <ParticipanteDialogs
          dialog={dialog}
          dialogs={dialogs}
          onOpenChange={onOpenChange}
        />
      );
    default:
      return null;
  }
}
