'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Minus, Plus, Printer, Trash2, Search, CreditCard } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ImageWithFallback } from '@/components/ImageWithFallback';
import { PosClienteDialog, type ClientePos } from '@/components/PosClienteDialog';
import { PosCobrarDialog } from '@/components/PosCobrarDialog';
import { PosStockDialog } from '@/components/PosStockDialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { formatCLP, formatItems } from '@/lib/utils';
import { puedeVenderMayor } from '@/lib/precio-mayor';
import { agregarItem, crearNota, ErrorNota, numeroFinito } from '@/lib/api-notas';
import { banderas } from '@/lib/flags';
import type { Producto, SessionProp } from '@/types';

// Clave de la nota en curso, por usuario: al recargar el POS retoma la misma
// nota, pero nunca la de otra persona en el mismo navegador.
const LS_KEY = 'pos-nota-id';
type ItemNota = {
  id: string;
  codigo: string;
  descripcion: string | null;
  modalidad: string | null;
  unidades: number;
  precio: number;
  subtotal: number;
};

export function PosPage({ session }: { session: SessionProp }) {
  const router = useRouter();
  // pos-arranque-limpio: el POS abre vacío; la nota guardada solo se ofrece
  // retomar cuando sigue siendo cobrable. Apagado conserva el comportamiento previo.
  const arranqueLimpio = banderas['pos-arranque-limpio'] === true;
  // pos-precio-editable: el vendedor puede cambiar el precio unitario de una
  // línea (solo en esa nota) y la tarjeta muestra menor y mayor.
  const precioEditable = banderas['pos-precio-editable'] === true;
  // pos-aviso-stock: stock insuficiente abre un diálogo con disponible y solicitado.
  const stockAvisoFlag = banderas['pos-aviso-stock'] === true;
  // Sin id de usuario no hay clave: no se persiste la venta en curso.
  const usuarioId = session?.user?.id == null ? '' : String(session.user.id);
  const claveNota = usuarioId ? `${LS_KEY}:${usuarioId}` : null;

  const [query, setQuery] = useState('');
  const [productos, setProductos] = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [cat, setCat] = useState('');
  // pos-stock: apagado en cada apertura (sin persistencia).
  const [verSinStock, setVerSinStock] = useState(false);
  const soloStock = !verSinStock;

  const [notaId, setNotaId] = useState<string | null>(null);
  const [items, setItems] = useState<ItemNota[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [cobrarOpen, setCobrarOpen] = useState(false);
  const [stockAviso, setStockAviso] = useState<{
    codigo: string;
    nombre: string;
    disponible: number;
    solicitado: number;
  } | null>(null);

  // pos3 — cliente de la venta (null = sin elegir → mesón al crear la nota).
  const [cliente, setCliente] = useState<ClientePos | null>(null);
  const [clienteOpen, setClienteOpen] = useState(false);
  const [mesonFaltante, setMesonFaltante] = useState(false);
  // Cobros ya registrados en esta sesión (pago parcial → próximo COBRAR usa el resto).
  const [pagado, setPagado] = useState(0);
  // Saldo que informa la API de la nota (incluye pagos previos); null = usar total.
  const [saldoNota, setSaldoNota] = useState<number | null>(null);
  // La última recarga de la nota falló: el total/saldo local puede estar viejo.
  const [saldoDesconocido, setSaldoDesconocido] = useState(false);
  const mesonIdRef = useRef<string | null>(null);

  // Nota guardada que se puede retomar (solo con pos-arranque-limpio).
  const [avisoPendiente, setAvisoPendiente] = useState(false);
  // Ya se creó/descartó una nota en esta sesión: una clasificación lenta que
  // resuelva después no debe mostrar el aviso ni tocar la clave nueva.
  const notaCreadaRef = useRef(false);

  // Teclado: producto resaltado en la grilla y foco del buscador.
  const [highlighted, setHighlighted] = useState<number | null>(arranqueLimpio ? null : 0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const cargarNota = useCallback(async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/notas-venta/${id}`);
      if (res.status === 404) {
        setNotaId(null);
        setItems([]);
        setSaldoNota(null);
        setSaldoDesconocido(false);
        if (claveNota) {
          try { localStorage.removeItem(claveNota); } catch { /* sin storage */ }
        }
        return true;
      }
      if (!res.ok) { toast.error('No se pudo cargar la nota'); setSaldoDesconocido(true); return false; }
      const data = await res.json();
      setItems(data.items ?? []);
      // El saldo_pendiente del servidor ya descuenta todo lo pagado: reiniciar
      // `pagado` evita restarlo dos veces al cobrar.
      if (typeof data.saldo_pendiente === 'number') {
        setSaldoNota(data.saldo_pendiente);
        setPagado(0);
      }
      setSaldoDesconocido(false);
      return true;
    } catch {
      toast.error('No se pudo cargar la nota');
      setSaldoDesconocido(true);
      return false;
    }
  }, [claveNota]);

  // Retoma la nota en curso guardada para ESTE usuario. La clave antigua
  // ('pos-nota-id') solo se adopta si la API confirma que la nota es suya; en
  // cualquier caso se borra para que nadie más la herede.
  useEffect(() => {
    let vigente = true;
    const borrar = (k: string) => { try { localStorage.removeItem(k); } catch { /* sin storage */ } };
    const esRetomable = (data: {
      estado?: unknown; items?: { unidades?: unknown }[]; total?: unknown;
      total_pagado?: unknown; saldo_favor_aplicado?: unknown; saldo_pendiente?: unknown;
    }) => {
      const lineas = Array.isArray(data?.items) ? data.items : [];
      const total = Number(data?.total);
      if (data?.estado !== 'activa') return false;
      if (lineas.length === 0 || !lineas.some(i => Number(i?.unidades) > 0)) return false;
      if (!Number.isFinite(total) || total <= 0) return false;
      if (Number(data?.total_pagado ?? 0) !== 0) return false;
      if (Number(data?.saldo_favor_aplicado ?? 0) !== 0) return false;
      return Number(data?.saldo_pendiente) === total;
    };
    const iniciar = async () => {
      let legacy: string | null = null;
      try { legacy = localStorage.getItem(LS_KEY); } catch { /* sin storage */ }
      if (!claveNota) {
        if (legacy) borrar(LS_KEY);
        return;
      }
      let guardada: string | null = null;
      try { guardada = localStorage.getItem(claveNota); } catch { /* sin storage */ }
      if (!arranqueLimpio) {
        if (guardada) {
          setNotaId(guardada);
          void cargarNota(guardada);
        }
        if (!legacy) return;
        borrar(LS_KEY);
        if (guardada) return;
        try {
          const res = await fetch(`/api/notas-venta/${legacy}`);
          if (!res.ok) return;
          const data = await res.json();
          if (!vigente) return;
          // Sin dueño en la respuesta no se adopta (no se puede verificar).
          if (data?.usuario_id == null || String(data.usuario_id) !== usuarioId) return;
          setNotaId(legacy);
          try { localStorage.setItem(claveNota, legacy); } catch { /* sin storage */ }
          await cargarNota(legacy);
        } catch { /* se descarta */ }
        return;
      }
      // pos-arranque-limpio: nunca se cargan items automáticamente. La nota
      // guardada solo se ofrece con un aviso si es retomable; si ya no sirve
      // (pagada, anulada, vacía) se descarta callada. Un error de red conserva
      // la clave para intentar en la próxima apertura.
      const clasificar = (id: string): Promise<void> => (async () => {
        try {
          const res = await fetch(`/api/notas-venta/${id}`);
          if (!vigente || notaCreadaRef.current) return;
          if (res.status === 404) { borrar(claveNota); return; }
          if (!res.ok) return;
          const data = await res.json();
          if (!vigente || notaCreadaRef.current) return;
          if (esRetomable(data)) setAvisoPendiente(true);
          else borrar(claveNota);
        } catch { /* red: conservar la clave */ }
      })();
      if (guardada) {
        if (!legacy) { await clasificar(guardada); return; }
      }
      if (!legacy) return;
      borrar(LS_KEY);
      if (guardada) { await clasificar(guardada); return; }
      try {
        const res = await fetch(`/api/notas-venta/${legacy}`);
        if (!vigente || notaCreadaRef.current) return;
        if (!res.ok) return;
        const data = await res.json();
        if (!vigente || notaCreadaRef.current) return;
        // Sin dueño en la respuesta no se adopta (no se puede verificar).
        if (data?.usuario_id == null || String(data.usuario_id) !== usuarioId) return;
        try { localStorage.setItem(claveNota, legacy); } catch { /* sin storage */ }
        if (esRetomable(data)) setAvisoPendiente(true);
        else borrar(claveNota);
      } catch { /* red: no se adoptó; la clave antigua ya se borró */ }
    };
    void iniciar();
    return () => { vigente = false; };
  }, [claveNota, usuarioId, cargarNota, arranqueLimpio]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/categorias');
        if (res.ok) setCategorias(((await res.json()) as { nombre: string }[]).map(c => c.nombre));
      } catch { /* chips opcionales */ }
    })();
  }, []);

  // Búsqueda con debounce; sin texto lista el catálogo completo (grilla inicial).
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const filtro = soloStock ? '&soloStock=true' : '';
        const res = await fetch(`/api/productos?search=${encodeURIComponent(query.trim())}${filtro}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()).data ?? [];
          // Al togglear, la respuesta de la búsqueda anterior no pisa la nueva.
          if (controller.signal.aborted) return;
          setProductos(data);
          setHighlighted(arranqueLimpio ? null : 0);
        }
      } catch (err) {
        if (!(err instanceof Error && err.name === 'AbortError')) toast.error('No se pudo buscar productos');
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, soloStock, arranqueLimpio]);

  // Bloquea toda mutación mientras hay un request en vuelo (anti doble click/Enter).
  const conBloqueo = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { await fn(); } finally { busyRef.current = false; setBusy(false); }
  };

  const recordarNota = (id: string) => {
    notaCreadaRef.current = true;
    setAvisoPendiente(false);
    setNotaId(id);
    if (claveNota) {
      try { localStorage.setItem(claveNota, id); } catch { /* sin storage */ }
    }
  };

  // Cliente genérico (RUT 66.666.666-6), resuelto por RUT y cacheado en memoria.
  // Si no existe/falla, la venta sigue: la nota queda sin cliente.
  const obtenerClienteMeson = async (): Promise<string | null> => {
    if (mesonIdRef.current) return mesonIdRef.current;
    try {
      const res = await fetch('/api/clientes?rut=66.666.666-6');
      if (res.ok) {
        const id = (await res.json())?.data?.[0]?.id;
        if (id) {
          mesonIdRef.current = String(id);
          setMesonFaltante(false);
          return mesonIdRef.current;
        }
      }
    } catch { /* cae al aviso discreto */ }
    setMesonFaltante(true);
    return null;
  };

  const elegirCliente = async (c: ClientePos) => {
    setCliente(c);
    setMesonFaltante(false);
    if (!notaId) return;
    try {
      const res = await fetch(`/api/notas-venta/${notaId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliente_id: c.id }),
      });
      if (!res.ok) toast.error('No se pudo asignar el cliente');
    } catch {
      toast.error('No se pudo asignar el cliente');
    }
  };

  // PATCH de una línea de la nota. Devuelve false si el servidor lo rechazó
  // (ya avisó por toast); el cuerpo de error se parsea igual que antes.
  const patchItem = async (itemId: string, body: Record<string, unknown>, mensaje: string): Promise<boolean> => {
    const res = await fetch(`/api/notas-venta/${notaId}/items/${itemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json();
      if (stockAvisoFlag && res.status === 400 && err?.error === 'Stock insuficiente') {
        const disponible = numeroFinito(err.disponible);
        const solicitado = numeroFinito(err.solicitado);
        if (disponible !== undefined && solicitado !== undefined) {
          const linea = items.find(i => i.id === itemId);
          setStockAviso({
            codigo: linea?.codigo ?? '',
            nombre: linea?.descripcion ?? linea?.codigo ?? '',
            disponible,
            solicitado,
          });
          return false;
        }
      }
      toast.error(err.error || mensaje);
      return false;
    }
    return true;
  };

  const agregar = (prod: Producto) => conBloqueo(async () => {
    let id = notaId;
    // Ya está en la nota con la misma modalidad: suma +1 a esa línea.
    const existente = id ? items.find(i => i.codigo === prod.codigo && i.modalidad !== 'mayor') : undefined;
    if (id && existente) {
      if (!await patchItem(existente.id, { unidades: Number(existente.unidades) + 1 }, 'No se pudo actualizar la cantidad')) return;
      setSelected(existente.id);
      setQuery('');
      await cargarNota(id);
      return;
    }
    if (!id) {
      // Sin cliente elegido → Cliente de mesón. Si no existe, nota sin cliente.
      const clienteId = cliente?.id ?? await obtenerClienteMeson();
      try {
        id = await crearNota(clienteId);
      } catch (e) {
        if (!(e instanceof ErrorNota)) throw e;
        toast.error('No se pudo crear la nota de venta');
        return;
      }
      recordarNota(id);
    }
    try {
      const item = await agregarItem<{ id: string }>(id, {
        codigo: prod.codigo,
        descripcion: prod.detalle,
        imagen_url: prod.imagen_url,
        empresa_id: prod.empresa_id,
        unidades: 1,
        modalidad: 'detalle',
        stock_referencia: prod.saldo,
      });
      setSelected(item.id);
      setQuery('');
      await cargarNota(id);
    } catch (e) {
      if (!(e instanceof ErrorNota)) throw e;
      if (
        stockAvisoFlag &&
        e.disponible !== undefined && e.solicitado !== undefined &&
        Number.isFinite(e.disponible) && Number.isFinite(e.solicitado)
      ) {
        setStockAviso({ codigo: prod.codigo, nombre: prod.detalle ?? prod.codigo, disponible: e.disponible, solicitado: e.solicitado });
        return;
      }
      toast.error(e.message || 'No se pudo agregar el producto');
    }
  });

  const cambiarCantidad = (item: ItemNota, delta: number) =>
    fijarCantidad(item, Number(item.unidades) + delta);

  const fijarCantidad = (item: ItemNota, nueva: number) => {
    if (!notaId || !Number.isInteger(nueva) || nueva < 1 || nueva === Number(item.unidades)) return;
    conBloqueo(async () => {
      if (!await patchItem(item.id, { unidades: nueva }, 'No se pudo actualizar la cantidad')) return;
      setSelected(item.id);
      await cargarNota(notaId);
    });
  };

  // El servidor ajusta el precio de la línea a la modalidad pedida.
  const alternarModalidad = (item: ItemNota) => {
    if (!notaId) return;
    const modalidad = item.modalidad === 'mayor' ? 'detalle' : 'mayor';
    conBloqueo(async () => {
      if (!await patchItem(item.id, { modalidad }, 'No se pudo cambiar la modalidad')) return;
      setSelected(item.id);
      await cargarNota(notaId);
    });
  };

  const quitar = (item: ItemNota) => {
    if (!notaId) return;
    conBloqueo(async () => {
      const res = await fetch(`/api/notas-venta/${notaId}/items/${item.id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) {
        toast.error('No se pudo quitar el producto');
        return;
      }
      if (selected === item.id) setSelected(null);
      await cargarNota(notaId);
    });
  };

  const resetearVenta = () => {
    notaCreadaRef.current = true;
    setAvisoPendiente(false);
    setNotaId(null);
    setItems([]);
    setSelected(null);
    setQuery('');
    setCliente(null);
    setMesonFaltante(false);
    setPagado(0);
    setSaldoNota(null);
    setSaldoDesconocido(false);
    if (claveNota) {
      try { localStorage.removeItem(claveNota); } catch { /* sin storage */ }
    }
  };

  const nuevaVenta = () => {
    if (items.length > 0 && !confirm('¿Descartar la venta en curso y empezar una nueva?')) return;
    resetearVenta();
  };

  const fijarPrecio = (item: ItemNota, nuevo: number) => {
    if (!notaId || !Number.isInteger(nuevo) || nuevo < 1 || nuevo === Number(item.precio)) return;
    conBloqueo(async () => {
      try {
        const res = await fetch(`/api/notas-venta/${notaId}/items/${item.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ precio: nuevo }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          toast.error(err.error || 'No se pudo actualizar el precio');
          await cargarNota(notaId);
          return;
        }
        const data = await res.json().catch(() => null) as { precio?: unknown; subtotal?: unknown } | null;
        setItems(prev => prev.map(i => i.id === item.id
          ? {
              ...i,
              precio: typeof data?.precio === 'number' ? data.precio : nuevo,
              subtotal: typeof data?.subtotal === 'number' ? data.subtotal : nuevo * Number(i.unidades),
            }
          : i));
        setSelected(item.id);
        await cargarNota(notaId);
      } catch {
        toast.error('No se pudo actualizar el precio');
        await cargarNota(notaId);
      }
    });
  };

  const cobrar = () => {
    // busyRef se marca de forma síncrona al iniciar un PATCH: un blur + click
    // (o F9/Ctrl+Enter) no puede abrir el cobro mientras el precio se guarda.
    if (!notaId || items.length === 0 || busy || busyRef.current) return;
    if (precioEditable && saldoDesconocido) {
      toast.error('No se pudo actualizar la nota. Vuelve a intentar antes de cobrar.');
      return;
    }
    setCobrarOpen(true);
  };

  const imprimir = () => {
    if (notaId) router.push(`/notas-venta/${notaId}`);
  };

  const retomarVenta = () => {
    setAvisoPendiente(false);
    let guardada: string | null = null;
    if (claveNota) {
      try { guardada = localStorage.getItem(claveNota); } catch { /* sin storage */ }
    }
    if (!guardada) return;
    setNotaId(guardada);
    void cargarNota(guardada);
    searchRef.current?.focus();
  };

  const descartarVenta = () => {
    setAvisoPendiente(false);
    if (claveNota) {
      try { localStorage.removeItem(claveNota); } catch { /* sin storage */ }
    }
  };

  const total = items.reduce((sum, i) => sum + Number(i.subtotal ?? 0), 0);

  const productosPorCodigo = useMemo(
    () => new Map(productos.map(p => [p.codigo, p])),
    [productos]
  );
  // Sin dato del producto se deja intentar: el servidor rechaza el cambio.
  const tienePrecioMayor = (codigo: string) => {
    const p = productosPorCodigo.get(codigo);
    return p ? puedeVenderMayor(p) : true;
  };

  const visibles = cat ? productos.filter(p => p.categoria === cat) : productos;

  // ─── Teclado (todo el POS manejable sin mouse) ───────────────────────
  // Enter resuelve contra el texto ACTUAL: exacto → resaltado de ESOS
  // resultados → (si están viejos/en vuelo) se piden de nuevo → nada.
  // Nunca cae al primer ítem de la grilla sin filtrar.
  const agregarDesdeBusqueda = async () => {
    const texto = query.trim();
    const q = texto.toLowerCase();
    if (!q) {
      if (highlighted === null) return;
      const prod = visibles[Math.min(highlighted, visibles.length - 1)];
      if (prod) agregar(prod);
      return;
    }
    let lista = productos;
    // pos-stock: el código exacto se resuelve SIEMPRE contra el catálogo sin
    // filtro de stock; la grilla visible sí queda filtrada.
    let catalogo = productos;
    try {
      const res = await fetch(`/api/productos?search=${encodeURIComponent(texto)}`);
      catalogo = res.ok ? ((await res.json()).data ?? []) : [];
      lista = soloStock ? catalogo.filter(p => Number(p.saldo) > 0) : catalogo;
    } catch {
      toast.error('No se pudo buscar productos');
      return;
    }
    setProductos(lista);
    setHighlighted(0);
    const idx = 0;
    const exacto = catalogo.find(p => p.codigo.toLowerCase() === q);
    if (exacto && soloStock && Number(exacto.saldo) <= 0) {
      if (stockAvisoFlag) {
        const disponible = numeroFinito(exacto.saldo);
        if (disponible !== undefined) {
          setStockAviso({ codigo: exacto.codigo, nombre: exacto.detalle ?? exacto.codigo, disponible, solicitado: 1 });
          return;
        }
      }
      toast.error(`Sin stock: ${exacto.codigo}`);
      return;
    }
    const filtrados = cat ? lista.filter(p => p.categoria === cat) : lista;
    const prod = exacto ?? filtrados[Math.min(idx, Math.max(filtrados.length - 1, 0))];
    if (!prod) { toast.error(`Sin resultados para ${texto}`); return; }
    agregar(prod);
  };

  const lineaSeleccionada = () => items.find(i => i.id === selected) ?? items[items.length - 1];

  const atajosRef = useRef<{
    vacia: boolean;
    bloqueado: boolean;
    escribir: (ch: string) => void;
    mover: (d: number) => void;
    cantidad: (d: number) => void;
    alternar: () => void;
    quitar: () => void;
    escape: () => void;
    cobrar: () => void;
    cambiarCliente: () => void;
    agregar: () => void;
  } | null>(null);

  useEffect(() => {
    atajosRef.current = {
      vacia: query.trim() === '',
      bloqueado: cobrarOpen || clienteOpen || !!stockAviso,
      escribir: (ch) => {
        searchRef.current?.focus();
        setQuery(q => q + ch);
      },
      mover: (d) => setHighlighted(i =>
        i === null ? (d > 0 ? 0 : null) : Math.max(0, Math.min(i + d, visibles.length - 1))),
      cantidad: (d) => { const l = lineaSeleccionada(); if (l) cambiarCantidad(l, d); },
      alternar: () => { const l = lineaSeleccionada(); if (l) alternarModalidad(l); },
      quitar: () => { const l = lineaSeleccionada(); if (l) quitar(l); },
      escape: () => { setQuery(''); setSheetOpen(false); },
      cobrar,
      cambiarCliente: () => setClienteOpen(true),
      agregar: () => { void agregarDesdeBusqueda(); },
    };
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const t = e.target as HTMLElement | null;
      const enCampo = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      const enBuscador = t === searchRef.current;
      // Otro campo del panel (p.ej. monto del cobro): ningún atajo.
      if (enCampo && !enBuscador) return;
      const a = atajosRef.current;
      if (!a || a.bloqueado) return;

      const k = e.key;
      const mas = k === '+' || k === 'Add' || e.code === 'NumpadAdd';
      const menos = k === '-' || k === 'Subtract' || e.code === 'NumpadSubtract';
      // +/- son cantidad SOLO con la búsqueda vacía; si hay texto (o es una
      // tecla imprimible) se escriben: un lector puede mandar códigos con '-'.
      if (a.vacia && (mas || menos)) {
        e.preventDefault();
        a.cantidad(mas ? 1 : -1);
        return;
      }
      if (k === 'F4') { e.preventDefault(); a.cambiarCliente(); return; }
      if ((k === 'Enter' && e.ctrlKey) || k === 'F9') { e.preventDefault(); a.cobrar(); return; }
      // Dentro del buscador, Enter/flechas/Esc los maneja el propio input.
      if (enBuscador) return;

      if (k === 'F2') { e.preventDefault(); a.alternar(); }
      else if (k === 'Delete') { e.preventDefault(); a.quitar(); }
      else if (k === 'Escape') { e.preventDefault(); a.escape(); }
      else if (k === 'ArrowDown') { e.preventDefault(); a.mover(1); }
      else if (k === 'ArrowUp') { e.preventDefault(); a.mover(-1); }
      else if (k === 'Enter') { e.preventDefault(); a.agregar(); }
      else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        a.escribir(k);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cerrarStock = useCallback(() => {
    setStockAviso(null);
    setTimeout(() => searchRef.current?.focus(), 0);
  }, []);

  // pos-aviso-stock: con el aviso abierto el teclado queda capturado en la
  // ventana (fase capture): un lector de código de barras no llega al buscador
  // ni dispara atajos; Enter/Escape cierran y ese Enter no repite la acción.
  useEffect(() => {
    if (!stockAviso) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === 'Enter' || e.key === 'Escape') cerrarStock();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [stockAviso, cerrarStock]);

  const fila = (item: ItemNota) => {
    const mayor = item.modalidad === 'mayor';
    return (
      <li
        key={item.id}
        data-testid={`pos-linea-${item.codigo}`}
        onClick={() => setSelected(item.id)}
        className={`flex flex-col gap-2 lg:gap-0 border-b border-[var(--border)] py-2 lg:py-0.5 last:border-b-0 ${
          selected === item.id ? 'bg-[var(--primary)]/10' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-bold text-sm leading-tight break-words lg:text-[13px]">{item.descripcion ?? item.codigo}</p>
            {precioEditable ? (
              <div className="flex flex-wrap items-center gap-1 text-xs leading-tight text-[var(--body-subtle)]">
                <span>{item.codigo} ·</span>
                <PrecioInput
                  key={`${item.id}-${Number(item.precio)}`}
                  valor={Number(item.precio)}
                  codigo={item.codigo}
                  disabled={busy}
                  onCommit={(n) => fijarPrecio(item, n)}
                  onDone={() => searchRef.current?.focus()}
                />
                <span>/ unidad</span>
              </div>
            ) : (
              <p className="text-xs leading-tight text-[var(--body-subtle)]">
                {item.codigo} · {formatCLP(Number(item.precio))} / unidad
              </p>
            )}
          </div>
          <p className="font-extrabold text-[var(--heading)] whitespace-nowrap text-sm leading-tight">{formatCLP(Number(item.subtotal))}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="icon"
            variant="outline"
            aria-label={`Quitar una unidad de ${item.descripcion ?? item.codigo}`}
            disabled={busy || Number(item.unidades) <= 1}
            onClick={(e) => { e.stopPropagation(); cambiarCantidad(item, -1); }}
            className="h-12 w-12 shrink-0 lg:h-6 lg:w-6"
          >
            <Minus className="w-5 h-5 lg:w-3 lg:h-3" />
          </Button>
          <CantidadInput
            key={`${item.id}-${Number(item.unidades)}`}
            valor={Number(item.unidades)}
            codigo={item.codigo}
            disabled={busy}
            onCommit={(n) => fijarCantidad(item, n)}
            onDone={() => searchRef.current?.focus()}
          />
          <Button
            size="icon"
            variant="outline"
            aria-label={`Agregar una unidad de ${item.descripcion ?? item.codigo}`}
            disabled={busy}
            onClick={(e) => { e.stopPropagation(); cambiarCantidad(item, 1); }}
            className="h-12 w-12 shrink-0 lg:h-6 lg:w-6"
          >
            <Plus className="w-5 h-5 lg:w-3 lg:h-3" />
          </Button>
          <button
            type="button"
            disabled={busy || (!mayor && !tienePrecioMayor(item.codigo))}
            onClick={(e) => { e.stopPropagation(); alternarModalidad(item); }}
            className={`ml-auto h-12 rounded-full border px-3 text-xs font-bold tracking-wide disabled:opacity-40 lg:h-6 lg:px-2 lg:text-[10px] ${
              mayor
                ? 'bg-[var(--primary)] text-primary-foreground border-transparent'
                : 'border-[var(--border)] text-[var(--body)]'
            }`}
            aria-label="Alternar precio por menor o por mayor"
          >
            {mayor ? 'POR MAYOR' : 'POR MENOR'}
          </button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Quitar ${item.descripcion ?? item.codigo}`}
            disabled={busy}
            onClick={(e) => { e.stopPropagation(); quitar(item); }}
            className="h-12 w-12 shrink-0 text-[var(--destructive)] lg:h-6 lg:w-6"
          >
            <Trash2 className="w-5 h-5 lg:w-3 lg:h-3" />
          </Button>
        </div>
      </li>
    );
  };

  const panelNota = (
    <div className="flex flex-col gap-3 lg:gap-1 h-full min-h-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="w-full min-w-0 flex flex-wrap items-baseline gap-x-2">
          <p className="text-xs uppercase tracking-wide text-[var(--body-subtle)]">Cliente</p>
          <p className="font-bold break-words">{cliente?.nombre ?? 'Cliente de mesón'}</p>
          {mesonFaltante && (
            <p className="text-[11px] text-[var(--destructive)]" data-testid="pos-meson-faltante">
              Sin Cliente de mesón: la nota quedó sin cliente.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-1 shrink-0">
          <Button
            variant="outline"
            className="h-12 px-4 text-base font-bold lg:h-8 lg:px-3 lg:text-sm"
            onClick={() => setClienteOpen(true)}
            disabled={busy}
          >
            Cambiar cliente
          </Button>
          <Button variant="ghost" className="h-12 px-4 lg:h-8 lg:px-3 lg:text-sm" onClick={nuevaVenta} disabled={busy || !notaId}>
            Nueva venta
          </Button>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-[var(--body-subtle)] py-4">Agrega productos para armar la venta.</p>
      ) : (
        <ul className="flex-1 overflow-y-auto min-h-0">
          {items.map(fila)}
        </ul>
      )}

      <div className="mt-auto border-t border-[var(--border)] pt-1">
        <div className="flex items-end justify-between gap-2">
          <span className="text-sm font-medium text-[var(--body)]">Total</span>
          <span className="text-3xl font-black tracking-tight text-[var(--heading)] lg:text-2xl" data-testid="pos-total">
            {formatCLP(total)}
          </span>
        </div>
        {precioEditable && saldoDesconocido && (
          <p role="alert" className="mt-1 text-xs font-medium text-[var(--destructive)]" data-testid="pos-saldo-desconocido">
            No se pudo actualizar la nota. Vuelve a intentar antes de cobrar.
          </p>
        )}
        <div className="mt-1 flex flex-col gap-2 lg:flex-row">
          <Button
            variant="brand"
            className="font-black hover:scale-100 lg:flex-1"
            disabled={!notaId || items.length === 0 || busy}
            onClick={cobrar}
          >
            <CreditCard className="w-6 h-6 mr-2" /> COBRAR
          </Button>
          <Button
            variant="outline"
            className="font-bold"
            disabled={!notaId}
            onClick={imprimir}
          >
            <Printer className="w-5 h-5 mr-2" /> Guardar / Imprimir
          </Button>
        </div>
        <details className="mt-0.5 text-[11px] leading-tight text-[var(--body-subtle)]">
          <summary className="cursor-pointer text-center">Atajos de teclado</summary>
          <p className="mt-1 text-center leading-relaxed">
            Enter agrega · +/− cantidad · F2 MENOR/MAYOR · F4 cliente · Supr quita · F9 cobrar · Esc limpiar
          </p>
        </details>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6 lg:items-start">
      {/* ─── Izquierda: búsqueda + categorías + grilla ─── */}
      {/* pb: la barra fija "items / total / COBRAR" no tapa el último producto */}
      <div className="flex flex-col gap-3 min-w-0 pb-40 lg:pb-0">
        {avisoPendiente && (
          <div
            role="status"
            data-testid="pos-aviso-venta-pendiente"
            className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-[var(--border)] bg-[var(--card)] px-4 py-3"
          >
            <p className="text-base font-medium text-[var(--body)]">Tiene una venta sin terminar.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="brand"
                className="h-12 px-4 text-base font-bold lg:h-8 lg:px-3 lg:text-sm"
                onClick={retomarVenta}
                data-testid="pos-retomar"
              >
                Retomar
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-12 px-4 text-base font-bold lg:h-8 lg:px-3 lg:text-sm"
                onClick={descartarVenta}
                data-testid="pos-descartar"
              >
                Descartar
              </Button>
            </div>
          </div>
        )}
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-6 h-6 text-[var(--body-subtle)]" />
          <input
            ref={searchRef}
            autoFocus
            type="text"
            placeholder="Buscar por código o descripción…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setHighlighted(i => i === null ? 0 : Math.min(i + 1, visibles.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlighted(i => i === null ? null : Math.max(i - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); void agregarDesdeBusqueda(); }
              else if (e.key === 'Escape') { e.preventDefault(); setQuery(''); }
            }}
            disabled={busy}
            className="w-full h-14 pl-14 pr-4 rounded-full border border-[var(--border)] bg-[var(--card)] text-lg font-medium focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
          />
        </div>

        <label className="flex min-h-11 items-center gap-3 self-start rounded-full px-2 text-sm font-bold text-[var(--body)] cursor-pointer">
          <input
            type="checkbox"
            checked={verSinStock}
            onChange={e => setVerSinStock(e.target.checked)}
            className="h-5 w-5 accent-[var(--primary)]"
            data-testid="pos-ver-sin-stock"
          />
          Ver sin stock
        </label>

        {categorias.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {['', ...categorias].map(c => (
              <button
                key={c || 'todas'}
                type="button"
                onClick={() => { setCat(c); setHighlighted(arranqueLimpio ? null : 0); }}
                className={`h-10 px-4 rounded-full border text-sm font-bold whitespace-nowrap ${
                  cat === c
                    ? 'bg-[var(--primary)] text-primary-foreground border-transparent'
                    : 'border-[var(--border)] text-[var(--body)] hover:bg-[var(--muted)]'
                }`}
              >
                {c || 'Todas'}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
          {visibles.map((p, i) => (
            <button
              key={p.codigo}
              type="button"
              data-testid={`pos-producto-${p.codigo}`}
              disabled={busy}
              onClick={() => agregar(p)}
              className={`text-left bg-[var(--card)] border rounded-card overflow-hidden hover:brightness-105 focus:outline-none transition disabled:opacity-60 ${
                highlighted !== null && i === highlighted ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]' : 'border-[var(--border)]'
              }`}
            >
              <div className="relative aspect-square bg-[var(--muted)]">
                <ImageWithFallback
                  src={p.imagen_url}
                  codigo={p.codigo}
                  alt={p.detalle ?? p.codigo}
                  fill
                  ancho={400}
                />
              </div>
              <div className="p-3">
                <p className="font-bold text-sm leading-tight line-clamp-2 min-h-10">{p.detalle ?? p.codigo}</p>
                {precioEditable ? (
                  <div className="mt-1 flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-[10px] uppercase tracking-wide text-[var(--body-subtle)]">Por menor</span>
                      <span className="text-lg font-extrabold text-[var(--heading)] tabular-nums">{formatCLP(Number(p.prcventa))}</span>
                    </div>
                    {puedeVenderMayor(p) ? (
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-[10px] uppercase tracking-wide text-[var(--body-subtle)]">Por mayor</span>
                        <span className="text-base font-extrabold text-[var(--heading)] tabular-nums">{formatCLP(Number(p.precio_mayor))}</span>
                      </div>
                    ) : (
                      <p className="text-[10px] text-[var(--body-subtle)]">Sin precio por mayor</p>
                    )}
                  </div>
                ) : (
                  <>
                    <p className="text-[10px] uppercase tracking-wide text-[var(--body-subtle)] mt-1">Por menor</p>
                    <p className="text-lg font-extrabold text-[var(--heading)]">{formatCLP(Number(p.prcventa))}</p>
                  </>
                )}
                <p className="text-xs text-[var(--body-subtle)]">stock {Number(p.saldo)}</p>
              </div>
            </button>
          ))}
        </div>
        {visibles.length === 0 && (
          <p className="text-sm text-[var(--body-subtle)]">Sin productos para &quot;{query}&quot;.</p>
        )}
      </div>

      {/* ─── Derecha: nota (desktop/tablet) ─── */}
      <aside className="hidden lg:flex flex-col bg-[var(--card)] border border-[var(--border)] rounded-card p-3 lg:sticky lg:top-20 lg:h-[calc(100dvh-11rem)] lg:overflow-hidden">
        {panelNota}
      </aside>

      {/* ─── Móvil: barra fija + nota en Sheet ─── */}
      <div className="lg:hidden fixed bottom-16 left-0 right-0 z-40 p-3 bg-[var(--card)]/95 backdrop-blur border-t border-[var(--border)]">
        <button
          type="button"
          data-testid="pos-barra-movil"
          onClick={() => setSheetOpen(true)}
          className="w-full h-12 rounded-full bg-[var(--primary)] text-primary-foreground font-black text-base px-6 flex items-center justify-between gap-2"
        >
          <span>{formatItems(items.reduce((s, i) => s + Number(i.unidades), 0))}</span>
          <span>{formatCLP(total)}</span>
          <span>COBRAR</span>
        </button>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetTrigger className="hidden" />
        <SheetContent side="right" className="w-full sm:max-w-md p-4 flex flex-col">
          <SheetHeader className="p-0">
            <SheetTitle className="text-lg font-extrabold">Venta en curso</SheetTitle>
          </SheetHeader>
          <div className="flex-1 min-h-0">{panelNota}</div>
        </SheetContent>
      </Sheet>

      <PosClienteDialog open={clienteOpen} onOpenChange={setClienteOpen} onSelect={elegirCliente} />

      <PosCobrarDialog
        open={cobrarOpen}
        onOpenChange={setCobrarOpen}
        notaId={notaId}
        saldoPendiente={Math.max(0, (saldoNota ?? total) - pagado)}
        usuarioId={session?.user?.id}
        onNuevaVenta={resetearVenta}
        onPagado={aplicado => setPagado(p => p + aplicado)}
      />

      <PosStockDialog aviso={stockAviso} onClose={cerrarStock} />
    </div>
  );
}

/** Precio unitario editable: escribe y Enter/blur confirma; inválido o Escape vuelve al anterior. */
function PrecioInput({ valor, codigo, disabled, onCommit, onDone }: {
  valor: number; codigo: string; disabled: boolean;
  onCommit: (n: number) => void; onDone: () => void;
}) {
  const [txt, setTxt] = useState(String(valor));
  const cancelarRef = useRef(false);
  const saltarBlurRef = useRef(false);
  const confirmar = () => {
    const n = Number(txt);
    if (n < 1 || n === valor) { setTxt(String(valor)); return; }
    onCommit(n);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      value={txt}
      disabled={disabled}
      data-testid={`pos-precio-${codigo}`}
      aria-label={`Precio unitario de ${codigo}`}
      onClick={(e) => e.stopPropagation()}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setTxt(e.target.value.replace(/\D/g, '').slice(0, 8))}
      onBlur={() => {
        if (saltarBlurRef.current) { saltarBlurRef.current = false; return; }
        if (cancelarRef.current) { cancelarRef.current = false; setTxt(String(valor)); return; }
        confirmar();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saltarBlurRef.current = true;
          confirmar();
          e.currentTarget.blur();
          saltarBlurRef.current = false;
          onDone();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelarRef.current = true;
          setTxt(String(valor));
          e.currentTarget.blur();
          onDone();
        }
      }}
      className="h-12 w-24 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 text-center text-base font-extrabold tabular-nums text-[var(--heading)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] lg:h-6 lg:w-16 lg:text-xs"
    />
  );
}

/** Cantidad editable: escribe y Enter/blur confirma; valor inválido vuelve al anterior. */
function CantidadInput({ valor, codigo, disabled, onCommit, onDone }: {
  valor: number; codigo: string; disabled: boolean;
  onCommit: (n: number) => void; onDone: () => void;
}) {
  const [txt, setTxt] = useState(String(valor));
  return (
    <input
      type="text"
      inputMode="numeric"
      value={txt}
      disabled={disabled}
      data-testid={`pos-cantidad-${codigo}`}
      aria-label={`Cantidad de ${codigo}`}
      onClick={(e) => e.stopPropagation()}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setTxt(e.target.value.replace(/\D/g, '').slice(0, 5))}
      onBlur={() => { const n = Number(txt); if (n >= 1) onCommit(n); else setTxt(String(valor)); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); onDone(); }
        else if (e.key === 'Escape') { setTxt(String(valor)); e.currentTarget.blur(); onDone(); }
      }}
      className="h-12 w-16 rounded-md border border-[var(--border)] bg-[var(--card)] text-center text-xl font-extrabold lg:h-6 lg:w-12 lg:text-sm"
    />
  );
}
