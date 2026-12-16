/**
 * @jest-environment jsdom
 *
 * Fase B — pos6-precios con flag ON.
 * El vendedor edita el precio unitario de una línea (solo esa nota); la
 * modalidad MENOR/MAYOR sigue mandando precio registrado; la cantidad
 * conserva el precio editado; COBRAR usa el total nuevo y nunca abre con el
 * total viejo mientras hay un PATCH en vuelo; el saldo pendiente resta el
 * abono una sola vez; la tarjeta muestra precio menor/mayor.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import flags from '@/config/feature-flags.json';
import { PosPage } from '@/app/(app)/pos/client_page';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() } }));
jest.mock('@/components/ImageWithFallback', () => ({ ImageWithFallback: () => null }));
jest.mock('@/config/feature-flags.json', () => require('@/__tests__/helpers/mockFlags').mockFlags({
  'pos-arranque-limpio': false,
  'pos-precio-editable': true,
  'pos-aviso-stock': false,
}));

const mockFlags = flags as unknown as Record<string, boolean>;

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const sesion = { user: { id: '1', rol: 'vendedor' } };

type Prod = {
  codigo: string;
  detalle: string;
  imagen_url: null;
  empresa_id: number;
  prcventa: number | string;
  precio_mayor: number | string | null;
  saldo: number;
  categoria: string | null;
};
type Linea = { id: string; codigo: string; descripcion: string; modalidad: string; unidades: number; precio: number; subtotal: number };

const GL1: Prod = { codigo: 'GL1', detalle: 'Producto A', imagen_url: null, empresa_id: 1, prcventa: 1000, precio_mayor: 800, saldo: 10, categoria: null };
const GL2: Prod = { codigo: 'GL2', detalle: 'Producto B', imagen_url: null, empresa_id: 1, prcventa: 500, precio_mayor: null, saldo: 5, categoria: null };
const GL3: Prod = { codigo: 'GL3', detalle: 'Producto C', imagen_url: null, empresa_id: 1, prcventa: '1500', precio_mayor: 1200, saldo: 4, categoria: null };
const GL4: Prod = { codigo: 'GL4', detalle: 'Producto D', imagen_url: null, empresa_id: 1, prcventa: 900, precio_mayor: 0, saldo: 3, categoria: null };
const CATALOGO = [GL1, GL2, GL3, GL4];
const CUENTAS = [{ id: 1, nombre: 'Caja Efectivo', activa: true, orden: 1 }];

const lineaGL1 = (): Linea => ({
  id: 'it-1', codigo: 'GL1', descripcion: 'Producto A', modalidad: 'detalle', unidades: 1, precio: 1000, subtotal: 1000,
});

function precioRegistrado(prod: Prod, modalidad: string): number {
  if (modalidad === 'mayor' && prod.precio_mayor != null) {
    const m = Number(prod.precio_mayor);
    if (Number.isInteger(m) && m > 0) return m;
  }
  return Number(prod.prcventa);
}

function servidor(opts?: { items?: Linea[]; totalPagado?: number }) {
  const state = {
    notaId: 77,
    items: (opts?.items ?? [lineaGL1()]).map(i => ({ ...i })),
    totalPagado: opts?.totalPagado ?? 0,
    patches: [] as { itemId: string; body: Record<string, unknown> }[],
    pagos: [] as Record<string, unknown>[],
    gets: 0,
    productosCalls: 0,
    fallaGet: false,
    patchGate: null as Promise<void> | null,
  };
  const total = () => state.items.reduce((s, i) => s + i.precio * i.unidades, 0);
  const nota = () => ({
    id: state.notaId,
    usuario_id: '1',
    estado: 'activa',
    items: state.items.map(i => ({ ...i, subtotal: i.precio * i.unidades })),
    total: total(),
    total_pagado: state.totalPagado,
    saldo_favor_aplicado: 0,
    saldo_pendiente: Math.max(0, total() - state.totalPagado),
  });

  global.fetch = jest.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.startsWith('/api/productos?search=')) {
      state.productosCalls += 1;
      const q = decodeURIComponent(url.split('search=')[1].split('&')[0]).toLowerCase();
      const lista = CATALOGO.filter(p => !q || p.codigo.toLowerCase().includes(q) || p.detalle.toLowerCase().includes(q));
      return json({ data: lista });
    }
    if (url === '/api/categorias') return json([]);
    if (url === '/api/clientes?rut=66.666.666-6') return json({ data: [] });
    if (url === '/api/notas-venta' && method === 'POST') return json({ id: 55 });
    if (url === '/api/caja/cuentas?activas=true') return json({ data: CUENTAS });

    const itemsMatch = url.match(/^\/api\/notas-venta\/(\d+)\/items$/);
    if (itemsMatch && method === 'POST') {
      const prod = CATALOGO.find(p => p.codigo === body.codigo)!;
      const precio = precioRegistrado(prod, body.modalidad);
      const nueva: Linea = {
        id: `it-${state.items.length + 1}`,
        codigo: body.codigo,
        descripcion: prod.detalle,
        modalidad: body.modalidad,
        unidades: body.unidades,
        precio,
        subtotal: precio * body.unidades,
      };
      state.items.push(nueva);
      return json(nueva);
    }

    const itemMatch = url.match(/^\/api\/notas-venta\/(\d+)\/items\/([^/]+)$/);
    if (itemMatch && method === 'PATCH') {
      if (state.patchGate) await state.patchGate;
      state.patches.push({ itemId: itemMatch[2], body });
      const item = state.items.find(i => i.id === itemMatch[2]);
      if (!item) return json({ error: 'No encontrada' }, 404);
      const prod = CATALOGO.find(p => p.codigo === item.codigo);
      if (body.modalidad !== undefined) {
        item.modalidad = String(body.modalidad);
        if (prod) item.precio = precioRegistrado(prod, item.modalidad);
      }
      if (body.precio !== undefined) item.precio = Number(body.precio);
      if (body.unidades !== undefined) item.unidades = Number(body.unidades);
      item.subtotal = item.precio * item.unidades;
      return json({ ...item });
    }
    if (itemMatch && method === 'DELETE') {
      state.items = state.items.filter(i => i.id !== itemMatch[2]);
      return json({ ok: true });
    }

    const pagarMatch = url.match(/^\/api\/notas-venta\/(\d+)\/pagar$/);
    if (pagarMatch && method === 'POST') {
      state.pagos.push(body);
      state.totalPagado += Number(body.monto ?? 0);
      return json({
        monto_aplicado: Number(body.monto ?? 0),
        saldo_pendiente_restante: Math.max(0, total() - state.totalPagado),
      });
    }

    const notaMatch = url.match(/^\/api\/notas-venta\/(\d+)$/);
    if (notaMatch && method === 'GET') {
      state.gets += 1;
      if (state.fallaGet) return json({ error: 'error' }, 500);
      return json(nota());
    }
    return json({ error: 'no mockeado' }, 500);
  }) as any;
  return state;
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('pos-nota-id:1', '77');
  global.confirm = jest.fn(() => true) as any;
  mockFlags['pos-arranque-limpio'] = false;
  mockFlags['pos-precio-editable'] = true;
  mockFlags['pos-aviso-stock'] = false;
});

async function abrirNota(state: ReturnType<typeof servidor>) {
  render(<PosPage session={sesion} />);
  await screen.findByTestId('pos-linea-GL1');
  await screen.findByTestId('pos-producto-GL1');
  await waitFor(() => expect(state.gets).toBeGreaterThanOrEqual(1));
  const input = screen.getByTestId('pos-precio-GL1') as HTMLInputElement;
  expect(input.value).toBe('1000');
  return input;
}

async function editarPrecio(codigo: string, valor: string) {
  const input = screen.getByTestId(`pos-precio-${codigo}`) as HTMLInputElement;
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: valor } });
  fireEvent.blur(input);
}

describe('pos6 — precio unitario editable', () => {
  test('editar envía PATCH { precio: número entero } y actualiza línea y total sin tocar /api/productos', async () => {
    const state = servidor();
    await abrirNota(state);
    const llamadasProductos = state.productosCalls;

    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(state.patches).toHaveLength(1));

    const { body } = state.patches[0];
    expect(Object.keys(body)).toEqual(['precio']);
    expect(typeof body.precio).toBe('number');
    expect(Number.isInteger(body.precio)).toBe(true);
    expect(body.precio).toBe(1500);
    expect(body.precio as number).toBeGreaterThanOrEqual(1);

    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));
    const linea = screen.getByTestId('pos-linea-GL1');
    expect((within(linea).getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('1500');
    expect(linea.textContent).toMatch(/\$1\.500/);
    expect(state.productosCalls).toBe(llamadasProductos);
  });

  test('el campo de precio se ve editable (borde visible)', async () => {
    const state = servidor();
    const input = await abrirNota(state);
    expect(input.className).toMatch(/border-\[var\(--border\)\]/);
    expect(input.className).not.toMatch(/border-transparent/);
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('aria-label')).toBe('Precio unitario de GL1');
  });

  test.each([
    ['cero', '0'],
    ['vacío', ''],
    ['sin dígitos', 'abc'],
    ['igual al actual', '1000'],
  ])('%s: revierte sin PATCH', async (_caso, valor) => {
    const state = servidor();
    await abrirNota(state);

    await editarPrecio('GL1', valor);
    await new Promise(r => setTimeout(r, 20));

    expect(state.patches).toHaveLength(0);
    expect((screen.getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('1000');
    expect(screen.getByTestId('pos-total').textContent).toContain('$1.000');
  });

  test('Enter confirma el precio editado', async () => {
    const state = servidor();
    const input = await abrirNota(state);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1800' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(state.patches).toHaveLength(1));
    expect(state.patches[0].body).toEqual({ precio: 1800 });
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.800'));
  });

  test('Escape revierte sin PATCH', async () => {
    const state = servidor();
    const input = await abrirNota(state);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1800' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    await new Promise(r => setTimeout(r, 20));

    expect(state.patches).toHaveLength(0);
    expect((screen.getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('1000');
  });

  test('MENOR → MAYOR → MENOR recarga el precio registrado y no envía precio', async () => {
    const state = servidor();
    await abrirNota(state);
    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(state.patches).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));

    const toggle = () => screen.getByRole('button', { name: 'Alternar precio por menor o por mayor' });
    fireEvent.click(toggle());
    await waitFor(() => expect(state.patches).toHaveLength(2));
    expect(state.patches[1].body).toEqual({ modalidad: 'mayor' });
    await waitFor(() => expect((screen.getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('800'));
    expect(screen.getByTestId('pos-total').textContent).toContain('$800');

    fireEvent.click(toggle());
    await waitFor(() => expect(state.patches).toHaveLength(3));
    expect(state.patches[2].body).toEqual({ modalidad: 'detalle' });
    await waitFor(() => expect((screen.getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('1000'));
    expect(screen.getByTestId('pos-total').textContent).toContain('$1.000');
  });

  test('cantidad (+, -, input, repetir producto) conserva el precio editado y envía solo unidades', async () => {
    const state = servidor();
    await abrirNota(state);
    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(state.patches).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));

    // +
    fireEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Producto A' }));
    await waitFor(() => expect(state.patches).toHaveLength(2));
    expect(state.patches[1].body).toEqual({ unidades: 2 });
    await waitFor(() => expect((screen.getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('1500'));
    expect(screen.getByTestId('pos-total').textContent).toContain('$3.000');

    // -
    fireEvent.click(screen.getByRole('button', { name: 'Quitar una unidad de Producto A' }));
    await waitFor(() => expect(state.patches).toHaveLength(3));
    expect(state.patches[2].body).toEqual({ unidades: 1 });
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));

    // CantidadInput
    const cantidad = screen.getByTestId('pos-cantidad-GL1');
    fireEvent.focus(cantidad);
    fireEvent.change(cantidad, { target: { value: '4' } });
    fireEvent.blur(cantidad);
    await waitFor(() => expect(state.patches).toHaveLength(4));
    expect(state.patches[3].body).toEqual({ unidades: 4 });
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$6.000'));

    // repetir producto desde la tarjeta
    fireEvent.click(screen.getByTestId('pos-producto-GL1'));
    await waitFor(() => expect(state.patches).toHaveLength(5));
    expect(state.patches[4].body).toEqual({ unidades: 5 });
    await waitFor(() => expect((screen.getByTestId('pos-precio-GL1') as HTMLInputElement).value).toBe('1500'));
    expect(screen.getByTestId('pos-total').textContent).toContain('$7.500');
  });

  test('COBRAR después de editar usa el total nuevo', async () => {
    const state = servidor();
    await abrirNota(state);
    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));

    fireEvent.click(screen.getByRole('button', { name: 'COBRAR' }));
    await screen.findByTestId('pos-cobrar');
    expect((screen.getByTestId('pos-monto') as HTMLInputElement).value).toBe('1500');
  });

  test('pago parcial + edición: el saldo pendiente resta el abono una sola vez', async () => {
    const state = servidor();
    await abrirNota(state);

    // Abono de 400 sobre total 1.000
    fireEvent.click(screen.getByRole('button', { name: 'COBRAR' }));
    await screen.findByTestId('pos-cobrar');
    await waitFor(() => expect((screen.getByTestId('pos-cuenta') as HTMLSelectElement).value).toBe('1'));
    fireEvent.change(screen.getByTestId('pos-monto'), { target: { value: '400' } });
    fireEvent.click(screen.getByTestId('pos-confirmar'));
    await screen.findByTestId('pos-cobro-aplicado');
    expect(state.totalPagado).toBe(400);

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('pos-cobrar')).toBeNull());

    // Editar precio a 1.500: el servidor devuelve saldo 1.500 - 400 = 1.100
    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));
    await waitFor(() => expect(state.gets).toBeGreaterThanOrEqual(2));

    fireEvent.click(screen.getByRole('button', { name: 'COBRAR' }));
    await screen.findByTestId('pos-cobrar');
    expect((screen.getByTestId('pos-monto') as HTMLInputElement).value).toBe('1100');
  });

  test('si la recarga de la nota falla, avisa y no permite cobrar un saldo obsoleto', async () => {
    const state = servidor();
    await abrirNota(state);
    state.fallaGet = true;

    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(state.patches).toHaveLength(1));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo cargar la nota'));
    await screen.findByTestId('pos-saldo-desconocido');

    fireEvent.click(screen.getByRole('button', { name: 'COBRAR' }));
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId('pos-cobrar')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/No se pudo actualizar/));
  });

  test('el precio editado se ve claro en la venta móvil (Sheet)', async () => {
    const state = servidor();
    await abrirNota(state);
    await editarPrecio('GL1', '1500');
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));

    fireEvent.click(screen.getByTestId('pos-barra-movil'));
    const sheet = await screen.findByRole('dialog');
    const input = within(sheet).getByTestId('pos-precio-GL1') as HTMLInputElement;
    expect(input.value).toBe('1500');
    expect(input.className).toMatch(/border-\[var\(--border\)\]/);
    expect(input.className).not.toMatch(/border-transparent/);
    expect(within(sheet).getByTestId('pos-total').textContent).toContain('$1.500');
    expect(within(sheet).getByTestId('pos-linea-GL1').textContent).toMatch(/\$1\.500/);
  });

  test('tarjeta muestra precio por menor y por mayor solo si puede vender mayor; tolera strings', async () => {
    servidor();
    render(<PosPage session={sesion} />);
    await screen.findByTestId('pos-producto-GL1');

    const c1 = screen.getByTestId('pos-producto-GL1');
    expect(within(c1).getByText('Por menor')).toBeTruthy();
    expect(within(c1).getByText('$1.000')).toBeTruthy();
    expect(within(c1).getByText('Por mayor')).toBeTruthy();
    expect(within(c1).getByText('$800')).toBeTruthy();

    const c2 = screen.getByTestId('pos-producto-GL2');
    expect(within(c2).getByText('$500')).toBeTruthy();
    expect(within(c2).getByText('Sin precio por mayor')).toBeTruthy();
    expect(within(c2).queryByText('Por mayor')).toBeNull();

    const c3 = screen.getByTestId('pos-producto-GL3');
    expect(within(c3).getByText('$1.500')).toBeTruthy();
    expect(within(c3).getByText('Por mayor')).toBeTruthy();
    expect(within(c3).getByText('$1.200')).toBeTruthy();

    const c4 = screen.getByTestId('pos-producto-GL4');
    expect(within(c4).getByText('$900')).toBeTruthy();
    expect(within(c4).getByText('Sin precio por mayor')).toBeTruthy();
    expect(within(c4).queryByText('Por mayor')).toBeNull();

    // La tarjeta sigue agregando en modalidad detalle.
    fireEvent.click(c1);
    await waitFor(() => expect(screen.getByTestId('pos-linea-GL1')).toBeTruthy());
  });
});

describe('pos6 — COBRAR nunca abre con el total viejo mientras hay un PATCH en vuelo', () => {
  function conGate() {
    let soltar!: () => void;
    const gate = new Promise<void>(res => { soltar = res; });
    const state = servidor();
    state.patchGate = gate;
    return { state, soltar };
  }

  test('blur + click en COBRAR no abre con el total viejo; al resolver abre con el nuevo', async () => {
    const { state, soltar } = conGate();
    await abrirNota(state);

    await editarPrecio('GL1', '1500');
    fireEvent.click(screen.getByRole('button', { name: 'COBRAR' }));

    expect(screen.queryByTestId('pos-cobrar')).toBeNull();

    soltar();
    await waitFor(() => expect(state.patches).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('pos-total').textContent).toContain('$1.500'));
    await waitFor(() => expect((screen.getByRole('button', { name: 'COBRAR' }) as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(screen.getByRole('button', { name: 'COBRAR' }));
    await screen.findByTestId('pos-cobrar');
    expect((screen.getByTestId('pos-monto') as HTMLInputElement).value).toBe('1500');
  });

  test('blur + F9 no abre con el total viejo', async () => {
    const { state, soltar } = conGate();
    await abrirNota(state);

    await editarPrecio('GL1', '1500');
    fireEvent.keyDown(window, { key: 'F9' });
    expect(screen.queryByTestId('pos-cobrar')).toBeNull();

    // Aunque se libere el gate, el atajo ya fue ignorado: no abrió.
    soltar();
    await waitFor(() => expect(state.patches).toHaveLength(1));
    expect(screen.queryByTestId('pos-cobrar')).toBeNull();
  });

  test('blur + Ctrl+Enter no abre con el total viejo', async () => {
    const { state, soltar } = conGate();
    await abrirNota(state);

    await editarPrecio('GL1', '1500');
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    expect(screen.queryByTestId('pos-cobrar')).toBeNull();

    soltar();
    await waitFor(() => expect(state.patches).toHaveLength(1));
    expect(screen.queryByTestId('pos-cobrar')).toBeNull();
  });
});

describe('pos6 — flag apagado', () => {
  test('línea y tarjeta conservan el comportamiento anterior', async () => {
    mockFlags['pos-precio-editable'] = false;
    try {
      servidor();
      render(<PosPage session={sesion} />);
      await screen.findByTestId('pos-linea-GL1');
      await screen.findByTestId('pos-producto-GL2');
      expect(screen.queryByTestId('pos-precio-GL1')).toBeNull();
      expect(screen.getByTestId('pos-linea-GL1').textContent).toMatch(/GL1 · \$1\.000 \/ unidad/);

      const c2 = screen.getByTestId('pos-producto-GL2');
      expect(within(c2).getByText('Por menor')).toBeTruthy();
      expect(within(c2).queryByText('Por mayor')).toBeNull();
      expect(within(c2).queryByText('Sin precio por mayor')).toBeNull();
    } finally {
      mockFlags['pos-precio-editable'] = true;
    }
  });
});
