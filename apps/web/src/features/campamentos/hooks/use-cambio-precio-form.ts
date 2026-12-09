'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';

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
interface Preview {
  readonly dto: CambiarPrecioCampamentoDto;
  readonly result: CambioPrecioResultado;
}

export function useCambioPrecioForm(params: UseCambioPrecioFormParams) {
  const { actual, onPreview } = params;
  const [draft, setDraft] = useState(() => initialCambioPrecioDraft(actual));
  const [preview, setPreview] = useState<Preview | null>(null);
  /** Sube con cada edición: invalida las vistas previas en vuelo. */
  const revision = useRef(0);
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
    revision.current += 1;
    setPreview(null);
    setPreviewError(null);
    dialog.clearError();
  };

  const runPreview = async () => {
    const started = revision.current;
    setPreviewing(true);
    setPreviewError(null);
    try {
      const result = await onPreview(dto);
      if (started === revision.current) setPreview({ dto, result });
    } catch (cause) {
      if (started === revision.current) setPreviewError(extractErrorMessage(cause));
    } finally {
      setPreviewing(false);
    }
  };

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (preview) return void dialog.submit(preview.dto);
    setShowErrors(true);
    if (Object.keys(errors).length === 0) void runPreview();
  };

  const shown = showErrors ? errors : {};
  const error =
    shown.form ?? previewError ?? (preview ? dialog.error : null) ?? null;
  return { draft, update, result: preview?.result ?? null, previewing, dialog, onFormSubmit, errors: shown, error };
}
