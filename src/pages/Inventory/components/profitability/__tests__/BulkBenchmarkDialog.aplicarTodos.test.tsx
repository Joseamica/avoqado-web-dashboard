/**
 * hz:e25d6dd7:D2 · «Aplicar todos»: si los guardados fallan, el aviso no dice «listo» y el reintento manda sólo los que faltan.
 * hz:21f7a41b:D1 · y no toma las que mueven el precio más de 30 %: ésas se aplican una por una.
 * hz:e25d6dd7:D5 · los textos siguen el idioma del panel y dicen bien el singular.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import es from '@/locales/es/inventory.json'
import en from '@/locales/en/inventory.json'

// Traducciones reales: los singulares los elige i18next, un `t` de mentiras no los probaría.
const idiomas = createInstance()
await idiomas.use(initReactI18next).init({
  lng: 'es',
  ns: ['inventory'],
  resources: { es: { inventory: es }, en: { inventory: en } },
  interpolation: { escapeValue: false },
})

const m = vi.hoisted(() => ({
  guardados: [] as Array<[string, number]>,
  fallan: [] as string[],
  duda: '',
  avisos: [] as any[],
  espera: null as null | Promise<void>,
  confianza: 'medium',
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { currency: 'MXN' }, fullBasePath: '/venues/cafe' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: any) => void m.avisos.push(a) }) }))
vi.mock('@/hooks/use-token-budget', () => ({
  useTokenBudget: () => ({ data: undefined }),
  formatTokenCount: String,
  tokenBudgetQueryKey: ['tokens'],
}))
vi.mock('@/pages/Settings/components/AddTokensDialog', () => ({ AddTokensDialog: () => null }))
vi.mock('@/services/chatService', () => ({ purchaseTokens: async () => ({}) }))
vi.mock('@/api', () => ({ default: { get: async () => ({ data: { data: [] } }) } }))
vi.mock('@/services/menu.service', () => ({
  updateProduct: async (_v: string, id: string, body: { price: number }) => {
    m.guardados.push([id, body.price])
    if (m.espera) await m.espera
    if (m.fallan.includes(id)) throw new Error('Network Error')
    if (m.duda === id) throw { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: '' } } }
  },
}))
vi.mock('@/services/inventory.service', () => ({
  pricingApi: {
    getBulkMarketBenchmark: async () => ({
      data: {
        data: {
          results: ['a', 'b', 'c'].map((id, i) => ({
            productId: id,
            productName: `Producto ${id}`,
            medianEstimate: 10 * (i + 1),
            confidence: m.confianza,
            reasoning: '',
          })),
          tokensAvailableAfter: 100,
          productsProcessed: 3,
          productsFailed: 0,
        },
      },
    }),
  },
}))

import { BulkBenchmarkDialog } from '../BulkBenchmarkDialog'

const PRECIOS = { a: 9, b: 19, c: 28 }
const filas = ['a', 'b', 'c'].map(id => ({
  productId: id,
  name: `Producto ${id}`,
  category: null,
  type: 'QUANTITY',
  price: PRECIOS[id as keyof typeof PRECIOS],
  cost: 1,
})) as any[]

function abrir() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const releer = vi.spyOn(cliente, 'invalidateQueries')
  render(
    <I18nextProvider i18n={idiomas}>
      <QueryClientProvider client={cliente}>
        <MemoryRouter>
          <BulkBenchmarkDialog open onOpenChange={() => {}} rows={filas} />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return releer
}

/** Abre, analiza los tres y deja el diálogo en los resultados. */
async function analizar() {
  const releer = abrir()
  fireEvent.click(screen.getByText('Seleccionar todos (3)'))
  fireEvent.click(screen.getByRole('button', { name: 'Analizar 3 productos' }))
  await screen.findByRole('button', { name: 'Aplicar todos (3)' })
  m.avisos = []
  return releer
}
const aplicarTodos = async (n: number) => {
  fireEvent.click(screen.getByRole('button', { name: `Aplicar todos (${n})` }))
  await waitFor(() => expect(m.avisos).toHaveLength(1))
}

const TODOS: Array<[string, number]> = [
  ['a', 10],
  ['b', 20],
  ['c', 30],
]
const LISTO = { title: '3 precios actualizados', description: 'Catálogo sincronizado con el benchmark.' }

