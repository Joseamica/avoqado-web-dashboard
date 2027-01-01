/**
 * hz:35560d5d:D1: «Recibir» (y «Despachar», «Cerrar diferencia») mandaba una llave nueva en CADA envío. Si la respuesta se perdía
 * y la persona volvía a tocar «Confirmar», o daba doble clic, una recepción parcial entraba dos veces al inventario.
 * Regla (v3): la ventana nace con su llave y con la versión del traslado que vio la persona, y no cambian mientras siga abierta:
 * «Confirmar» otra vez repite las dos. Volver a abrirla es otra captura (otra llave, la versión de ese momento); si la persona vuelve
 * a capturar lo mismo sobre «Recibido» ya al día, el SERVIDOR pregunta «¿Son otras?».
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
  respuestas: [] as Array<'perdida' | 'rechazo' | 'cambio' | 'repetida' | 'ok' | (() => Promise<never>)>,
  avisos: vi.fn(),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: red.avisos }), toast: red.avisos }))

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
      if (respuesta === 'cambio')
        throw Object.assign(new Error('409'), { response: { status: 409, data: { code: 'TRANSFER_CHANGED', message: 'Este traslado cambió mientras capturabas' } } })
      if (respuesta === 'repetida')
        throw Object.assign(new Error('409'), {
          response: {
            status: 409,
            data: {
              code: 'RECEIVE_LOOKS_REPEATED',
              message: '¿Son otras?',
              details: { repetidos: [{ itemId: 'item-1', nombre: 'Harina', cantidad: 4, unidad: 'KILOGRAM', recibidoEn: new Date().toISOString(), por: 'Ana' }] },
            },
          },
        })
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
  useVenueDateTime: () => ({ formatDate: (d: string) => d, formatDateTime: (d: string) => d, formatTime: (d: string) => d }),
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

function traslado(status: string, recibido = '0', version = 3) {
  return {
    id: 't1',
    version,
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

function pintar(cliente = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <InterVenueTransferDetailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return cliente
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
  red.avisos.mockClear()
})
afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
})

const cuerpo = (n: number) => red.envios[n].cuerpo as Record<string, unknown>

describe('Recibir un traslado desde el panel: la misma ventana lleva la misma llave y la misma versión (hz:35560d5d:D1)', () => {
  it('tocar «Confirmar» otra vez tras perder la respuesta manda la MISMA llave, la misma versión y lo mismo', async () => {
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
    expect(cuerpo(0)).toMatchObject({ expectedVersion: 3, items: [{ itemId: 'item-1', quantity: 4 }] })
    expect(cuerpo(1)).toEqual(cuerpo(0))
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

  it('si la respuesta se pierde y la relectura trae el traslado ya cambiado, la ventana no se mueve: mismo tope, misma versión (Codex r2 #3)', async () => {
    red.respuestas = ['perdida', 'ok']
    pintar()
    await abrirRecibir()
    const lecturasAntes = red.lecturas
    // Sí había entrado: la relectura trae «Recibido» 4 y la versión 4.
    red.traslado = traslado('PARTIALLY_RECEIVED', '4', 4)
    confirmar()
    await waitFor(() => expect(red.lecturas).toBeGreaterThan(lecturasAntes))
    await waitFor(() => expect(screen.getByText('interVenueTransfers.form.changedWhileOpen')).toBeInTheDocument())
    const campo = screen.getByLabelText('interVenueTransfers.form.quantity') as HTMLInputElement
    expect(campo.value).toBe('4')
    expect(campo.getAttribute('max')).toBe('10')
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].llave).toBe(red.envios[0].llave)
    expect(cuerpo(1)).toEqual(cuerpo(0))
  })

  it('volver a abrir la ventana es otra captura: otra llave y la versión de ese momento (Codex r2 #2)', async () => {
    red.respuestas = ['perdida', 'ok']
    pintar()
    await abrirRecibir()
    // Sí había entrado: la relectura que sigue al error trae la versión 4.
    red.traslado = traslado('PARTIALLY_RECEIVED', '4', 4)
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await screen.findByText('interVenueTransfers.form.changedWhileOpen')
    fireEvent.click(screen.getByRole('button', { name: /interVenueTransfers.actions.back/ }))
    await waitFor(() => expect(screen.queryByLabelText('interVenueTransfers.form.quantity')).toBeNull())
    await abrirRecibir('4')
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].llave).toBeTruthy()
    expect(red.envios[1].llave).not.toBe(red.envios[0].llave)
    expect(cuerpo(1)).toMatchObject({ expectedVersion: 4 })
  })

  it('«¿Son otras?»: la pregunta sale sin cerrar la ventana; «Sí, llegaron otras» manda lo mismo, con la misma llave y la confirmación', async () => {
    red.respuestas = ['repetida', 'ok']
    pintar()
    await abrirRecibir()
    confirmar()
    await screen.findByText('interVenueTransfers.repeated.title')
    expect(screen.getByLabelText('interVenueTransfers.form.quantity')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'interVenueTransfers.repeated.confirm' }))
    await waitFor(() => expect(red.envios).toHaveLength(2))
    expect(red.envios[1].llave).toBe(red.envios[0].llave)
    expect(cuerpo(1)).toEqual({ ...cuerpo(0), confirmarRepetida: true })
    await waitFor(() => expect(screen.queryByLabelText('interVenueTransfers.form.quantity')).toBeNull())
  })

  it('«¿Son otras?» → «Volver» sólo cierra la pregunta: no manda nada y la captura sigue', async () => {
    red.respuestas = ['repetida']
    pintar()
    await abrirRecibir()
    confirmar()
    await screen.findByText('interVenueTransfers.repeated.title')
    fireEvent.click(screen.getByRole('button', { name: 'interVenueTransfers.repeated.back' }))
    await waitFor(() => expect(screen.queryByText('interVenueTransfers.repeated.title')).toBeNull())
    expect(red.envios).toHaveLength(1)
    expect((screen.getByLabelText('interVenueTransfers.form.quantity') as HTMLInputElement).value).toBe('4')
  })

  it.each([
    ['un 409 «el traslado cambió»', 'cambio'],
    ['un éxito', 'ok'],
  ] as const)('%s tardío de una ventana ya cerrada no cierra la ventana nueva ni toca lo capturado (Codex r3 #3)', async (_caso, final) => {
    let soltar!: () => void
    const lenta = () =>
      new Promise<never>((resolver, rechazar) => {
        soltar = () =>
          final === 'ok'
            ? (resolver as (v: unknown) => void)({ data: { success: true, data: red.traslado } })
            : rechazar(Object.assign(new Error('409'), { response: { status: 409, data: { code: 'TRANSFER_CHANGED', message: 'cambió' } } }))
      })
    red.respuestas = [lenta as () => Promise<never>]
    pintar()
    await abrirRecibir()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    // ENCARGADO toca «Volver» con el envío en el aire y abre otra captura.
    fireEvent.click(screen.getByRole('button', { name: /interVenueTransfers.actions.back/ }))
    await waitFor(() => expect(screen.queryByLabelText('interVenueTransfers.form.quantity')).toBeNull())
    await abrirRecibir('2')
    await act(async () => soltar())
    await waitFor(() => expect(screen.getByRole('button', { name: /interVenueTransfers.actions.confirm/ })).toBeEnabled())
    expect((screen.getByLabelText('interVenueTransfers.form.quantity') as HTMLInputElement).value).toBe('2')
  })

  it('salir de la página con el envío en el aire: su respuesta no avisa sobre la captura de la próxima visita (Codex r4 #4)', async () => {
    let soltar!: () => void
    const lenta = () =>
      new Promise<never>(resolver => {
        soltar = () => (resolver as (v: unknown) => void)({ data: { success: true, data: red.traslado } })
      })
    red.respuestas = [lenta as () => Promise<never>]
    const cliente = pintar()
    await abrirRecibir()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    // ENCARGADO toca «Atrás» del navegador y vuelve a entrar: otra visita de la página, el mismo cliente de TanStack.
    cleanup()
    pintar(cliente)
    await abrirRecibir('2')
    await act(async () => soltar())
    expect(red.avisos).not.toHaveBeenCalledWith(expect.objectContaining({ description: 'interVenueTransfers.messages.actionSuccess' }))
    expect((screen.getByLabelText('interVenueTransfers.form.quantity') as HTMLInputElement).value).toBe('2')
  })

  it('mientras se envía no se editan las cantidades: «Sí, llegaron otras» confirma lo que se ve (Codex r4 #3)', async () => {
    let soltar!: () => void
    const lenta = () => new Promise<never>((_, rechazar) => (soltar = () => rechazar(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))))
    red.respuestas = [lenta as () => Promise<never>]
    pintar()
    await abrirRecibir()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(screen.getByLabelText('interVenueTransfers.form.quantity')).toBeDisabled()
    await act(async () => soltar())
    await waitFor(() => expect(screen.getByLabelText('interVenueTransfers.form.quantity')).toBeEnabled())
  })

  it('«Cerrar diferencia»: mientras se envía no se cambia el motivo; el selector no abre (Codex r5 #2)', async () => {
    // Radix abre el selector con pointerdown, y Chromium manda ese evento aunque el <fieldset> esté apagado: hace falta su `disabled`.
    Element.prototype.hasPointerCapture ??= () => false
    Element.prototype.releasePointerCapture ??= () => {}
    let soltar!: () => void
    const lenta = () => new Promise<never>((_, rechazar) => (soltar = () => rechazar(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))))
    red.respuestas = [lenta as () => Promise<never>]
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'interVenueTransfers.actions.variance' }))
    fireEvent.change(await screen.findByLabelText('interVenueTransfers.form.quantity'), { target: { value: '2' } })
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    fireEvent.pointerDown(screen.getByRole('combobox'), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    expect(screen.queryByRole('listbox')).toBeNull()
    await act(async () => soltar())
  })

  it('409 «el traslado cambió»: se cierra la ventana para ver cómo quedó', async () => {
    red.respuestas = ['cambio']
    pintar()
    await abrirRecibir()
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    await waitFor(() => expect(screen.queryByLabelText('interVenueTransfers.form.quantity')).toBeNull())
  })

  it('un rechazo claro del SERVIDOR (400) deja la ventana abierta con lo capturado', async () => {
    red.respuestas = ['rechazo']
    pintar()
    await abrirRecibir('4')
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect((screen.getByLabelText('interVenueTransfers.form.quantity') as HTMLInputElement).value).toBe('4')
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

  it('sin red no se queda en pausa para mandarse solo después: sale y la ventana sigue abierta', async () => {
    red.respuestas = ['perdida']
    pintar()
    await abrirRecibir()
    onlineManager.setOnline(false)
    confirmar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(screen.getByLabelText('interVenueTransfers.form.quantity')).toBeInTheDocument()
  })

  it('«Despachar» otra vez tras perder la respuesta repite la llave y la versión', async () => {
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
    expect(cuerpo(0)).toMatchObject({ expectedVersion: 3 })
    expect(cuerpo(1)).toEqual(cuerpo(0))
  })
})

it('mientras se aprueba no se abre otra captura: su respuesta la cerraba y se perdía el motivo (hz:fefe1a4f:D4)', async () => {
  red.traslado = { ...traslado('REQUESTED'), sourceVenueId: 'destino', destinationVenueId: 'origen', sourceVenue: sucursal('destino'), destinationVenue: sucursal('origen') }
  red.respuestas = [() => new Promise<never>(() => {})]
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <InterVenueTransferDetailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const boton = (cual: string) => screen.getByRole('button', { name: `interVenueTransfers.actions.${cual}` })
  await screen.findByRole('button', { name: 'interVenueTransfers.actions.approve' })
  expect(boton('cancel')).toBeEnabled()
  fireEvent.click(boton('approve'))
  await waitFor(() => expect(boton('cancel')).toBeDisabled())
})
