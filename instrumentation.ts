import { banderas } from '@/lib/flags';

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!banderas['env-validacion-arranque']) return;

  const { validarEntorno } = await import('./lib/env');
  validarEntorno();
}
