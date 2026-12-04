import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import type { ReactElement } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'
import loyaltyEs from '@/locales/es/loyalty.json'
import WalletCardDesigner from '../WalletCardDesigner'

const m = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  venue: {
    venueId: 'v1',
    venueSlug: 'mi-negocio',
    fullBasePath: '/venues/mi-negocio',
    venue: { id: 'v1', name: 'Mi negocio', timezone: 'America/Mexico_City' },
  },
}))
vi.mock('@/api', () => ({ default: { get: m.get, put: m.put, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactElement }) => children }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('../components/CounterPosterCard', () => ({ default: () => null }))
vi.mock('../components/WalletCardPreview', () => ({ WalletCardPreview: () => null }))
vi.mock('@/firebase', () => ({ storage: {}, buildStoragePath: (p: string) => p }))

const DISENO = { backgroundColor: '#112233', foregroundColor: '#ffffff', labelColor: '#ffffff', stampShape: 'CIRCLE' }

/** Pinta el diseñador y deja «Guardar cambios» encendido (cambiar el tema da un cambio sin guardar). */
async function pintar() {
  m.get.mockReset()
  m.put.mockReset()
  m.get.mockImplementation((url: string) =>
    Promise.resolve({
      data: /loyalty\/config/.test(url)
        ? {
            active: true,
            stampsEnabled: true,
            stampsRequired: 7,
            stampRewardType: 'FREE_PRODUCT',
            stampRewardValue: null,
            stampRewardLabel: 'Café',
            maxStampsPerDay: 1,
          }
        : DISENO,
    }),
  )
  const i18n = i18next.createInstance()
  await i18n.use(initReactI18next).init({
    lng: 'es',
    ns: ['loyalty'],
    defaultNS: 'loyalty',
    resources: { es: { loyalty: loyaltyEs } },
    interpolation: { escapeValue: false },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WalletCardDesigner />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Claro' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled())
  return user
}

describe('Diseño de la tarjeta · «Guardar cambios»', () => {
  it('un doble clic manda UNA sola petición, y el siguiente clic, ya terminada, sí guarda otra vez', async () => {
    const user = await pintar()
    let terminar: (ok: boolean) => void = () => undefined
    m.put.mockImplementation(
      () =>
        new Promise((resolver, rechazar) => {
          terminar = ok => (ok ? resolver({ data: { ...DISENO, backgroundColor: '#FFFFFF' } }) : rechazar(new Error('boom')))
        }),
    )
    const boton = screen.getByRole('button', { name: 'Guardar cambios' })

    // Dos y tres clics en el MISMO act: `isPending` de TanStack Query llega con un setTimeout y el botón sigue vivo hasta el redibujo.
    act(() => {
      boton.click()
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(1))
    expect(boton).toBeDisabled()
    await act(async () => terminar(true))
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(1))

    // Ya guardado el botón se apaga (no hay cambios); otro cambio lo enciende y ese clic sí guarda.
    await user.click(screen.getByRole('button', { name: 'Oscuro' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(2))
    await act(async () => terminar(true))
  })

  it('tras un error del servidor el candado se suelta: el siguiente clic sí manda otra petición', async () => {
    const user = await pintar()
    let terminar: (ok: boolean) => void = () => undefined
    m.put.mockImplementation(
      () =>
        new Promise((resolver, rechazar) => {
          terminar = ok => (ok ? resolver({ data: DISENO }) : rechazar(new Error('boom')))
        }),
    )
    const boton = screen.getByRole('button', { name: 'Guardar cambios' })

    act(() => {
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(1))
    await act(async () => terminar(false))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled())
    expect(m.put).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(2))
    await act(async () => terminar(false))
  })
})
