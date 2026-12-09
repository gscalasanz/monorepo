import { roundCents } from './money.util';

describe('roundCents', () => {
  it('redondea a dos decimales evitando errores de punto flotante', () => {
    expect(roundCents(0.1 + 0.2)).toBe(0.3);
  });

  it('conserva valores ya redondeados', () => {
    expect(roundCents(50.05)).toBe(50.05);
    expect(roundCents(0)).toBe(0);
  });
});
