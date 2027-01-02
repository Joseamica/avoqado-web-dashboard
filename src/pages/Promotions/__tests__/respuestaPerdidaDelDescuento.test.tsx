/**
 * 🔴 DINERO (hz:3d4be3d8:D3, Codex r5 CA5-1): el dueño prende «Caja», el SERVIDOR lo guarda y la respuesta se pierde. Con el `api` de verdad: el
 * cambio pasa por el guardado seguro (hz:dffff673:D9) si el SERVIDOR lo conoce, y si no se repite una vez; de los dos modos lee que se guardó.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import comunes from '@/locales/es/common.json'
import es from '@/locales/es/promotions.json'

const m = vi.hoisted(() => ({ toast: vi.fn(() => ({ dismiss: () => {} })), servidor: vi.fn() }))

vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  return { ...real, default: Object.assign(real.default, { getAdapter: () => m.servidor }) }
})
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }), toast: m.toast }))
vi.mock('@/utils/datetime', async orig => ({
  ...(await orig<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('../hooks/useDiscountFormData', () => ({
  useDiscountFormData: () => ({ products: [], productOptions: [], categoryOptions: [], customerGroupOptions: [], dayOptions: [] }),
}))

i18next.use(initReactI18next).init({
  lng: 'es',
  ns: ['promotions', 'common'],
  defaultNS: 'common',
  resources: { es: { promotions: es, common: comunes } },
  interpolation: { escapeValue: false },
})

import { avisarDeGuardados } from '@/lib/avisosDeGuardado'
import DiscountDetail from '../Discounts/DiscountDetail'

avisarDeGuardados()

/** Los guardados que llegaron al SERVIDOR: por dónde, con qué número y qué traían. */
let llegaron: { ruta: string; numero: unknown; cuerpo: object }[]
/** ¿El SERVIDOR conoce el guardado seguro? */
let conoce: boolean

beforeEach(() => {
  llegaron = []
  m.toast.mockClear()
  let guardado = {
    ...{ id: 'd1', name: 'Martes', type: 'PERCENTAGE', value: 20, scope: 'ITEM', targetItemIds: ['m'], fingerprint: 'h1' },
    ...{ active: true, autoApplyInPos: false, isAutomatic: false, priority: 0, applyBeforeTax: true, isStackable: false },
  }
  m.servidor.mockImplementation(async (config: InternalAxiosRequestConfig) => {
    const { AxiosError } = await import('axios')
    const ruta = new URL(config.url!, 'http://x').pathname
    if (config.method === 'put') {
      const cuerpo = JSON.parse(config.data)
      llegaron.push({ ruta, numero: AxiosHeaders.from(config.headers).get('Idempotency-Key'), cuerpo })
      guardado = { ...guardado, ...cuerpo, fingerprint: 'h2' }
      if (llegaron.length === 1) throw new AxiosError('Network Error', 'ERR_NETWORK', config)
    }
    const data = ruta.endsWith('/pos-devices') ? { supporting: 2, notSupporting: [] } : guardado
    const suyos = conoce ? { 'x-envio-unico': 'sesion-a', ...(config.method === 'put' && { 'x-envio-estado': 'hecho' }) } : {}
    return { status: 200, statusText: '', config, data: JSON.stringify(data), headers: { 'content-type': 'application/json', ...suyos } }
  })
})
afterEach(cleanup)

it.each([
  ['un SERVIDOR anterior: se repite igual, una vez', false, '/api/v1/dashboard/venues/v1/discounts/d1', 1],
  ['el guardado seguro: se repite con su número', true, '/api/v1/dashboard/una-vez/venues/v1/discounts/d1', 2],
])('🔴 con %s, y la persona lee que se guardó', async (_modo, loConoce, porDonde, avisos) => {
  conoce = loConoce
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/d1']}>
        <Routes>
          <Route path="/:discountId" element={<DiscountDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const boton = (name: string) => screen.getByRole('button', { name })
  const editar = await screen.findByRole('button', { name: comunes.edit })
  await waitFor(() => expect(editar).toBeEnabled())
  fireEvent.click(editar)
  for (const paso of ['step2', 'step3', 'step4'] as const) {
    fireEvent.click(boton(comunes.next))
    await screen.findByText(es.discounts.wizard[paso].header)
  }
  fireEvent.click(screen.getByRole('switch', { name: 'Caja' }))
  fireEvent.click(boton(comunes.save))
  fireEvent.click(boton(comunes.save)) // doble clic: un solo guardado

  // Mientras no se sabe, la ventana no se cierra ni se puede volver a guardar.
  await waitFor(() => expect(llegaron).toHaveLength(1))
  expect(boton(comunes.save)).toBeDisabled()
  expect(boton(comunes.cancel)).toBeDisabled()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(screen.getByRole('dialog')).toBeInTheDocument()

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4000 })
  const [uno, dos] = llegaron
  expect(llegaron).toHaveLength(2)
  expect(uno).toMatchObject({ ruta: porDonde, cuerpo: { autoApplyInPos: true, expectedFingerprint: 'h1' } })
  expect(dos).toEqual(uno)
  expect(!!uno.numero).toBe(loConoce)
  const dichos = (m.toast.mock.calls as unknown as [{ title: string }][]).map(([aviso]) => aviso.title)
  expect(dichos).toHaveLength(avisos)
  expect(dichos).toContain(es.discounts.toasts.updateSuccess)
  if (loConoce) expect(dichos.join()).toContain('Tu cambio sí llegó')
})
