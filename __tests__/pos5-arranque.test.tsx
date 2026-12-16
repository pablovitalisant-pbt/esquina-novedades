/**
 * @jest-environment jsdom
 *
 * Fase B — pos5-arranque con flag ON.
 * El POS arranca vacío: una nota guardada solo se ofrece con un aviso
 * discreto ("Tiene una venta sin terminar" / Retomar / Descartar) cuando es
 * realmente retomable. Pagadas, anuladas, vacías o inexistentes se descartan
 * en silencio; un error de red no borra la clave. Ningún producto aparece
 * resaltado hasta que el vendedor navegue con el teclado.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { PosPage } from '@/app/(app)/pos/client_page';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() } }));
jest.mock('@/components/ImageWithFallback', () => ({ ImageWithFallback: () => null }));
jest.mock('@/config/feature-flags.json', () => require('@/__tests__/helpers/mockFlags').mockFlags({
  'pos-arranque-limpio': true,
  'pos-precio-editable': false,
  'pos-aviso-stock': false,
}));

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

const GL1 = {
  codigo: 'GL1', detalle: 'Producto A', imagen_url: null, empresa_id: 1,
  prcventa: 1000, precio_mayor: null, saldo: 10, categoria: null,
};
const GL2 = {
  codigo: 'GL2', detalle: 'Producto B', imagen_url: null, empresa_id: 1,
  prcventa: 500, precio_mayor: null, saldo: 5, categoria: null,
};
const CATALOGO = [GL1, GL2];

type Linea = { id: string; codigo: string; descripcion: string; modalidad: string; unidades: number; precio: number; subtotal: number };
const linea: Linea = { id: 'it-1', codigo: 'GL1', descripcion: 'Producto A', modalidad: 'detalle', unidades: 1, precio: 1000, subtotal: 1000 };

type NotaApi = {
  id: number;
  usuario_id?: string | number;
  estado?: string;
  items: Linea[];
  total?: number;
  total_pagado?: number;
  saldo_favor_aplicado?: number;
  saldo_pendiente?: number;
};

const NOTA_BASE: NotaApi = {
  id: 77,
  usuario_id: '1',
  estado: 'activa',
  items: [linea],
  total: 1000,
  total_pagado: 0,
  saldo_favor_aplicado: 0,
  saldo_pendiente: 1000,
};

/** Fake server con nota persistida opcional y creación en memoria. */
function servidor(notaInicial?: NotaApi, opts?: { notaStatus?: number; notaFallaRed?: boolean; notaEspera?: Promise<void> }) {
  const idInicial = notaInicial?.id ?? null;
  const state = {
    notaId: idInicial,
    items: notaInicial?.items ?? ([] as Linea[]),
    notasCreadas: 0,
    posts: [] as Record<string, unknown>[],
    gets: [] as string[],
    cambiosNotaVieja: 0,
  };
  global.fetch = jest.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.startsWith('/api/productos?search=')) {
      const q = decodeURIComponent(url.split('search=')[1].split('&')[0]).toLowerCase();
      const lista = CATALOGO.filter(p => !q || p.codigo.toLowerCase().includes(q) || p.detalle.toLowerCase().includes(q));
      return json({ data: lista });
    }
    if (url === '/api/categorias') return json([]);
    if (url === '/api/clientes?rut=66.666.666-6') return json({ data: [] });
    if (url === '/api/notas-venta' && method === 'POST') {
      state.notasCreadas += 1;
      state.notaId = 55;
      return json({ id: 55 });
    }
    const itemsMatch = url.match(/^\/api\/notas-venta\/(\d+)\/items$/);
    if (itemsMatch && method === 'POST') {
      if (Number(itemsMatch[1]) !== state.notaId) state.cambiosNotaVieja += 1;
      const prod = CATALOGO.find(p => p.codigo === body.codigo)!;
      state.posts.push(body);
      state.items = [{
        id: `it-${state.items.length + 1}`,
        codigo: body.codigo,
        descripcion: prod.detalle,
        modalidad: body.modalidad,
        unidades: body.unidades,
        precio: prod.prcventa,
        subtotal: prod.prcventa * body.unidades,
      }];
      return json(state.items[0]);
    }
    const notaMatch = url.match(/^\/api\/notas-venta\/(\d+)$/);
    if (notaMatch && method === 'GET') {
      state.gets.push(url);
      if (opts?.notaEspera) await opts.notaEspera;
      const reqId = Number(notaMatch[1]);
      if (reqId !== state.notaId && reqId !== idInicial) return json({ error: 'No encontrada' }, 404);
      if (opts?.notaFallaRed) throw new Error('network');
      if (opts?.notaStatus) return json({ error: 'error' }, opts.notaStatus);
      return json({
        id: reqId,
        usuario_id: notaInicial?.usuario_id,
        estado: notaInicial?.estado ?? 'activa',
        items: state.items,
        total: notaInicial?.total,
        total_pagado: notaInicial?.total_pagado,
        saldo_favor_aplicado: notaInicial?.saldo_favor_aplicado,
        saldo_pendiente: notaInicial?.saldo_pendiente,
      });
    }
    if (/^\/api\/notas-venta\/\d+/.test(url)) {
      state.cambiosNotaVieja += 1;
      return json({ error: 'no mockeado' }, 500);
    }
    return json({ error: 'no mockeado' }, 500);
  }) as any;
  return state;
}

