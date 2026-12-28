// E6a-fix4 C5 (hermano de los envíos de pago al personal): sin red, «Ajustar el pago» de una clase se queda EN PAUSA y se manda
// solo al volver la red. Se dice, y cerrar la ventana lo cancela de verdad. Hooks REALES, QueryClient real y la red apagada con
// `onlineManager`; sólo el servicio es simulado.
import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PagoDeClaseDto } from '@/types/staffPay'
import { useClassPay } from '@/hooks/useStaffPay'
import { AjustePagoClaseModal } from '../components/AjustePagoClaseModal'

const m = vi.hoisted(() => ({ adjust: vi.fn(), classPay: vi.fn(), toast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string, o?: unknown) => (o ? `${k}:${JSON.stringify(o)}` : k) }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatCalendarDate: (d: string) => d }) }))
vi.mock('@/components/ui/full-screen-modal', () => ({
  FullScreenModal: ({ open, children, actions, onClose }: { open: boolean; children: ReactNode; actions?: ReactNode; onClose: () => void }) =>
    open ? (
      <div>
        <button type="button" onClick={onClose}>
          cerrar-ventana
        </button>
        {actions}
        {children}
      </div>
    ) : null,
}))
vi.mock('@/services/staffPay.service', () => ({
  staffPayService: { adjustClass: (...a: unknown[]) => m.adjust(...a), classPay: (...a: unknown[]) => m.classPay(...a) },
}))

const ACTUAL = {
  classSessionId: 'c1',
  estado: 'OK',
  motivo: null,
  monto: '430.00',
  conteo: 6,
  conteoCalculado: 6,
  maxCount: 10,
  countMode: 'BOOKED',
  staffName: 'Ana',
  payLevelName: 'Coach',
  ajuste: null,
  anclada: false,
} as unknown as PagoDeClaseDto

beforeEach(() => {
  vi.clearAllMocks()
  m.adjust.mockResolvedValue(ACTUAL)
})
afterEach(() => onlineManager.setOnline(true))

const guardarSinRed = async () => {
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <AjustePagoClaseModal sessionId="c1" actual={ACTUAL} modo="monto" onClose={onClose} />
    </QueryClientProvider>,
  )
  fireEvent.change(screen.getByLabelText('adjust.amount'), { target: { value: '500' } })
  fireEvent.change(screen.getByLabelText('adjust.reason'), { target: { value: 'Cubrió una clase' } })
  onlineManager.setOnline(false)
  fireEvent.click(screen.getByRole('button', { name: 'adjust.save' }))
  await screen.findByText('offline.willSendAdjustment')
  return onClose
}
const volverLaRed = () =>
  act(async () => {
    onlineManager.setOnline(true)
    await new Promise(r => setTimeout(r, 50))
  })

describe('ajustar el pago de una clase sin red (C5)', () => {
  it('🔴 en pausa dice que se enviará al volver la red, y la ventana se puede cerrar', async () => {
    await guardarSinRed()
    expect(m.adjust).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'cerrar-ventana' })).toBeEnabled()
  })
  it('🔴 cerrar la ventana en pausa es de verdad: al volver la red NO se guarda', async () => {
    const onClose = await guardarSinRed()
    fireEvent.click(screen.getByRole('button', { name: 'cerrar-ventana' }))
    expect(onClose).toHaveBeenCalled()
    await volverLaRed()
    expect(m.adjust).not.toHaveBeenCalled()
  })
  it('sin cerrar, al volver la red se guarda una vez y la ventana se cierra', async () => {
    const onClose = await guardarSinRed()
    await volverLaRed()
    await waitFor(() => expect(m.adjust).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(m.toast).toHaveBeenCalledWith({ title: 'adjust.saved' })
  })
})