beforeEach(async () => {
  await idiomas.changeLanguage('es')
  m.guardados = []
  m.fallan = []
  m.duda = ''
  m.avisos = []
  m.espera = null
  m.confianza = 'medium'
  filas.forEach(f => (f.price = PRECIOS[f.productId as keyof typeof PRECIOS]))
})

describe('D2 · precios en lote: el aviso dice lo que de verdad se guardó', () => {
  it('🔴 fallan todos: aviso de error, ninguno queda «Aplicado» y el reintento manda los tres', async () => {
    m.fallan = ['a', 'b', 'c']
    await analizar()
    await aplicarTodos(3)
    expect(m.avisos).toEqual([
      {
        variant: 'destructive',
        title: 'No se confirmó ningún precio',
        description: 'Sin confirmar: 3. Siguen en la lista para que los reintentes.',
      },
    ])
    expect(screen.queryByText('Aplicado')).not.toBeInTheDocument()

    m.fallan = []
    m.guardados = []
    m.avisos = []
    await aplicarTodos(3)
    expect(m.guardados).toEqual(TODOS)
    expect(m.avisos).toEqual([LISTO])
  })

  it('🔴 falla uno: dice cuántos sí y cuántos no, y el reintento manda sólo el que faltó', async () => {
    m.fallan = ['b']
    await analizar()
    await aplicarTodos(3)
    expect(m.avisos).toEqual([
      {
        variant: 'destructive',
        title: '2 de 3 precios actualizados',
        description: 'Sin confirmar: 1. Sigue en la lista para que lo reintentes.',
      },
    ])
    expect(screen.getAllByText('Aplicado')).toHaveLength(2)

    m.fallan = []
    m.guardados = []
    m.avisos = []
    await aplicarTodos(1)
    expect(m.guardados).toEqual([['b', 20]])
    expect(m.avisos).toEqual([{ ...LISTO, title: '1 precio actualizado' }])
    await waitFor(() => expect(screen.getAllByText('Aplicado')).toHaveLength(3))
    expect(screen.queryByRole('button', { name: /Aplicar todos/ })).not.toBeInTheDocument()
  })

  // hz:dffff673:D9 · saber de cada uno puede tomar 5 minutos sin conexión: no se siguen mandando los que faltan.
  it('de uno no se supo si llegó: no manda los siguientes, y todos ellos siguen en la lista', async () => {
    m.duda = 'b'
    await analizar()
    await aplicarTodos(3)
    expect(m.guardados).toEqual(TODOS.slice(0, 2))
    expect(m.avisos).toMatchObject([
      { title: '1 de 3 precios actualizados', description: 'Sin confirmar: 2. Siguen en la lista para que los reintentes.' },
    ])
  })

  it('🔴 mientras se aplica un precio, los demás «Aplicar» esperan: no queda uno en camino con «Cerrar» libre', async () => {
    let soltar = () => {}
    m.espera = new Promise(r => (soltar = r))
    await analizar()
    fireEvent.click(screen.getAllByRole('button', { name: 'Aplicar' })[0])
    await waitFor(() => expect(m.guardados).toHaveLength(1))
    screen.getAllByRole('button', { name: 'Aplicar' }).forEach(b => expect(b).toBeDisabled())
    soltar()
    expect(await screen.findByText('Aplicado')).toBeInTheDocument()
    screen.getAllByRole('button', { name: 'Aplicar' }).forEach(b => expect(b).toBeEnabled())
  })

  it('🔴 ninguno se confirmó: al cerrar se releen los precios, por si alguno sí quedó guardado', async () => {
    m.fallan = ['a', 'b', 'c']
    const releer = await analizar()
    await aplicarTodos(3)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(releer).toHaveBeenCalledWith({ queryKey: ['inventory-profitability', 'v1'] })
  })

  it('camino bueno: los tres se guardan y el aviso es el de siempre', async () => {
    await analizar()
    await aplicarTodos(3)
    expect(m.guardados).toEqual(TODOS)
    expect(m.avisos).toEqual([LISTO])
    expect(screen.getAllByText('Aplicado')).toHaveLength(3)
  })
})

