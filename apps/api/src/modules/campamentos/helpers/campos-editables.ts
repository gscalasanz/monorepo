import { Campamento } from '../entities/campamento.entity';
import { UpdateCampamentoDto } from '../dtos/update-campamento.dto';

/** Campos que `update` puede modificar. Los costos NO están: van por el cambio de precio. */
export const CAMPOS_EDITABLES_CAMPAMENTO = [
  'nombre',
  'fechaInicio',
  'fechaFin',
  'cuotasBase',
  'descripcion',
] as const satisfies readonly (keyof UpdateCampamentoDto)[];

/** Devuelve una copia del campamento con solo los campos editables del dto; ignora cualquier otro. */
export function editarCampos(
  campamento: Campamento,
  dto: UpdateCampamentoDto,
): Campamento {
  const cambios = Object.fromEntries(
    CAMPOS_EDITABLES_CAMPAMENTO.filter((campo) => dto[campo] !== undefined).map(
      (campo) => [campo, dto[campo]],
    ),
  );
  return { ...campamento, ...cambios };
}
