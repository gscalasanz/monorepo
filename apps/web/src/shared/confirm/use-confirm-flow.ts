'use client';

import { useEffect, useState } from 'react';

import { extractErrorMessage } from '@/shared/api';
import { CONFIRM_COPY, CONFIRM_SUCCESS_CLOSE_MS } from '@/shared/confirm/copy';
import { setConfirmBusy, settleConfirm, type ActiveConfirm } from '@/shared/confirm/confirm-store';
import { errorHintFor } from '@/shared/confirm/error-hint';
import {
  saldoInsuficienteOf,
  type CajaSinSaldo,
} from '@/shared/confirm/saldo-insuficiente/saldo-insuficiente';

export type ConfirmPhase = 'confirm' | 'loading' | 'error' | 'success';

interface ConfirmFlow {
  readonly phase: ConfirmPhase;
  readonly error: string;
  readonly hint: string;
  /** Detalle de un error `saldo_insuficiente` (qué movimientos usaron el saldo), o `null`. */
  readonly saldoInsuficiente: readonly CajaSinSaldo[] | null;
  readonly onConfirm: () => Promise<void>;
  readonly onCancel: () => void;
}

/** Máquina de estados del diálogo (simple o async). */
export function useConfirmFlow(active: ActiveConfirm): ConfirmFlow {
  const [phase, setPhase] = useState<ConfirmPhase>('confirm');
  const [error, setError] = useState('');
  const [saldoInsuficiente, setSaldoInsuficiente] = useState<readonly CajaSinSaldo[] | null>(
    null,
  );

  useEffect(() => {
    if (phase !== 'success') return undefined;
    const timer = setTimeout(() => settleConfirm({ confirmed: true }), CONFIRM_SUCCESS_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  async function onConfirm(): Promise<void> {
    if (!active.action) {
      settleConfirm({ confirmed: true });
      return;
    }
    setPhase('loading');
    setConfirmBusy(true);
    try {
      await active.action();
      setPhase('success');
    } catch (cause) {
      setError(extractErrorMessage(cause, CONFIRM_COPY.UNEXPECTED));
      setSaldoInsuficiente(saldoInsuficienteOf(cause));
      setPhase('error');
    } finally {
      setConfirmBusy(false);
    }
  }

  function onCancel(): void {
    if (phase === 'loading') return;
    // La acción ya corrió: cerrar durante el éxito no es una cancelación.
    if (phase === 'success') {
      settleConfirm({ confirmed: true });
      return;
    }
    settleConfirm(phase === 'error' ? { confirmed: false, error } : { confirmed: false });
  }

  return {
    phase,
    error,
    hint: error ? errorHintFor(error) : '',
    saldoInsuficiente,
    onConfirm,
    onCancel,
  };
}
