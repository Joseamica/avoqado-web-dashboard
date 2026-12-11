/**
 * hz:35560d5d:D1: «Recibir» (y «Despachar», «Cerrar diferencia») mandaba una llave nueva en CADA envío. Si la respuesta se perdía
 * y la persona volvía a tocar «Confirmar», o daba doble clic, una recepción parcial entraba dos veces al inventario.
 * Regla: la llave vive con el ENVÍO, desde «Confirmar» hasta una respuesta clara del SERVIDOR. Mientras siga en duda, volver a
 * confirmar —en la misma ventana o al volver a abrirla— lleva la misma llave y lo que se mandó. Con la respuesta clara, otra llave.
 *
 * La pantalla y TanStack son de verdad: sólo se finge la red (`@/api`) y quién mira.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({
  venue: { id: 'destino', name: 'Sucursal destino', slug: 'destino', currency: 'MXN', timezone: 'America/Mexico_City' },
  traslado: null as unknown,
  lecturas: 0,
  envios: [] as Array<{ url: string; llave: string | undefined; cuerpo: unknown }>,
  /** Qué contesta cada envío, en orden; sin respuesta preparada, éxito con el traslado. */
  respuestas: [] as Array<'perdida' | 'rechazo' | 'ok' | (() => Promise<never>)>,
}))

vi.mock('@/api', () => {
  const cliente = {
    get: async () => {
      red.lecturas += 1
      return { data: { success: true, data: red.traslado } }
    },
    post: async (url: string, cuerpo: unknown, config?: { headers?: Record<string, string> }) => {
      red.envios.push({ url, llave: config?.headers?.['Idempotency-Key'], cuerpo })
      const respuesta = red.respuestas.shift() ?? 'ok'
      if (respuesta === 'perdida') throw Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
      if (respuesta === 'rechazo') throw Object.assign(new Error('400'), { response: { status: 400, data: { message: 'La cantidad excede lo despachado' } } })
      if (typeof respuesta === 'function') return respuesta()
      return { data: { success: true, data: red.traslado } }
    },
    interceptors: { request: { use() {} }, response: { use() {} } },
  }
  return { default: cliente, publicApi: cliente, getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }), subscribeToConnection: () => () => {} }
})
vi.mock('@/hooks/use-current-venue', async original => ({
  ...(await original<typeof import('@/hooks/use-current-venue')>()),
  useCurrentVenue: () => ({ venueId: red.venue.id, venueSlug: 'destino', venue: red.venue, fullBasePath: '/venues/destino', basePath: '/venues/destino', isLoading: false }),
}))
vi.mock('@/utils/datetime', async original => ({
  ...(await original<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ formatDate: (d: string) => d, formatDateTime: (d: string) => d }),
}))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('react-router-dom', async original => ({
  ...(await original<typeof import('react-router-dom')>()),
  useParams: () => ({ transferId: 't1' }),
}))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es', changeLanguage: () => {} } }),
  Trans: () => null,
}))

import InterVenueTransferDetailPage from '@/pages/Inventory/InterVenueTransfers/InterVenueTransferDetailPage'

const sucursal = (id: string) => ({ id, name: id, operationalRole: 'STORE' as const })

function traslado(status: string, recibido = '0') {
  return {
    id: 't1',
    number: 'TR-0001',
    externalReference: null,
    mode: 'PULL',
    status,
    organizationId: 'o1',
    notes: null,
    sourceVenueId: 'origen',
    destinationVenueId: 'destino',
    sourceVenue: sucursal('origen'),
    destinationVenue: sucursal('destino'),
    requestedByStaffId: 's1',
    requestedAt: '2026-12-10T10:00:00.000Z',
    createdAt: '2026-12-10T10:00:00.000Z',
    approvedByStaffId: null,
    approvedAt: null,
    rejectedAt: null,
    rejectionReason: null,
    cancelledAt: null,
    cancellationReason: null,
    dispatchedAt: null,
    completedAt: null,
    fiscalUuid: null,
    fiscalReference: null,
    receipts: [],
    varianceResolutions: [],
    items: [
      {
        id: 'item-1',
        unit: 'KILOGRAM',
        quantityRequested: '10',
        quantityDispatched: status === 'APPROVED' ? '0' : '10',
        quantityReceived: recibido,
        quantityVarianceResolved: '0',
        dispatchShortfallReason: null,
        notes: null,
        sourceRawMaterial: { id: 'rm-o', name: 'Harina', sku: 'HAR', unit: 'KILOGRAM' },
        destinationRawMaterial: { id: 'rm-d', name: 'Harina', sku: 'HAR', unit: 'KILOGRAM' },
        allocations: [],
      },
    ],
  }
}

function pintar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <InterVenueTransferDetailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function abrirRecibir(cantidad = '4') {
  fireEvent.click(await screen.findByRole('button', { name: /interVenueTransfers.actions.receive/ }))
  fireEvent.change(await screen.findByLabelText('interVenueTransfers.form.quantity'), { target: { value: cantidad } })
}

