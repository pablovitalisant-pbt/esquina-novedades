/**
 * lim2 — `lib/flags` es la única lectura tipada del JSON: misma referencia y
 * sensible a un mock de módulo del JSON (mecanismo que usan las suites).
 */
import flagsReales from '@/config/feature-flags.json';
import { banderas } from '@/lib/flags';

describe('lib/flags', () => {
  test('banderas es la misma referencia que el JSON', () => {
    expect(banderas).toBe(flagsReales);
  });

  test('un mock del JSON afecta a banderas', () => {
    jest.resetModules();
    jest.doMock('@/config/feature-flags.json', () => ({ 'pos-v1': false }));
    try {
      const { banderas: mockeadas } = require('@/lib/flags') as typeof import('@/lib/flags');
      expect(mockeadas).toEqual({ 'pos-v1': false });
      expect(mockeadas['pos-v1']).toBe(false);
    } finally {
      jest.dontMock('@/config/feature-flags.json');
      jest.resetModules();
    }
  });
});
