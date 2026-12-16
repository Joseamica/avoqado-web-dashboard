/**
 * CEDIS fase 2 (hz:5e629f81:D4): pedir, despachar y recibir en caja o cono, con área, importe y remisión.
 * La pantalla, el formulario y TanStack son de verdad: sólo se finge la red (`@/api`) y quién mira.
 * Regla: viaja lo que la persona contó («3 cajas»), nunca los kilos ya multiplicados; y con un SERVIDOR que todavía no sabe, la
 * pantalla queda como estaba.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import es from '@/locales/es/inventory.json'

const red = vi.hoisted(() => ({
  respuestas: {} as Record<string, unknown>,
  lecturas: [] as string[],
  envios: [] as Array<{ url: string; cuerpo: any }>,
  fallo: null as null | { status: number; data: unknown },
  avisos: vi.fn(),
  descargas: vi.fn(),
  venue: { id: 'cedis', name: 'Almacén', slug: 'cedis', currency: 'MXN', timezone: 'America/Mexico_City', organizationId: 'o1' },
}))
const t = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es)
  if (typeof raw !== 'string') return (opts?.defaultValue as string) ?? key
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ''))
}
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t, i18n: { language: 'es' } }),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: red.avisos }), toast: red.avisos }))
vi.mock('@/services/exportRuns.service', () => ({ descargarBlob: red.descargas }))
vi.mock('@/api', () => {
  const contestar = (url: string) => {
    const llave = Object.keys(red.respuestas).find(fin => url.endsWith(fin))
    const r = llave === undefined ? { status: 404 } : (red.respuestas[llave] as any)
    if (typeof r?.status === 'number') throw Object.assign(new Error(String(r.status)), { response: { status: r.status, data: {} } })
    return { data: r instanceof Blob ? r : { success: true, data: r } }
  }
  const cliente = {
    get: async (url: string, config?: { params?: Record<string, unknown> }) => {
      red.lecturas.push(config?.params ? `${url}?${new URLSearchParams(config.params as Record<string, string>)}` : url)
      return contestar(url)
    },
    post: async (url: string, cuerpo: unknown) => {
      red.envios.push({ url, cuerpo })
      if (red.fallo) throw Object.assign(new Error('fallo'), { response: red.fallo })
      return { data: { success: true, data: red.respuestas['/t1'] ?? { id: 't1' } } }
    },
    interceptors: { request: { use() {} }, response: { use() {} } },
  }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({ onUpdate }: { onUpdate: (v: { range: { from: Date; to: Date } }) => void }) => (
    // Los instantes que entrega el selector de verdad: el 1 y el 10 de diciembre enteros, en la hora del negocio.
    <button onClick={() => onUpdate({ range: { from: new Date('2026-12-01T06:00:00Z'), to: new Date('2026-12-11T05:59:59.999Z') } })}>
      fechas
    </button>
  ),
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    allVenues: [
      { id: 'cedis', name: 'Almacén', organizationId: 'o1', status: 'ACTIVE' },
      { id: 'tienda', name: 'Tienda Centro', organizationId: 'o1', status: 'ACTIVE' },
    ],
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: red.venue.id, venueSlug: 'cedis', venue: red.venue, fullBasePath: '/venues/cedis', isLoading: false }),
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

import { CreateTransferDialog } from '../CreateTransferDialog'
import InterVenueTransferDetailPage from '../InterVenueTransferDetailPage'
import { EN_LA_UNIDAD } from '../presentacionDelTraslado'
import { SurtidoPorArea } from '../SurtidoPorArea'

const f = es.interVenueTransfers.form
const a = es.interVenueTransfers.actions
const presentacion = (name: string, factorToBase: string, transferPrice: string | null | undefined) => ({
  id: name,
  rawMaterialId: 'huevo-c',
  venueId: 'cedis',
  name,
  factorToBase,
  transferPrice,
  isPurchase: false,
  isDefaultOut: false,
})

function pintar(pantalla: ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>{pantalla}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  red.venue = { ...red.venue, id: 'cedis', timezone: 'America/Mexico_City' }
  red.lecturas = []
  red.envios = []
  red.fallo = null
  red.avisos.mockClear()
  red.descargas.mockClear()
})
afterEach(() => {
  cleanup()
})

describe('Nuevo traslado en caja o cono', () => {
  const creado = vi.fn()
  beforeEach(() => {
    creado.mockClear()
    red.respuestas = {
      '/venues/cedis/inventory/raw-materials': [{ id: 'huevo-c', name: 'Huevo', sku: 'H-C', unit: 'KILOGRAM' }],
      '/venues/tienda/inventory/raw-materials': [
        { id: 'huevo-t', name: 'huevo ', sku: 'H-T', unit: 'KILOGRAM' },
        { id: 'harina-t', name: 'Harina', sku: 'HA-T', unit: 'KILOGRAM' },
      ],
      '/raw-materials/huevo-c/presentations': [presentacion('caja', '21.960000', '600.00'), presentacion('cono', '1.830000', null)],
      '/destination-areas': ['Pastelería', 'Cafetería'],
    }
  })

  const campos = () => screen.getAllByRole('combobox').filter(e => e.tagName === 'SELECT') as HTMLSelectElement[]
  const conOpcion = (valor: string) => campos().filter(s => [...s.options].some(o => o.value === valor))
  async function abrir() {
    pintar(<CreateTransferDialog open onClose={() => undefined} onCreated={creado} />)
    fireEvent.change(conOpcion('PUSH')[0], { target: { value: 'PUSH' } })
    fireEvent.change(conOpcion('tienda')[0], { target: { value: 'tienda' } })
    await waitFor(() => expect(conOpcion('huevo-c')).toHaveLength(1))
    await waitFor(() => expect(conOpcion('huevo-t')).toHaveLength(1))
    fireEvent.change(conOpcion('huevo-c')[0], { target: { value: 'huevo-c' } })
  }
  const enviar = () => fireEvent.submit(document.getElementById('inter-venue-transfer-form')!)
  const elegir = async (renglon: number, nombre: string) => {
    await waitFor(() => expect(conOpcion(nombre).length).toBeGreaterThan(renglon))
    fireEvent.change(conOpcion(nombre)[renglon], { target: { value: nombre } })
  }

  it('el mismo huevo a dos áreas: viajan las cajas y los conos, con la equivalencia que se vio', async () => {
    await abrir()
    // El insumo que se llama igual en la tienda queda puesto solo.
    await waitFor(() => expect(conOpcion('huevo-t')[0].value).toBe('huevo-t'))
    await elegir(0, 'caja')
    fireEvent.change(screen.getByLabelText(`${f.quantity} (caja)`), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(f.area), { target: { value: 'Pastelería' } })
    expect(screen.getByText('= 65.88 kg')).toBeInTheDocument()
    expect(screen.getByText(/\$600\.00 por caja/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: f.addItem }))
    // El renglón nuevo hereda el área del anterior.
    await waitFor(() => expect(screen.getAllByLabelText(f.area)).toHaveLength(2))
    expect(screen.getAllByLabelText(f.area)[1]).toHaveValue('Pastelería')
    fireEvent.change(conOpcion('huevo-c')[1], { target: { value: 'huevo-c' } })
    await elegir(1, 'cono')
    fireEvent.change(screen.getByLabelText(`${f.quantity} (cono)`), { target: { value: '2' } })
    fireEvent.change(screen.getAllByLabelText(f.area)[1], { target: { value: 'Cocina' } })
    expect(screen.getByText(f.noPrice)).toBeInTheDocument()
    // Dos clics en el mismo instante: un solo traslado.
    act(() => {
      enviar()
      enviar()
    })

    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(JSON.parse(JSON.stringify(red.envios[0].cuerpo.items))).toEqual([
      {
        sourceRawMaterialId: 'huevo-c',
        destinationRawMaterialId: 'huevo-t',
        destinationArea: 'Pastelería',
        presentationName: 'caja',
        presentationQuantity: 3,
        presentationFactor: 21.96,
        presentationPrice: 600,
      },
      {
        sourceRawMaterialId: 'huevo-c',
        destinationRawMaterialId: 'huevo-t',
        destinationArea: 'Cocina',
        presentationName: 'cono',
        presentationQuantity: 2,
        presentationFactor: 1.83,
        presentationPrice: null,
      },
    ])
    await waitFor(() => expect(creado).toHaveBeenCalled())
  })

  it('con presentaciones no deja mandar «3» a secas: pide en qué se surte; en kilos manda la cantidad de siempre', async () => {
    await abrir()
    await waitFor(() => expect(conOpcion('caja')).toHaveLength(1))
    enviar()
    expect(await screen.findByText(f.presentationRequired)).toBeInTheDocument()
    expect(red.envios).toHaveLength(0)

    fireEvent.change(conOpcion('caja')[0], { target: { value: EN_LA_UNIDAD } })
    fireEvent.change(screen.getByLabelText(`${f.quantity} (kg)`), { target: { value: '50.5' } })
    enviar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(JSON.parse(JSON.stringify(red.envios[0].cuerpo.items))).toEqual([
      { sourceRawMaterialId: 'huevo-c', destinationRawMaterialId: 'huevo-t', quantity: 50.5 },
    ])
  })

  it('si la caja cambió de tamaño mientras capturaba, dice por qué y vuelve a leer la equivalencia', async () => {
    await abrir()
    await elegir(0, 'caja')
    red.fallo = { status: 409, data: { code: 'PRESENTATION_CHANGED', message: 'La presentación «caja» cambió' } }
    red.respuestas['/raw-materials/huevo-c/presentations'] = [presentacion('caja', '20', '600.00')]
    enviar()
    expect(await screen.findByText(f.presentationChanged.replace('{{presentation}}', 'caja'))).toBeInTheDocument()
    expect(red.avisos).toHaveBeenCalledWith(expect.objectContaining({ description: 'La presentación «caja» cambió' }))
    expect(creado).not.toHaveBeenCalled()
    // Sin volver a elegirla no se manda nada; al elegirla viaja lo que ahora se ve.
    red.fallo = null
    red.envios = []
    enviar()
    await elegir(0, 'caja')
    expect(screen.getByText('= 20 kg')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(red.envios).toHaveLength(0)
    enviar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.items[0]).toMatchObject({ presentationName: 'caja', presentationQuantity: 1, presentationFactor: 20 })
  })

  // Codex r4 #3: si la caja se renombró o se borró, el selector seguía ofreciendo la que ya no existe.
  it('si la caja ya no existe, dice por qué y el selector enseña las que quedaron', async () => {
    await abrir()
    await elegir(0, 'caja')
    const message = '«Huevo» ya no tiene la presentación «caja». Elige otra vez en qué se surte.'
    red.fallo = { status: 409, data: { code: 'PRESENTATION_CHANGED', message } }
    red.respuestas['/raw-materials/huevo-c/presentations'] = [presentacion('caja grande', '25', '650.00')]
    enviar()
    expect(await screen.findByText(f.presentationChanged.replace('{{presentation}}', 'caja'))).toBeInTheDocument()
    expect(red.avisos).toHaveBeenCalledWith(expect.objectContaining({ description: message }))
    expect(creado).not.toHaveBeenCalled()
    red.fallo = null
    red.envios = []
    await elegir(0, 'caja grande')
    enviar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.items[0]).toMatchObject({ presentationName: 'caja grande', presentationQuantity: 1, presentationFactor: 25 })
  })

  it('con un SERVIDOR que todavía no surte en presentación, la pantalla queda como estaba', async () => {
    red.respuestas['/raw-materials/huevo-c/presentations'] = [presentacion('caja', '21.96', undefined)]
    delete red.respuestas['/destination-areas']
    await abrir()
    await waitFor(() => expect(red.lecturas.some(u => u.includes('/destination-areas'))).toBe(true))
    await waitFor(() => expect(screen.queryByLabelText(f.area)).toBeNull())
    expect(conOpcion('caja')).toHaveLength(0)
    enviar()
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(JSON.parse(JSON.stringify(red.envios[0].cuerpo.items))).toEqual([
      { sourceRawMaterialId: 'huevo-c', destinationRawMaterialId: 'huevo-t', quantity: 1 },
    ])
  })
})

describe('Despachar y recibir lo que se contó en cajas', () => {
  const renglon = (extra: object = {}) => ({
    id: 'i1',
    unit: 'KILOGRAM',
    quantityRequested: '65.880',
    quantityDispatched: '0',
    quantityReceived: '0',
    quantityVarianceResolved: '0',
    dispatchShortfallReason: null,
    notes: null,
    presentationName: 'caja',
    presentationFactor: '21.960000',
    presentationQuantityRequested: '3.000',
    presentationQuantityDispatched: null,
    presentationQuantityReceived: null,
    presentationQuantityPending: null,
    unitPrice: '600.00',
    amount: '1800.00',
    destinationArea: 'Pastelería',
    sourceRawMaterial: { id: 'huevo-c', name: 'Huevo · caja · Pastelería', sku: 'H-C', unit: 'KILOGRAM', storageLocation: 'A1-P2' },
    destinationRawMaterial: { id: 'huevo-t', name: 'Huevo · caja · Pastelería', sku: 'H-T', unit: 'KILOGRAM' },
    allocations: [],
    ...extra,
  })
  const traslado = (status: string, items: object[], extra: object = {}) => ({
    id: 't1',
    version: 2,
    number: 'TR-0001',
    externalReference: null,
    mode: 'PUSH',
    status,
    organizationId: 'o1',
    notes: null,
    sourceVenueId: 'cedis',
    destinationVenueId: 'tienda',
    sourceVenue: { id: 'cedis', name: 'Almacén', operationalRole: 'CEDIS' },
    destinationVenue: { id: 'tienda', name: 'Tienda Centro', operationalRole: 'STORE' },
    requestedByStaffId: 's1',
    requestedAt: '2026-12-15T10:00:00.000Z',
    createdAt: '2026-12-15T10:00:00.000Z',
    approvedByStaffId: null,
    approvedAt: null,
    rejectedAt: null,
    rejectionReason: null,
    cancelledAt: null,
    cancellationReason: null,
    dispatchedAt: status === 'APPROVED' ? null : '2026-12-15T11:00:00.000Z',
    completedAt: null,
    fiscalUuid: null,
    fiscalReference: null,
    receipts: [],
    varianceResolutions: [],
    totalAmount: '1800.00',
    items,
    ...extra,
  })
  const salio = { quantityDispatched: '65.880', presentationQuantityDispatched: '3.000', presentationQuantityPending: '3.000' }
  const abrir = async (accion: string) => {
    pintar(<InterVenueTransferDetailPage />)
    fireEvent.click(await screen.findByRole('button', { name: accion }))
    return within(await screen.findByRole('dialog'))
  }

  it('despachar: dice dónde está, propone las 3 cajas y manda cajas; con menos pide el motivo', async () => {
    red.respuestas = { '/t1': traslado('APPROVED', [renglon()]) }
    const ventana = await abrir(a.dispatch)
    expect(ventana.getByText('Ubicación: A1-P2')).toBeInTheDocument()
    expect(ventana.getByLabelText(`${f.quantity} (caja)`)).toHaveValue(3)
    fireEvent.change(ventana.getByLabelText(`${f.quantity} (caja)`), { target: { value: '2' } })
    expect(ventana.getByText('= 43.92 kg')).toBeInTheDocument()
    fireEvent.click(ventana.getByRole('button', { name: a.confirm }))
    expect(await ventana.findByText(f.shortfallRequired)).toBeInTheDocument()
    fireEvent.change(ventana.getByLabelText(f.shortfallReason), { target: { value: 'Sólo había dos' } })
    fireEvent.click(ventana.getByRole('button', { name: a.confirm }))
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.items).toEqual([{ itemId: 'i1', presentationQuantity: 2, shortfallReason: 'Sólo había dos' }])
  })

  it('despachar: «Contar en kg» cambia a kilos y manda kilos', async () => {
    red.respuestas = { '/t1': traslado('APPROVED', [renglon()]) }
    const ventana = await abrir(a.dispatch)
    fireEvent.click(ventana.getByRole('button', { name: 'Contar en kg' }))
    expect(ventana.getByLabelText(`${f.quantity} (kg)`)).toHaveValue(65.88)
    act(() => {
      fireEvent.click(ventana.getByRole('button', { name: a.confirm }))
      fireEvent.click(ventana.getByRole('button', { name: a.confirm }))
    })
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(JSON.parse(JSON.stringify(red.envios[0].cuerpo.items))).toEqual([{ itemId: 'i1', quantity: 65.88 }])
  })

  it('recibir 2 de 3 cajas manda cajas; si lo que falta no es exacto, se cuenta en kilos', async () => {
    red.venue = { ...red.venue, id: 'tienda' }
    red.respuestas = {
      '/t1': traslado('IN_TRANSIT', [
        renglon(salio),
        renglon({
          ...salio,
          id: 'i2',
          quantityDispatched: '20.000',
          presentationQuantityDispatched: null,
          presentationQuantityPending: null,
        }),
      ]),
    }
    const ventana = await abrir(a.receive)
    fireEvent.change(ventana.getByLabelText(`${f.quantity} (caja)`), { target: { value: '2' } })
    expect(ventana.getByLabelText(`${f.quantity} (kg)`)).toHaveValue(20)
    fireEvent.click(ventana.getByRole('button', { name: a.confirm }))
    await waitFor(() => expect(red.envios).toHaveLength(1))
    expect(red.envios[0].cuerpo.items).toEqual([
      { itemId: 'i1', presentationQuantity: 2 },
      { itemId: 'i2', quantity: 20 },
    ])
  })

  // Codex r2 #1 y #5: lo que se enseña es lo que se va a registrar, y un renglón de cajas recibido en kilos dice su unidad.
  it('la última pieza dice los kilos que de verdad faltan, y lo recibido en kilos lleva «kg»', async () => {
    red.venue = { ...red.venue, id: 'tienda' }
    const pieza = { ...salio, presentationName: 'pieza', presentationFactor: '1.000400' }
    red.respuestas = {
      '/t1': traslado('PARTIALLY_RECEIVED', [
        renglon({ ...pieza, quantityDispatched: '2.001', quantityReceived: '1.000', presentationQuantityReceived: '1', presentationQuantityPending: '1' }),
        renglon({ ...salio, id: 'i2', quantityReceived: '50.500', presentationQuantityReceived: null, presentationQuantityPending: null }),
      ]),
    }
    const ventana = await abrir(a.receive)
    expect(ventana.getByText('= 1.001 kg')).toBeInTheDocument()
    expect(ventana.getByText('Pendiente: 1 pieza')).toBeInTheDocument()
    expect(ventana.getByText('Pendiente: 15.38 kg')).toBeInTheDocument()
    expect(screen.getByText('50.5 kg')).toBeInTheDocument()
  })

  it('el detalle dice cajas, kilos, importe y total; con un renglón sin precio el total se dice parcial', async () => {
    red.respuestas = { '/t1': traslado('IN_TRANSIT', [renglon(salio), renglon({ ...salio, id: 'i2', unitPrice: null, amount: null })]) }
    pintar(<InterVenueTransferDetailPage />)
    expect((await screen.findAllByText('3 caja')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('65.88 kg').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/1,800\.00/)).toHaveLength(2)
    expect(screen.getByText(f.noPrice)).toBeInTheDocument()
    expect(screen.getByText(es.interVenueTransfers.detail.partialTotal)).toBeInTheDocument()
  })

  it('«Descargar remisión» sale ya despachado, baja el PDF y, si falla, lo dice', async () => {
    const pdf = new Blob(['%PDF'])
    red.respuestas = { '/t1': traslado('IN_TRANSIT', [renglon(salio)]), '/t1/remission': pdf }
    pintar(<InterVenueTransferDetailPage />)
    fireEvent.click(await screen.findByRole('button', { name: a.remission }))
    await waitFor(() => expect(red.descargas).toHaveBeenCalledWith(pdf, 'remision-TR-0001.pdf'))
    red.respuestas['/t1/remission'] = { status: 500 }
    fireEvent.click(await screen.findByRole('button', { name: a.remission }))
    await waitFor(() =>
      expect(red.avisos).toHaveBeenCalledWith(expect.objectContaining({ description: es.interVenueTransfers.messages.remissionError })),
    )
  })

  it('antes de salir no hay remisión, y con un SERVIDOR que todavía no la hace tampoco sale el botón', async () => {
    red.respuestas = { '/t1': traslado('APPROVED', [renglon()]) }
    pintar(<InterVenueTransferDetailPage />)
    await screen.findByText('TR-0001')
    expect(screen.queryByRole('button', { name: a.remission })).toBeNull()
    cleanup()
    red.respuestas = { '/t1': traslado('IN_TRANSIT', [renglon(salio)], { totalAmount: undefined }) }
    pintar(<InterVenueTransferDetailPage />)
    await screen.findByText('TR-0001')
    expect(screen.queryByRole('button', { name: a.remission })).toBeNull()
  })
})

describe('Surtido por área', () => {
  const huevo = { rawMaterialId: 'huevo-c', name: 'Huevo', unit: 'KILOGRAM', quantity: '63.92', amount: '1746.45', missingPrice: true }
  const sal = { rawMaterialId: 'sal', name: 'Sal', unit: 'KILOGRAM', quantity: '4', amount: null, missingPrice: true }
  const areas = [
    {
      destinationVenueId: 'tienda',
      destinationVenueName: 'Tienda Centro',
      area: 'Pastelería',
      amount: '1746.45',
      missingPrice: true,
      items: [huevo],
    },
    { destinationVenueId: 'tienda', destinationVenueName: 'Tienda Centro', area: null, amount: null, missingPrice: true, items: [sal] },
  ]

  it('enseña cada área con lo suyo, dice qué salió sin precio y pide los días del negocio', async () => {
    red.respuestas = { '/supplied-by-area': { totalAmount: '1746.45', missingPrice: true, areas } }
    pintar(<SurtidoPorArea />)
    expect(await screen.findByText('Tienda Centro · Pastelería')).toBeInTheDocument()
    expect(screen.getByText(`Tienda Centro · ${es.interVenueTransfers.supplied.noArea}`)).toBeInTheDocument()
    expect(screen.getByText('63.92 kg')).toBeInTheDocument()
    expect(screen.getByText(es.interVenueTransfers.supplied.partOfIt)).toBeInTheDocument()
    expect(screen.getAllByText(f.noPrice)).toHaveLength(2)
    expect(screen.getByText(es.interVenueTransfers.detail.partialTotal)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'fechas' }))
    await waitFor(() => expect(red.lecturas.slice(-1)[0]).toMatch(/supplied-by-area\?from=2026-12-01&to=2026-12-10$/))
  })

  // Codex r2 #10: con esa zona los días salían nulos y el SERVIDOR contestaba los últimos 30.
  it('con una zona guardada que no existe pide igual los días elegidos', async () => {
    red.venue = { ...red.venue, timezone: 'GMT-6' }
    red.respuestas = { '/supplied-by-area': { totalAmount: null, missingPrice: false, areas: [] } }
    pintar(<SurtidoPorArea />)
    fireEvent.click(screen.getByRole('button', { name: 'fechas' }))
    await waitFor(() => expect(red.lecturas.slice(-1)[0]).toMatch(/supplied-by-area\?from=2026-12-01&to=2026-12-10$/))
  })

  it('sin salidas lo dice; si no se pudo leer, no se ve como si no hubiera', async () => {
    red.respuestas = { '/supplied-by-area': { totalAmount: null, missingPrice: false, areas: [] } }
    pintar(<SurtidoPorArea />)
    expect(await screen.findByText(es.interVenueTransfers.supplied.empty)).toBeInTheDocument()
    expect(screen.queryByText(es.interVenueTransfers.detail.total)).toBeNull()
    cleanup()
    red.respuestas = { '/supplied-by-area': { status: 500 } }
    pintar(<SurtidoPorArea />)
    expect(await screen.findByText(es.interVenueTransfers.messages.loadError)).toBeInTheDocument()
    expect(screen.queryByText(es.interVenueTransfers.supplied.empty)).toBeNull()
  })
})
