import { Movimiento } from './entities/movimiento.entity';

/** Relaciones que `MovimientosService.findOne` carga junto al movimiento. */
const RELACIONES_MOVIMIENTO: readonly string[] = [
  'caja',
  'responsable',
  'personaAReembolsar',
];

export type ColumnasMovimiento = Omit<
  Movimiento,
  'caja' | 'responsable' | 'personaAReembolsar'
>;

/**
 * Copia del movimiento sin sus relaciones cargadas. Al guardar, TypeORM
 * prefiere la relación cargada sobre el FK: sin esto, cambiar
 * `personaAReembolsarId` en un update se perdería en silencio.
 */
export function soloColumnas(movimiento: Movimiento): ColumnasMovimiento {
  return Object.fromEntries(
    Object.entries(movimiento).filter(
      ([campo]) => !RELACIONES_MOVIMIENTO.includes(campo),
    ),
  ) as ColumnasMovimiento;
}