const sesion = (id: string | null) => id ? { user: { id, rol: 'vendedor' } } : null;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  global.confirm = jest.fn(() => true) as any;
});

const buscar = () => screen.getByPlaceholderText(/Buscar por código/);

describe('pos5-arranque — nota guardada al abrir el POS', () => {
  test('arranca vacío y ofrece retomar una nota retomable', async () => {
    const state = servidor(NOTA_BASE);
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);

    await screen.findByTestId('pos-aviso-venta-pendiente');
    expect(screen.getByTestId('pos-aviso-venta-pendiente').textContent).toMatch(/Tiene una venta sin terminar/);
    expect(screen.queryByTestId('pos-linea-GL1')).toBeNull();
    expect(screen.getByTestId('pos-total').textContent).toContain('$0');
    expect(screen.getByTestId('pos-retomar')).toBeTruthy();
    expect(screen.getByTestId('pos-descartar')).toBeTruthy();
    expect(state.notasCreadas).toBe(0);
  });

  test('Retomar carga los items, oculta el aviso y enfoca el buscador', async () => {
    servidor(NOTA_BASE);
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);
    fireEvent.click(await screen.findByTestId('pos-retomar'));

    await waitFor(() => expect(screen.getByTestId('pos-linea-GL1')).toBeTruthy());
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
    expect(document.activeElement).toBe(buscar());
  });

  test('Descartar borra la clave, oculta el aviso y no carga items', async () => {
    servidor(NOTA_BASE);
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);
    fireEvent.click(await screen.findByTestId('pos-descartar'));

    await waitFor(() => expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull());
    expect(localStorage.getItem('pos-nota-id:1')).toBeNull();
    expect(screen.queryByTestId('pos-linea-GL1')).toBeNull();
  });

  test.each([
    ['pagada', { ...NOTA_BASE, total_pagado: 1000, saldo_pendiente: 0 }],
    ['pagada en parte', { ...NOTA_BASE, total_pagado: 400, saldo_pendiente: 600 }],
    ['con saldo a favor aplicado', { ...NOTA_BASE, saldo_favor_aplicado: 1000, saldo_pendiente: 0 }],
    ['anulada', { ...NOTA_BASE, estado: 'anulada' }],
    ['vacía', { ...NOTA_BASE, items: [], total: 0, saldo_pendiente: 0 }],
    ['con total cero', { ...NOTA_BASE, total: 0, saldo_pendiente: 0 }],
    ['con línea en cero unidades', { ...NOTA_BASE, items: [{ ...linea, unidades: 0 }] }],
  ])('nota %s: se descarta en silencio y se borra la clave', async (_caso, nota) => {
    servidor(nota as NotaApi);
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);

    await waitFor(() => expect(localStorage.getItem('pos-nota-id:1')).toBeNull());
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
    expect(screen.queryByTestId('pos-linea-GL1')).toBeNull();
  });

  test('nota inexistente (404): se descarta en silencio y se borra la clave', async () => {
    servidor(NOTA_BASE, { notaStatus: 404 });
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);

    await waitFor(() => expect(localStorage.getItem('pos-nota-id:1')).toBeNull());
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
  });

  test.each([
    ['error del servidor', { notaStatus: 500 }],
    ['falla de red', { notaFallaRed: true }],
  ])('%s al consultar la nota: no borra la clave ni muestra aviso', async (_caso, opts) => {
    servidor(NOTA_BASE, opts as { notaStatus?: number; notaFallaRed?: boolean });
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);

    await waitFor(() => expect(screen.getByTestId('pos-producto-GL1')).toBeTruthy());
    expect(localStorage.getItem('pos-nota-id:1')).toBe('77');
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
    expect(screen.queryByTestId('pos-linea-GL1')).toBeNull();
  });

  test('agregar sin retomar crea una nota nueva y no toca la anterior', async () => {
    const state = servidor(NOTA_BASE);
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);
    await screen.findByTestId('pos-aviso-venta-pendiente');
    fireEvent.click(await screen.findByTestId('pos-producto-GL1'));

    await waitFor(() => expect(state.notasCreadas).toBe(1));
    await waitFor(() => expect(localStorage.getItem('pos-nota-id:1')).toBe('55'));
    expect(state.cambiosNotaVieja).toBe(0);
    expect(state.posts).toHaveLength(1);
  });

  test('agregar sin retomar oculta el aviso y conserva la clave de la nota nueva', async () => {
    servidor(NOTA_BASE);
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);
    await screen.findByTestId('pos-aviso-venta-pendiente');
    fireEvent.click(await screen.findByTestId('pos-producto-GL1'));

    await waitFor(() => expect(screen.getByTestId('pos-linea-GL1')).toBeTruthy());
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
    expect(localStorage.getItem('pos-nota-id:1')).toBe('55');
  });

  test('clasificación lenta que resuelve tras crear una nota nueva no muestra aviso ni borra la clave nueva', async () => {
    let soltar!: () => void;
    const notaEspera = new Promise<void>(res => { soltar = res; });
    const state = servidor(NOTA_BASE, { notaEspera });
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('1')} />);
    await screen.findByTestId('pos-producto-GL1');
    fireEvent.click(screen.getByTestId('pos-producto-GL1'));
    await waitFor(() => expect(localStorage.getItem('pos-nota-id:1')).toBe('55'));
    expect(state.notasCreadas).toBe(1);

    soltar();
    await waitFor(() => expect(state.gets).toContain('/api/notas-venta/77'));
    await waitFor(() => expect(screen.getByTestId('pos-linea-GL1')).toBeTruthy());
    await new Promise(r => setTimeout(r, 20));

    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
    expect(localStorage.getItem('pos-nota-id:1')).toBe('55');
  });

  test('clave por usuario de otro usuario no se lee ni se borra', async () => {
    const state = servidor(NOTA_BASE);
    localStorage.setItem('pos-nota-id:1', '77');

    render(<PosPage session={sesion('2')} />);
    await screen.findByTestId('pos-producto-GL1');
    await waitFor(() => expect(state.gets).not.toContain('/api/notas-venta/77'));
    expect(localStorage.getItem('pos-nota-id:1')).toBe('77');
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
  });

  test('clave antigua de OTRO usuario se borra sin adoptarse', async () => {
    const state = servidor({ ...NOTA_BASE, usuario_id: '1' });
    localStorage.setItem('pos-nota-id', '77');

    render(<PosPage session={sesion('2')} />);
    await waitFor(() => expect(localStorage.getItem('pos-nota-id')).toBeNull());
    expect(localStorage.getItem('pos-nota-id:2')).toBeNull();
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
    await waitFor(() => expect(state.gets).toContain('/api/notas-venta/77'));
  });

  test('clave antigua del MISMO usuario se adopta y se ofrece retomar', async () => {
    servidor({ ...NOTA_BASE, usuario_id: '2' });
    localStorage.setItem('pos-nota-id', '77');

    render(<PosPage session={sesion('2')} />);
    await screen.findByTestId('pos-aviso-venta-pendiente');
    expect(localStorage.getItem('pos-nota-id')).toBeNull();
    expect(localStorage.getItem('pos-nota-id:2')).toBe('77');
    expect(screen.queryByTestId('pos-linea-GL1')).toBeNull();
  });

  test('sin nota guardada no muestra aviso', async () => {
    servidor();
    render(<PosPage session={sesion('1')} />);
    await screen.findByTestId('pos-producto-GL1');
    expect(screen.queryByTestId('pos-aviso-venta-pendiente')).toBeNull();
  });
});

