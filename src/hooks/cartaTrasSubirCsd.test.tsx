/**
 * hz:b0c28cec:D6 — Facturapi liga la Carta Manifiesto al emisor cuando ya hay CSD. Al subir el CSD, el panel seguía
 * enseñando «Carta Manifiesto pendiente» (su consulta guardada) hasta recargar la página, y el dueño creía que tenía que
 * firmar otra vez. Subir el CSD ahora vuelve a preguntar el estado de la carta de ESE emisor.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ uploadCsd: vi.fn(), getEmisorProviderStatus: vi.fn(), toast: vi.fn() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/cfdi.service', () => ({
  default: { uploadCsd: m.uploadCsd, getEmisorProviderStatus: m.getEmisorProviderStatus },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))

import { useEmisorProviderStatus, useUploadCsd } from './use-cfdi'

describe('D6 · subir el CSD vuelve a preguntar el estado de la Carta Manifiesto', () => {
  it('«pendiente» pasa a «firmada» sin recargar', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const conCliente = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    m.getEmisorProviderStatus.mockResolvedValueOnce({ provisioned: true, isProductionReady: false, pendingSteps: ['manifiesto'] })
    m.getEmisorProviderStatus.mockResolvedValue({ provisioned: true, isProductionReady: true, pendingSteps: [] })
    m.uploadCsd.mockResolvedValue({ id: 'e1', csdStatus: 'ACTIVE' })

    const { result } = renderHook(() => ({ estado: useEmisorProviderStatus('e1'), subir: useUploadCsd() }), { wrapper: conCliente })
    await waitFor(() => expect(result.current.estado.data?.pendingSteps).toEqual(['manifiesto']))

    await act(async () => {
      await result.current.subir.mutateAsync({ emisorId: 'e1', data: { cerBase64: 'c', keyBase64: 'k', password: 'p' } as any })
    })

    // 🔴 la prueba es esto, no el aviso: la tarjeta deja de decir «pendiente» sola.
    await waitFor(() => expect(result.current.estado.data?.pendingSteps).toEqual([]))
    expect(m.getEmisorProviderStatus).toHaveBeenLastCalledWith('v1', 'e1')
  })
})
