// hz:bac16d16:D1 · Mandar la orden al proveedor por correo, desde Avoqado, y cómo terminó.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import api from '@/api'
import es from '@/locales/es/purchaseOrders.json'
import { PurchaseOrderStatus, type CorreoAlProveedor as Info, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { CorreoAlProveedor } from './CorreoAlProveedor'

const toast = vi.hoisted(() => vi.fn())
const can = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: () => '26 dic, 14:30' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, valores: Record<string, string> = {}) => {
      const texto = key.split('.').reduce<any>((o, k) => o?.[k], es)
      return typeof texto === 'string' ? texto.replace(/{{(\w+)}}/g, (_, k) => valores[k]) : key
    },
  }),
}))

const CORREO = 'compras@proveedor.mx'
const PIDE = `Se lo mandamos a ${CORREO} con los productos y precios de esta orden.`
const info = (cambios: Partial<Info> = {}): Info => ({
  correo: CORREO,
  puedeMandar: true,
  motivo: null,
  motivoClave: null,
  revision: 2,
  ultimo: null,
  pudoLlegar: null,
  enCamino: false,
  porSaberse: false,
  ...cambios,
})
const intento = (estado: 'ENVIADO' | 'NO_SALIO' | 'EN_DUDA', correo = CORREO) => ({ estado, correo, fecha: '2026-12-26T20:30:00.000Z' })

function montar(correoAlProveedor: Info | undefined = info(), orden: Partial<PurchaseOrder> = {}) {
  const client = new QueryClient()
  const releer = vi.spyOn(client, 'invalidateQueries')
  const purchaseOrder = {
    id: 'po',
    venueId: 'venue',
    status: PurchaseOrderStatus.CONFIRMED,
    updatedAt: '2026-12-26T18:00:00.000Z',
    supplier: { name: 'La Central' },
    correoAlProveedor,
    ...orden,
  } as PurchaseOrder
  client.setQueryData(['purchase-order', 'venue', 'po'], { success: true, data: purchaseOrder })
  const pintar = (orden: PurchaseOrder) => (
    <QueryClientProvider client={client}>
      <CorreoAlProveedor purchaseOrder={orden} />
    </QueryClientProvider>
  )
  const { rerender } = render(pintar(purchaseOrder))
  return { client, releer, releida: (nueva: Info) => rerender(pintar({ ...purchaseOrder, correoAlProveedor: nueva })) }
}
const contesta = (data: object) => ({ data: { success: true, data } }) as never
const rechaza = (status: number, code: string, message: string) => ({ isAxiosError: true, response: { status, data: { code, message } } })
const abrir = () => fireEvent.click(screen.getByRole('button', { name: 'Mandar por correo' }))
const boton = (name: string) => screen.queryByRole('button', { name })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  toast.mockReset()
  can.mockReturnValue(true)
  onlineManager.setOnline(true)
})

it('pregunta con el proveedor y su dirección; «Mandar» lo pide una vez con lo que se ve, aunque sea doble clic', async () => {
  let responder: (r: never) => void = () => undefined
  const post = vi.spyOn(api, 'post').mockReturnValue(new Promise(r => (responder = r)) as never)
  const { client, releer } = montar()
  abrir()
  expect(screen.getByText('¿Mandar el pedido a La Central por correo?')).toBeInTheDocument()
  expect(screen.getByText(PIDE)).toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()

  const mandar = screen.getByRole('button', { name: 'Mandar' })
  fireEvent.click(mandar)
  fireEvent.click(mandar)
  await waitFor(() => expect(boton('Ahora no')).toBeDisabled())
  await waitFor(() => expect(post).toHaveBeenCalled())
  expect(post).toHaveBeenCalledExactlyOnceWith(
    '/api/v1/dashboard/venues/venue/inventory/purchase-orders/po/email',
    { updatedAt: '2026-12-26T18:00:00.000Z', correo: CORREO, revision: 2 },
    expect.objectContaining({ repetible: false }),
  )
  // Mientras se manda no se cierra: su respuesta todavía tiene que decir cómo terminó.
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
  expect(screen.getByRole('alertdialog')).toBeInTheDocument()

  const despues = info({ revision: 4, ultimo: intento('ENVIADO') })
  await act(async () => responder(contesta({ estado: 'ENVIADO', correo: CORREO, correoAlProveedor: despues })))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(toast).toHaveBeenCalledWith({ description: `Correo enviado a ${CORREO}` })
  // La ficha ya enseña lo que dijo el SERVIDOR, sin esperar la relectura.
  expect(client.getQueryData<any>(['purchase-order', 'venue', 'po']).data.correoAlProveedor).toEqual(despues)
  expect(releer).toHaveBeenCalledWith({ queryKey: ['purchase-order', 'venue', 'po'] })
})

