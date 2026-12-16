# BUGS

Registro de bugs resueltos. Una entrada por bug, completada en Fase 6 del protocolo PBT-IA-DEBUGGING.

## BUG-019 — El POS aparece con un producto ya puesto para vender (2026-12-16)
- Tipo: A/B (visual y de comportamiento). Slice `pos5-arranque`, flag `pos-arranque-limpio`.
- Causa raíz confirmada: al montar, el efecto de `app/(app)/pos/client_page.tsx:91-123` adoptaba la nota guardada en `localStorage` (`pos-nota-id:<usuario>`) y la cargaba automáticamente en `notaId` e `items` (`setNotaId(guardada)` + `cargarNota`), sin distinguir si seguía siendo cobrable. La clave solo se borraba en el 404 de `cargarNota` (líneas 70-77) y en `resetearVenta` (líneas 310-312); cerrar el cobro o imprimir (línea 325-327) la dejaba viva, así que al reabrir el POS reaparecía la venta anterior. Además la grilla arrancaba con `highlighted = 0` (línea 63, fijado de nuevo en 148 y 646), resaltaba la primera tarjeta con `i === highlighted` (línea 667-669) y Enter con el buscador vacío agregaba ese producto (líneas 350-354), de modo que bastaba abrir el POS y pulsar Enter para poner un producto en la venta.
- Fix aplicado: con el flag activo el POS arranca siempre vacío; la nota guardada se consulta pero solo se ofrece con un aviso discreto ("Tiene una venta sin terminar." + Retomar / Descartar) si está activa, tiene líneas con unidades, total > 0, sin pagos ni saldo a favor y `saldo_pendiente === total`. Pagadas, anuladas, vacías o inexistentes se descartan en silencio; un error de red conserva la clave. `highlighted` pasa a `number | null` (arranca en `null` con el flag) y Enter sin selección no agrega ni crea nota. Con el flag en `false` se conserva exactamente el comportamiento anterior.
- Tests: `__tests__/pos5-arranque.test.tsx` (flag en `true` por mock); `pos2`, `pos3`, `pos4` y `pos-detalles-nota-usuario` fijan `'pos-arranque-limpio': false` en su mock para no depender del JSON real.
- Zona frágil: `app/(app)/pos/client_page.tsx` (nota persistida por usuario, atajos de teclado y resaltado de la grilla).
- Commit: (este commit)

## BUG-018 — Test "reserva vencida" de adquirir-pago-manual intermitente en paralelo (2026-11-20)
- Tipo: D (intermitente).
- Causa raíz: el fixture (pendiente_pago, stock_reservado, expira_en pasado) vive en la BD de TEST compartida; liberarReservasVencidas() — llamada de verdad por otras suites (catálogo, portada) y por servidores locales de QA — lo marca 'expirado' entre la creación y la aserción, que exigía 'pendiente_pago'. El código de la app era correcto.
- Fix aplicado: el test acepta pendiente_pago o expirado (nunca pagado) y exige stock_reservado coherente con el estado. Reproducido con liberación forzada antes del fix.
- Zona frágil: fixtures vencidos en la BD de TEST compartida; no levantar servidores de QA contra TEST mientras corre jest.
- Commit: (este commit)

## BUG-017 — Fecha de pedidos posiblemente ilegible en iPhone y sin zona Chile (2026-11-20)
- Tipo: A (visual).
- Causa raíz: formatFecha de /pedidos y el PDF del pedido hacían new Date() sobre el texto de Postgres ("2026-11-20 11:32:33.928739+00", no ISO) y sin timeZone.
- Fix aplicado: normalizarFechaPostgres (lib/fechas.ts) + timeZone America/Santiago; texto inválido se muestra tal cual. Commit 141d87a.
- Zona frágil: cualquier new Date(<texto ::text de la API>) nuevo debe pasar por normalizarFechaPostgres.

## BUG-016 — La barra de categorías de la tienda solo filtraba la grilla de abajo (2026-11-20)
- Tipo: A (visual). Mismo patrón que BUG-015.
- Causa raíz: TiendaPortada ocultaba la portada solo al buscar; al elegir categoría la grilla filtrada quedaba ~14.000 px abajo.
- Fix aplicado: `filtrando = buscando || categoria`; título con el nombre de la categoría; scroll arriba al elegir. Commit 0aea287.
- Zona frágil: no renderizar bloques de portada mientras `filtrando`.

