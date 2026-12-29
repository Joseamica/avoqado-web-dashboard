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

it('🔴 al volver con internet lento no se edita sobre lo de antes: guardar sólo el ISR no borra el IVA retenido', async () => {
  const contestan: ((d: unknown) => void)[] = []
  vi.mocked(getSalesRetention).mockImplementation(() => new Promise(r => contestan.push(r as never)))
  vi.mocked(setSalesRetention).mockResolvedValue({} as never)
  const cliente = new QueryClient()
  const abrir = () =>
    render(
      <QueryClientProvider client={cliente}>
        <RetencionCard period="2026-12" enabled />
      </QueryClientProvider>,
    )
  const pantalla = abrir()
  await act(async () => contestan[0]({ isrRetenidoCents: 0, ivaRetenidoCents: 0, note: null, hasEntry: false }))
  fireEvent.change(campo('ivaLabel'), { target: { value: '80' } })
  fireEvent.click(guardar())
  await waitFor(() => expect(getSalesRetention).toHaveBeenCalledTimes(2))
  pantalla.unmount()

  abrir()
  expect(campo('isrLabel')).toBeDisabled()
  expect(guardar()).toBeDisabled()
  expect(screen.queryByText('isr.retencion.notCaptured')).not.toBeInTheDocument()
  await act(async () => contestan.at(-1)!({ isrRetenidoCents: 0, ivaRetenidoCents: 80_00, note: null, hasEntry: true }))
  await waitFor(() => expect(campo('ivaLabel')).toHaveValue(80))
  fireEvent.change(campo('isrLabel'), { target: { value: '30' } })
  fireEvent.click(guardar())
  await waitFor(() => expect(setSalesRetention).toHaveBeenCalledTimes(2))
  expect(vi.mocked(setSalesRetention).mock.calls[1][1]).toMatchObject({ isrRetenidoCents: 30_00, ivaRetenidoCents: 80_00 })
})
