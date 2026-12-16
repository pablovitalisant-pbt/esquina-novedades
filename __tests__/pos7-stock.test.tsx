/**
 * @jest-environment jsdom
 *
 * Fase B — pos7-stock con flag ON.
 * Riesgos: stock insuficiente en POST/PATCH abre un diálogo con lo disponible
 * y lo solicitado (números que pueden llegar como string), el lector de
 * código de barras no escribe en el buscador ni dispara acciones mientras el
 * diálogo está abierto, el Enter que lo cierra no repite la acción fallida y
 * el precio editable de pos6 sigue intacto.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import flags from '@/config/feature-flags.json';
import { PosPage } from '@/app/(app)/pos/client_page';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() } }));
jest.mock('@/components/ImageWithFallback', () => ({ ImageWithFallback: () => null }));
jest.mock('@/config/feature-flags.json', () => require('@/__tests__/helpers/mockFlags').mockFlags({
  'pos-aviso-stock': true,
  'pos-precio-editable': false,
  'pos-arranque-limpio': false,
}));

const mockFlags = flags as unknown as Record<string, boolean>;

const fetchMock = jest.fn();
global.fetch = fetchMock as any;
const session = { user: { id: '1', rol: 'vendedor' } };

type Prod = {
  codigo: string; detalle: string; imagen_url: null; empresa_id: number;
  prcventa: number | string; precio_mayor: number | string | null; saldo: number | string; categoria: string | null;
};
type Linea = {
  id: string; codigo: string; descripcion: string; modalidad: string;
  unidades: number; precio: number; subtotal: number;
};

const ST1: Prod = { codigo: 'ST1', detalle: 'Con stock', imagen_url: null, empresa_id: 1, prcventa: 1000, precio_mayor: 800, saldo: 5, categoria: null };
const SS1: Prod = { codigo: 'SS1', detalle: 'Sin stock', imagen_url: null, empresa_id: 1, prcventa: 700, precio_mayor: null, saldo: 0, categoria: null };
const CATALOGO = [ST1, SS1];

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

type State = {
  notaId: number | null;
  items: Linea[];
  notasCreadas: number;
  posts: Record<string, unknown>[];
  patches: { itemId: string; body: Record<string, unknown> }[];
  deletes: string[];
  gets: number;
};
type Opciones = {
  postItems?: (body: Record<string, unknown>, state: State) => unknown;
  patchItems?: (itemId: string, body: Record<string, unknown>, state: State) => unknown;
  inicial?: { notaId?: number; items?: Linea[] };
};

function servidor(opts: Opciones = {}) {
  const state: State = {
    notaId: opts.inicial?.notaId ?? null,
    items: opts.inicial?.items ? opts.inicial.items.map(i => ({ ...i })) : [],
    notasCreadas: 0,
    posts: [],
    patches: [],
    deletes: [],
    gets: 0,
  };
  fetchMock.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.startsWith('/api/productos?')) {
      const u = new URL(url, 'http://test');
      const q = (u.searchParams.get('search') ?? '').toLowerCase();
      const soloStock = u.searchParams.get('soloStock') === 'true';
      let lista = CATALOGO.filter(p => !q || p.codigo.toLowerCase().includes(q) || p.detalle.toLowerCase().includes(q));
      if (soloStock) lista = lista.filter(p => Number(p.saldo) > 0);
      return json({ data: lista });
    }
    if (url === '/api/categorias') return json([]);
    if (url === '/api/clientes?rut=66.666.666-6') return json({ data: [] });
    if (url === '/api/notas-venta' && method === 'POST') {
      state.notasCreadas += 1;
      state.notaId = 55;
      return json({ id: 55 });
    }
    if (/^\/api\/notas-venta\/\d+\/items$/.test(url) && method === 'POST') {
      state.posts.push(body);
      if (opts.postItems) return opts.postItems(body, state);
      const prod = CATALOGO.find(p => p.codigo === body.codigo)!;
      const linea: Linea = {
        id: `it-${state.items.length + 1}`, codigo: String(body.codigo), descripcion: prod.detalle,
        modalidad: String(body.modalidad), unidades: Number(body.unidades),
        precio: Number(prod.prcventa), subtotal: Number(prod.prcventa) * Number(body.unidades),
      };
      state.items.push(linea);
      return json(linea);
    }
    const patch = url.match(/^\/api\/notas-venta\/\d+\/items\/([^/]+)$/);
    if (patch && method === 'PATCH') {
      state.patches.push({ itemId: patch[1], body });
      if (opts.patchItems) return opts.patchItems(patch[1], body, state);
      const item = state.items.find(i => i.id === patch[1])!;
      if (body.precio !== undefined) item.precio = Number(body.precio);
      if (body.unidades !== undefined) item.unidades = Number(body.unidades);
      if (body.modalidad !== undefined) item.modalidad = String(body.modalidad);
      item.subtotal = item.precio * item.unidades;
      return json(item);
    }
    if (patch && method === 'DELETE') {
      state.deletes.push(patch[1]);
      state.items = state.items.filter(i => i.id !== patch[1]);
      return json({ ok: true });
    }
    const nota = url.match(/^\/api\/notas-venta\/(\d+)$/);
    if (nota && method === 'GET') { state.gets += 1; return json({ items: state.items }); }
    return json({ error: 'no mockeado' }, 500);
  });
  return state;
}

const buscar = () => screen.getByPlaceholderText('Buscar por código o descripción…') as HTMLInputElement;
const lineaST1 = () => ({ id: 'it-1', codigo: 'ST1', descripcion: 'Con stock', modalidad: 'detalle', unidades: 1, precio: 1000, subtotal: 1000 });

async function abrirDesdeTarjeta() {
  await screen.findByTestId('pos-producto-ST1');
  fireEvent.click(screen.getByTestId('pos-producto-ST1'));
}

function tecla(target: Element | Window, key: string, extra: Record<string, unknown> = {}) {
  fireEvent.keyDown(target, { key, ...extra });
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockFlags['pos-aviso-stock'] = true;
  mockFlags['pos-precio-editable'] = false;
  mockFlags['pos-arranque-limpio'] = false;
  global.confirm = jest.fn(() => true) as any;
});

describe('pos7-stock — POST con stock insuficiente', () => {
  it('abre el diálogo con producto, disponible y solicitado; no muestra toast', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    const panel = await screen.findByTestId('pos-stock-aviso');
    expect(within(panel).getByText('Sin stock suficiente')).toBeTruthy();
    expect(within(panel).getByText('Con stock')).toBeTruthy();
    expect(within(panel).getByText(/ST1/)).toBeTruthy();
    expect(within(panel).getByTestId('pos-stock-disponible').textContent).toBe('3');
    expect(within(panel).getByTestId('pos-stock-solicitado').textContent).toBe('1');
    expect(within(panel).getByText('Disponible')).toBeTruthy();
    expect(within(panel).getByText('Solicitado')).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('aviso grande y notorio: icono, borde, titulo, cifras y boton; clases no anuladas por DialogContent', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    const panel = await screen.findByTestId('pos-stock-aviso');
    // DialogContent base trae w-full max-w-[calc(100%-2rem)] sm:max-w-sm; cn debe conservar las nuestras.
    expect(panel.className).toContain('border-4');
    expect(panel.className).toContain('border-[var(--destructive)]');
    expect(panel.className).toContain('sm:max-w-md');
    expect(panel.className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(panel.className).toContain('overflow-y-auto');
    expect(panel.className).not.toContain('sm:max-w-sm');

    const icono = within(panel).getByTestId('pos-stock-icono');
    const iconoClases = icono.getAttribute('class') ?? '';
    expect(iconoClases).toContain('size-16');
    expect(iconoClases).toContain('text-[var(--destructive)]');
    expect(iconoClases).toContain('mx-auto');

    const titulo = within(panel).getByText('Sin stock suficiente');
    expect(titulo.className).toContain('text-3xl');
    expect(titulo.className).toContain('sm:text-4xl');
    expect(titulo.className).toContain('font-black');
    expect(titulo.className).toContain('text-[var(--destructive)]');
    expect(titulo.className).toContain('justify-center');
    expect(titulo.className).not.toContain('text-xl');

    const nombre = within(panel).getByText('Con stock');
    expect(nombre.className).toContain('text-xl');
    expect(nombre.className).toContain('font-bold');
    expect(nombre.className).toContain('text-center');

    const disponible = within(panel).getByTestId('pos-stock-disponible');
    expect(disponible.className).toContain('text-5xl');
    expect(disponible.className).toContain('font-black');
    expect(disponible.className).toContain('text-[var(--destructive)]');
    const solicitado = within(panel).getByTestId('pos-stock-solicitado');
    expect(solicitado.className).toContain('text-5xl');
    expect(solicitado.className).toContain('font-black');
    expect(solicitado.className).not.toContain('text-[var(--destructive)]');

    const rotulo = within(panel).getByText('Disponible');
    expect(rotulo.className).toContain('text-base');

    const boton = within(panel).getByTestId('pos-stock-entendido');
    expect(boton.className).toContain('h-16');
    expect(boton.className).toContain('text-xl');
    expect(boton.className).toContain('w-full');
  });

  it('disponible y solicitado como string de Neon se muestran como números', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: '3', solicitado: '5' }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    const panel = await screen.findByTestId('pos-stock-aviso');
    expect(within(panel).getByTestId('pos-stock-disponible').textContent).toBe('3');
    expect(within(panel).getByTestId('pos-stock-solicitado').textContent).toBe('5');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['string vacío', ''],
    ['texto no numérico', 'abc'],
    ['null', null],
    ['undefined', undefined],
    ['booleano', true],
    ['campo ausente', 'AUSENTE'],
  ])('valor no finito (%s) no abre el diálogo y conserva el toast', async (_caso, malo) => {
    servidor({
      postItems: () => {
        const body: Record<string, unknown> = { error: 'Stock insuficiente', disponible: malo, solicitado: 1 };
        if (malo === 'AUSENTE') delete body.disponible;
        return json(body, 400);
      },
    });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Stock insuficiente'));
    expect(screen.queryByTestId('pos-stock-aviso')).toBeNull();
  });

  it('otros errores (500 o mensaje distinto) mantienen toast y no abren el diálogo', async () => {
    servidor({ postItems: () => json({ error: 'Error interno' }, 500) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Error interno'));
    expect(screen.queryByTestId('pos-stock-aviso')).toBeNull();
  });
});

describe('pos7-stock — PATCH de cantidad con stock insuficiente', () => {
  it('abre el diálogo con los datos del servidor y no cambia la cantidad ni muestra toast', async () => {
    localStorage.setItem('pos-nota-id:1', '55');
    const state = servidor({
      inicial: { notaId: 55, items: [lineaST1()] },
      patchItems: () => json({ error: 'Stock insuficiente', disponible: '2', solicitado: '2' }, 400),
    });
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-linea-ST1');

    fireEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Con stock' }));

    const panel = await screen.findByTestId('pos-stock-aviso');
    expect(within(panel).getByTestId('pos-stock-disponible').textContent).toBe('2');
    expect(within(panel).getByTestId('pos-stock-solicitado').textContent).toBe('2');
    expect((screen.getByTestId('pos-cantidad-ST1') as HTMLInputElement).value).toBe('1');
    expect(state.patches).toHaveLength(1);
    expect((state.patches[0].body as { unidades: number }).unidades).toBe(2);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('un 400 que no es de stock (p. ej. Cantidad inválida) sigue mostrando toast', async () => {
    localStorage.setItem('pos-nota-id:1', '55');
    servidor({
      inicial: { notaId: 55, items: [lineaST1()] },
      patchItems: () => json({ error: 'Cantidad inválida' }, 400),
    });
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-linea-ST1');

    fireEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Con stock' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cantidad inválida'));
    expect(screen.queryByTestId('pos-stock-aviso')).toBeNull();
  });
});

describe('pos7-stock — lector con código exacto sin stock', () => {
  it('abre el diálogo con disponible 0 y solicitado 1 sin crear nota ni POST/PATCH', async () => {
    const state = servidor();
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-producto-ST1');

    fireEvent.change(buscar(), { target: { value: 'SS1' } });
    fireEvent.keyDown(buscar(), { key: 'Enter' });

    const panel = await screen.findByTestId('pos-stock-aviso');
    expect(within(panel).getByText('Sin stock')).toBeTruthy();
    expect(within(panel).getByTestId('pos-stock-disponible').textContent).toBe('0');
    expect(within(panel).getByTestId('pos-stock-solicitado').textContent).toBe('1');
    expect(state.notasCreadas).toBe(0);
    expect(state.posts).toHaveLength(0);
    expect(state.patches).toHaveLength(0);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('pos7-stock — diálogo modal y teclado del lector', () => {
  it('mientras está abierto las letras no llegan al buscador ni disparan atajos; Enter cierra sin repetir la acción', async () => {
    const state = servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    await screen.findByTestId('pos-stock-aviso');
    expect(state.posts).toHaveLength(1);
    const antes = fetchMock.mock.calls.length;

    // Lector: ráfaga de letras del código + Enter mientras el diálogo está abierto.
    const activo = document.activeElement as Element;
    for (const ch of 'SS1') tecla(activo, ch);
    tecla(activo, 'F2');
    tecla(activo, 'Delete');
    tecla(activo, 'F9');
    expect(buscar().value).toBe('');
    expect(fetchMock.mock.calls.length).toBe(antes);
    expect(screen.queryByTestId('pos-cobrar')).toBeNull();

    // El Enter que cierra el diálogo no vuelve a disparar el agregado fallido.
    tecla(activo, 'Enter');
    await waitFor(() => expect(screen.queryByTestId('pos-stock-aviso')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(buscar()));
    expect(state.posts).toHaveLength(1);
    expect(state.notasCreadas).toBe(1);
    expect(buscar().value).toBe('');
  });

  it('Entendido cierra y devuelve el foco al buscador; después se puede escribir de nuevo', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    const panel = await screen.findByTestId('pos-stock-aviso');
    fireEvent.click(within(panel).getByTestId('pos-stock-entendido'));
    await waitFor(() => expect(screen.queryByTestId('pos-stock-aviso')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(buscar()));

    fireEvent.change(buscar(), { target: { value: 'ST' } });
    expect(buscar().value).toBe('ST');
  });

  it('Escape cierra el diálogo sin limpiar el buscador y devuelve el foco', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-producto-ST1');
    fireEvent.change(buscar(), { target: { value: 'ST1' } });
    tecla(buscar(), 'Enter');

    await screen.findByTestId('pos-stock-aviso');
    tecla(document.activeElement as Element, 'Escape');
    await waitFor(() => expect(screen.queryByTestId('pos-stock-aviso')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(buscar()));
    expect(buscar().value).toBe('ST1');
  });

  it('el botón X cierra el diálogo y devuelve el foco al buscador', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    const panel = await screen.findByTestId('pos-stock-aviso');
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('pos-stock-aviso')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(buscar()));
  });

  it('un clic fuera (overlay) cierra el diálogo y devuelve el foco', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    await screen.findByTestId('pos-stock-aviso');
    const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement;
    fireEvent.pointerDown(overlay, { pointerType: 'mouse' });
    fireEvent.mouseDown(overlay);
    fireEvent.click(overlay);
    await waitFor(() => expect(screen.queryByTestId('pos-stock-aviso')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(buscar()));
  });
});

describe('pos7-stock — flag OFF conserva el comportamiento previo', () => {
  beforeEach(() => {
    mockFlags['pos-aviso-stock'] = false;
  });

  it('POST con stock insuficiente muestra el toast de siempre y no abre diálogo', async () => {
    servidor({ postItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 1 }, 400) });
    render(<PosPage session={session} />);
    await abrirDesdeTarjeta();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Stock insuficiente'));
    expect(screen.queryByTestId('pos-stock-aviso')).toBeNull();
  });

  it('PATCH con stock insuficiente muestra el toast de siempre y no abre diálogo', async () => {
    localStorage.setItem('pos-nota-id:1', '55');
    servidor({
      inicial: { notaId: 55, items: [lineaST1()] },
      patchItems: () => json({ error: 'Stock insuficiente', disponible: 3, solicitado: 2 }, 400),
    });
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-linea-ST1');

    fireEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Con stock' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Stock insuficiente'));
    expect(screen.queryByTestId('pos-stock-aviso')).toBeNull();
  });

  it('código exacto sin stock muestra "Sin stock: SS1" y no abre diálogo', async () => {
    const state = servidor();
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-producto-ST1');

    fireEvent.change(buscar(), { target: { value: 'SS1' } });
    fireEvent.keyDown(buscar(), { key: 'Enter' });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Sin stock: SS1'));
    expect(screen.queryByTestId('pos-stock-aviso')).toBeNull();
    expect(state.posts).toHaveLength(0);
  });
});

describe('pos7-stock — precio editable de pos6 intacto', () => {
  beforeEach(() => {
    mockFlags['pos-precio-editable'] = true;
  });

  it('editar precio sigue enviando PATCH { precio } y el diálogo de stock no lo altera', async () => {
    localStorage.setItem('pos-nota-id:1', '55');
    const state = servidor({
      inicial: { notaId: 55, items: [lineaST1()] },
      patchItems: (_id, body) => {
        if (body.unidades !== undefined) {
          return json({ error: 'Stock insuficiente', disponible: 1, solicitado: 2 }, 400);
        }
        const item = state.items[0];
        if (body.precio !== undefined) { item.precio = Number(body.precio); item.subtotal = item.precio * item.unidades; }
        return json(item);
      },
    });
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-linea-ST1');

    const inputPrecio = screen.getByTestId('pos-precio-ST1') as HTMLInputElement;
    fireEvent.change(inputPrecio, { target: { value: '1500' } });
    fireEvent.keyDown(inputPrecio, { key: 'Enter' });
    await waitFor(() => expect((screen.getByTestId('pos-precio-ST1') as HTMLInputElement).value).toBe('1500'));
    expect(state.patches.some(p => p.body.precio === 1500)).toBe(true);
    await waitFor(() => expect(state.gets).toBe(2));

    fireEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Con stock' }));
    const panel = await screen.findByTestId('pos-stock-aviso');
    expect(within(panel).getByTestId('pos-stock-disponible').textContent).toBe('1');

    fireEvent.click(within(panel).getByTestId('pos-stock-entendido'));
    await waitFor(() => expect(screen.queryByTestId('pos-stock-aviso')).toBeNull());
    expect((screen.getByTestId('pos-precio-ST1') as HTMLInputElement).value).toBe('1500');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('un error del PATCH de precio sigue mostrando su toast y nunca abre el diálogo de stock', async () => {
    localStorage.setItem('pos-nota-id:1', '55');
    servidor({
      inicial: { notaId: 55, items: [lineaST1()] },
      patchItems: (_id, body) => (body.precio !== undefined
        ? json({ error: 'Precio inválido' }, 400)
        : json({ error: 'Stock insuficiente', disponible: 1, solicitado: 2 }, 400)),
    });
    render(<PosPage session={session} />);
    await screen.findByTestId('pos-linea-ST1');

    const inputPrecio = screen.getByTestId('pos-precio-ST1') as HTMLInputElement;
    fireEvent.change(inputPrecio, { target: { value: '1500' } });
    fireEvent.keyDown(inputPrecio, { key: 'Enter' });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Precio inválido'));
    expect(screen.queryByTestId('pos-stock-aviso')).toBeNull();
  });
});