## BUG-015 — El buscador de la tienda pública "no buscaba nada" (2026-11-19)
- Tipo: A (visual). Reportado por Paola.
- Causa raíz: `components/TiendaPortada.tsx` filtraba solo la grilla "Todos los productos"; hero, Novedades, las secciones por categoría y "por mayor" no reaccionaban a la búsqueda. En producción (404 productos, 20 categorías) la grilla quedaba ~14.500 px bajo el borde superior: el cliente escribía y no veía ningún cambio. La búsqueda en sí (`filtrarProductos`, detalle o código, sin tildes ni mayúsculas) era correcta.
- Fix aplicado: con texto en el buscador se ocultan los bloques de portada, el título pasa a `Resultados para "..."` y la página sube una sola vez al empezar a buscar. Sin búsqueda, el DOM queda igual. Tests: `__tests__/bug015-buscador-tienda.test.tsx`.
- Zona frágil: no volver a renderizar bloques de portada mientras `buscando` es true. La barra de categorías tiene el mismo patrón (filtra solo la grilla de abajo); no se tocó.
- Commit: 393a208

## BUG-014 — El cobro ocupaba el espacio del detalle en POS (2026-11-07)

- Causa medida: panel calculaba máximo de alto sin contemplar inicio real en y=160; cabecera y acciones apiladas consumían la mayor parte. A1280x720 lista229px (39%), una fila completa, Guardar parcialmente recortado; descripción de producto truncada.
- Fix visual de47 líneas: alto disponible explícito, cabecera compacta con cliente completo, cobro/impresión en fila desktop de48px, filas compactas con código/precio juntos y nombre que envuelve; controles móviles mantienen48px y pueden envolver. Sin cambios de lógica, DB, flags ni AppShell global.
- DT verificó rojo previo y revisó capturas con8 productos. Seis escenarios verdes:1280x720/1366x768 desktop,320x700/390x844 móvil y ambos temas. Lista final285px (56%) y333px (60%), tres filas completas, sin nombres truncados, controles superpuestos ni overflow horizontal; último producto accesible y acciones visibles.
- Contrato, alcance y comandos: `docs/slices/BUG014-pos-detalle-legible.md`. Preservar BUG-007/BUG-011 y estado de nota por usuario; no generar ventas/cobros ficticios en producción.

## BUG-013 — Botones detalle/mayor superpuestos en tarjetas móviles (2026-11-07)

- Causa: dos columnas dentro de tarjetas de 150px y texto sin ajuste; ambas acciones agrupadas bajo el mínimo mayorista.
- Fix en dos cortes: botón de modalidad única con texto ajustable y alto mínimo44; cada acción junto a su precio, solo mayor debajo de «desde N unidades». Detalle, mínimo, gate y cálculo de precios conservados.
- DT verificó rojos antes de cada corte y luego 6 suites/45 pruebas verdes. Smoke geométrico 320/390 en claro/oscuro sin textos fuera del botón, solapamiento ni desborde; compra mayor6 + detalle1 verde. Fixture TEST limpiado; capturas revisadas.
- Contrato y comandos: `docs/slices/BUG013-botones-compra-movil.md`. Sin flags, schema ni variables nuevas.

## BUG-012 — Campos casi invisibles al agregar a nota en tema oscuro (2026-11-07)

- Causa reproducida: inputs/select sin color explícito heredaban texto claro sobre fondo blanco nativo, contraste 1.29:1; placeholder 2.54:1.
- Fix mínimo: tinta de marca #21002F y fondo blanco en cliente, nota, cantidad y precio; placeholder más oscuro y texto del contenedor acorde a su superficie. Cinco líneas de estilos; lógica de BUG-007/BUG-011 intacta.
- DT: cuatro casos de navegador rojos antes y verdes después (claro/oscuro, escritorio/móvil); contraste final 18.99:1, placeholder 6.28:1. 21 pruebas de modal/helpers y smoke de error/reintento M01 verdes. Capturas revisadas, sin escrituras reales.
- Contrato: `docs/slices/BUG012-contraste-modal-nota.md`.

## BUG-011 — El modal continuaba con una nota undefined tras fallar su creación (2026-11-07)

