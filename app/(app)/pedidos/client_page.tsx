'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ChevronDown, ChevronUp, FileDown, MessageCircle, PackageCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmarCobroPedido } from '@/components/ConfirmarCobroPedido';
import { formatCLP } from '@/lib/utils';
import { formatFecha, formatFechaHora, normalizarFechaPostgres } from '@/lib/fechas';
import flags from '@/config/feature-flags.json';
import { ESTADO_LABEL, ENTREGA_LABEL } from '@/lib/pedidos/etiquetas';
import {
  construirPdfPedido,
  nombreArchivoPedido,
  descargarPdf,
  compartirPdfWhatsApp,
} from '@/lib/pdf-pedido';
import type { SessionProp } from '@/types';

interface PedidoItem {
  codigo: string;
  detalle: string | null;
  cantidad: number;
  modalidad: string;
  precio: number;
  subtotal: number | null;
  imagen_url?: string | null;
}

interface Pedido {
  id: string;
  cliente: { id: string | null; nombre: string | null; telefono: string | null };
  email_contacto: string | null;
  origen: string;
  estado: string;
  entrega_codigo: string | null;
  entrega_costo: number;
  direccion_entrega: string | null;
  total: number;
  created_at: string;
  mp_payment_id?: string | null;
  mp_fecha_pago?: string | null;
  mp_revision_motivo?: string | null;
  stock_reservado?: boolean | null;
  entregado_en?: string | null;
  entregado_por_nombre?: string | null;
  // N04d1: solo presentes para admin con el flag pedido-cobro-manual activo.
  metodo_pago?: string | null;
  caja_movimiento_id?: number | null;
  confirmacion?: { cuenta_id: number; referencia?: string | null } | null;
  mp_init_point?: string | null;
  items: PedidoItem[];
}

// 'productos' es el valor legado de la tienda online en la BD (migrations/034).
const ORIGEN_LABEL: Record<string, string> = {
  productos: 'Tienda online',
  catalogo: 'Catálogo',
};

function badgeClass(estado: string): string {
  if (estado === 'convertido' || estado === 'pagado') return 'bg-[var(--success-soft)] text-[var(--success)]';
  if (estado === 'descartado' || estado === 'expirado' || estado === 'rechazado') {
    return 'bg-[var(--muted)] text-[var(--body-subtle)]';
  }
  return 'bg-[var(--warning-soft)] text-[var(--warning)]';
}

function etiquetaCantidad(it: PedidoItem): string {
  const base = `${it.cantidad} unidad${it.cantidad !== 1 ? 'es' : ''}`;
  return it.modalidad === 'mayor' ? `${base} (por mayor)` : base;
}

// Re-exports para consumidores existentes (tests); la implementación vive en
// lib/fechas (normaliza el texto crudo de Postgres y fija zona Chile).
export { formatFecha, normalizarFechaPostgres };

// Solo convertido/pagado generan nota de venta; el resto no se entrega.
function esEntregable(p: Pedido): boolean {
  return (p.estado === 'convertido' || p.estado === 'pagado') && !p.entregado_en;
}

// M1: con el modo nuevo, un pedido pendiente y reservado sin método elegido
// también se puede cobrar. Sin rastro de Mercado Pago (el dinero pudo entrar
// por MP y el cobro manual duplicaría el ingreso).
function puedeConfirmarCobro(p: Pedido, permitirSinMetodo = false): boolean {
  if (p.metodo_pago === 'efectivo' || p.metodo_pago === 'transferencia') {
    return p.caja_movimiento_id == null
      && (p.estado === 'pendiente_pago' || p.estado === 'pagado' || p.estado === 'convertido');
  }
  // 'mercadopago' sin pago aprobado: el cliente tocó el link pero pagó por otra vía.
  return permitirSinMetodo
    && (p.metodo_pago == null ? !p.mp_init_point : p.metodo_pago === 'mercadopago')
    && p.estado === 'pendiente_pago'
    && p.stock_reservado === true
    && !p.mp_payment_id
    && p.caja_movimiento_id == null;
}

