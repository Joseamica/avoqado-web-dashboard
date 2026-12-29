// hz:fefe1a4f:D4 (Codex r7 #3): si la política guardada tardaba en releerse, la ventana reabría con la de antes y la nueva llegaba encima de lo que el dueño
// estaba escribiendo. Y la tabla de atrás nunca se releía: se pedía con una llave que nadie lee.
import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PricingPolicyDialog } from '../PricingPolicyDialog'

const m = vi.hoisted(() => ({ leer: vi.fn(), guardar: vi.fn(), tabla: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/inventory.service', async original => ({
  ...(await original<object>()),
  pricingApi: {
    getPolicy: (...a: unknown[]) => m.leer(...a),
    updatePolicy: (...a: unknown[]) => m.guardar(...a),
    calculatePrice: async () => ({ data: { data: null } }),
  },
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
const pintar = () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <Pantalla />
    </QueryClientProvider>,
  )
  return cliente
}
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'save' }))
beforeEach(() => vi.clearAllMocks())

describe('guardar la política de precio con la relectura lenta', () => {
  it('🔴 cierra al guardar; al reabrir espera la nueva en vez de enseñar la de antes, y la tabla también se relee', async () => {
    let llega: (v: unknown) => void = () => undefined
    m.leer.mockResolvedValueOnce(politica(40)).mockReturnValue(new Promise(r => (llega = r)))
    m.tabla.mockResolvedValueOnce('vieja').mockResolvedValue('nueva')
    m.guardar.mockResolvedValue({ data: {} })
    pintar()
    expect(await screen.findByDisplayValue('40')).toBeInTheDocument()
    guardar()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByText('tabla nueva')).toBeInTheDocument()
    fireEvent.click(screen.getByText('otra vez'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('40')).toBeNull()
    expect(screen.queryByRole('button', { name: 'save' })).toBeNull()
    await act(async () => llega(politica(45)))
    expect(await screen.findByDisplayValue('45')).toBeInTheDocument()
  })

  it('🔴 si al reabrir la lectura nunca contesta, a los 30 s se rinde sola y se puede volver a pedir (Codex código r9 #3 y r12 #3)', async () => {
    // Lo que hace axios con una conexión que se queda abierta sin contestar.
    const muda = (_v: string, _p: string, { timeout }: { timeout: number }) =>
      new Promise((_, no) => setTimeout(() => no({ code: 'ECONNABORTED' }), timeout))
    m.leer.mockResolvedValueOnce(politica(40)).mockImplementationOnce(muda).mockResolvedValue(politica(45))
    m.tabla.mockResolvedValue('nueva')
    m.guardar.mockResolvedValue({ data: {} })
    vi.useFakeTimers({ shouldAdvanceTime: true }) // desde el principio: la relectura muda sale al guardar, no al reabrir
    try {
      pintar()
      await screen.findByDisplayValue('40')
      guardar()
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      fireEvent.click(screen.getByText('otra vez'))
      await act(async () => void (await vi.advanceTimersByTimeAsync(30_100)))
      fireEvent.click(screen.getByRole('button', { name: 'retry' }))
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)))
      expect(screen.getByDisplayValue('45')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 lo que ya se está escribiendo no se pisa si llega otra lectura', async () => {
    m.leer.mockResolvedValueOnce(politica(40)).mockResolvedValue(politica(45))
    m.tabla.mockResolvedValue('nueva')
    const cliente = pintar()
    fireEvent.change(await screen.findByDisplayValue('40'), { target: { value: '99' } })
    await act(async () => cliente.invalidateQueries({ queryKey: ['pricing-policy', 'v1'] }))
    expect(m.leer).toHaveBeenCalledTimes(2)
    expect(screen.getByDisplayValue('99')).toBeInTheDocument()
  })

  it('🔴 si al reabrir no se puede leer, no enseña la de antes: lo dice y ofrece reintentar', async () => {
    m.leer.mockResolvedValueOnce(politica(40)).mockRejectedValue(new Error('Network Error'))
    m.tabla.mockResolvedValue('nueva')
    m.guardar.mockResolvedValue({ data: {} })
    pintar()
    await screen.findByDisplayValue('40')
    guardar()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByText('otra vez'))
    const reintentar = await screen.findByRole('button', { name: 'retry' })
    expect(screen.queryByDisplayValue('40')).toBeNull()
    expect(screen.queryByRole('button', { name: 'save' })).toBeNull()
    m.leer.mockResolvedValue(politica(45))
    fireEvent.click(reintentar)
    expect(await screen.findByDisplayValue('45')).toBeInTheDocument()
  })
})
