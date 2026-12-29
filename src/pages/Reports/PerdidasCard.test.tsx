/** Las pérdidas de años anteriores con internet lento (hz:f2a864fc:D4): sólo viaja lo que se tocó. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import { getFiscalLoss, setFiscalLoss } from '@/services/fiscal/fiscalLoss.service'
import { PerdidasCard } from './Isr'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
const avisos = vi.hoisted(() => [] as { title: string }[])
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: { title: string }) => void avisos.push(a) }) }))
vi.mock('@/services/fiscal/fiscalLoss.service', async original => ({
  ...(await original<typeof import('@/services/fiscal/fiscalLoss.service')>()),
  getFiscalLoss: vi.fn(),
  setFiscalLoss: vi.fn(),
}))

const campo = (n: string) => screen.getByLabelText(`isr.perdidas.${n}`) as HTMLInputElement
const saldo = (pendingCents: number) => ({ pendingCents, note: null, hasEntry: pendingCents > 0 })

/** Captura $50,000 de saldo, sale y regresa; la lectura nueva todavía no llega. */
async function guardaSaleYRegresa() {
  const cliente = new QueryClient()
  const abrir = () =>
    render(
      <QueryClientProvider client={cliente}>
        <PerdidasCard enabled />
      </QueryClientProvider>,
    )
  vi.mocked(getFiscalLoss)
    .mockResolvedValueOnce(saldo(0) as never)
    .mockReturnValue(new Promise(() => {}))
  const pantalla = abrir()
  await waitFor(() => expect(campo('saldoLabel')).toBeEnabled())
  fireEvent.change(campo('saldoLabel'), { target: { value: '50000' } })
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'isr.perdidas.save' })))
  expect(setFiscalLoss).toHaveBeenCalledTimes(1)
  pantalla.unmount()
  abrir()
}
async function guardaSoloLaNota() {
  fireEvent.change(campo('noteLabel'), { target: { value: 'Según la anual' } })
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'isr.perdidas.save' })))
  expect(vi.mocked(setFiscalLoss).mock.calls[1][1]).toEqual({ note: 'Según la anual' }) // el SERVIDOR conserva el saldo
}
beforeEach(() => {
  avisos.length = 0
  vi.mocked(setFiscalLoss).mockReset()
})

it('🔴 al volver con internet lento enseña el saldo guardado: escribir sólo la nota no lo deja en $0', async () => {
  vi.mocked(setFiscalLoss).mockResolvedValue(saldo(50_000_00) as never)
  await guardaSaleYRegresa()
  expect(campo('saldoLabel')).toHaveValue(50000)
  await guardaSoloLaNota()
})

it('🔴 si sale y regresa mientras todavía se guarda, espera a que termine y enseña el saldo guardado', async () => {
  let termina = (_: unknown) => {}
  vi.mocked(setFiscalLoss)
    .mockImplementationOnce(() => new Promise(r => (termina = r)) as never)
    .mockResolvedValue(saldo(50_000_00) as never)
  await guardaSaleYRegresa()
  expect(campo('saldoLabel')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'isr.perdidas.saving' })).toBeDisabled()
  await act(async () => termina(saldo(50_000_00)))
  await waitFor(() => expect(campo('saldoLabel')).toHaveValue(50000))
  await guardaSoloLaNota()
})

it.each([
  [
    'el SERVIDOR lo rechaza: dice que no se guardó y por qué',
    'saveError',
    { response: { status: 400, data: { message: 'No va en negativo.' } } },
  ],
  [
    'se pierde la respuesta: dice que no se sabe, no que falló',
    'unconfirmed',
    { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } } },
  ],
])('🔴 sale y regresa mientras se guarda, y %s (una vez)', async (_caso, texto, error) => {
  let rechaza = (_: unknown) => {}
  vi.mocked(setFiscalLoss).mockImplementation(() => new Promise((_, r) => (rechaza = r)) as never)
  await guardaSaleYRegresa()
  await act(async () => rechaza(error))
  await waitFor(() =>
    expect(avisos).toEqual([{ title: `isr.perdidas.${texto}`, description: error.response.data.message, variant: 'destructive' }]),
  )
})

it('🔴 doble clic en «Guardar»: un solo envío y un solo aviso', async () => {
  vi.mocked(getFiscalLoss)
    .mockResolvedValueOnce(saldo(0) as never)
    .mockResolvedValue(saldo(50_000_00) as never)
  vi.mocked(setFiscalLoss).mockResolvedValue(saldo(50_000_00) as never)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PerdidasCard enabled />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(campo('saldoLabel')).toBeEnabled())
  const boton = screen.getByRole('button', { name: 'isr.perdidas.save' })
  await act(async () => (fireEvent.click(boton), void fireEvent.click(boton)))
  await waitFor(() => expect(avisos).toEqual([{ title: 'isr.perdidas.saved' }]))
  await act(async () => void fireEvent.click(boton)) // el segundo clic llega cuando el SERVIDOR ya contestó
  expect(setFiscalLoss).toHaveBeenCalledTimes(1)
  expect(avisos).toHaveLength(1)
})
