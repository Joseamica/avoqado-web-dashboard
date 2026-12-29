// hz:fefe1a4f:D4 (Codex r7 #7): la verificación del banco la hace el dueño y puede tardar minutos o no contestar: ahí la ventana sí se puede cerrar, y su
// respuesta tardía no cierra la que se haya abierto después.
import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddPaymentMethodDialog } from '../AddPaymentMethodDialog'

const m = vi.hoisted(() => ({ post: vi.fn(), confirmar: vi.fn(), toast: vi.fn(), alCambiar: null as null | ((e: unknown) => void) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1' } }) }))
vi.mock('@/api', () => ({ default: { post: (...a: unknown[]) => m.post(...a) } }))
vi.mock('@stripe/stripe-js', () => ({ loadStripe: () => Promise.resolve(null) }))
vi.mock('@stripe/react-stripe-js', () => {
  const tarjeta = { on: (_e: string, f: (e: unknown) => void) => (m.alCambiar = f), off: () => undefined }
  const elementos = { getElement: () => tarjeta }
  const stripe = { confirmCardSetup: (...a: unknown[]) => m.confirmar(...a) }
  return {
    Elements: ({ children }: { children: React.ReactNode }) => children,
    CardElement: () => null,
    useStripe: () => stripe,
    useElements: () => elementos,
  }
})

const alGuardar = vi.fn()
function Pantalla() {
  const [abierta, setAbierta] = useState(true)
  return (
    <>
      <button onClick={() => setAbierta(true)}>otra vez</button>
      <AddPaymentMethodDialog open={abierta} onOpenChange={setAbierta} onSuccess={alGuardar} venueId="v1" />
    </>
  )
}
const ventana = () => screen.queryByText('paymentMethods.dialog.title')
const cancelar = () => screen.getByRole('button', { name: 'common:cancel' })
const mandar = async () => {
  render(<Pantalla />)
  act(() => m.alCambiar!({ complete: true }))
  fireEvent.click(screen.getByRole('button', { name: 'paymentMethods.form.submitButton' }))
  await act(async () => undefined)
}

beforeEach(() => {
  vi.clearAllMocks()
  m.post.mockResolvedValue({ data: { data: { clientSecret: 'cs' } } })
})

describe('agregar la tarjeta del plan', () => {
  it('mientras el SERVIDOR prepara la tarjeta no se deja cerrar', async () => {
    m.post.mockReturnValue(new Promise(() => undefined))
    await mandar()
    expect(cancelar()).toBeDisabled()
    fireEvent.keyDown(ventana()!, { key: 'Escape' })
    expect(ventana()).toBeInTheDocument()
  })

  it('🔴 con el banco pendiente se puede cerrar; al contestar tarde avisa y refresca, sin cerrar la que se abrió después', async () => {
    let contestar: (v: unknown) => void = () => undefined
    m.confirmar.mockReturnValue(new Promise(r => (contestar = r)))
    await mandar()
    expect(cancelar()).toBeEnabled()
    fireEvent.click(cancelar())
    await waitFor(() => expect(ventana()).toBeNull())
    fireEvent.click(screen.getByText('otra vez'))
    expect(ventana()).toBeInTheDocument()
    vi.useFakeTimers()
    try {
      contestar({ setupIntent: { status: 'succeeded' } })
      await act(() => vi.advanceTimersByTimeAsync(2_100))
    } finally {
      vi.useRealTimers()
    }
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'paymentMethods.toasts.addSuccess' }))
    expect(alGuardar).toHaveBeenCalledTimes(1)
    expect(ventana()).toBeInTheDocument()
  })

  it('si nadie la cerró, al quedar se cierra sola', async () => {
    m.confirmar.mockResolvedValue({ setupIntent: { status: 'succeeded' } })
    await mandar()
    await waitFor(() => expect(ventana()).toBeNull(), { timeout: 4_000 })
    expect(alGuardar).toHaveBeenCalledTimes(1)
  })

  it('🔴 si el SERVIDOR no contesta, lo dice en llano y no con el texto técnico', async () => {
    m.post.mockRejectedValue(Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' }))
    await mandar()
    expect(await screen.findByText('paymentMethods.errors.addFailed')).toBeInTheDocument()
    expect(cancelar()).toBeEnabled()
  })
})