const confirmar = () => fireEvent.click(screen.getByRole('button', { name: /interVenueTransfers.actions.confirm/ }))

beforeEach(() => {
  red.venue = { ...red.venue, id: 'destino' }
  red.traslado = traslado('IN_TRANSIT')
  red.lecturas = 0
  red.envios = []
  red.respuestas = []
})
afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
})

describe('Recibir un traslado desde el panel: la misma ventana lleva la misma llave (hz:35560d5d:D1)', () => {
  it('tocar «Confirmar» otra vez tras perder la respuesta manda la MISMA llave', async () => {
    red.respuestas = ['perdida', 'ok']
    pintar()
    await abrirRecibir()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    // La ventana sigue abierta con lo que capturó la persona: vuelve a tocar «Confirmar».
    await waitFor(() => expect(screen.getByRole('button', { name: /interVenueTransfers.actions.confirm/ })).toBeEnabled())
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[0].llave).toBeTruthy()
    expect(red.envios[1].llave).toBe(red.envios[0].llave)
    expect(red.envios[1].cuerpo).toEqual(red.envios[0].cuerpo)
  })

  it('doble clic: los dos envíos llevan la misma llave', async () => {
    let soltar!: () => void
    const lenta = () => new Promise<never>((_, rechazar) => (soltar = () => rechazar(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))))
    red.respuestas = [lenta as () => Promise<never>, 'ok']
    pintar()
    await abrirRecibir()
    confirmar()
    confirmar()
    await waitFor(() => expect(red.envios.length).toBeGreaterThanOrEqual(1))
    await act(async () => soltar?.())
    for (const envio of red.envios) expect(envio.llave).toBe(red.envios[0].llave)
  })

  it('si falla, la página vuelve a leer el traslado: al cerrar y volver a abrir se ve lo que sí entró', async () => {
    red.respuestas = ['perdida']
    pintar()
    await abrirRecibir()
    const lecturasAntes = red.lecturas
    confirmar()
    await waitFor(() => expect(red.lecturas).toBeGreaterThan(lecturasAntes))
  })

  it('con el envío en duda, volver a abrir la ventana repite la llave y lo que se mandó, sin el tope de «Disponible»', async () => {
    red.respuestas = ['perdida', 'ok']
    pintar()
    await abrirRecibir()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    // Sí había entrado: al volver a leer, «Disponible» ya es 6.
    red.traslado = traslado('PARTIALLY_RECEIVED', '4')
    fireEvent.click(screen.getByRole('button', { name: /interVenueTransfers.actions.back/ }))
    fireEvent.click(await screen.findByRole('button', { name: /interVenueTransfers.actions.receive/ }))
    const cantidad = (await screen.findByLabelText('interVenueTransfers.form.quantity')) as HTMLInputElement
    expect(cantidad.value).toBe('4')
    expect(cantidad.getAttribute('max')).toBeNull()
    expect(screen.getByText('interVenueTransfers.form.finishUncertain')).toBeInTheDocument()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].llave).toBe(red.envios[0].llave)
    expect(red.envios[1].cuerpo).toEqual(red.envios[0].cuerpo)
  })

  it('tras registrarse, la siguiente ventana es otra recepción: otra llave', async () => {
    red.respuestas = ['ok', 'ok']
    pintar()
    await abrirRecibir()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await waitFor(() => expect(screen.queryByLabelText('interVenueTransfers.form.quantity')).toBeNull())
    await abrirRecibir('2')
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].llave).toBeTruthy()
    expect(red.envios[1].llave).not.toBe(red.envios[0].llave)
  })

  it('un rechazo claro del SERVIDOR cierra ese envío: al volver a abrir, otra llave y la captura de siempre', async () => {
    red.respuestas = ['rechazo', 'ok']
    pintar()
    await abrirRecibir('4')
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: /interVenueTransfers.actions.back/ }))
    fireEvent.click(await screen.findByRole('button', { name: /interVenueTransfers.actions.receive/ }))
    expect(((await screen.findByLabelText('interVenueTransfers.form.quantity')) as HTMLInputElement).value).toBe('10')
    expect(screen.queryByText('interVenueTransfers.form.finishUncertain')).toBeNull()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].llave).not.toBe(red.envios[0].llave)
  })

  it('sin red no se queda en pausa para mandarse solo después: sale y queda en duda', async () => {
    red.respuestas = ['perdida']
    pintar()
    await abrirRecibir()
    onlineManager.setOnline(false)
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
  })

  it('«Despachar» otra vez tras perder la respuesta repite la llave', async () => {
    red.traslado = traslado('APPROVED')
    red.venue = { ...red.venue, id: 'origen' }
    red.respuestas = ['perdida', 'ok']
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: /interVenueTransfers.actions.dispatch/ }))
    await screen.findByLabelText('interVenueTransfers.form.quantity')
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: /interVenueTransfers.actions.confirm/ })).toBeEnabled())
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[0].url).toMatch(/\/dispatch$/)
    expect(red.envios[1].llave).toBe(red.envios[0].llave)
  })
})
