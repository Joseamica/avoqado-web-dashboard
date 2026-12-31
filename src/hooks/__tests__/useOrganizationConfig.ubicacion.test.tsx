import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Guardar o restaurar la configuración de la organización cambia la ubicación de los promotores en CADA sucursal: la lista
 * «Personalizar por sucursal» se vuelve a leer, o seguiría enseñando la de antes (hz:c2377907:D1).
 */
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ orgId: 'org-1' }) }))
const leerSucursales = vi.fn()
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgPromoterLocationSettings: () => leerSucursales(),
  upsertOrgAttendanceConfig: () => Promise.resolve({}),
  deleteOrgAttendanceConfig: () => Promise.resolve({}),
}))

import { useDeleteOrgAttendanceConfig, useOrgPromoterLocationSettings, useUpsertOrgAttendanceConfig } from '@/hooks/useOrganizationConfig'

const sucursal = (trackPromoterLocation: boolean) => [{ venueId: 'v1', name: 'Tienda 1', trackPromoterLocation }]

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
  return renderHook(
    () => ({ lista: useOrgPromoterLocationSettings(), guardar: useUpsertOrgAttendanceConfig(), restaurar: useDeleteOrgAttendanceConfig() }),
    { wrapper },
  )
}

describe('ubicación por sucursal tras cambiar la configuración de la organización', () => {
  beforeEach(() => {
    leerSucursales.mockReset()
  })

  it.each([
    ['restaurar', true, false],
    ['guardar', false, true],
  ] as const)('%s vuelve a leer la lista', async (accion, antes, despues) => {
    leerSucursales.mockResolvedValueOnce(sucursal(antes)).mockResolvedValue(sucursal(despues))
    const { result } = montar()
    await waitFor(() => expect(result.current.lista.data).toEqual(sucursal(antes)))

    await act(async () => {
      if (accion === 'restaurar') await result.current.restaurar.mutateAsync()
      else await result.current.guardar.mutateAsync({ trackPromoterLocation: true })
    })

    await waitFor(() => expect(result.current.lista.data).toEqual(sucursal(despues)))
  })
})
