import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateCampamentoDto } from './update-campamento.dto';

const STRICT = { whitelist: true, forbidNonWhitelisted: true } as const;

async function errorsOf(body: Record<string, unknown>) {
  const dto = plainToInstance(UpdateCampamentoDto, body);
  const errors = await validate(dto, STRICT);
  return errors.map((e) => e.property);
}

describe('UpdateCampamentoDto', () => {
  it('rechaza costoPorPersona (el precio se cambia con cambio-precio)', async () => {
    expect(await errorsOf({ costoPorPersona: 500 })).toContain(
      'costoPorPersona',
    );
  });

  it('rechaza costoEducadores', async () => {
    expect(await errorsOf({ costoEducadores: 100 })).toContain(
      'costoEducadores',
    );
  });

  it('acepta solo nombre', async () => {
    expect(await errorsOf({ nombre: 'Campamento nuevo' })).toEqual([]);
  });
});
