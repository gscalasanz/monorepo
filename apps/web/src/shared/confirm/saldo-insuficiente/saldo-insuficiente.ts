/**
 * Error `saldo_insuficiente` del api: la acción (borrar o corregir plata ya registrada)
 * dejaría una caja en negativo. Además del `message`, el cuerpo trae `cajas` con los
 * últimos egresos de cada una, para que el admin vea en qué se usó el saldo.
 */
import { ApiErrorCode } from '@scout/shared/enums';
import { z } from 'zod';

import { isApiError, pathSegment } from '@/shared/api';
import { APP_ROUTES } from '@/shared/constants/routes';
import { SALDO_INSUFICIENTE_COPY } from '@/shared/confirm/saldo-insuficiente/copy';
import { conceptoMovimientoSchema } from '@/shared/domain';
import { instantSchema } from '@/shared/time';

const nullableId = z.string().nullable();

const egresoRecienteSchema = z.object({
  id: z.string(),
  fecha: instantSchema,
  monto: z.number(),
  concepto: conceptoMovimientoSchema,
  descripcion: z.string().nullable(),
  campamentoId: nullableId,
  inscripcionId: nullableId,
  eventoId: nullableId,
});

const cajaSinSaldoSchema = z.object({
  cajaId: z.string(),
  cajaNombre: z.string(),
  saldoActual: z.number(),
  montoADescontar: z.number(),
  ultimosEgresos: z.array(egresoRecienteSchema),
});

const saldoInsuficienteBodySchema = z.object({
  code: z.literal(ApiErrorCode.SALDO_INSUFICIENTE),
  cajas: z.array(cajaSinSaldoSchema).min(1),
});

export type EgresoReciente = z.infer<typeof egresoRecienteSchema>;
export type CajaSinSaldo = z.infer<typeof cajaSinSaldoSchema>;

/** Las cajas del error si es un `saldo_insuficiente` bien formado; si no, `null`. */
export function saldoInsuficienteOf(
  error: unknown,
): readonly CajaSinSaldo[] | null {
  if (!isApiError(error)) return null;
  const parsed = saldoInsuficienteBodySchema.safeParse(error.body);
  return parsed.success ? parsed.data.cajas : null;
}

export interface Pertenencia {
  readonly label: string;
  readonly href: string;
}

type EgresoRefs = Pick<
  EgresoReciente,
  'campamentoId' | 'inscripcionId' | 'eventoId'
>;

/** A qué pertenece un egreso (campamento, inscripción o evento) y dónde verlo. */
export function pertenenciaDe(egreso: EgresoRefs): Pertenencia | null {
  if (egreso.campamentoId) {
    return {
      label: SALDO_INSUFICIENTE_COPY.VER_CAMPAMENTO,
      href: `${APP_ROUTES.CAMPAMENTOS}/${pathSegment(egreso.campamentoId)}`,
    };
  }
  if (egreso.inscripcionId) {
    return {
      label: SALDO_INSUFICIENTE_COPY.VER_INSCRIPCION,
      href: `${APP_ROUTES.INSCRIPCIONES}/${pathSegment(egreso.inscripcionId)}`,
    };
  }
  if (egreso.eventoId) {
    return {
      label: SALDO_INSUFICIENTE_COPY.VER_EVENTO,
      href: `${APP_ROUTES.EVENTOS}/${pathSegment(egreso.eventoId)}`,
    };
  }
  return null;
}