it('respuesta perdida: no dice que falló, y «Reintentar» repite la MISMA confirmación', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new Error('Network Error'))
  montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  expect(
    await screen.findByText('No pudimos confirmar si el correo salió. Toca «Reintentar»: si ya le llegó, no se le manda otro.'),
  ).toBeInTheDocument()
  expect(screen.queryByText(PIDE)).not.toBeInTheDocument()

  post.mockResolvedValueOnce(contesta({ estado: 'ENVIADO', correo: CORREO, correoAlProveedor: info() }))
  fireEvent.click(screen.getByRole('button', { name: 'common:retry' }))
  await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
  expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1])
})

it('el SERVIDOR dice «en duda»: también se reintenta', async () => {
  vi.spyOn(api, 'post').mockResolvedValue(contesta({ estado: 'EN_DUDA', correo: CORREO, mensaje: 'x', correoAlProveedor: info() }))
  montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  expect(await screen.findByText(/No pudimos confirmar si el correo salió/)).toBeInTheDocument()
  expect(boton('common:retry')).toBeEnabled()
  expect(toast).not.toHaveBeenCalled()
})

it('sin internet: lo dice, no sale nada, no se queda guardado para después y se puede reintentar', async () => {
  const post = vi.spyOn(api, 'post')
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  onlineManager.setOnline(false)
  const { releer } = montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  expect(await screen.findByText('Sin internet: el correo no se mandó. Toca «Reintentar» cuando vuelva.')).toBeInTheDocument()
  expect(boton('common:retry')).toBeEnabled()
  await act(async () => onlineManager.setOnline(true))
  expect(post).not.toHaveBeenCalled()
  expect(releer).not.toHaveBeenCalled()
})

it('se pierde la respuesta y luego el internet: la duda del primer intento no se borra', async () => {
  vi.spyOn(api, 'post').mockRejectedValueOnce(new Error('Network Error'))
  montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  const reintentar = await screen.findByRole('button', { name: 'common:retry' })
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent.click(reintentar)
  expect(await screen.findByText(/^Sin internet para confirmarlo. El correo pudo haber salido/)).toBeInTheDocument()
  expect(screen.getByText('El correo no se confirmó')).toBeInTheDocument()
  expect(screen.queryByText(/no se mandó|No se pudo mandar/)).not.toBeInTheDocument()
})

it('ya no se puede repetir y sigue en duda: el título tampoco dice que no salió', async () => {
  vi.spyOn(api, 'post').mockRejectedValue(
    rechaza(409, 'PURCHASE_ORDER_EMAIL_UNCONFIRMED', 'No sabemos si salió el correo de tu primer intento.'),
  )
  montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  expect(await screen.findByText('No sabemos si salió el correo de tu primer intento.')).toBeInTheDocument()
  expect(screen.getByText('El correo no se confirmó')).toBeInTheDocument()
  expect(boton('common:retry')).not.toBeInTheDocument()
})

// Codex r1 #4: la respuesta de un envío viejo llega después de que la ficha ya sabe de uno más nuevo.
it.each([
  ['de antes', 4],
  // Cancelar la orden no cambia la revisión del correo: la ficha ya leída manda (Codex r2 #4).
  ['de la misma revisión', 9],
])('una respuesta %s no pisa lo que la ficha ya sabe', async (_caso, revision) => {
  let responder: (r: never) => void = () => undefined
  vi.spyOn(api, 'post').mockReturnValue(new Promise(r => (responder = r)) as never)
  const { client } = montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  await waitFor(() => expect(api.post).toHaveBeenCalled())
  const nueva = info({ revision: 9, ultimo: intento('NO_SALIO'), puedeMandar: false })
  client.setQueryData<any>(['purchase-order', 'venue', 'po'], (o: any) => ({ ...o, data: { ...o.data, correoAlProveedor: nueva } }))
  await act(async () => responder(contesta({ estado: 'ENVIADO', correo: CORREO, correoAlProveedor: info({ revision }) })))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(client.getQueryData<any>(['purchase-order', 'venue', 'po']).data.correoAlProveedor).toEqual(nueva)
})

