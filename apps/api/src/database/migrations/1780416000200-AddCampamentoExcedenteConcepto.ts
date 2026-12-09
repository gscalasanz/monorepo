import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `campamento_excedente` to the Postgres enum backing `movimientos.concepto`.
 *
 * The TypeScript enum already lists it, but Postgres enum types are part
 * of the schema: without ALTER TYPE any INSERT using this value fails with
 * `invalid input value for enum movimientos_concepto_enum`.
 *
 * NOTE: Postgres cannot DROP an enum value, so down() is intentionally a no-op.
 */
export class AddCampamentoExcedenteConcepto1780416000200 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TYPE "movimientos_concepto_enum"
      ADD VALUE IF NOT EXISTS 'campamento_excedente'
    `);
  }

  public async down(): Promise<void> {
    // Postgres does not support removing a value from an enum type.
  }
}
