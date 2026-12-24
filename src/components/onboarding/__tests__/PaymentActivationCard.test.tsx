/**
 * La tarjeta «Activa tus cobros» del Home (§4.2).
 *
 * 🔴 Lo que fija: no se puede DESCARTAR (a diferencia del checklist normal), cada ítem se marca
 * con la respuesta del servidor y no con una casilla local, y la terminal se compra desde el
 * día 1: se envía al aprobar los documentos (founder, 23-dic-2026).
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.fn()
const navigate = vi.fn()
let venueActual: Record<string, unknown> = { role: 'OWNER', kycStatus: 'NOT_SUBMITTED' }

vi.mock('@/services/paymentActivation.service', () => ({ paymentActivationService: { get: (...a: unknown[]) => get(...a) } }))
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: venueActual.role } }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ fullBasePath: '/venues/mi-negocio', venueId: 'venue_1', venue: venueActual }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: any) => {
      const base = typeof o?.defaultValue === 'string' ? o.defaultValue : k
      return base.replace(/\{\{(\w+)\}\}/g, (_: string, n: string) => String(o?.[n] ?? ''))
    },
  }),
}))

import { PaymentActivationCard } from '../PaymentActivationCard'

function respuesta(over: Record<string, unknown> = {}) {
  return {
    data: {
      data: {
        kycStatus: 'NOT_SUBMITTED',
        entityType: null,
        profile: { complete: false, rfcMasked: null, clabeLast4: null, bankName: null, curpPresent: false, legalAddressPresent: false },
        documents: { required: [], uploaded: [] },
        terminalsCount: 0,
        onlinePaymentsConnected: false,
        ...over,
      },
    },
  }
}

function pintar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <PaymentActivationCard />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  venueActual = { role: 'OWNER', kycStatus: 'NOT_SUBMITTED' }
  get.mockReset().mockResolvedValue(respuesta())
  navigate.mockReset()
  Object.defineProperty(window, 'localStorage', {
    value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    writable: true,
    configurable: true,
  })
})

describe('cuándo aparece', () => {
  it('con KYC sin verificar y rol OWNER se muestra', async () => {
    pintar()
    expect(await screen.findByText(/Activa tus cobros/i)).toBeInTheDocument()
  })

  it('con el KYC VERIFICADO desaparece: ya no hay nada que activar', async () => {
    venueActual = { role: 'OWNER', kycStatus: 'VERIFIED' }
    get.mockResolvedValue(respuesta({ kycStatus: 'VERIFIED' }))
    const { container } = pintar()
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('a un cajero no se le enseña: no es quien captura los datos fiscales', async () => {
    venueActual = { role: 'CASHIER', kycStatus: 'NOT_SUBMITTED' }
    const { container } = pintar()
    await waitFor(() => expect(container).toBeEmptyDOMElement())
    expect(get).not.toHaveBeenCalled()
  })

  it('🔴 NO tiene botón de descartar — sin esto el negocio no cobra', async () => {
    pintar()
    await screen.findByText(/Activa tus cobros/i)
    expect(screen.queryByRole('button', { name: /descartar|dismiss|no mostrar/i })).not.toBeInTheDocument()
  })

  it('se puede CONTRAER, que es distinto de descartar', async () => {
    pintar()
    // Los pasos salen al leer: mientras llega la lectura, uno ya hecho se vería pendiente.
    await screen.findByText(/Dirección de tu local/i)
    await userEvent.setup().click(screen.getByRole('button', { expanded: true }))
    expect(screen.queryByText(/Dirección de tu local/i)).not.toBeInTheDocument()
  })
})

describe('cada ítem se marca con lo que dice el servidor', () => {
  it('el perfil se marca hecho con `profile.complete`, no con un clic', async () => {
    get.mockResolvedValue(respuesta({ profile: { complete: true } }))
    pintar()
    await waitFor(() => expect(screen.getByText(/1 de 4 listos/)).toBeInTheDocument())
  })

  it('los documentos cuentan como hechos cuando el KYC ya está en revisión', async () => {
    get.mockResolvedValue(respuesta({ kycStatus: 'IN_REVIEW' }))
    pintar()
    await waitFor(() => expect(screen.getByText(/1 de 4 listos/)).toBeInTheDocument())
  })

  it('los cobros en línea se marcan con la señal del servidor', async () => {
    get.mockResolvedValue(respuesta({ onlinePaymentsConnected: true }))
    pintar()
    await waitFor(() => expect(screen.getByText(/1 de 4 listos/)).toBeInTheDocument())
  })

  it('la terminal se marca cuando el local ya tiene una', async () => {
    get.mockResolvedValue(respuesta({ kycStatus: 'PENDING_REVIEW', terminalsCount: 1 }))
    pintar()
    await waitFor(() => expect(screen.getByText(/2 de 4 listos/)).toBeInTheDocument())
  })
})

describe('la terminal se compra desde el día 1 (hz:7ec64f51:D2)', () => {
  const filaDeLaTerminal = async () => (await screen.findByText(/Compra tu terminal/i)).closest('li')!

  it('sin documentos se puede comprar, y dice cuándo se envía', async () => {
    pintar()
    const fila = await filaDeLaTerminal()
    expect(fila).toHaveTextContent('La enviamos en cuanto aprobemos tus documentos.')
    await userEvent.setup().click(fila.querySelector('button')!)
    expect(navigate).toHaveBeenCalledWith('/venues/mi-negocio/devices?action=buy')
  })

  it('🔴 ya pagada cuenta como hecha y lleva a su pedido: nunca le ofrece comprar otra', async () => {
    get.mockResolvedValue(respuesta({ terminalOrderId: 'ord_1' }))
    pintar()
    const fila = await filaDeLaTerminal()
    expect(screen.getByText(/1 de 4 listos/)).toBeInTheDocument()
    await userEvent.setup().click(fila.querySelector('button')!)
    expect(navigate).toHaveBeenCalledWith('/venues/mi-negocio/devices/orders/ord_1')
  })

  it('con terminal, «Revisar» lleva a sus aparatos y no al asistente de compra', async () => {
    get.mockResolvedValue(respuesta({ terminalsCount: 1 }))
    pintar()
    await userEvent.setup().click((await filaDeLaTerminal()).querySelector('button')!)
    expect(navigate).toHaveBeenCalledWith('/venues/mi-negocio/devices')
  })

  it('el primer ítem lleva a «activar-cobros», la pantalla que captura todo', async () => {
    pintar()
    const fila = (await screen.findByText(/Dirección de tu local/i)).closest('li')!
    await userEvent.setup().click(fila.querySelector('button')!)
    expect(navigate).toHaveBeenCalledWith('/venues/mi-negocio/activar-cobros')
  })
})