- Causa: `crearNota` verificaba HTTP solo para el POS; el modal convertía un ID ausente a string y llamaba a `/undefined/items`.
- Fix: rechazo uniforme antes de parsear errores y validación de ID; quitar opción verificarOk del POS. BUG-007 y payloads intactos.
- Evidencia DT: 4 regresiones rojas antes del fix; 4 suites y 35 tests verdes después. Smoke navegador TEST: HTTP500 conserva modal, cero ítems; reintento manual crea ID42 y agrega una sola vez. API interceptada, sin escrituras reales.
- Contrato: `docs/slices/M01-crear-nota-segura.md`.

## BUG-010 — Validación del pedido oculta en el carrito móvil (2026-11-07)

- Causa reproducida, los errores de contacto y entrega se dibujaban al fondo del formulario desplazable, detrás del resumen fijo. La validación nativa de correo podía bloquear el envío antes de ejecutar el submit de React.
- Fix mínimo, compartir el aviso con el pie del carrito, capturar el correo inválido y dirigir el foco al campo pendiente. Se desplaza el campo tras actualizar el layout.
- Alcance, `CarritoCheckoutForm`, `CarritoDrawer` y sus pruebas. La captura no permite atribuir un campo faltante concreto a la clienta.
- Contrato y evidencia, `docs/slices/BUG010-checkout-validacion-movil.md`.

## BUG-009 — Saludo con hora local rompe la hidratación del menú (2026-11-07)

- Base de diagnóstico con árbol limpio, `91ec9a7`.
- Clasificación, renderizado SSR/cliente y rendimiento.
- Evidencia en producción, React #418 al abrir y recargar notas. En una recarga también falló la inserción del contenido con `Cannot read properties of null (reading 'parentNode')`.
- Causa reproducida, `components/TopNav.tsx` calculaba el saludo con `new Date().getHours()` durante el render. Para el mismo instante 12:45 UTC / 09:45 Santiago, servidor y cliente producían textos distintos.
- Corrección mínima, primer saludo estable y actualización después de hidratar, con zona `America/Santiago` explícita.
- Regresión, `__tests__/topnav-hidratacion.test.tsx` compara los dos renderizados y ejecuta `hydrateRoot` con captura de errores recuperables.
- Verificación de producción registrada en `docs/slices/N13-medicion.md`.

## BUG-001 — Jest corría contra la base de PRODUCCIÓN
- **Causa raíz:** `jest.env-setup.ts` carga `.env.test` con override, pero el proyecto no tenía `.env.test`; jest usó `DATABASE_URL` de `.env.local` (prod, host `ep-proud-hall-b6nxrz4m`). `PROD_HOSTS` solo bloqueaba hosts de Bazar Naty.
- **Fix:** `.env.test` → rama `test-integration` (`ep-polished-union-b66ujjc5`); `ep-proud-hall-b6nxrz4m` agregado a `PROD_HOSTS`; `assertEnvTestExiste` aborta si falta `.env.test` antes de cargar nada.
- **Verificación:** `__tests__/lib/test-safeguards.test.ts` (rojo → verde): host nuevo bloqueado y aborto sin `.env.test`.

## BUG-002 — jest no arrancaba: dotenv no declarado (2026-10-22)
- Sintoma: 207/207 suites fallan al cargar jest.env-setup.ts (`require('dotenv')`).
- Causa raiz: dotenv nunca estuvo en package.json; llegaba como dependencia transitiva. El slice L1 quito shadcn/sharp y `npm install` podo 208 paquetes, incluido dotenv. La verificacion de L1 se corrio antes del npm install (detectado por el agente en U1.1).
- Fix: `npm install -D dotenv` (devDependency explicita).
- Verificacion: suite completa vuelve a 5 suites heredadas, 1717 tests verdes; tsc no-test 2.
- Leccion: tras cualquier cambio de dependencias, re-correr la suite completa DESPUES de `npm install`.

