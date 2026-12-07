/**
 * Fase B — lim1: ETIQUETA_PAGO es la única fuente de las etiquetas de medio de
 * pago de pedidos (la vista /pedidos dejó de tener su propio mapa inline).
 */

import { ETIQUETA_PAGO } from '@/lib/pedidos/etiquetas';

describe('ETIQUETA_PAGO', () => {
  test.each([
    ['mercadopago', 'Mercado Pago'],
    ['efectivo', 'Efectivo'],
    ['transferencia', 'Transferencia'],
  ])('%s → %s', (codigo, etiqueta) => {
    expect(ETIQUETA_PAGO[codigo]).toBe(etiqueta);
  });

  test('un código desconocido no se etiqueta y el consumidor cae al valor crudo', () => {
    expect(ETIQUETA_PAGO['tarjeta']).toBeUndefined();
    expect(ETIQUETA_PAGO['tarjeta'] ?? 'tarjeta').toBe('tarjeta');
  });
});
