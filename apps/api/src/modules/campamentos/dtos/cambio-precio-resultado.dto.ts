import { ApiProperty } from '@nestjs/swagger';
import { AplicarPrecioCampamento } from '../../../common/enums';

export class AjustePrecioParticipanteDto {
  @ApiProperty() personaId!: string;
  @ApiProperty() nombre!: string;
  @ApiProperty() montoAsignadoAnterior!: number;
  @ApiProperty() montoAsignadoNuevo!: number;
  @ApiProperty() montoBonificadoAnterior!: number;
  @ApiProperty() montoBonificadoNuevo!: number;
  @ApiProperty({ description: 'Bonificación que vuelve al fondo solidario' })
  devueltoAlFondo!: number;
  @ApiProperty({ description: 'Excedente que va a la cuenta personal' })
  acreditadoACuenta!: number;
}

export class CambioPrecioTotalesDto {
  @ApiProperty() devueltoAlFondo!: number;
  @ApiProperty() acreditadoACuentas!: number;
  @ApiProperty() participantesAfectados!: number;
}

export class CambioPrecioResultadoDto {
  @ApiProperty({ description: 'false en la vista previa, true al aplicar' })
  aplicado!: boolean;
  @ApiProperty({ enum: Object.values(AplicarPrecioCampamento) })
  aplicarA!: AplicarPrecioCampamento;
  @ApiProperty({ description: 'Costo por persona resultante' })
  costoPorPersona!: number;
  @ApiProperty({ description: 'Costo de educadores resultante' })
  costoEducadores!: number;
  @ApiProperty({ type: [AjustePrecioParticipanteDto] })
  ajustes!: AjustePrecioParticipanteDto[];
  @ApiProperty({ type: CambioPrecioTotalesDto })
  totales!: CambioPrecioTotalesDto;
}