## BUG-003 — Todo pedido con pago online respondía 409 "Stock insuficiente" (2026-10-23)
- Sintoma: primera compra de prueba en produccion (DEMO-003, saldo 30, pedido de 7 unidades) -> POST /api/pedidos 409 "Stock insuficiente". Ningun pedido online podia crearse.
- Causa raiz: la reserva de stock usaba `SELECT CASE WHEN EXISTS (SELECT 1 FROM upd) THEN 1 ELSE 1 / 0 END`. Postgres pliega la constante `1 / 0` al planificar y la consulta lanza 22012 SIEMPRE, haya stock o no; el handler lo traducia a "Stock insuficiente". Reproducido contra la base (falla incluso con 0 unidades). Los tests mockeaban sql y uno incluso exigia el texto `1 / 0`.
- Fix: guard `SELECT 1 / (SELECT COUNT(*) FROM upd)::int` (mismo patron que notas-venta), extraido a `lib/pedidos/reserva-stock.ts`.
- Verificacion: `__tests__/integration/reserva-stock-guard.test.ts` contra la rama test-integration (rojo con el guard viejo, verde con el fix); `pedidos-reserva.test.ts` ahora exige `1 / (SELECT COUNT(*) FROM upd)` y prohibe `ELSE 1 / 0`.
- Leccion: un guard SQL se prueba contra Postgres real; con sql mockeado el test solo confirma el texto.

## BUG-004 — Activar flags de la demo rompio 2 suites (2026-10-23)
- Sintoma: tras el commit bdc4659 (4 flags en true) fallan `__tests__/api/pedidos.test.ts` (503) y `slice5cd-detalle-modalidad.test.tsx` ("Tipo: mixta").
- Causa raiz: ambos tests leian `config/feature-flags.json` real y asumian los flags en false.
- Fix: mock explicito de flags en cada test; slice5cd cubre ahora ambos estados del flag.
- Verificacion: suite completa vuelve a las 5 suites heredadas (18 tests), igual que antes de activar los flags.

## BUG-005 -- Pago MP aprobado no actualizaba el pedido: webhook 401 (2026-10-23)
- Tipo: C (integracion externa) + E (solo en produccion).
- Sintoma: pago de prueba aprobado (op. 185721852894, pedido afb8e9f4-...) y el pedido seguia `pendiente_pago`, sin nota de venta ni cobro en caja.
- Evidencia: Vercel -> `[mp-webhook] firma invalida SignatureMismatch` en las notificaciones `MercadoPago WebHook v1.0 payment` (`?data.id=...&type=payment`). Panel MP -> `payment.created` `401 - Fallida`, body con `live_mode: true` y `user_id 3789061222` (seller Test User). Suite `__tests__/api/mercadopago-webhook.test.ts` (validador real del SDK 3.6.1) 16/16 verde: el codigo no era la causa.
- Causa raiz: el cobro lo hace el seller Test User, que tiene su propia app en MP (**TestApp-126a11e4**, 7071598447993792). Las notificaciones reales se firman con la clave secreta de ESA app; `MP_WEBHOOK_SECRET` tenia la de la app "Esquina Novedades Demo" (7942165158596026).
- Intento 1 (fallido, no repetir): poner la clave del Modo de prueba de "Esquina Novedades Demo". "Simular notificacion" dio 200 (el simulador firma con la clave de la app desde donde se envia) pero el pago real siguio en 401. Se cerro el bug solo con el simulador (antipatron 3) y se reabrio con un pago real.
- Fix aplicado: sin cambio de codigo. `MP_WEBHOOK_SECRET` (Production) = clave secreta del Modo de prueba de TestApp-126a11e4; redeploy de af3a8f5.
- Verificacion (pago real, unico criterio valido): pedido 67181656-22d3-4a80-8f63-6efc18d3d45d, op. 185751063980 -> webhook `WebHook v1.0` 200 a las 15:41:23; DB `convertido`, prenota_id 2, cobro 4990 CLP en cuenta 1 (forma_pago mercadopago); pagina /pedido muestra "Confirmado".
- Zona fragil:
  - La clave correcta es la de la app DUENA de las credenciales que cobran. Con la app productiva de Paola sera la de su app (modo productivo) y `MP_ACCESS_TOKEN` + `MP_WEBHOOK_SECRET` deben salir de la MISMA app y modo, con redeploy despues.
  - "Simular notificacion" NO valida la clave de los pagos reales: verificar siempre con un pago real.
  - Las IPN legacy `MercadoPago Feed v2.0` (`?id=...&topic=payment|merchant_order`, enviadas por `notification_url`) no traen `data.id` ni firma y el webhook responde 401; MP las reintenta. Pendiente decidir (ver traspaso).
- Commit: af3a8f5 (registro inicial, incorrecto) + este commit (correccion).

