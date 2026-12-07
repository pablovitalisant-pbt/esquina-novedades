/**
 * Fase B — Slice `tienda-barra-fija`.
 * Portada pública `/`: con el flag ON, el buscador (TiendaHeader) y las
 * pastillas de categorías (BarraCategorias) quedan fijos arriba al hacer
 * scroll. El flag OFF debe producir exactamente el DOM actual (sin nodos
 * nuevos). Header y barra son componentes compartidos con el catálogo: no se
 * tocan y el catálogo no debe ganar la capa fija.
 *
 * El flag se controla por prueba mediante un getter sobre el JSON real, para
 * poder cubrir ON y OFF en el mismo archivo.
 */
import { render, screen, fireEvent, within } from '@testing-library/react';
import { TiendaPortada } from '@/components/TiendaPortada';
import { PublicCatalogoClient } from '@/app/catalogo/[slug]/client_page';
import type { ProductoTienda } from '@/lib/tienda-productos';

let mockFlagBarraFija = false;

jest.mock('@/config/feature-flags.json', () => {
  const real = jest.requireActual<Record<string, boolean>>('@/config/feature-flags.json');
  const flags = { ...real };
  Object.defineProperty(flags, 'tienda-barra-fija', {
    enumerable: true,
    get: () => mockFlagBarraFija,
  });
  return flags;
});
jest.mock('sonner', () => ({
  toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

const producto = (over: Partial<ProductoTienda>): ProductoTienda => ({
  codigo: 'X-1',
  id: 1,
  detalle: 'Producto',
  imagen_url: null,
  precio: 1000,
  precio_mayor: null,
  minimo_mayor: null,
  saldo: 5,
  es_nuevo: false,
  categoria: 'Hogar',
  fecha_ingreso: null,
  ...over,
});

const PRODUCTOS: ProductoTienda[] = [
  producto({ codigo: 'A-1', id: 1, detalle: 'Taza Mágica', categoria: 'Hogar' }),
  producto({ codigo: 'B-2', id: 2, detalle: 'Peluche Osito', categoria: 'Juguetes' }),
  producto({ codigo: 'C-3', id: 3, detalle: 'Vaso Térmico', categoria: 'Hogar' }),
];

const CATEGORIAS = [
  { id: 'c1', nombre: 'Hogar' },
  { id: 'c2', nombre: 'Juguetes' },
];

const OPCIONES = [{ codigo: 'retiro', nombre: 'Retiro en tienda', activa: true }];

const DATA_CATALOGO = {
  titulo: 'Catálogo Escolar',
  descripcion: 'Los útiles del regreso a clases',
  empresa_slug: 'la-esquina',
  mostrar_precio: true,
  mostrar_stock: false,
  productos: [
    { id: 1, codigo: 'A-1', detalle: 'Cuaderno Mágico', imagen_url: null, es_nuevo: true, saldo: 4, cantcaja: 1, umed: 'UN', precio_catalogo: 1000, categoria: 'Útiles' },
    { id: 2, codigo: 'B-2', detalle: 'Mochila', imagen_url: null, es_nuevo: false, saldo: 2, cantcaja: 1, umed: 'UN', precio_catalogo: 9000, categoria: 'Mochilas' },
  ],
};

function renderizar() {
  return render(
    <TiendaPortada productos={PRODUCTOS} categorias={CATEGORIAS} opcionesEntrega={OPCIONES} />,
  );
}

function clases(el: Element): string[] {
  return el.className.split(/\s+/);
}

beforeEach(() => {
  mockFlagBarraFija = false;
  window.scrollTo = jest.fn();
  Element.prototype.scrollIntoView = jest.fn();
});

describe('flag OFF: DOM sin envoltorio (rollback)', () => {
  test('no existe cabecera-fija; header y barra siguen como hermanos del contenedor raíz', () => {
    renderizar();

    expect(screen.queryByTestId('cabecera-fija')).not.toBeInTheDocument();
    const header = screen.getByRole('banner');
    const barra = screen.getByTestId('barra-categorias');
    expect(header.parentElement).toBe(barra.parentElement);
    expect(header.parentElement).toHaveClass('min-h-screen');
  });
});

describe('flag ON: capa fija con header + categorías', () => {
  beforeEach(() => {
    mockFlagBarraFija = true;
  });

  test('cabecera-fija envuelve header y barra, sticky top-0 z-30 y sin top-[…]', () => {
    renderizar();

    const capa = screen.getByTestId('cabecera-fija');
    const header = screen.getByRole('banner');
    const barra = screen.getByTestId('barra-categorias');
    expect(capa).toContainElement(header);
    expect(capa).toContainElement(barra);

    const c = clases(capa);
    expect(c).toContain('sticky');
    expect(c).toContain('top-0');
    expect(c).toContain('z-30');
    expect(c.some((clase) => clase.startsWith('top-['))).toBe(false);
  });

  test('la grilla reserva el alto de la capa con scroll-mt-40 sm:scroll-mt-32', () => {
    renderizar();

    const grilla = document.getElementById('grilla-productos')!;
    const c = clases(grilla);
    expect(c).toContain('scroll-mt-40');
    expect(c).toContain('sm:scroll-mt-32');
  });

  test('BUG-015: buscar oculta la portada, sube una vez y mantiene la capa fija', () => {
    renderizar();

    fireEvent.change(screen.getByLabelText(/buscar productos/i), { target: { value: 'vaso' } });

    expect(screen.queryByTestId('portada-novedades')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hero-precio')).not.toBeInTheDocument();
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('cabecera-fija')).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByTestId('barra-categorias')).toBeInTheDocument();
  });

  test('B1: elegir categoría conserva los scrollTo; "Todas" restaura y la capa sigue', () => {
    renderizar();

    const clickCategoria = (nombre: string) =>
      fireEvent.click(within(screen.getByTestId('barra-categorias')).getByRole('button', { name: nombre }));

    clickCategoria('Hogar');
    expect(window.scrollTo).toHaveBeenCalledTimes(1);

    clickCategoria('Juguetes');
    expect(window.scrollTo).toHaveBeenCalledTimes(2);

    clickCategoria('Todas');
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('portada-novedades')).toBeInTheDocument();
    expect(screen.getByTestId('cabecera-fija')).toBeInTheDocument();
  });

  test('"Ver todos" sigue filtrando y hace scrollIntoView sobre la grilla', () => {
    renderizar();

    const seccion = screen.getByRole('heading', { name: 'Hogar' }).closest('section')!;
    fireEvent.click(within(seccion).getByRole('button', { name: /ver todos/i }));

    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    const grilla = within(screen.getByTestId('grilla'));
    expect(grilla.getByText('Taza Mágica')).toBeInTheDocument();
    expect(grilla.getByText('Vaso Térmico')).toBeInTheDocument();
    expect(grilla.queryByText('Peluche Osito')).not.toBeInTheDocument();
  });

  test('"Ver productos" del hero hace scrollIntoView sobre #grilla-productos', () => {
    renderizar();

    fireEvent.click(screen.getByRole('button', { name: /ver productos/i }));

    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });
});

describe('catálogo público (componentes compartidos)', () => {
  test('con el flag ON no crea cabecera-fija', () => {
    mockFlagBarraFija = true;
    render(<PublicCatalogoClient data={DATA_CATALOGO} slug="escolar" />);

    expect(screen.queryByTestId('cabecera-fija')).not.toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByTestId('barra-categorias')).toBeInTheDocument();
  });
});
