'use client';

import { Tag } from 'lucide-react';
import { useId } from 'react';

import { FormDialogShell } from '@/shared/components/finanzas';
import { MoneyField, RadioCardsField } from '@/shared/components/ui/form';
import {
  APLICAR_PRECIO_CAMPAMENTO,
  APLICAR_PRECIO_LABELS,
  type AplicarPrecioCampamento,
} from '@/shared/domain';
import type { FieldOption } from '@/shared/components/ui/form';
import { CambioPrecioPreview } from '@/features/campamentos/components/cambio-precio-preview';
import { CAMBIO_PRECIO_COPY as C } from '@/features/campamentos/constants/copy';
import {
  useCambioPrecioForm,
  type UseCambioPrecioFormParams,
} from '@/features/campamentos/hooks/use-cambio-precio-form';

const APLICAR_OPTIONS: readonly FieldOption<AplicarPrecioCampamento>[] = [
  {
    value: APLICAR_PRECIO_CAMPAMENTO.TODOS,
    label: APLICAR_PRECIO_LABELS.todos,
    description: C.APLICAR_TODOS_HINT,
  },
  {
    value: APLICAR_PRECIO_CAMPAMENTO.SOLO_NUEVOS,
    label: APLICAR_PRECIO_LABELS.solo_nuevos,
    description: C.APLICAR_SOLO_NUEVOS_HINT,
  },
];

export type CambioPrecioDialogProps = Omit<UseCambioPrecioFormParams, 'onOpenChange'> & {
  readonly onOpenChange: (open: boolean) => void;
};

/** "Cambiar precio": form → vista previa de los ajustes → confirmar. */
export function CambioPrecioDialog(props: CambioPrecioDialogProps) {
  const formId = useId();
  const f = useCambioPrecioForm(props);
  const { draft, errors } = f;
  return (
    <FormDialogShell
      open
      onOpenChange={f.dialog.handleOpenChange}
      title={C.TITLE}
      icon={<Tag aria-hidden className="size-5 text-ink-muted" />}
      formId={formId}
      submitLabel={f.result ? C.CONFIRMAR : C.VER_CAMBIOS}
      saving={f.dialog.saving || f.previewing}
      error={f.error}
    >
      <form id={formId} noValidate className="flex flex-col gap-4" onSubmit={f.onFormSubmit}>
        <MoneyField
          label={C.COSTO_PERSONA}
          size="md"
          value={draft.costoPorPersona}
          onChange={(value) => f.update({ costoPorPersona: value })}
          error={errors.costoPorPersona}
        />
        <MoneyField
          label={C.COSTO_EDUCADORES}
          size="md"
          helper={C.HELPER_EDUCADORES}
          value={draft.costoEducadores}
          onChange={(value) => f.update({ costoEducadores: value })}
          error={errors.costoEducadores}
        />
        <RadioCardsField
          label={C.APLICAR_A}
          options={APLICAR_OPTIONS}
          value={draft.aplicarA}
          onChange={(value) => f.update({ aplicarA: value ?? APLICAR_PRECIO_CAMPAMENTO.TODOS })}
        />
        {f.result && <CambioPrecioPreview result={f.result} />}
      </form>
    </FormDialogShell>
  );
}