## BUG-006 -- A15: T6 de `catalogo-precio-override` intermitente con BD real (2026-10-31)
- Tipo: E (solo en test, carrera entre suites contra la misma BD).
- Sintoma: `__tests__/catalogo-precio-override.test.ts` T6 fallaba a veces con la rama `test-integration`; sospecha inicial: concurrencia con `slice4a-catalogo-precio-detalle` (ambos crean datos reales en paralelo).
- Reproduccion: 12 corridas sin falla (6 de ambas suites juntas + 6 de la suite completa, 254/254 y 2050/2050 verdes). No se reprodujo en esta sesion; se registra porque la carrera es visible en el codigo.
- Causa raiz (evidencia de codigo): los catalogos del fixture se creaban con `palabras_incluir = ''`, asi que el catalogo incluia TODOS los productos activos de la empresa. T2/T6/T7 operaban sobre `productos[0]` de esa lista global. Si otra suite inserta o borra un producto entre dos GET (p. ej. `slice4a` inserta su producto en `beforeAll` y lo borra en `afterAll`), T2 puede comparar counts distintos y T6 puede elegir un codigo que ya no existe (`producto` undefined). Hoy `productos[0]` es el sembrado `QA-001` (orden por codigo), estable, por eso las 12 corridas pasaron; la dependencia de datos globales es la carrera.
- Fix (solo tests, sin tocar codigo de app ni serializar suites): fixture propio `OVR-<ts>` en `productos`; ambos catalogos usan `palabras_incluir = TEST_CODIGO` (solo ven ese producto); T5 verifica aislamiento sobre ese mismo codigo y `afterAll` borra por codigo exacto.
- Verificacion: 5 corridas seguidas de la suite completa en verde (254/254 suites, 2050/2050 tests en cada una); `tsc --noEmit` 0; lint 0 warnings / 0 errores. `.env.test` y el safeguard de BUG-034 intactos.
- Leccion: en suites con BD real, un catalogo con `palabras_incluir = ''` no es un fixture aislado: es una consulta a toda la tabla que otras suites mutan en paralelo.

## BUG-007 -- AgregarANotaVentaModal enviaba precio string y la API respondia 400 (2026-10-31)
- Tipo: B (datos) -- regresion presente desde la Sesion 0 (bdaef48).
- Sintoma: en Lista de Precios, "Agregar a Nota de Venta" con modalidad "Por menor" y sin tocar el precio respondia `POST /api/notas-venta/455/items -> 400 {"error":"Precio inválido"}`.
- Causa raiz: `useState(producto.prcventa)` (estado inicial) y el `setPrecio` al volver a "Por menor" usaban `producto.prcventa` tal como llega de `GET /api/productos`: string ("10680.00", numeric de Postgres). `app/api/notas-venta/[id]/items/route.ts:47` exige `typeof precio === 'number'`. El camino "Por mayor" ya usaba `Number(...)`.
- Fix minimo (solo el modal): `Number(producto.prcventa)` en el estado inicial, en el `useEffect` de reset y al volver a "Por menor". La API no cambio.
- Otros consumidores del patron: el POS (`app/(app)/pos/client_page.tsx:240`) y `app/(app)/notas-venta/[id]/client_page.tsx:458` no envian `precio` (el servidor lo resuelve), asi que no tienen el bug. `AgregarANotaVentaModal` era el unico que enviaba `precio` desde el producto.
- Criterio: test BUG-007 en `__tests__/AgregarAPrenotaModal.test.tsx` renderiza el modal con `prcventa` string "10680.00" y verifica que el POST de items envia `typeof precio === 'number'` y `precio === 10680`.
- Verificacion: jest --silent 254/254 suites, 2075/2075 tests; tsc 0; lint 0; build OK.

## BUG-008 — El cambio de modalidad borraba la cantidad en edición (2026-11-06)

- Reproducción: escribir 6 unidades en una línea de nota y cambiar a Por mayor antes de guardar. Con el GET de recarga pendiente desaparece el editor.
- Causa: la recarga posterior al PATCH activaba loading global y desmontaba la tabla que guarda el borrador.
- Fix: recarga silenciosa tras cambiar modalidad y bloqueo de la edición hasta que termine. Guardar sigue siendo el paso que persiste las unidades.
- Evidencia: test rojo con GET diferido y 19 pruebas del archivo en verde tras el arreglo. Smoke Playwright con PostgreSQL TEST confirmó que quedan 6 unidades y que Guardar persiste modalidad mayor, precio unitario 2000 y subtotal 12000. Fixtures sintéticos eliminados.
