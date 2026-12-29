/** Capturar la retención con internet lento, con los hooks reales: guardar reemplaza los dos importes, así que nunca se parte de una lectura vieja. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { getSalesRetention, setSalesRetention } from '@/services/fiscal/salesRetention.service'
import { RetencionCard } from './Isr'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/services/fiscal/salesRetention.service', async original => ({
  ...(await original<typeof import('@/services/fiscal/salesRetention.service')>()),
  getSalesRetention: vi.fn(),
  setSalesRetention: vi.fn(),
}))

const campo = (n: string) => screen.getByLabelText(`isr.retencion.${n}`) as HTMLInputElement
const guardar = () => screen.getByRole('button', { name: 'isr.retencion.save' })

const contestan: ((d: unknown) => void)[] = []
const lectura = (iva: number) => ({ isrRetenidoCents: 0, ivaRetenidoCents: iva, note: null, hasEntry: iva > 0 })

/** Captura $80 de IVA retenido, sale de la pantalla y regresa; la lectura nueva no ha llegado. */
async function guardaSaleYRegresa(lecturas = 2) {
  contestan.length = 0
  vi.mocked(getSalesRetention).mockClear()
  vi.mocked(getSalesRetention).mockImplementation(() => new Promise(r => contestan.push(r as never)))
  const cliente = new QueryClient()
  const abrir = () =>
    render(
      <QueryClientProvider client={cliente}>
        <RetencionCard period="2026-12" enabled />
      </QueryClientProvider>,
    )
  const pantalla = abrir()
  await act(async () => contestan[0](lectura(0)))
  fireEvent.change(campo('ivaLabel'), { target: { value: '80' } })
  fireEvent.click(guardar())
  await waitFor(() => expect(getSalesRetention).toHaveBeenCalledTimes(lecturas))
  await waitFor(() => expect(setSalesRetention).toHaveBeenCalled())
  pantalla.unmount()
  abrir()
}
async function guardaSoloElIsr() {
  vi.mocked(setSalesRetention).mockClear().mockResolvedValue(lectura(80_00) as never)
  fireEvent.change(campo('isrLabel'), { target: { value: '30' } })
  fireEvent.click(guardar())
  await waitFor(() => expect(setSalesRetention).toHaveBeenCalled())
  expect(vi.mocked(setSalesRetention).mock.calls[0][1]).toMatchObject({ isrRetenidoCents: 30_00, ivaRetenidoCents: 80_00 })
}

it('🔴 al volver con internet lento enseña lo que se guardó: capturar sólo el ISR no borra el IVA retenido', async () => {
  vi.mocked(setSalesRetention).mockResolvedValue(lectura(80_00) as never)
  await guardaSaleYRegresa()
  expect(campo('ivaLabel')).toHaveValue(80)
  expect(campo('isrLabel')).toBeEnabled()
  await guardaSoloElIsr()
})

it('🔴 si se perdió la respuesta al guardar, no se edita sobre lo de antes: espera a la lectura nueva', async () => {
  vi.mocked(setSalesRetention).mockRejectedValue(new Error('Network Error')) // el SERVIDOR sí la guardó
  await guardaSaleYRegresa()
  expect(campo('isrLabel')).toBeDisabled()
  expect(guardar()).toBeDisabled()
  expect(screen.queryByText('isr.retencion.notCaptured')).not.toBeInTheDocument()
  await act(async () => contestan[contestan.length - 1](lectura(80_00)))
  await waitFor(() => expect(campo('ivaLabel')).toHaveValue(80))
  await guardaSoloElIsr()
})

it('🔴 si sale y regresa mientras todavía se guarda, la tarjeta espera a que termine y enseña lo guardado', async () => {
  let termina = (_: unknown) => {}
  vi.mocked(setSalesRetention).mockImplementation(() => new Promise(r => (termina = r)) as never)
  await guardaSaleYRegresa(1)
  expect(campo('isrLabel')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'isr.retencion.saving' })).toBeDisabled()
  await act(async () => termina(lectura(80_00)))
  await waitFor(() => expect(campo('ivaLabel')).toHaveValue(80))
  await guardaSoloElIsr()
})
