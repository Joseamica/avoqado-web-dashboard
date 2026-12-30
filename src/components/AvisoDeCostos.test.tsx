import { readFileSync } from 'node:fs'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

// hz:e255fb63:D1 (Codex panel r3): el dueño le da «Ver costos» a alguien con el panel abierto. Sólo se finge el SERVIDOR.
const h = vi.hoisted(() => ({ ocultos: true as boolean | undefined }))
vi.mock('@/services/access.service', () => ({
  default: { getAccess: async () => ({ venueId: 'v1', role: 'MANAGER', corePermissions: [], costosOcultos: h.ocultos }) },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
const t = vi.hoisted(() => (k: string) => k)
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }))

import { accessQueryKey } from '@/hooks/access-query-key'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { AvisoDeCostos } from './AvisoDeCostos'
import { Toaster } from './ui/toaster'

beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false
  h.ocultos = true
})
const Costo = () => <p>{useVerCostos() ? 'se ven' : 'no se ven'}</p>
const abrir = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AvisoDeCostos />
      <Costo />
      <input aria-label="nota" />
      <MemoryRouter>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return () => act(() => qc.invalidateQueries({ queryKey: accessQueryKey('v1') }))
}

it('🔴 se los dan: ofrece recargar, los costos siguen sin pintarse y lo tecleado se queda', async () => {
  const releer = abrir()
  await releer()
  expect(screen.queryByText('costsGranted.title')).toBeNull()
  await userEvent.type(screen.getByLabelText('nota'), 'harina')
  h.ocultos = undefined
  await releer()
  expect(await screen.findByText('costsGranted.title')).toBeVisible()
  expect(screen.getByText('timezoneChanged.reload')).toBeVisible()
  expect(screen.getByText('no se ven')).toBeVisible()
  expect(screen.getByLabelText('nota')).toHaveValue('harina')
  h.ocultos = true // se los vuelven a quitar
  await releer()
  await waitFor(() => expect(screen.queryByText('costsGranted.title')).toBeNull())
})

it('🔴 sin tocar nada, se entera solo a los 5 minutos (Codex panel r4 #2)', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  abrir()
  expect(await screen.findByText('no se ven')).toBeVisible()
  h.ocultos = undefined
  await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 + 100))
  expect(await screen.findByText('costsGranted.title')).toBeVisible()
  vi.useRealTimers()
})

it('a quien ya los veía al abrir no le dice nada', async () => {
  h.ocultos = undefined
  const releer = abrir()
  expect(await screen.findByText('se ven')).toBeVisible()
  await releer()
  expect(screen.queryByText('costsGranted.title')).toBeNull()
})

it('está puesto en el panel', () => expect(readFileSync('src/dashboard.tsx', 'utf8')).toMatch(/^\s*<AvisoDeCostos \/>$/m))
