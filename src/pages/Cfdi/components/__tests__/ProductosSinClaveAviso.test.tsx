/**
 * hz:0f68e878:D1 (opción C) — aviso de Facturación: productos del menú que se facturan con la clave genérica 01010101 «No existe en el
 * catálogo». Ámbar, sólo si hay alguno; dice en qué categorías y la clave que suele usar el giro. Nada se pone solo.
 */
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import es from '@/locales/es/cfdi.json'

const traductor = (json: unknown) => (key: string, opts?: Record<string, unknown>) => {
  const buscar = (k: string) => k.split('.').reduce<any>((o, p) => o?.[p], json as any)
  const raw = opts?.count === 1 && typeof buscar(`${key}_one`) === 'string' ? buscar(`${key}_one`) : buscar(key)
  if (typeof raw !== 'string') return key
  return raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? ''))
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: traductor(es), i18n: { language: 'es' } }) }))

import { ProductosSinClaveAviso } from '../ProductosSinClaveAviso'
import type { ProductosSinClaveSat } from '@/services/cfdi.service'

const AVISO = 'aviso-productos-sin-clave'
const SIN_FICHA = { total: 0, productos: [] }
const CAFE: ProductosSinClaveSat = {
  total: 12,
  enSuFicha: SIN_FICHA,
  categorias: [
    { id: 'ccat1', nombre: 'Bebidas calientes', productos: 8 },
    { id: 'ccat2', nombre: 'Tés', productos: 4 },
  ],
  sugerencia: { clave: '90101700', descripcion: 'Servicios de cafetería' },
}

// Una ruta de destino que enseña lo que recibió en `state`, para comprobar que la flecha de la ficha regresa a Facturación.
function Destino() {
  const loc = useLocation()
  return <div data-testid="destino">{(loc.state as { from?: string } | null)?.from ?? 'sin-origen'}</div>
}
const pinta = (datos: ProductosSinClaveSat, puedeEditarMenu = true) =>
  render(
    <MemoryRouter initialEntries={['/venues/mi-cafe/cfdi']}>
      <Routes>
        <Route
          path="/venues/mi-cafe/cfdi"
          element={<ProductosSinClaveAviso datos={datos} puedeEditarMenu={puedeEditarMenu} basePath="/venues/mi-cafe" />}
        />
        <Route path="/venues/mi-cafe/menumaker/*" element={<Destino />} />
      </Routes>
    </MemoryRouter>,
  )

describe('ProductosSinClaveAviso', () => {
  it('sin productos con la clave genérica no se ve nada', () => {
    const { container } = pinta({ total: 0, enSuFicha: SIN_FICHA, categorias: [], sugerencia: null })
    expect(screen.queryByTestId(AVISO)).not.toBeInTheDocument()
    expect(container).toBeEmptyDOMElement()
  })

  it('dice cuántos, la clave genérica, cuándo ponerles la suya, en qué categorías y la sugerencia del giro, en ámbar', () => {
    pinta(CAFE)
    const aviso = screen.getByTestId(AVISO)
    expect(aviso).toHaveTextContent(
      '12 productos de tu menú salen con la clave genérica del SAT «01010101 · No existe en el catálogo» en la factura de un cliente. Si lo que vendes sí está en el catálogo del SAT, ponles su clave. La factura global siempre usa la genérica.',
    )
    expect(aviso).toHaveTextContent('Con una sola clave en su categoría: Bebidas calientes (8), Tés (4)')
    expect(aviso).toHaveTextContent('90101700 «Servicios de cafetería»')
    expect(aviso).not.toHaveTextContent('y otros')
    // Sin «y otros», la lista también cierra con punto (QA en el navegador, 15-dic).
    expect(aviso).toHaveTextContent('Bebidas calientes (8), Tés (4).')
    expect(screen.queryByTestId('aviso-productos-sin-clave-en-ficha')).not.toBeInTheDocument()
    expect(aviso.className).toContain('amber')
    expect(aviso.className).not.toMatch(/destructive|red-/)
  })

  it('con permiso de editar el menú, la categoría lleva a su página y su flecha regresa a Facturación', () => {
    pinta(CAFE)
    const liga = screen.getByRole('link', { name: 'Bebidas calientes (8)' })
    expect(liga).toHaveAttribute('href', '/venues/mi-cafe/menumaker/categories/ccat1')
    fireEvent.click(liga)
    expect(screen.getByTestId('destino')).toHaveTextContent('/venues/mi-cafe/cfdi')
  })

  it('sin permiso de editar el menú: sin ligas y le dice a quién pedírselo', () => {
    pinta(CAFE, false)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByTestId(AVISO)).toHaveTextContent('Pídele a quien administra el menú que la ponga.')
  })

  it('los que la tienen en su propia ficha salen aparte, por nombre y con liga al producto (la categoría no los cambia)', () => {
    pinta({
      total: 9,
      enSuFicha: {
        total: 7,
        productos: [
          { id: 'cp1', nombre: 'Agua' },
          { id: 'cp2', nombre: 'Vaso' },
        ],
      },
      categorias: [{ id: 'ccat1', nombre: 'Café', productos: 2 }],
      sugerencia: null,
    })
    const ficha = screen.getByTestId('aviso-productos-sin-clave-en-ficha')
    expect(ficha).toHaveTextContent(
      '7 la tienen escrita en su propia ficha y ésa gana a la de la categoría; cámbiala en «Configurar Inventario» › «Datos fiscales (CFDI)» de cada uno o, si es una variante (una talla, un color), con «Abrir» y el nombre de su familia: Agua, Vaso y otros.',
    )
    expect(screen.getByRole('link', { name: 'Agua' })).toHaveAttribute('href', '/venues/mi-cafe/menumaker/products/cp1')
    // 9 = 7 en su ficha + 2 en «Café»: la línea de categorías no dice «y otros».
    expect(screen.getByTestId(AVISO)).toHaveTextContent('Con una sola clave en su categoría: Café (2)')
    expect(screen.getByTestId(AVISO).textContent).not.toMatch(/Café \(2\) y otros/)
  })

  it('un solo producto va en singular; sin sugerencia (tienda) no la inventa', () => {
    pinta({ total: 1, enSuFicha: SIN_FICHA, categorias: [{ id: 'c9', nombre: 'Ropa', productos: 1 }], sugerencia: null })
    const aviso = screen.getByTestId(AVISO)
    expect(aviso).toHaveTextContent('1 producto de tu menú sale con la clave genérica')
    expect(aviso).not.toHaveTextContent('suele usarse')
  })

  it('si hay más productos que los de las categorías mostradas, lo dice', () => {
    pinta({ ...CAFE, total: 20 })
    expect(screen.getByTestId(AVISO)).toHaveTextContent('Tés (4) y otros.')
  })
})