// hz:fefe1a4f:D4 (Codex r7 #1 y #5): decía «Algo salió mal» de algo que quizá sí se guardó, y al reabrir con lo viejo el siguiente ajuste lo borraba.
describe('ajustar el pago de una clase sin respuesta', () => {
  const sinRespuesta = () => Object.assign(new Error('timeout of 45000ms exceeded'), { code: 'ECONNABORTED' })
  function Ficha({ onClose }: { onClose: () => void }) {
    const { data, vieja } = useClassPay('c1')
    return (
      <>
        <p>{data ? `ficha ${vieja ? 'vieja' : 'al día'}` : 'cargando'}</p>
        {data && <AjustePagoClaseModal sessionId="c1" actual={data} modo="monto" onClose={onClose} />}
      </>
    )
  }
  const abrir = async (ficha: PagoDeClaseDto) => {
    m.classPay.mockResolvedValueOnce(ficha).mockReturnValue(new Promise(() => undefined))
    m.adjust.mockRejectedValue(sinRespuesta())
    const onClose = vi.fn()
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={cliente}>
        <Ficha onClose={onClose} />
      </QueryClientProvider>,
    )
    await screen.findByText('ficha al día')
    return { onClose, cliente }
  }
  const escribir = (etiqueta: string, value: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value } })
  const enviado = (i: number) => m.adjust.mock.calls[i][2] as Record<string, unknown>

  it('🔴 dice que no se supo, «Reintentar» manda lo mismo con la misma llave, y salir deja la ficha de antes marcada', async () => {
    const { onClose } = await abrir(ACTUAL)
    escribir('adjust.amount', '500')
    escribir('adjust.reason', 'Cubrió una clase')
    fireEvent.click(screen.getByRole('button', { name: 'adjust.save' }))
    expect(await screen.findByText('manualAdjust.uncertain')).toBeInTheDocument()
    expect(m.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'errors.generic' }))
    // No se cambia lo que quizá ya quedó: se repite igual, o se sale a ver qué quedó.
    expect(screen.getByLabelText('adjust.amount')).toHaveValue(500)
    expect(screen.getByLabelText('adjust.amount')).toBeDisabled()
    expect(screen.getByLabelText('adjust.reason')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'adjust.save' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'period.retry' }))
    await waitFor(() => expect(m.adjust).toHaveBeenCalledTimes(2))
    expect(enviado(1)).toEqual(enviado(0))
    await screen.findByText('manualAdjust.uncertain')
    expect(screen.getByText('ficha al día')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'cerrar-ventana' }))
    expect(onClose).toHaveBeenCalled()
    expect(await screen.findByText('ficha vieja')).toBeInTheDocument()
  })

  // Codex r8 #1: tras «Quitar ajustes» sin respuesta, «Guardar» seguía ahí con el monto de antes y lo volvía a poner.
  it('🔴 «Quitar ajustes» sin respuesta: lo único que se puede repetir es quitarlos', async () => {
    await abrir({ ...ACTUAL, ajuste: { payCountOverride: null, payAmountOverride: '430.00', payExcluded: false, reason: 'Antes' } } as unknown as PagoDeClaseDto)
    escribir('adjust.reason', 'Fue un error')
    fireEvent.click(screen.getByRole('button', { name: 'adjust.clear' }))
    await screen.findByText('manualAdjust.uncertain')
    expect(screen.getByRole('button', { name: 'adjust.clear' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'period.retry' }))
    await waitFor(() => expect(m.adjust).toHaveBeenCalledTimes(2))
    expect(enviado(1)).toEqual(enviado(0))
    expect(enviado(1)).toMatchObject({ payAmountOverride: null, payExcluded: false })
  })

  it('una respuesta del servidor (400) sí deja corregir lo escrito', async () => {
    await abrir(ACTUAL)
    m.adjust.mockRejectedValue({ response: { status: 400, data: { message: 'No se puede' } } })
    escribir('adjust.amount', '500')
    escribir('adjust.reason', 'Cubrió una clase')
    fireEvent.click(screen.getByRole('button', { name: 'adjust.save' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se puede' })))
    expect(screen.getByLabelText('adjust.amount')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'adjust.save' })).toBeEnabled()
  })

  it('🔴 con la ventana abierta, lo que llegue de fondo no cambia lo que se va a mandar', async () => {
    const conMonto = { ...ACTUAL, ajuste: { payCountOverride: 7, payAmountOverride: null, payExcluded: false, reason: 'Antes' } } as unknown as PagoDeClaseDto
    const { cliente } = await abrir(conMonto)
    act(() => void cliente.setQueriesData({ predicate: q => q.queryKey.includes('c1') }, { ...ACTUAL, ajuste: null }))
    escribir('adjust.count', '')
    escribir('adjust.reason', 'Ya no')
    // Con lo que tenía al abrir, dejarlo vacío es quitar el ajuste; con lo de fondo (sin ajuste) no dejaría guardar.
    expect(screen.getByRole('button', { name: 'adjust.save' })).toBeEnabled()
  })
})
