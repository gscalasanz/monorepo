import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsPositive, Min } from 'class-validator';
import { AplicarPrecioCampamento } from '../../../common/enums';

export class CambiarPrecioCampamentoDto {
  @ApiPropertyOptional({ description: 'Nuevo costo por persona', minimum: 0 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  costoPorPersona?: number;

  @ApiPropertyOptional({
    description: 'Nuevo costo para educadores',
    minimum: 0,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  costoEducadores?: number;

  @ApiProperty({
    enum: Object.values(AplicarPrecioCampamento),
    description: 'A quiénes se aplica el nuevo precio',
  })
  @IsIn(Object.values(AplicarPrecioCampamento))
  aplicarA!: AplicarPrecioCampamento;
}
