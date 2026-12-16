# CONTEXT-CLAUDE-CHAT.md — La Esquina de las Novedades

Contexto de la Sesión 0 (2026-10-21/22) para continuidad entre el chat de
Dirección Técnica y Claude Code.

## Origen

Copia de `bazar-naty` (https://github.com/pablovitalisant-pbt/bazar-naty).
El script `crear-proyecto-esquina-novedades.ps1` lo clona con `--depth 1`,
borra su `.git`, mueve la documentación de Bazar Naty a
`docs/referencia-bazar-naty/` y arranca un git nuevo.

## Clienta

Paola Arias — LA ESQUINA DE LAS NOVEDADES SPA (RUT 78.211.131-0), Iquique.
Tienda que vende al por mayor (cajas completas) y al detalle (unidades).
Reunión de levantamiento: 2026-10-21 (datos en el proyecto de Claude:
`datos-cliente-reunion-2026-10-21.md`).

## Decisiones tomadas en la Sesión 0

- Stack igual a bazar-naty + Mercado Pago Checkout Pro (confirmado por Pablo).
- Moneda única CLP. Se elimina USD/ARS y tipo de cambio.
- PowerSync / offline se elimina (no dio resultado en Bazar Naty).
- Roles: 2 Administración + 2 Ventas. Sin rol Bodega (admin maneja inventario).
- Mayorista = caja completa al precio mayorista por caja. Detalle = unidad.
  Mismo inventario en unidades.
- Notas de venta: tipo derivado de los ítems (mayor / menor / mixta).
- Todos los clientes quedan registrados; etiqueta derivada del historial
  (mayorista / minorista / ambos). (Pablo corrigió la propuesta inicial "sin
  registro": el registro es obligatorio.)
- Tienda online vende ambas modalidades, carrito mixto permitido.
- Pago al momento de hacer el pedido. Pedido sin pagar expira a las 36 h.
- Reserva de stock al crear el pedido; liberación perezosa + cron diario
  (compatible con Vercel Hobby, cron 1 vez/día).
- Pago aprobado → nota de venta automática + cobro en caja "Mercado Pago".
- Comisión MP la absorbe la tienda.
- Entrega: retiro $0, Iquique $3.000, Alto Hospicio $4.000, Arica pagado al
  chofer ($0 en checkout). Costos configurables.
- Reembolsos fuera de MP (cambio, transferencia o efectivo).
- Boleta electrónica fuera del MVP (verificar cobertura MP para ventas online).
- Cajas: configurables en la app.

## Infraestructura (todo a nombre de la clienta)

- Dueño de Vercel, Neon y Cloudinary: contactogvingenieria@gmail.com
- Neon: org `org-lucky-math-65013365`, proyecto `steep-shape-55022986`, branch `production`
- Dominio: laesquinadelasnovedades.store (Namecheap)
- Mercado Pago: cuenta de la empresa (laesquinadelasnovedades2860@gmail.com)

## Pendientes de la clienta

Logo y colores, Excel de productos + fotos, usuarios (nombre/email),
credenciales de prueba MP + clave secreta webhook.

## Próximo paso

Slice 0 completado (pendiente commit). Ver docs/slices/slice-00-neon-schema-fase-d.md.

## Contador de slices desde el último ponytail audit

1

## Estado al 2026-10-22 (sesion autonoma Director Tecnico)

Slices completados y commiteados (cada corte verificado por el DT con suite completa + tsc; cierres con build + smoke E2E):
- 0 Neon + schema + seed | BUG-001 jest usaba produccion (ahora .env.test -> rama test-integration + safeguard)
- 3 PowerSync/offline/SW eliminados | 2 CLP unica moneda (guard)
- 4 precio_mayor (040) | 5 modalidad unidad/caja + subtotal generado (041) + tipo de nota | 6 etiqueta cliente
- 7 tienda: carrito por modalidad, checkout con email y entrega (042), precios server-side
- 8 reserva atomica de stock + expiracion 36 h perezosa + cron diario (043)
- 9 preferencia Checkout Pro + pagina publica /pedido/[id] (044) | 10 webhook firmado + nota y cobro automaticos
- 1 rebranding sin logo (wordmark de texto)
Migraciones 040-044 aplicadas en test-integration y production (scripts: C:\Users\pablo\.pbt-runner\apply-one.ps1).

Flags nuevos en false (activar con Pablo): precio-mayorista-ui, notas-venta-modalidad, clientes-etiqueta, tienda-pago-online.

Decisiones DT relevantes: rejected/cancelled de MP NO liberan stock (el comprador puede reintentar); solo expiracion 36 h o fallo al crear preferencia. Usuario sistema SISTEMA-MP (inactivo) para notas/cobros del webhook. Precio de catalogo solo para productos de la seleccion del catalogo.

Pendientes:
- Credenciales MP de prueba + MP_WEBHOOK_SECRET; definir en Vercel: MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET, NEXT_PUBLIC_SITE_URL, CRON_SECRET, DATABASE_URL (pooled), NEXTAUTH_*, CLOUDINARY_*.
- Validar init_point vs sandbox_init_point con credenciales reales (lib/mercadopago/config.ts).
- Logo y colores de la clienta; Excel de productos; usuarios.
- 5 suites heredadas en rojo: rama test-integration sin fixtures (cuentas, productos) + 2 tests de labels de precios. Slice de fixtures de test.
- Catalogo publico redondea a 1 decimal (herencia USD): limpiar a entero.
- Deploy (Senal 3): next.config tiene ignoreBuildErrors/ignoreDuringBuilds -> revisar antes de produccion.

## Contador de slices desde el ultimo ponytail audit

0 (ponytail audit 2026-10-22 hecho: docs/audits/ponytail-audit-2026-10-22.md; aplicado en slice L1 salvo registro de notas de bodega, que se conserva por decision de Pablo)

## Seguridad y version (2026-10-22, tarde)
- Next.js 14.2.35 -> 15.5.28 (React 18 se mantiene). next-auth 4.24.15. xlsx eliminado (exceljs). npm audit prod: 0 criticas, 1 alta (postcss interno de next, solo build), 3 moderadas.
- Limpieza L1 aplicada (despachos-ia, flags muertos, sharp, shadcn). Registro de notas de bodega se conserva.
- BUG-002: dotenv ahora devDependency explicita.

## Estado al 2026-10-23
- Flujo de pago MP verificado de punta a punta con pago real de prueba (BUG-005 en BUGS.md: la clave del webhook es la de la app dueña de las credenciales que cobran; el simulador no prueba pagos reales).
- Ciclos nuevos: IPN legacy responde 200 sin procesar (flag `mp-webhook-ignorar-ipn-legacy`); página `/pedido/[id]` con diseño de la tienda + confetti (flag `pedido-confetti`).
- Backlog vigente y ordenado: `docs/BACKLOG.md`. Traspaso: `docs/TRASPASO-2026-10-23.md`.
- Las secciones "Próximo paso" y el primer "Contador" de arriba son históricas (Sesión 0); manda esta sección.

## Contador de slices desde el último ponytail audit (vigente)

1 (detalles-prod) — último audit: 2026-10-31b (`docs/audits/ponytail-audit-2026-10-31b.md`); anteriores 2026-10-31 y 2026-10-30. Hallazgo 1 + P1-P5 van en slice detalles-prod; hallazgos 2-6 a backlog.

## Estado al 2026-10-28
Ver `docs/TRASPASO-2026-10-28.md` (vigente): app en uso real, P0 mayorista abierto, siguientes A13, A14, C1.

## Handoff 2026-10-30
Estado completo en el Project de claude.ai: claude/estado-proyecto-2026-10-30.md. HEAD f60f876. Siguiente: slice 'Portada automatica' (APROBADO: novedades por fecha_ingreso, 'Es nuevo' = Destacar, seccion por categoria, seccion por mayor, banner y destacados automaticos), luego Cloudinary + fotos.

## Backlog 2026-11-06

Estado de los cambios y secuencia de activación en `docs/BACKLOG-2026-11-06.md`. Rama de trabajo `codex/backlog-2026-11-06`. Última auditoría en `docs/audits/ponytail-audit-2026-11-06-pagos-app.md`. Después de esa revisión se cerraron dos cortes, el CLI con validación de entrada y el ajuste de estructura y acceso de la página privada.

## Rendimiento — 2026-11-07

Actualización posterior: auditoría vigente de mantenimiento en `docs/audits/ponytail-audit-2026-11-07-mantenimiento.md`, tras M03. Backlog actual `docs/BACKLOG-2026-11-07-MANTENIMIENTO.md`. Contador reiniciado antes de M04; la cifra del párrafo siguiente describe el cierre previo de rendimiento.

Cierre de mantenimiento M01–M06: puntos 8–13 resueltos. Contador vigente, 2 (M04/M05) desde la auditoría de mantenimiento. DT verificó 72 pruebas dirigidas, 3 smokes en navegador, tipos, lint y build estricto verdes. Usuarios sin cupo de cuatro; datos/precios a cargo de Paola, redes en espera, boleta pendiente y devolución de prueba recibida. No crear pagos ni pedidos ficticios en producción para validar estos cambios.

Posterior BUG-012: contraste de campos de AgregarANotaVentaModal corregido con tinta de marca sobre blanco; contrato y reproducción en `docs/slices/BUG012-contraste-modal-nota.md`. Contador vigente, 3 desde la auditoría de mantenimiento. Preservar texto explícito en los cuatro controles y las protecciones BUG-007/BUG-011.

Posterior M07: POS antes de Ventas en TopNav, sin alterar permisos ni flag; móvil ya tenía ese orden. Contrato y pruebas en `docs/slices/M07-pos-primero.md`. Contador vigente, 4 desde la auditoría de mantenimiento. Mantener BUG-009 del saludo estable.

Posterior M08: logos internos de escritorio/móvil abren POS según rutaInicio para admin/vendedor con pos-v1 activo; bodeguero conserva /bodega y flag apagado conserva /precios para ventas. Contrato `docs/slices/M08-logo-pos.md`. Contador vigente, 5 desde la auditoría de mantenimiento. La tienda pública no cambia.

Posterior BUG-013: auditoría vigente `docs/audits/ponytail-audit-2026-11-07-tienda-botones.md`; contador, 2 (V01/V02) desde esa revisión. Acciones de compra separadas: detalle con su precio y solo mayor debajo del mínimo; CTA ajustan texto en móviles estrechos. DT verificó 45 pruebas, 2 smokes TEST, geometría320/390 claro/oscuro y tipos/lint verdes. Contrato `docs/slices/BUG013-botones-compra-movil.md`. Mantener gate, mínimos, server-side pricing y ocultación por stock/precios.

Posterior BUG-014: panel de POS prioriza el detalle conservando ancho380px. A1280x720 muestra3 filas completas y lista56% (antes1 y39%); a1366x768 lista60%. Cabecera/acciones desktop compactas, nombres completos, scroll interno y controles móviles48px. Seis smokes visuales verdes con APIs interceptadas localmente, ninguna venta/cobro ficticio en producción. Contrato `docs/slices/BUG014-pos-detalle-legible.md`. Contador vigente3 desde auditoría de tienda; preservar lógica de cantidades/modalidad, precio server-side, HTTP/ID de crearNota y estado por usuario.

Historial previo al mantenimiento: auditoría `docs/audits/ponytail-audit-2026-11-07-rendimiento.md`, entonces 3 cortes (enlaces, BUG-009 y BUG-010). Medición y decisiones en `docs/slices/N13-medicion.md`. Siguen vigentes BUG-008 (recarga silenciosa y unidades), BUG-009 (saludo inicial estable) y BUG-010 (avisos visibles y foco en checkout móvil).

## Estado al 2026-11-20 (manda esta seccion)

HEAD `93dadfa` en `main` = produccion (rama local `codex/backlog-2026-11-06`, se publica con `git push origin HEAD:main`).
Suite: **0 suites rojas** (307 suites, 2569 tests, en paralelo). Cualquier roja es regresion.

### Entregado desde el 2026-11-13
- pedidos-pdf (Imprimir PDF / WhatsApp en /pedidos), flag on.
- BUG-015 buscador de la tienda y BUG-016 barra de categorias: al filtrar, la portada se oculta y los resultados quedan arriba.
- Pedidos de Paola (audios 2026-11-19, plan en `..\_dt\plan-paola-2026-11-19.md`), los tres con flag ON:
  - `pedidos-entrega`: Marcar entregado / Quitar (solo admin) / filtro Por entregar en /pedidos. Migracion 054.
  - `producto-historial`: /bodega/historial (entrada en cabecera de Bodega; 437/438 productos no tienen ubicacion).
  - `notas-venta-por-dia`: separador por dia (America/Santiago) con cantidad y total.
- Stock inicial de "Nuevo producto" se registra como ingreso ('Stock inicial al crear el producto') en la misma transaccion.
- Historial sigue al producto al cambiar su codigo: migracion 055 `productos_codigo_cambios` + ventanas de tiempo.
- BUG-017 fechas de /pedidos y PDF (normalizarFechaPostgres + zona Chile, iPhone). BUG-018 test intermitente (BD TEST compartida).
- crearNota muestra el mensaje del servidor; 6 tests alineados a cambios deliberados.
- Datos: JS-1640 conciliado 11 -> 0 por Pablo (29 vendidas en notas; 11 sin nota). C8355 en 0.

### Migraciones
054 y 055 aplicadas en test-integration y production (verificadas en information_schema).

### QA
Sin `.pbravot/qa-entorno.json` en este repo: QA la hace el Director con el navegador integrado contra la BD de pruebas en
localhost:3100 (guarda: host .env.test != host .env.local). Cuentas sinteticas y seeds en `..\_dt\qa\` (cuentas-qa.local.json,
qa-seed-s1.cjs, qa-seed-s2.cjs; las cuentas QA necesitan fila en usuario_empresa). No dejar servidores de QA corriendo mientras corre
jest (liberarReservasVencidas toca la BD TEST compartida).

### Pendiente
- **Senal 2/3 (resuelta 2026-11-20 con el audit):** el ultimo ponytail audit es 2026-11-07 (tienda-botones); desde entonces van 13 cortes (pedidos-pdf, BUG-015,
  S1a, S1b, S2a, S2b, S3, B1, B3, B2, B4/BUG-018, B5, T1) y los deploys de hoy se hicieron sin audit previo. Correr /ponytail-audit
  antes del proximo slice y decidir slice de limpieza.
- Pablo: revisar en produccion (con sesion) las tres funciones encendidas y mostrarlas a Paola (video del ajuste de stock ya grabado).
- Limites conocidos: cambios de codigo anteriores a la 055 sin registro; codigo reutilizado al CREAR un producto no tiene ventana;
  notas editadas/borradas no dejan rastro en el historial (solo cantidad final).
- Backlog previo vigente: `docs/BACKLOG-2026-11-07-MANTENIMIENTO.md`.

## Contador de slices desde el ultimo ponytail audit (vigente)

0 (ultimo audit: `docs/audits/ponytail-audit-2026-11-20.md`, sobre los 13 cortes desde el 2026-11-07). Limpieza hecha el mismo dia: A 384db32 (usuarioIdSesion + una consulta de pedidos), B 9ab60dd (lib/fechas.ts unico; titulos de nota, Caja, pagina publica del pedido y PDF en hora Chile), C (historial del mas reciente al mas antiguo, 'queda N' calculado hacia atras desde el saldo, truncado = 500 mas recientes con resumen rotulado). Contador desde el audit: 3 (A, B, C). Decision de Pablo (2026-11-20): NO corregir los 14 titulos de notas antiguas con fecha del dia siguiente; solo las nuevas salen bien.

## Estado 2026-12-07
- Ultimo slice: tienda-barra-fija (1d16d9c), en produccion.
- Ultimo audit: ponytail/2026-12-07-tienda-barra-fija — docs/audits/ponytail-audit-2026-12-07.md. Pendiente lim1 (hallazgos aceptados + cache de jest en TEMP).

## Estado 2026-12-16

Publicados y activos en el POS: `pos-arranque-limpio` (abre vacío, ofrece retomar; BUG-019), `pos-precio-editable` (precio por línea solo para esa venta y precios menor/mayor en las tarjetas) y `pos-aviso-stock` (diálogo grande). Audit ponytail en `docs/audits/ponytail-audit-2026-12-16.md` (sin críticos). No revisado visualmente en navegador: QA de UI no activado.
