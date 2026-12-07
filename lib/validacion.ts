// Validaciones compartidas por rutas API, páginas y el script CLI de pagos.
// Las dos variantes de UUID se conservan tal como estaban en cada consumidor:
// unificarlas cambiaría qué ids acepta cada ruta.

/** UUID en forma canónica, sin exigir versión ni variante (validación laxa). */
export const UUID_LAXA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** UUID RFC 4122: exige versión 1-5 y variante 8/9/a/b. */
export const UUID_RFC = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Máximo de un `integer` (int4) de Postgres. */
export const MAX_INT4 = 2_147_483_647;