describe('hz:21f7a41b:D1 · «Aplicar todos» no mueve un precio más de 30 % sin que alguien lo vea', () => {
  const resultados = async () => {
    abrir()
    fireEvent.click(screen.getByText('Seleccionar todos (3)'))
    fireEvent.click(screen.getByRole('button', { name: 'Analizar 3 productos' }))
    await screen.findByText('Resultados del benchmark')
    m.avisos = []
  }

  it('🔴 deja fuera el que sube y el que baja de más; cada uno conserva su «Aplicar»', async () => {
    filas[0].price = 7 // 7 → 10: +43 %
    filas[1].price = 40 // 40 → 20: −50 %
    await resultados()
    expect(screen.getAllByRole('button', { name: 'Aplicar' })).toHaveLength(3)
    expect(screen.getByText(/cambios de hasta 30 %.*\(1 disponible\)/)).toBeInTheDocument()
    await aplicarTodos(1)
    expect(m.guardados).toEqual([['c', 30]])
    fireEvent.click(screen.getAllByRole('button', { name: 'Aplicar' })[0])
    await waitFor(() => expect(m.guardados).toEqual([['c', 30], ['a', 10]]))
  })

  it('30 % justo sí entra', async () => {
    filas[1].price = 20 / 1.3
    filas[2].price = 30 / 0.7
    await resultados()
    expect(screen.getByRole('button', { name: 'Aplicar todos (3)' })).toBeInTheDocument()
  })

  it('un producto en $0 no entra, y sin ninguno que entre no hay «Aplicar todos» pero sí se explica', async () => {
    filas.forEach(f => (f.price = 0))
    await resultados()
    expect(screen.queryByRole('button', { name: /Aplicar todos/ })).not.toBeInTheDocument()
    expect(screen.getByText(/\(0 disponibles\)/)).toBeInTheDocument()
  })

  it('con confianza baja tampoco entra', async () => {
    m.confianza = 'low'
    await resultados()
    expect(screen.queryByRole('button', { name: /Aplicar todos/ })).not.toBeInTheDocument()
  })
})

describe('D5 · la ventana habla el idioma del panel', () => {
  const ESPANOL =
    /[áéíóúñ¿¡]|\b(producto|productos|precio|precios|aplicar|aplicad|cerrar|cancelar|mediana|seleccionad|resultados|costo|disponible|con error|restantes|solo|sin)/i
  const sinNombres = () => (document.body.textContent ?? '').replace(/Producto [abc]/g, '')

  it('🔴 en inglés no queda ningún texto en español: al elegir, en los resultados y en los avisos', async () => {
    await idiomas.changeLanguage('en')
    abrir()
    expect(sinNombres()).not.toMatch(ESPANOL)
    fireEvent.click(screen.getByText('Select all (3)'))
    expect(sinNombres()).not.toMatch(ESPANOL)
    fireEvent.click(screen.getByRole('button', { name: 'Analyze 3 products' }))
    await screen.findByRole('button', { name: 'Apply all (3)' })
    expect(sinNombres()).not.toMatch(ESPANOL)

    m.fallan = ['a']
    fireEvent.click(screen.getAllByRole('button', { name: 'Apply' })[0])
    await waitFor(() => expect(m.avisos).toHaveLength(2))
    m.fallan = []
    fireEvent.click(screen.getAllByRole('button', { name: 'Apply' })[0])
    await screen.findByText('1 applied')
    fireEvent.click(screen.getByRole('button', { name: 'Apply all (2)' }))
    await screen.findByText('3 applied')
    expect(sinNombres()).not.toMatch(ESPANOL)
    expect(m.avisos.map(a => a.title)).toEqual(['Analysis complete', "The price couldn't be applied", '2 prices updated'])
    expect(JSON.stringify(m.avisos)).not.toMatch(ESPANOL)
  })

  it('🔴 con uno solo dice el singular', async () => {
    abrir()
    fireEvent.click(screen.getByText('Producto a'))
    expect(screen.getByRole('button', { name: 'Analizar 1 producto' })).toBeInTheDocument()
    expect(screen.getByText('1 seleccionado')).toBeInTheDocument()
  })

  it('los dos idiomas traen las mismas llaves', () => {
    expect(Object.keys(en.pricing.bulkApply).sort()).toEqual(Object.keys(es.pricing.bulkApply).sort())
  })
})