describe('pos5-arranque — nada resaltado al abrir', () => {
  test('ningún producto arranca resaltado', async () => {
    servidor();
    render(<PosPage session={sesion('1')} />);
    const card = await screen.findByTestId('pos-producto-GL1');
    expect(card.className).not.toMatch(/ring-2/);
    expect(screen.getByTestId('pos-producto-GL2').className).not.toMatch(/ring-2/);
  });

  test('Enter con el buscador vacío y sin selección no agrega ni crea nota', async () => {
    const state = servidor();
    render(<PosPage session={sesion('1')} />);
    await screen.findByTestId('pos-producto-GL1');

    fireEvent.keyDown(buscar(), { key: 'Enter' });

    await waitFor(() => expect(state.gets).toEqual([]));
    expect(state.notasCreadas).toBe(0);
    expect(state.posts).toHaveLength(0);
    expect(global.fetch).not.toHaveBeenCalledWith('/api/notas-venta', expect.anything());
    expect(toast.error).not.toHaveBeenCalled();
  });

  test('bajar con la flecha resalta el primero y Enter lo agrega', async () => {
    const state = servidor();
    render(<PosPage session={sesion('1')} />);
    const card = await screen.findByTestId('pos-producto-GL1');
    expect(card.className).not.toMatch(/ring-2/);

    fireEvent.keyDown(buscar(), { key: 'ArrowDown' });
    await waitFor(() => expect(screen.getByTestId('pos-producto-GL1').className).toMatch(/ring-2/));
    fireEvent.keyDown(buscar(), { key: 'Enter' });

    await waitFor(() => expect(state.notasCreadas).toBe(1));
    await waitFor(() => expect(screen.getByTestId('pos-linea-GL1')).toBeTruthy());
  });

  test('Enter con texto exacto sigue agregando el producto', async () => {
    const state = servidor();
    render(<PosPage session={sesion('1')} />);
    await screen.findByTestId('pos-producto-GL1');

    fireEvent.change(buscar(), { target: { value: 'GL2' } });
    fireEvent.keyDown(buscar(), { key: 'Enter' });

    await waitFor(() => expect(state.notasCreadas).toBe(1));
    await waitFor(() => expect(screen.getByTestId('pos-linea-GL2')).toBeTruthy());
  });
});
