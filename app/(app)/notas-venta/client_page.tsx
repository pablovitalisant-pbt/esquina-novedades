'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import flags from '@/config/feature-flags.json';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FileText, PlusCircle, Trash2, ExternalLink, DollarSign } from 'lucide-react';
import { toast } from 'sonner';
import { PagarNotaDialog } from '@/components/PagarNotaDialog';
import { formatCLP, formatSaldoPendiente } from '@/lib/utils';
import { claveSantiago, agruparPorDia, formatFecha } from '@/lib/fechas';
import type { SessionProp } from '@/types';

const etiquetaTipo = (tipo: string) =>
  ({ mayor: 'POR MAYOR', menor: 'POR MENOR', mixta: 'MIXTA' } as Record<string, string>)[tipo] ?? tipo.toUpperCase();

type Prenota = {
  id: number;
  titulo: string;
  created_at: string;
  nombre_cliente: string | null;
  tipo_documento: string | null;
  total?: number;
  total_pagado?: number;
  saldo_pendiente?: number;
  estado?: string;
  tipo?: string | null;
};

export function PrenotasPage({ session }: { session: SessionProp }) {
  const router = useRouter();
  const rol = session?.user?.rol;

  const [prenotas, setPrenotas] = useState<Prenota[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [pagarNotaId, setPagarNotaId] = useState<number | null>(null);
  // Reloj solo tras hidratar (BUG-009): nunca en el render de servidor.
  const [hoyClave, setHoyClave] = useState<string | null>(null);

  const fetchPrenotas = async (showLoader = true) => {
    if (showLoader) setLoading(true);
    try {
      const res = await fetch('/api/notas-venta');
      if (res.ok) {
        const { data } = await res.json();
        const sorted = (data || []).sort((a: Prenota, b: Prenota) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
        setPrenotas(sorted);
      } else {
        toast.error('Error cargando notas de venta');
      }
    } catch {
      toast.error('Error cargando nota de ventas');
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  useEffect(() => {
    fetchPrenotas();
  }, []);

  useEffect(() => {
    setHoyClave(claveSantiago(new Date()));
  }, []);

  const handleCrear = async () => {
    setCreating(true);
    try {
      const res = await fetch('/api/notas-venta', { method: 'POST' });
      if (!res.ok) {
        toast.error('No se pudo crear la nota de venta');
        return;
      }
      const data = await res.json();

      router.push(`/notas-venta/${data.id}`);
    } catch {
      toast.error('No se pudo crear la nota de venta');
    } finally {
      setCreating(false);
    }
  };

  const handleEliminar = async (id: number) => {
    if (!confirm('¿Anular esta nota de venta?')) return;
    try {
      const res = await fetch(`/api/notas-venta/${id}`, { method: 'DELETE' });
      if (res.status === 409) {
        const body = await res.json();
        toast.error(body.mensaje, {
          action: { label: 'Ir a reembolsar', onClick: () => router.push(`/notas-venta/${id}`) },
          duration: 8000,
        });
        return;
      }
      if (!res.ok) {
        toast.error('No se pudo anular');
        return;
      }
      setPrenotas(prev => prev.filter(p => p.id !== id));
      toast.success('Nota anulada');
    } catch {
      toast.error('No se pudo anular');
    }
  };

  // Filtro por cliente: sin tildes ni mayúsculas.
  const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = norm(busqueda.trim());
  const filtradas = q ? prenotas.filter(n => norm(n.nombre_cliente ?? '').includes(q)) : prenotas;

  const porDia = (flags as Record<string, boolean>)['notas-venta-por-dia'] === true;
  const grupos = porDia && hoyClave
    ? agruparPorDia(filtradas, hoyClave)
    : [{ clave: 'todas', etiqueta: '', activas: filtradas.length, total: 0, notas: filtradas }];

  return (
    <div className="flex flex-col gap-6 fade-in zoom-in-95 duration-200">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Notas de Venta</h1>
          <p className="text-[var(--body)] mt-1">Borradores de venta para preparar cotizaciones y seguimiento</p>
        </div>
        <Button variant="brand" onClick={handleCrear} disabled={creating}>
          <PlusCircle className="w-5 h-5 mr-2" />
          {creating ? 'Creando...' : 'Nueva Nota de Venta'}
        </Button>
      </div>

      <input
        type="search"
        value={busqueda}
        onChange={e => setBusqueda(e.target.value)}
        placeholder="Buscar por cliente…"
        aria-label="Buscar notas por cliente"
        className="h-12 w-full rounded-full border border-[var(--border)] bg-[var(--card)] px-5 text-base focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
      />

      {loading ? (
        <div className="flex flex-col gap-3 animate-pulse">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-24 bg-[var(--muted)] rounded-card" />
          ))}
        </div>
      ) : filtradas.length === 0 ? (
        <div className="border rounded-card p-8 bg-[var(--card)] shadow-sm text-center text-[var(--body-subtle)]">
          {prenotas.length === 0 ? 'No hay notas de venta' : 'Ningún cliente coincide con la búsqueda'}
        </div>
      ) : (
        <div className={porDia ? 'flex flex-col gap-6 pb-12' : 'flex flex-col gap-3 pb-12'}>
          {grupos.map(grupo => (
            <section key={grupo.clave} className="flex flex-col gap-3">
              {porDia && grupo.etiqueta && (
                <h2
                  data-testid={`dia-${grupo.clave}`}
                  className="text-sm font-semibold text-[var(--body)] border-b border-[var(--border)] pb-2 break-words"
                >
                  {grupo.etiqueta} · {grupo.activas} {grupo.activas === 1 ? 'nota' : 'notas'} · {formatCLP(grupo.total)}
                </h2>
              )}
              {grupo.notas.map(prenota => (
                <div
                  key={prenota.id}
                  data-testid={`nota-row-${prenota.id}`}
                  className="bg-[var(--card)] border rounded-card p-4 shadow-sm flex items-start justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[var(--primary)] flex-shrink-0" />
                      <p className="font-bold text-base truncate">{prenota.titulo}</p>
                      {prenota.tipo_documento && (
                        <Badge variant="secondary" className="text-[10px]">
                          {prenota.tipo_documento}
                        </Badge>
                      )}
                      {(flags as Record<string, boolean>)['notas-venta-modalidad'] === true && prenota.tipo && (
                        <Badge variant="secondary" className="text-[10px]">
                          {etiquetaTipo(prenota.tipo)}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-[var(--body-subtle)] mt-1">{formatFecha(prenota.created_at)}</p>
                    {prenota.nombre_cliente && (
                      <p className="text-sm text-[var(--body)] mt-2">{prenota.nombre_cliente}</p>
                    )}
                    {prenota.total !== undefined && (
                      <>
                        <p className="text-sm font-semibold text-[var(--heading)] mt-1">
                          Total: {formatCLP(prenota.total)}
                        </p>
                        {formatSaldoPendiente(prenota.total_pagado, prenota.saldo_pendiente) && (
                          <p className="text-sm font-semibold text-[var(--destructive)] mt-0.5">
                            Pendiente: {formatSaldoPendiente(prenota.total_pagado, prenota.saldo_pendiente)}
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap justify-end">
                    {prenota.saldo_pendiente != null && prenota.saldo_pendiente > 0.005 && prenota.estado !== 'anulada' && (
                      <Button
                        size="sm"
                        variant="success"
                        className="text-xs"
                        onClick={() => setPagarNotaId(prenota.id)}
                      >
                        <DollarSign className="w-3 h-3 mr-1" /> Pagar
                      </Button>
                    )}
                    <Link
                      href={`/notas-venta/${prenota.id}`}
                      className={buttonVariants({ size: 'sm', variant: 'outline', className: 'text-xs' })}
                    >
                      <ExternalLink className="w-3 h-3 mr-1" /> Abrir
                    </Link>
                    {rol === 'admin' && (
                      <Button
                        variant="destructive" size="sm"
                        onClick={() => handleEliminar(prenota.id)}
                      >
                        <Trash2 className="w-3 h-3 mr-1" /> Anular
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}

      {pagarNotaId != null && (
        <PagarNotaDialog
          notaId={pagarNotaId}
          saldoPendiente={prenotas.find(n => n.id === pagarNotaId)?.saldo_pendiente ?? 0}
          open={pagarNotaId != null}
          onOpenChange={(open) => { if (!open) setPagarNotaId(null); }}
          onSuccess={() => { setPagarNotaId(null); fetchPrenotas(false); }}
        />
      )}
    </div>
  );
}
