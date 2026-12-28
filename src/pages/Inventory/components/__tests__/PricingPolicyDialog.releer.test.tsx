// hz:fefe1a4f:D4 (Codex r7 #3): si la política guardada tardaba en releerse, la ventana reabría con la de antes y la nueva llegaba encima de lo que el dueño
// estaba escribiendo. Y la tabla de atrás nunca se releía: se pedía con una llave que nadie lee.
import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PricingPolicyDialog } from '../PricingPolicyDialog'

const m = vi.hoisted(() => ({ leer: vi.fn(), guardar: vi.fn(), tabla: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/inventory.service', async original => ({
  ...(await original<object>()),
  pricingApi: { getPolicy: (...a: unknown[]) => m.leer(...a), updatePolicy: (...a: unknown[]) => m.guardar(...a), calculatePrice: async () => ({ data: { data: null } }) },
}))

const politica = (minimumPrice: number) => ({ data: { data: { pricingStrategy: 'MANUAL', minimumPrice } } })
function Pantalla() {
  const [abierta, setAbierta] = useState(true)
  const { data } = useQuery({ queryKey: ['products-with-recipes', 'v1', ''], queryFn: m.tabla })
  return (
    <>
      <p>{`tabla ${data ?? 'cargando'}`}</p>
      <button onClick={() => setAbierta(true)}>otra vez</button>
      <PricingPolicyDialog open={abierta} onOpenChange={setAbierta} product={{ id: 'p1', name: 'Café', price: 50 } as never} />
    </>
  )
}
beforeEach(() => vi.clearAllMocks())

describe('guardar la política de precio con la relectura lenta', () => {
  it('🔴 a los 10 s cierra; al reabrir espera la nueva en vez de enseñar la de antes, y la tabla también se relee', async () => {
    let llega: (v: unknown) => void = () => undefined
    m.leer.mockResolvedValueOnce(politica(40)).mockReturnValueOnce(new Promise(() => undefined)).mockReturnValue(new Promise(r => (llega = r)))
    m.tabla.mockResolvedValueOnce('vieja').mockResolvedValue('nueva')
    m.guardar.mockResolvedValue({ data: {} })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Pantalla />
      </QueryClientProvider>,
    )
    expect(await screen.findByDisplayValue('40')).toBeInTheDocument()
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: 'save' }))
      await act(() => vi.advanceTimersByTimeAsync(9_000))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByText('tabla nueva')).toBeInTheDocument()
      await act(() => vi.advanceTimersByTimeAsync(1_500))
      expect(screen.queryByRole('dialog')).toBeNull()
      fireEvent.click(screen.getByText('otra vez'))
      await act(() => vi.advanceTimersByTimeAsync(100))
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.queryByDisplayValue('40')).toBeNull()
      expect(screen.queryByRole('button', { name: 'save' })).toBeNull()
      await act(async () => llega(politica(45)))
      await act(() => vi.advanceTimersByTimeAsync(100))
      expect(screen.getByDisplayValue('45')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
