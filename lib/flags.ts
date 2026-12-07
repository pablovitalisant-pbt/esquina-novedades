import flags from '@/config/feature-flags.json';

/** Única lectura tipada de `config/feature-flags.json` en producción. */
export const banderas = flags as Record<string, boolean>;