export function PedidosPage({ session }: { session: SessionProp }) {
  const router = useRouter();
  const cobroManual = flags['pedido-cobro-manual'] === true && session?.user?.rol === 'admin';
  const marcarPagado = flags['pedido-marcar-pagado'] === true && cobroManual;
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [convirtiendo, setConvirtiendo] = useState<string | null>(null);
  const [archivando, setArchivando] = useState<string | null>(null);
  const archivarHabilitado = flags['pedidos-archivar-expirados'] === true;
  const pdfHabilitado = flags['pedidos-pdf'] === true;
  const [pdfOcupado, setPdfOcupado] = useState<{ id: string; modo: 'pdf' | 'whatsapp' } | null>(null);
  const [soloRevision, setSoloRevision] = useState(false);
  const entregaHabilitada = flags['pedidos-entrega'] === true;
  const rol = session?.user?.rol;
  const [soloPorEntregar, setSoloPorEntregar] = useState(false);
  const [entregando, setEntregando] = useState<string | null>(null);
  const porEntregar = entregaHabilitada ? pedidos.filter(esEntregable).length : 0;
  const visibles = pedidos
    .filter((p) => !soloRevision
      || p.estado === 'revision' || p.estado === 'pagado_tardio' || Boolean(p.mp_revision_motivo))
    .filter((p) => !soloPorEntregar || esEntregable(p));

  const cargar = useCallback(async () => {
    try {
      const res = await fetch('/api/pedidos');
      if (!res.ok) throw new Error();
      const { data } = await res.json();
      setPedidos(data || []);
    } catch {
      toast.error('Error al cargar pedidos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function descartar(id: string) {
    try {
      const res = await fetch(`/api/pedidos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: 'descartado' }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? 'No se pudo descartar el pedido');
        return;
      }
      toast.success('Pedido descartado');
      setPedidos((prev) => prev.map((p) => (p.id === id ? { ...p, estado: 'descartado' } : p)));
    } catch {
      toast.error('Error de red');
    }
  }

  async function archivar(id: string) {
    if (archivando) return; // guard contra doble envío
    if (!window.confirm('¿Archivar este pedido expirado?')) return;
    setArchivando(id);
    try {
      const res = await fetch(`/api/pedidos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'archivar' }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? 'No se pudo archivar el pedido');
        return;
      }
      toast.success('Pedido archivado');
      setPedidos((prev) => prev.filter((p) => p.id !== id));
      await cargar();
    } catch {
      toast.error('Error de red');
    } finally {
      setArchivando(null);
    }
  }

  async function cambiarEntrega(p: Pedido, entregado: boolean) {
    if (entregando) return; // guard contra doble envío
    const pregunta = entregado
      ? '¿Confirmas que este pedido ya fue entregado al cliente?'
      : '¿Quitar la marca de entregado?';
    if (!window.confirm(pregunta)) return;
    setEntregando(p.id);
    try {
      const res = await fetch(`/api/pedidos/${p.id}/entrega`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entregado }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? 'No se pudo actualizar la entrega');
        return;
      }
      const data = body?.data;
      setPedidos((prev) => prev.map((x) => (x.id === p.id
        ? {
            ...x,
            entregado_en: data?.entregado_en ?? null,
            entregado_por_nombre: data?.entregado_por_nombre ?? null,
          }
        : x)));
      toast.success(entregado ? 'Pedido marcado como entregado' : 'Entrega desmarcada');
    } catch {
      toast.error('Error de red');
    } finally {
      setEntregando(null);
    }
  }

  async function convertir(id: string) {
    if (convirtiendo) return; // guard contra doble envío
    setConvirtiendo(id);
    try {
      const res = await fetch(`/api/pedidos/${id}/convertir`, { method: 'POST' });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? 'No se pudo convertir el pedido');
        return;
      }
      const { prenota_id, convertidos, fallidos } = body?.data ?? {};
      const total = convertidos?.length ?? 0;
      const base = `Nota de venta #${prenota_id} creada — ${total} producto${total !== 1 ? 's' : ''}`;
      if (fallidos?.length) {
        const codigos = fallidos.map((f: { codigo: string }) => f.codigo).join(', ');
        toast.warning(`${base}, sin stock: ${codigos}`);
      } else {
        toast.success(base);
      }
      router.push(`/notas-venta/${prenota_id}`);
    } catch {
      toast.error('Error de red');
    } finally {
      setConvirtiendo(null);
    }
  }

  async function generarPdf(p: Pedido, modo: 'pdf' | 'whatsapp') {
    if (pdfOcupado || p.items.length === 0) return; // guard contra doble envío
    setPdfOcupado({ id: p.id, modo });
    try {
      const doc = await construirPdfPedido(p);
      if (!doc) return;
      const filename = nombreArchivoPedido(p);
      if (modo === 'pdf') {
        descargarPdf(doc, filename);
      } else {
        await compartirPdfWhatsApp(doc, filename, `Pedido ${p.id.slice(0, 8).toUpperCase()}`);
      }
    } finally {
      setPdfOcupado(null);
    }
  }

  return (
    <div className="flex flex-col gap-6 fade-in zoom-in-95 duration-200">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Pedidos</h1>
        <p className="text-[var(--body)] mt-1">Pedidos recibidos desde la tienda online y los catálogos</p>
        <Button
          variant={soloRevision ? 'default' : 'outline'}
          size="sm"
          className="mt-3"
          onClick={() => setSoloRevision((v) => !v)}
        >
          Requieren revisión
        </Button>
        {entregaHabilitada && (
          <Button
            variant={soloPorEntregar ? 'default' : 'outline'}
            size="sm"
            className="mt-3 ml-2"
            onClick={() => setSoloPorEntregar((v) => !v)}
          >
            Por entregar ({porEntregar})
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex flex-col gap-3 animate-pulse">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-20 bg-[var(--muted)] rounded-card" />
          ))}
        </div>
      ) : pedidos.length === 0 ? (
        <div className="border rounded-card p-8 bg-[var(--card)] shadow-sm text-center text-[var(--body-subtle)]">
          No hay pedidos
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visibles.map((p) => (
            <div key={p.id} className="border rounded-card bg-[var(--card)] shadow-sm">
              <button
                onClick={() => toggle(p.id)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[var(--heading)] truncate">
                    {p.cliente?.nombre || 'Sin nombre'}
                  </div>
                  <div className="text-xs text-[var(--body-subtle)]">
                    {p.cliente?.telefono || 'Sin teléfono'} · {formatFecha(p.created_at)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badgeClass(p.estado)}`}>
                    {ESTADO_LABEL[p.estado] ?? p.estado}
                  </span>
                  {entregaHabilitada && p.entregado_en && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[var(--success-soft)] text-[var(--success)]">
                      Entregado
                    </span>
                  )}
                  {expanded.has(p.id) ? (
                    <ChevronUp className="w-4 h-4 text-[var(--body-subtle)]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--body-subtle)]" />
                  )}
                </div>
              </button>

              {expanded.has(p.id) && (
                <div className="border-t border-border px-4 py-3 flex flex-col gap-3">
                  <div className="text-sm text-[var(--body)] flex flex-col gap-0.5">
                    <span>{p.email_contacto || 'Sin email'}</span>
                    <span>
                      {p.entrega_codigo
                        ? ENTREGA_LABEL[p.entrega_codigo] ?? p.entrega_codigo
                        : 'Sin entrega'}
                      {p.direccion_entrega ? ` · ${p.direccion_entrega}` : ''}
                    </span>
                    <span>Origen: {ORIGEN_LABEL[p.origen] ?? p.origen}</span>
                    {entregaHabilitada && p.entregado_en && (
                      <span className="text-[var(--success)]">
                        Entregado el {formatFechaHora(p.entregado_en)}
                        {p.entregado_por_nombre ? ` por ${p.entregado_por_nombre}` : ''}
                      </span>
                    )}
                    {p.metodo_pago && (
                      <span>Medio de pago: {({ efectivo: 'Efectivo', transferencia: 'Transferencia', mercadopago: 'Mercado Pago' } as Record<string, string>)[p.metodo_pago] ?? p.metodo_pago}</span>
                    )}
                  </div>
                  {(p.mp_payment_id || p.mp_revision_motivo) && (
                    <div className="text-sm text-[var(--body)] flex flex-col gap-0.5">
                      {p.mp_payment_id && (
                        <span>
                          Pago MP #{p.mp_payment_id}
                          {p.mp_fecha_pago ? ` · ${formatFecha(p.mp_fecha_pago)}` : ''}
                        </span>
                      )}
                      {p.mp_revision_motivo && (
                        <span className="text-[var(--warning)]">Revisión: {p.mp_revision_motivo}</span>
                      )}
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    {p.items.map((it, i) => (
                      <div key={i} className="flex justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <span className="font-mono text-xs text-[var(--body-subtle)]">{it.codigo}</span>
                          <div className="text-[var(--heading)] truncate">{it.detalle}</div>
                        </div>
                        <div className="text-right text-[var(--body)] shrink-0">
                          <div>{etiquetaCantidad(it)}</div>
                          <div className="text-xs text-[var(--body-subtle)]">
                            {formatCLP(it.subtotal ?? it.precio * it.cantidad)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-1 pt-2 border-t border-border text-sm">
                    <span className="text-[var(--body)]">Entrega: {formatCLP(p.entrega_costo)}</span>
                    <span className="font-semibold">Total: {formatCLP(p.total)}</span>
                  </div>
                  {entregaHabilitada && esEntregable(p) && (
                    <div className="self-end">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={entregando === p.id}
                        onClick={() => cambiarEntrega(p, true)}
                      >
                        <PackageCheck className="w-4 h-4 mr-1" />
                        {entregando === p.id ? 'Guardando...' : 'Marcar entregado'}
                      </Button>
                    </div>
                  )}
                  {entregaHabilitada && p.entregado_en && rol === 'admin' && (
                    <div className="self-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={entregando === p.id}
                        onClick={() => cambiarEntrega(p, false)}
                      >
                        {entregando === p.id ? 'Guardando...' : 'Quitar entregado'}
                      </Button>
                    </div>
                  )}
                  {pdfHabilitado && (
                    <div className="flex flex-wrap gap-2 self-end">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pdfOcupado?.id === p.id || p.items.length === 0}
                        onClick={() => generarPdf(p, 'pdf')}
                      >
                        <FileDown className="w-4 h-4 mr-1" />
                        {pdfOcupado?.id === p.id && pdfOcupado.modo === 'pdf'
                          ? 'Generando PDF...'
                          : 'Imprimir PDF'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pdfOcupado?.id === p.id || p.items.length === 0}
                        onClick={() => generarPdf(p, 'whatsapp')}
                      >
                        <MessageCircle className="w-4 h-4 mr-1" />
                        {pdfOcupado?.id === p.id && pdfOcupado.modo === 'whatsapp'
                          ? 'Enviando...'
                          : 'Enviar por WhatsApp'}
                      </Button>
                    </div>
                  )}
                  {cobroManual && puedeConfirmarCobro(p, marcarPagado) && (
                    <div className="self-end">
                      <ConfirmarCobroPedido
                        pedidoId={p.id}
                        monto={p.total}
                        metodo={p.metodo_pago === 'efectivo' || p.metodo_pago === 'transferencia'
                          ? p.metodo_pago
                          : null}
                        etiqueta={marcarPagado && p.metodo_pago !== 'efectivo' && p.metodo_pago !== 'transferencia' ? 'Marcar como pagado' : undefined}
                        confirmacion={p.confirmacion
                          ? { ...p.confirmacion, referencia: p.confirmacion.referencia ?? undefined }
                          : undefined}
                        onConfirmado={() => {
                          toast.success('Cobro confirmado');
                          cargar();
                        }}
                      />
                    </div>
                  )}
                  {archivarHabilitado && p.estado === 'expirado' && p.stock_reservado !== true && !p.mp_revision_motivo && (
                    <div className="self-end">
                      <Button variant="outline" size="sm" disabled={archivando === p.id} onClick={() => archivar(p.id)}>
                        Archivar
                      </Button>
                    </div>
                  )}
                  {p.estado === 'pendiente' && (
                    <div className="flex gap-2 self-end">
                      <Button variant="outline" size="sm" onClick={() => descartar(p.id)}>
                        Descartar
                      </Button>
                      <Button
                        variant="default"
                        size="sm"
                        disabled={convirtiendo === p.id}
                        onClick={() => convertir(p.id)}
                      >
                        {convirtiendo === p.id ? 'Convirtiendo…' : 'Convertir a nota de venta'}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
