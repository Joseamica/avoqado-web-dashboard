// Sin «Programa de Lealtad» el SERVIDOR contesta 403 y la lectura se repite 1, 2 y 4 s después: la dueña veía 7 s de cuadros grises en vez
// del cartel, y si se iba antes no contaba que quiso usarla. Aquí el SERVIDOR contesta sólo su plan: el cartel no espera a la página.
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import type { ComponentType } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import billing from '@/locales/es/billing.json'
import loyalty from '@/locales/es/loyalty.json'
import LoyaltySettings from '../LoyaltySettings'
import WalletCardDesigner from '../WalletCardDesigner'

const m = vi.hoisted(() => ({
  concedidas: [] as string[],
  /** Los avisos de «quiso usar algo cerrado» que llegaron al SERVIDOR. */
  toques: [] as string[],
  /** Las lecturas de la página que siguen sin respuesta: cada una se puede negar. */
  negar: [] as ((error: unknown) => void)[],
}))
vi.mock('@/api', () => {
  const sinContestar = () => new Promise((_, reject) => void m.negar.push(reject))
  const suPlan = () => ({
    tier: 'FREE',
    grandfathered: false,
    exempt: false,
    grantedFeatureCodes: m.concedidas,
    planId: 'FREE',
    planName: 'Gratis',
    planLadder: [
      { id: 'FREE', nombre: 'Gratis', rango: 0 },
      { id: 'PRO', nombre: 'Pro', rango: 1 },
    ],
    planFeaturePlans: { LOYALTY_PROGRAM: 'PRO' },
  })
  return {
    default: {
      get: (url: string) => (url.endsWith('/plan-tier') ? Promise.resolve({ data: { data: suPlan() } }) : sinContestar()),
      post: async (url: string) => void m.toques.push(url),
    },
    publicApi: { get: sinContestar },
  }
})
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ activeVenue: { id: 'v1', slug: 'un-negocio', name: 'Un negocio', status: 'ACTIVE', timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: 'OWNER', can: () => true, canFeature: () => false, isWhiteLabelEnabled: false }),
}))

let client: QueryClient
async function pintar(Pagina: ComponentType) {
  const i18n = i18next.createInstance()
  await i18n.use(initReactI18next).init({ lng: 'es', resources: { es: { billing, loyalty } }, interpolation: { escapeValue: false } })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Pagina />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
}
const PAGINAS = [
  { titulo: 'Programa de Lealtad', Pagina: LoyaltySettings },
  { titulo: 'Tarjeta digital', Pagina: WalletCardDesigner },
]

beforeEach(() => {
  m.concedidas = []
  m.toques = []
  m.negar = []
})

describe('Lealtad: el cartel no espera a que la página cargue', () => {
  it.each(PAGINAS)('«$titulo» sin la función: sale el cartel de una vez y cuenta UNA vez que quiso usarla', async ({ Pagina }) => {
    const { container } = await pintar(Pagina)
    const cartel = 'Esta función es parte del plan Pro. Mejora para empezar a usarla en tu sucursal.'
    expect(await screen.findByText(cartel)).toBeInTheDocument()
    expect(container.querySelector('.animate-pulse')).not.toBeNull()
    expect(m.toques).toEqual([expect.stringMatching(/\/toque-cerrado$/)])

    // Llega el 403: el cartel sigue ahí y no se vuelve a contar.
    await act(async () => m.negar.forEach(negar => negar({ response: { status: 403 } })))
    await waitFor(() => expect(container.querySelector('.animate-pulse')).toBeNull())
    expect(screen.getByText(cartel)).toBeInTheDocument()
    expect(m.toques).toHaveLength(1)
  })

  it.each(PAGINAS)('«$titulo» con la función: el esqueleto de siempre mientras carga, sin cartel', async ({ Pagina }) => {
    m.concedidas = ['LOYALTY_PROGRAM']
    const { container } = await pintar(Pagina)
    await waitFor(() => expect(client.getQueryState(['venueFeatures', 'v1', 'planTier'])?.status).toBe('success'))
    expect(container.querySelector('.animate-pulse')).toBeVisible()
    expect(screen.queryByText(/Esta función es parte del plan/)).toBeNull()
    expect(m.toques).toEqual([])
  })
})
