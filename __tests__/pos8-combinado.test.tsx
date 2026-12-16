/**
 * @jest-environment jsdom
 *
 * pos8 — combinación de los tres flags POS en true:
 * pos-arranque-limpio + pos-precio-editable + pos-aviso-stock.
 * Flujo real: nota guardada → aviso de venta pendiente → Retomar → editar
 * precio → COBRAR con el total nuevo. Además, subir cantidad más allá del
 * stock disponible abre el aviso de stock sin alterar la nota.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import flags from '@/config/feature-flags.json';
import { PosPage } from '@/app/(app)/pos/client_page';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() } }));
jest.mock('@/components/ImageWithFallback', () => ({ ImageWithFallback: () => null }));
jest.mock('@/config/feature-flags.json', () => require('@/__tests__/helpers/mockFlags').mockFlags({
  'pos-arranque-limpio': true,
  'pos-precio-editable': true,
  'pos-aviso-stock': true,
}));

const mockFlags = flags as unknown as Record<string, boolean>;

type Prod = {
  codigo: string; detalle: string; imagen_url: null; empresa_id: number;
  prcventa: number; precio_mayor: number | null; saldo: number; categoria: string | null;
};
type Linea = {
  id: string; codigo: string; descripcion: string; modalidad: string;
  unidades: number; precio: number; subtotal: number;
};

const GL1: Prod = { codigo: 'GL1', detalle: 'Producto A', imagen_url: null, empresa_id: 1, prcventa: 1000, precio_mayor: 800, saldo: 2, categoria: null };
const CATALOGO = [GL1];
const CUENTAS = [{ id: 1, nombre: 'Caja', activa: true, orden: 1 }];
const sesion = { user: { id: '1', rol: 'vendedor' } };

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

function lineaGL1(unidades = 2): Linea {
  return {
    id: 'it-1', codigo: 'GL1', descripcion: 'Producto A', modalidad: 'detalle',
    unidades, precio: 1000, subtotal: 1000 * unidades,
  };
}

/** Fake server: nota 77 guardada con GL1; el stock real de GL1 es 2. */
function servidor() {
  const state = {
    notaId: 77,
    items: [lineaGL1()],
    patches: [] as { itemId: string; body: Record<string, unknown> }[],
    gets: 0,
  };
  const total = () => state.items.reduce((s, i) => s + i.precio * i.unidades, 0);

  global.fetch = jest.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.startsWith('/api/productos?search=')) {
      const u = new URL(url, 'http://test');
      const q = (u.searchParams.get('search') ?? '').toLowerCase();
      const soloStock = u.searchParams.get('soloStock') === 'true';
      let lista = CATALOGO.filter(p => !q || p.codigo.toLowerCase().includes(q) || p.detalle.toLowerCase().includes(q));
      if (soloStock) lista = lista.filter(p => p.saldo > 0);
      return json({ data: lista });
    }
    if (url === '/api/categorias') return json([]);
    if (url === '/api/clientes?rut=66.666.666-6') return json({ data: [] });
    if (url === '/api/caja/cuentas?activas=true') return json({ data: CUENTAS });

    const itemMatch = url.match(/^\/api\/notas-venta\/(\d+)\/items\/([^/]+)$/);
    if (itemMatch && method === 'PATCH') {
      state.patches.push({ itemId: itemMatch[2], body });
      const item = state.items.find(i => i.id === itemMatch[2]);
      if (!item) return json({ error: 'No encontrada' }, 404);
      if (body.unidades !== undefined) {
        const nueva = Number(body.unidades);
        if (nueva > GL1.saldo) {
          return json({ error: 'Stock insuficiente', disponible: String(GL1.saldo), solicitado: String(nueva) }, 400);
        }
        item.unidades = nueva;
      }
      if (body.precio !== undefined) item.precio = Number(body.precio);
      item.subtotal = item.precio * item.unidades;
      return json({ ...item });
    }
    if (url === '/api/notas-venta' && method === 'POST') return json({ id: 55 });
    if (/^\/api\/notas-venta\/\d+\/items$/.test(url) && method === 'POST') {
      return json({ error: 'no usado en este flujo' }, 500);
    }
    const notaMatch = url.match(/^\/api\/notas-venta\/(\d+)$/);
    if (notaMatch && method === 'GET') {
      state.gets += 1;
      return json({
        id: state.notaId,
        usuario_id: '1',
        estado: 'activa',
        items: state.items.map(i => ({ ...i })),
        total: total(),
        total_pagado: 0,
        saldo_favor_aplicado: 0,
        saldo_pendiente: total(),
      });
    }
    return json({ error: 'no mockeado' }, 500);
  }) as any;
  return state;
}

async function retomarNotaGuardada() {
  localStorage.setItem('pos-nota-id:1', '77');
  render(<PosPage session={sesion} />);
  await screen.findByTestId('pos-aviso-venta-pendiente');
  expect(screen.queryByTestId('pos-linea-GL1')).toBeNull();
  fireEvent.click(screen.getByTestId('pos-retomar'));
  await screen.findByTestId('pos-linea-GL1');
  await screen.findByTestId('pos-producto-GL1');
}

async function editarPrecio(codigo: string, valor: string) {
  const input = screen.getByTestId(`pos-precio-${codigo}`) as HTMLInputElement;
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: valor } });
  fireEvent.blur(input);
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  global.confirm = jest.fn(() => true) as any;
  mockFlags['pos-arranque-limpio'] = true;
  mockFlags['pos-precio-editable'] = true;
  mockFlags['pos-aviso-stock'] = true;
});

describe('pos8-combinado — tres flags en true', () => {
  test('nota guardada → aviso → Retomar → editar precio → COBRAR con el total nuevo', async () => {
    const state = servidor();
    await retomarNotaGuardada();

    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
    await waitFor(() => expect(state.gets).toBeGreaterThanOrEqual(2));
    expect(screen.getByTestId('pos-total').textContent).toContain('$2.000');

    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$3.000'));
    expect(state.patches.some(p => p.body.precio === 1500)).toBe(true);
    expect((screen.getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('1500');

    fireEvent.click(screen.getByRole('button', { name: 'COBRAR' }));
    await screen.findByTestId('pos-cobrar');
    expect((screen.getByTestId('pos-monto') as HTMLInputElement).value).toBe('3000');
    expect(toast.error).not.toHaveBeenCalled();
  });

  test('subir cantidad por sobre el stock disponible abre el aviso de stock sin alterar la nota', async () => {
    const state = servidor();
    await retomarNotaGuardada();
    await waitFor(() => expect(state.gets).toBeGreaterThanOrEqual(2));

    fireEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Producto A' }));

    const panel = await screen.findByTestId('pos-stock-aviso');
    expect(within(panel).getByTestId('pos-stock-disponible').textContent).toBe('2');
    expect(within(panel).getByTestId('pos-stock-solicitado').textContent).toBe('3');
    expect((state.patches.at(-1)!.body as { unidades: number }).unidades).toBe(3);
    expect((screen.getByTestId('pos-cantidad-GL1') as HTMLInputElement).value).toBe('2');
    expect(screen.getByTestId('pos-total').textContent).toContain('$2.000');
    expect(toast.error).not.toHaveBeenCalled();

    fireEvent.click(within(panel).getByTestId('pos-stock-entendido'));
    await waitFor(() => expect(screen.queryByTestId('pos-stock-aviso')).toBeNull());
    expect((screen.getByTestId('pos-cantidad-GL1') as HTMLInputElement).value).toBe('2');
  });
});
