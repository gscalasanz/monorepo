import { BadRequestException, HttpStatus } from '@nestjs/common';
import { ApiErrorCode, ConceptoMovimiento } from '../../../common/enums';

/** Un egreso reciente de la caja: para que el admin vea en qué se usó el saldo. */
export interface EgresoReciente {
  readonly id: string;
  readonly fecha: Date;
  readonly monto: number;
  readonly concepto: ConceptoMovimiento;
  readonly descripcion: string | null;
  readonly campamentoId: string | null;
  readonly inscripcionId: string | null;
  readonly eventoId: string | null;
}

/** Una caja que la acción dejaría en negativo, con sus últimos egresos. */
export interface CajaSinSaldo {
  readonly cajaId: string;
  readonly cajaNombre: string;
  readonly saldoActual: number;
  readonly montoADescontar: number;
  readonly ultimosEgresos: readonly EgresoReciente[];
}

const formatPesos = (monto: number): string =>
  `$${monto.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

const SALDO_INSUFICIENTE_COPY = {
  caja: ({ cajaNombre, saldoActual, montoADescontar }: CajaSinSaldo): string =>
    `"${cajaNombre}" quedaría con saldo negativo: tiene ${formatPesos(saldoActual)} y se descontarían ${formatPesos(montoADescontar)}`,
  accion:
    'Primero deshacé los pagos o gastos que usaron ese saldo (por ejemplo, el pago de un campamento o de una inscripción).',
  intro: 'No se puede completar la acción.',
} as const;

function buildMessage(cajas: readonly CajaSinSaldo[]): string {
  const detalle = cajas.map(SALDO_INSUFICIENTE_COPY.caja).join('. ');
  return `${SALDO_INSUFICIENTE_COPY.intro} ${detalle}. ${SALDO_INSUFICIENTE_COPY.accion}`;
}

/**
 * 400 con `code: saldo_insuficiente`. Además del `message` habitual de NestJS
 * (lo que web muestra siempre), trae `cajas` con el detalle para que el front
 * liste los movimientos que consumieron el saldo.
 */
export class SaldoInsuficienteException extends BadRequestException {
  constructor(cajas: readonly CajaSinSaldo[]) {
    super({
      statusCode: HttpStatus.BAD_REQUEST,
      error: 'Bad Request',
      code: ApiErrorCode.SALDO_INSUFICIENTE,
      message: buildMessage(cajas),
      cajas,
    });
  }
}
