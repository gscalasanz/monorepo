'use client';

import { useMemo, useState, type FormEvent } from 'react';

import { extractErrorMessage } from '@/shared/api';
import { useDialogSubmit } from '@/shared/components/finanzas';
import type {
  CambiarPrecioCampamentoDto,
  CambioPrecioResultado,
} from '@/shared/domain';
import {
  cambioPrecioErrors,
  initialCambioPrecioDraft,
  toCambioPrecioDto,
  type CambioPrecioDraft,
  type PreciosActuales,
} from '@/features/campamentos/helpers/cambio-precio';

export interface UseCambioPrecioFormParams {
  readonly actual: PreciosActuales;
  readonly onPreview: (
    dto: CambiarPrecioCampamentoDto,
  ) => Promise<CambioPrecioResultado>;
  readonly onSubmit: (dto: CambiarPrecioCampamentoDto) => Promise<void>;
  readonly onOpenChange: (open: boolean) => void;
}

/**
 * Dos pasos sobre el mismo form: sin `result` el submit pide la vista previa;
 * con `result` confirma. Editar cualquier campo descarta la vista previa para
 * que lo confirmado sea siempre lo que se vio.
 */
export function useCambioPrecioForm(params: UseCambioPrecioFormParams) {
  const { actual, onPreview } = params;
  const [draft, setDraft] = useState(() => initialCambioPrecioDraft(actual));
  const [result, setResult] = useState<CambioPrecioResultado | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const dialog = useDialogSubmit({
    onSubmit: params.onSubmit,
    onOpenChange: params.onOpenChange,
  });
  const errors = useMemo(() => cambioPrecioErrors(draft, actual), [draft, actual]);
  const dto = toCambioPrecioDto(draft, actual);

  const update = (patch: Partial<CambioPrecioDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setResult(null);
    setPreviewError(null);
  };

  const runPreview = async () => {
    setPreviewing(true);
    setPreviewError(null);
    try {
      setResult(await onPreview(dto));
    } catch (cause) {
      setPreviewError(extractErrorMessage(cause));
    } finally {
      setPreviewing(false);
    }
  };

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (result) return void dialog.submit(dto);
    setShowErrors(true);
    if (Object.keys(errors).length === 0) void runPreview();
  };

  const shown = showErrors ? errors : {};
  const error =
    shown.form ?? previewError ?? (result ? dialog.error : null) ?? null;
  return { draft, update, result, previewing, dialog, onFormSubmit, errors: shown, error };
}