it('no salió: dice por qué y sólo queda cerrar (otro intento es otra confirmación)', async () => {
  const mensaje = 'El correo del proveedor no es válido.'
  vi.spyOn(api, 'post').mockResolvedValue(contesta({ estado: 'NO_SALIO', correo: CORREO, mensaje, correoAlProveedor: info() }))
  montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  expect(await screen.findByText(mensaje)).toBeInTheDocument()
  expect(boton('Mandar')).not.toBeInTheDocument()
  expect(boton('common:retry')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'common:close' }))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
})

it.each([
  ['PURCHASE_ORDER_CHANGED', 'La orden o el correo del proveedor cambiaron. Revísala y toca «Mandar por correo» otra vez.'],
  ['PURCHASE_ORDER_EMAIL_SIN_CORREO', 'El proveedor no tiene correo. Agrégalo en Proveedores para mandarle la orden.'],
  ['PURCHASE_ORDER_EMAIL_CANCELADA', 'lo que dijo el SERVIDOR'],
])('rechazado (%s): lo dice, relee la orden y no ofrece repetir lo mismo', async (code, texto) => {
  vi.spyOn(api, 'post').mockRejectedValue(rechaza(409, code, 'lo que dijo el SERVIDOR'))
  const { releer } = montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  expect(await screen.findByText(texto)).toBeInTheDocument()
  expect(boton('common:retry')).not.toBeInTheDocument()
  expect(releer).toHaveBeenCalled()
})

it('la cancelaron mientras se mandaba: al releerla, la ventana con el porqué sigue ahí hasta cerrarla', async () => {
  vi.spyOn(api, 'post').mockRejectedValue(rechaza(409, 'PURCHASE_ORDER_CHANGED', 'x'))
  const { releida } = montar()
  abrir()
  fireEvent.click(screen.getByRole('button', { name: 'Mandar' }))
  await screen.findByText(/cambiaron. Revísala/)
  releida(info({ puedeMandar: false, motivo: 'x', motivoClave: 'CANCELADA' }))
  expect(screen.getByText(/cambiaron. Revísala/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'common:close' }))
  expect(document.querySelector('[data-tour="po-correo"]')).toBeNull()
})

it.each([
  [info({ ultimo: intento('ENVIADO') }), `Correo enviado a ${CORREO} · 26 dic, 14:30`],
  [info({ ultimo: intento('NO_SALIO') }), `El correo a ${CORREO} no salió · 26 dic, 14:30`],
  [info({ ultimo: intento('EN_DUDA') }), `No sabemos si salió el correo a ${CORREO} · 26 dic, 14:30`],
  // «Crear Orden» lo manda por detrás: recién mandado no es una duda.
  [info({ ultimo: intento('EN_DUDA'), enCamino: true }), `Mandando el correo a ${CORREO}…`],
])('la ficha dice cómo terminó el último', (dato, texto) => {
  montar(dato)
  expect(screen.getByRole('status')).toHaveTextContent(texto)
  expect((boton('Mandar por correo') as HTMLButtonElement).disabled).toBe(dato.enCamino)
})

it('si el último no salió pero uno anterior sí, dice los dos', () => {
  montar(
    info({ ultimo: intento('NO_SALIO'), pudoLlegar: { ...intento('ENVIADO', 'viejo@proveedor.mx'), fecha: '2026-12-20T20:30:00.000Z' } }),
  )
  expect(screen.getByText(/no salió/)).toBeInTheDocument()
  expect(screen.getByText('Ya se le había mandado a viejo@proveedor.mx · 26 dic, 14:30')).toBeInTheDocument()
})

