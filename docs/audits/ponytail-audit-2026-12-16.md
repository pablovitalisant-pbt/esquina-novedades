# Ponytail audit — 2026-12-16 (tras pos5, pos6 y pos7)

Críticos antes de deploy: ninguno.

- `PrecioInput` y `CantidadInput` (POS) son el mismo input numérico: unificar.
- `fijarPrecio` repite el PATCH de `patchItem`: reutilizarlo devolviendo el body.
- La adopción de la clave antigua `pos-nota-id` está duplicada en las dos ramas de arranque.
- `try/catch` de `localStorage` repetidos en varios archivos: centralizar.
- `const idx = 0` en `agregarDesdeBusqueda` sobra.

Neto estimado: -99 líneas, 0 dependencias.
