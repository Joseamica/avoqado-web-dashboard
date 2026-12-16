/**
 * hz:e25d6dd7:D2 · «Aplicar todos»: si los guardados fallan, el aviso no dice «listo» y el reintento manda sólo los que faltan.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import es from '@/locales/es/inventory.json'

const traducir = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  return typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? '')) : key
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }) }))

const m = vi.hoisted(() => ({
  guardados: [] as Array<[string, number]>,
  fallan: [] as string[],
  avisos: [] as any[],
  espera: null as null | Promise<void>,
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
            confidence: 'high',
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

const filas = ['a', 'b', 'c'].map(id => ({ productId: id, name: `Producto ${id}`, category: null, type: 'QUANTITY', price: 5, cost: 1 })) as any[]

/** Abre, analiza los tres y deja el diálogo en los resultados. */
async function analizar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const releer = vi.spyOn(cliente, 'invalidateQueries')
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <BulkBenchmarkDialog open onOpenChange={() => {}} rows={filas} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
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

const TODOS: Array<[string, number]> = [['a', 10], ['b', 20], ['c', 30]]
const LISTO = { title: '3 precios actualizados', description: 'Catálogo sincronizado con el benchmark.' }

beforeEach(() => {
  m.guardados = []
  m.fallan = []
  m.avisos = []
  m.espera = null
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
        description: 'Sin confirmar: 1. Siguen en la lista para que los reintentes.',
      },
    ])
    expect(screen.getAllByText('Aplicado')).toHaveLength(2)

    m.fallan = []
    m.guardados = []
    m.avisos = []
    await aplicarTodos(1)
    expect(m.guardados).toEqual([['b', 20]])
    await waitFor(() => expect(screen.getAllByText('Aplicado')).toHaveLength(3))
    expect(screen.queryByRole('button', { name: /Aplicar todos/ })).not.toBeInTheDocument()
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