it.each([
  ['SIN_CORREO', 'El proveedor no tiene correo. Agrégalo en Proveedores para mandarle la orden.'],
  ['PROVEEDOR_INACTIVO', 'El proveedor está dado de baja: no se le manda la orden.'],
] as const)('no se puede (%s): dice por qué, sin botón', (motivoClave, texto) => {
  montar(info({ puedeMandar: false, motivo: 'texto de la tablet', motivoClave }))
  expect(screen.getByText(texto)).toBeInTheDocument()
  expect(boton('Mandar por correo')).not.toBeInTheDocument()
})

it.each([
  ['en borrador no estorba', info({ puedeMandar: false, motivo: 'x', motivoClave: 'SIN_ENVIAR' })],
  ['SERVIDOR sin este dato', null],
])('%s: no pinta nada', (_caso, dato) => {
  montar(dato as never)
  expect(document.querySelector('[data-tour="po-correo"]')).toBeNull()
})

it('sin permiso de editar: se lee cómo terminó, sin botón', () => {
  can.mockReturnValue(false)
  montar(info({ ultimo: intento('ENVIADO') }))
  expect(screen.getByText(/Correo enviado/)).toBeInTheDocument()
  expect(boton('Mandar por correo')).not.toBeInTheDocument()
})

// Codex r4 a r7: la ventana quedó abierta mientras la mandaba desde otra pestaña, y quizá la cambió o la corrigió después.
it.each(['ENVIADO', 'NO_SALIO'] as const)(
  'si esa confirmación ya se había usado (%s) dice que no se mandó otro, sin repetir cómo terminó',
  async estado => {
    vi.spyOn(api, 'post').mockResolvedValue(
      contesta({
        estado,
        correo: CORREO,
        mensaje: 'El correo del proveedor no es válido.',
        yaEstaba: true,
        correoAlProveedor: info({ revision: 3 }),
      }),
    )
    montar()
    abrir()
    fireEvent.click(boton('Mandar')!)
    expect(await screen.findByText('No se mandó otro correo')).toBeTruthy()
    expect(screen.getByText('Revisa cómo terminó el último, junto al proveedor.')).toBeTruthy()
    expect(screen.queryByText(/no es válido/)).toBeNull()
    expect(boton('common:retry')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
  },
)

it('«Reintentar» tras una respuesta perdida sí confirma: ése es el que mandó', async () => {
  vi.spyOn(api, 'post')
    .mockRejectedValueOnce({ isAxiosError: true, code: 'ERR_NETWORK' })
    .mockResolvedValue(
      contesta({ estado: 'ENVIADO', correo: CORREO, yaEstaba: true, correoAlProveedor: info({ revision: 3, ultimo: intento('ENVIADO') }) }),
    )
  montar()
  abrir()
  fireEvent.click(boton('Mandar')!)
  fireEvent.click(await screen.findByRole('button', { name: 'common:retry' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: `Correo enviado a ${CORREO}` }))
})

// Codex r4 #2: el correo del alta falló antes de anotarse.
it('sin ningún correo anotado lo dice; mientras puede estar por anotarse, todavía no', () => {
  const { releida } = montar(info({ porSaberse: true }))
  expect(screen.queryByText('No hay ningún correo anotado de esta orden.')).toBeNull()
  releida(info())
  expect(screen.getByText('No hay ningún correo anotado de esta orden.')).toBeTruthy()
})

// Codex r4 #3: la respuesta trae la orden como estaba al mandar.
it('si la cancelaron mientras respondía, el resultado no regresa el botón', async () => {
  let responder: (r: never) => void = () => undefined
  vi.spyOn(api, 'post').mockReturnValue(new Promise(r => (responder = r)) as never)
  const { client } = montar()
  abrir()
  fireEvent.click(boton('Mandar')!)
  const clave = ['purchase-order', 'venue', 'po']
  client.setQueryData(clave, (v: any) => ({ ...v, data: { ...v.data, correoAlProveedor: info({ puedeMandar: false }) } }))
  await act(async () =>
    responder(contesta({ estado: 'ENVIADO', correo: CORREO, correoAlProveedor: info({ revision: 3, ultimo: intento('ENVIADO') }) })),
  )
  const queda = client.getQueryData<any>(clave).data.correoAlProveedor
  expect([queda.revision, queda.puedeMandar]).toEqual([3, false])
})
