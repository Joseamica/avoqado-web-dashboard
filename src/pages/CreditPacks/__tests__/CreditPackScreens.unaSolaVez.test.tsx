/**
 * hz:16b4e757:D3 · «Redimir» y «Ajustar»: cada ventana es UN movimiento. Tocar otra vez en ella lo repite con la misma llave (el SERVIDOR no
 * hace otro). Lo que ya se movió desde otra pestaña, otro aparato u otra persona lo sabe el SERVIDOR: contesta 409 y la ventana pregunta
 * «¿Es otro?». La pantalla no recuerda nada al cerrarse.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import type { CreditPackPurchase } from '@/types/creditPack'

const estables = vi.hoisted(() => ({
  i18n: {
    t: (k: string, o?: Record<string, unknown> | string) => (typeof o === 'object' ? [k, ...Object.values(o).map(String)].join(':') : k),
    i18n: { language: 'es' },
  },
  toast: vi.fn(),
  /** Lo que tarda esta computadora en pintar la pregunta (`formatTime` sólo lo usa ella). */
  pintarTarda: 0,
}))
const paquetes = vi.hoisted(() => ({ getPurchases: vi.fn(), redeemItem: vi.fn(), adjustBalance: vi.fn(), refundPurchase: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: estables.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatDate: (d: string) => `F(${d})`,
    formatTime: (d: string) => {
      for (const fin = Date.now() + estables.pintarTarda; Date.now() < fin; );
      return `H(${d})`
    },
  }),
}))

import CreditPackPurchasesTab from '../CreditPackPurchases'

// Abren y cierran varias ventanas: con la máquina cargada pasan de los 5 s de fábrica.
vi.setConfig({ testTimeout: 20_000 })

const lista = (quedan: number) => ({
  data: [
    {
      id: 'c1',
      venueId: 'v1',
      customerId: 'cu1',
      customer: { id: 'cu1', firstName: 'Ana', lastName: 'López' },
      creditPackId: 'pk1',
      creditPack: { name: '10 clases' },
      purchasedAt: '2026-11-22T06:00:00.000Z',
      expiresAt: '2099-01-22T06:00:00.000Z',
      status: 'ACTIVE',
      amountPaid: 2500,
      itemBalances: [
        { id: 'b1', productId: 'p1', product: { id: 'p1', name: 'Yoga', type: 'CLASS' }, originalQuantity: 10, remainingQuantity: quedan },
      ],
      createdAt: '2026-11-22T06:00:00.000Z',
    } as CreditPackPurchase,
  ],
  meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
})

const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const contesta = (status: number, data: unknown) => Object.assign(new Error('no'), { response: { status, data } })
const A_LAS = '2026-12-22T15:55:00.000Z'
const yaHayOtro = (id: string, over: object = {}) =>
  contesta(409, {
    code: 'CREDIT_LOOKS_REPEATED',
    message: 'Lupita ya descontó 1 de Yoga a las 9:55 a.m. Quedan 4.',
    details: { lastTransactionId: id, quantity: -1, createdAt: A_LAS, createdByName: 'Lupita', remaining: 4, ...over },
  })

async function pintar() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CreditPackPurchasesTab />
    </QueryClientProvider>,
  )
  await screen.findByText('Ana López')
  fireEvent.click(within(screen.getAllByRole('row')[1]).getAllByRole('button')[0])
}
const ventana = () => screen.findByRole('dialog')
const pregunta = () => screen.findByRole('alertdialog')
/** Una persona tarda más que el segundo clic de un doble clic en leer la pregunta. */
const contestar = async (boton: string) => {
  const q = await pregunta()
  await new Promise(listo => setTimeout(listo, RATO_DEL_DOBLE_CLIC_MS + 20))
  fireEvent.click(within(q).getByRole('button', { name: boton }))
}
const sinVentanas = () =>
  waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

beforeEach(() => {
  vi.clearAllMocks()
  for (const f of Object.values(paquetes)) f.mockReset()
  paquetes.getPurchases.mockResolvedValue(lista(5))
})
afterEach(() => onlineManager.setOnline(true))

describe.each([
  { accion: 'redeem', servicio: paquetes.redeemItem, listo: 'toasts.redeemSuccess', si: 'repetido.siRedimir', manda: { quantity: 1 } },
  {
    accion: 'adjust',
    servicio: paquetes.adjustBalance,
    listo: 'toasts.adjustSuccess',
    si: 'repetido.siAjustar',
    manda: { quantity: -1, reason: 'Merma' },
  },
])('«$accion» una sola vez', ({ accion, servicio, listo, si, manda }) => {
  const abrir = async () => {
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`actions\\.${accion}`) }))
    const d = await ventana()
    if (accion === 'adjust') {
      fireEvent.change(within(d).getByRole('spinbutton'), { target: { value: '-1' } })
      fireEvent.change(within(d).getByRole('textbox'), { target: { value: 'Merma' } })
    }
    return d
  }
  const boton = async (nombre: string) => within(await ventana()).getByRole('button', { name: nombre })
  const confirmar = async () => fireEvent.click(await boton(`${accion}.confirm`))
  const enDuda = async () => within(await ventana()).findByText(`${accion}.enDuda`)
  const llave = (n: number) => servicio.mock.calls[n][3]

  it('se pierde la respuesta: lo dice, no deja cambiar los datos y tocar otra vez manda LO MISMO', async () => {
    servicio.mockRejectedValueOnce(sinRespuesta()).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir()
    paquetes.getPurchases.mockResolvedValue(lista(4))
    await confirmar()

    expect(await enDuda()).toBeInTheDocument()
    expect(estables.toast).not.toHaveBeenCalled()
    expect(await screen.findByText('purchases.remaining:4:10')).toBeInTheDocument() // la lista de atrás se relee
    expect(within(await ventana()).queryByText('purchases.remaining:5:10')).not.toBeInTheDocument() // el de antes ya no es cierto
    expect(within(await ventana()).getByRole('spinbutton')).toBeDisabled()

    await confirmar()
    await sinVentanas()
    expect(estables.toast).toHaveBeenCalledWith({ title: listo })
    expect(servicio.mock.calls).toEqual([
      ['v1', 'b1', { ...manda, lastSeenTransactionId: null }, expect.stringMatching(/^[0-9a-f-]{36}$/)],
      ['v1', 'b1', { ...manda, lastSeenTransactionId: null }, llave(0)],
    ])
  })

  it('cerrar en la duda y abrir otra vez es otro movimiento: lleva otra llave, y si el primero sí entró lo pregunta el SERVIDOR', async () => {
    servicio.mockRejectedValueOnce(sinRespuesta()).mockRejectedValueOnce(yaHayOtro('t1'))
    await pintar()
    await abrir()
    await confirmar()
    await enDuda()
    fireEvent.click(await boton(`${accion}.cancel`))
    await sinVentanas()

    await abrir()
    expect(within(await ventana()).queryByText(`${accion}.enDuda`)).not.toBeInTheDocument()
    await confirmar()
    expect(await pregunta()).toBeInTheDocument()
    expect(servicio.mock.calls[1][2]).toEqual({ ...manda, lastSeenTransactionId: null })
    expect(llave(1)).not.toBe(llave(0))
  })

  it('«¿Es otro?» dice quién, cuántos, a qué hora y cuántos quedan; «No, ya quedó» cierra todo y no manda nada más', async () => {
    servicio.mockRejectedValueOnce(yaHayOtro('t1'))
    await pintar()
    await abrir()
    paquetes.getPurchases.mockResolvedValue(lista(4))
    await confirmar()
    const q = await pregunta()
    expect(within(q).getByText('repetido.title')).toBeInTheDocument()
    expect(within(q).getByText(`repetido.descontado:Lupita:1:Yoga:H(${A_LAS}) repetido.quedan:4`)).toBeInTheDocument()
    expect(estables.toast).not.toHaveBeenCalled()
    await contestar('repetido.no')
    await sinVentanas()
    expect(servicio).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('purchases.remaining:4:10')).toBeInTheDocument()
  })

  it('«Sí» manda el mismo movimiento sobre el que se enseñó, y así sigue aunque se pierda la respuesta; otra ventana empieza de cero', async () => {
    servicio
      .mockRejectedValueOnce(yaHayOtro('t1'))
      .mockRejectedValueOnce(sinRespuesta())
      .mockRejectedValueOnce(sinRespuesta())
      .mockResolvedValueOnce(undefined)
    await pintar()
    await abrir()
    await confirmar()
    await contestar(si)
    expect(await enDuda()).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await confirmar()
    await waitFor(() => expect(servicio).toHaveBeenCalledTimes(3))
    await waitFor(async () => expect(await boton(`${accion}.cancel`)).toBeEnabled())
    fireEvent.click(await boton(`${accion}.cancel`))
    await sinVentanas()

    await abrir()
    await confirmar()
    await sinVentanas()
    expect(servicio.mock.calls.map(c => [c[2].lastSeenTransactionId, c[3] === llave(0)])).toEqual([
      [null, true],
      ['t1', true],
      ['t1', true],
      [null, false],
    ])
  })

  it('si entretanto hubo uno más, vuelve a preguntar por ése', async () => {
    servicio
      .mockRejectedValueOnce(yaHayOtro('t1'))
      .mockRejectedValueOnce(yaHayOtro('t2', { createdByName: null, remaining: 3 }))
      .mockResolvedValueOnce(undefined)
    await pintar()
    await abrir()
    await confirmar()
    await contestar(si)
    expect(await screen.findByText(`repetido.descontado:repetido.alguien:1:Yoga:H(${A_LAS}) repetido.quedan:3`)).toBeInTheDocument()
    await contestar(si)
    await sinVentanas()
    expect(servicio.mock.calls.map(c => c[2].lastSeenTransactionId)).toEqual([null, 't1', 't2'])
  })

  it.each([
    ['', 0],
    [', tampoco si la computadora tarda más de medio segundo en pintarla', RATO_DEL_DOBLE_CLIC_MS + 50],
  ])('el segundo clic de un doble clic no contesta la pregunta, caiga en el botón que caiga%s', async (_, tarda) => {
    servicio.mockRejectedValueOnce(yaHayOtro('t1')).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir()
    estables.pintarTarda = tarda
    await confirmar()
    const q = await pregunta()
    estables.pintarTarda = 0
    fireEvent.click(within(q).getByRole('button', { name: si }))
    fireEvent.click(within(q).getByRole('button', { name: 'repetido.no' }))
    expect(servicio).toHaveBeenCalledTimes(1)
    expect(q).toBeInTheDocument()
    await contestar(si)
    await sinVentanas()
    expect(servicio).toHaveBeenCalledTimes(2)
  })

  it('un «no» claro dice el motivo y deja corregir', async () => {
    servicio.mockRejectedValueOnce(contesta(400, { message: 'Los creditos han expirado' }))
    await pintar()
    await abrir()
    await confirmar()
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Los creditos han expirado' })))
    expect(within(await ventana()).queryByText('purchases.remaining:5:10')).not.toBeInTheDocument() // lo que enseñaba al abrirse ya no es de fiar
    expect(within(await ventana()).queryByText(`${accion}.enDuda`)).not.toBeInTheDocument()
    expect(within(await ventana()).getByRole('spinbutton')).toBeEnabled()
  })

  // La tabla completa (Codex código r9 y r10): con el primero en duda, qué deja cada respuesta del siguiente clic. Sólo la resuelve lo que el
  // SERVIDOR contesta después de mirar la llave; el permiso va después de ella, así que un 403 suyo sí dice que no quedó. El de otro, no.
  it.each([
    ['otra vez sin respuesta', sinRespuesta(), true],
    ['408', contesta(408, {}), true],
    ['429', contesta(429, {}), true],
    ['503', contesta(503, {}), true],
    ['el primero sigue en curso', contesta(409, { error: 'IDEMPOTENCY_IN_FLIGHT' }), true],
    ['400 de un intermediario', contesta(400, '<html>Bad Request</html>'), true],
    ['403 de un intermediario', contesta(403, '<html>Access denied</html>'), true],
    ['404 de un intermediario', contesta(404, { title: 'Not Found' }), true],
    ['400', contesta(400, { message: 'No' }), false],
    ['403', contesta(403, { message: 'No' }), false],
    ['404', contesta(404, { message: 'No' }), false],
  ])('en la duda y luego %s', async (_nombre, segunda, sigueEnDuda) => {
    servicio.mockRejectedValueOnce(sinRespuesta()).mockRejectedValueOnce(segunda).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir()
    await confirmar()
    await enDuda()
    await confirmar()
    await waitFor(() => expect(servicio).toHaveBeenCalledTimes(2))
    await waitFor(async () => expect(await boton(`${accion}.confirm`)).toBeEnabled())
    const d = within(await ventana())
    if (sigueEnDuda) {
      expect(d.getByText(`${accion}.enDuda`)).toBeInTheDocument()
      expect(d.getByRole('spinbutton')).toBeDisabled()
      expect(estables.toast).not.toHaveBeenCalled()
    } else {
      expect(d.queryByText(`${accion}.enDuda`)).not.toBeInTheDocument()
      expect(d.getByRole('spinbutton')).toBeEnabled()
      expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No' }))
    }
    expect(d.queryByText('purchases.remaining:5:10')).not.toBeInTheDocument()
    await confirmar()
    await sinVentanas()
    expect(new Set(servicio.mock.calls.map(c => c[3])).size).toBe(1)
  })

  it('un doble clic manda uno solo; mientras guarda no se cierra ni se edita', async () => {
    let soltar!: () => void
    servicio.mockReturnValue(new Promise<void>(r => (soltar = r)))
    await pintar()
    await abrir()
    const confirmarYa = await boton(`${accion}.confirm`)
    fireEvent.click(confirmarYa)
    fireEvent.click(confirmarYa)
    expect(await within(await ventana()).findByRole('button', { name: 'common.saving' })).toBeDisabled()
    expect(await boton(`${accion}.cancel`)).toBeDisabled()
    expect(within(await ventana()).getByRole('spinbutton')).toBeDisabled()
    fireEvent.keyDown(await ventana(), { key: 'Escape' })
    expect(await ventana()).toBeInTheDocument()
    soltar()
    await sinVentanas()
    expect(servicio).toHaveBeenCalledTimes(1)
    expect(estables.toast).toHaveBeenCalledTimes(1)
  })

  // Con el modo de fábrica, sin internet el envío se quedaba guardado y salía solo al volver: «Guardando…» sin fin y un canje a destiempo.
  it('sin internet lo dice al momento: no se queda esperando para mandarlo después', async () => {
    servicio.mockRejectedValueOnce(sinRespuesta())
    await pintar()
    onlineManager.setOnline(false)
    await abrir()
    await confirmar()
    expect(await enDuda()).toBeInTheDocument()
    expect(servicio).toHaveBeenCalledTimes(1)
  })
})

it('sumar dice «ya agregó», y un Ilimitado no enseña cuántos quedan', async () => {
  paquetes.redeemItem.mockRejectedValueOnce(yaHayOtro('t1', { quantity: 2, remaining: null }))
  await pintar()
  fireEvent.click(await screen.findByRole('button', { name: /actions\.redeem/ }))
  fireEvent.click(within(await ventana()).getByRole('button', { name: 'redeem.confirm' }))
  expect(await within(await pregunta()).findByText(`repetido.agregado:Lupita:2:Yoga:H(${A_LAS})`)).toBeInTheDocument()
})

// Codex código r8 #3: el SERVIDOR ya había empezado sus 30 días y la ventana seguía diciendo que faltaba la primera clase.
it('un Ilimitado sin estrenar: si el uso no se confirmó, la ventana ya no dice que empieza en su primera clase', async () => {
  const sinEstrenar = lista(99_999)
  Object.assign(sinEstrenar.data[0], { expiresAt: null, daysFromFirstClass: 30 })
  sinEstrenar.data[0].itemBalances[0].unlimited = true
  paquetes.getPurchases.mockResolvedValue(sinEstrenar)
  paquetes.redeemItem.mockRejectedValueOnce(sinRespuesta())
  await pintar()
  fireEvent.click(await screen.findByRole('button', { name: /actions\.redeem/ }))
  const d = await ventana()
  expect(within(d).getByText('unlimited.notStarted:30')).toBeInTheDocument()
  fireEvent.click(within(d).getByRole('button', { name: 'redeem.confirm' }))
  expect(await within(d).findByText('redeem.enDuda')).toBeInTheDocument()
  expect(within(d).queryByText('unlimited.notStarted:30')).not.toBeInTheDocument()
})

// Codex código r8 #5: con dos paquetes, «ya descontó 1. Quedan 10» no se entendía: esos 10 son de éste, y el que bajó fue el otro.
it('si se le descontó de otro de sus paquetes, lo dice en lugar de cuántos quedan en éste', async () => {
  paquetes.redeemItem.mockRejectedValueOnce(yaHayOtro('t1', { remaining: null, otherPack: true }))
  await pintar()
  fireEvent.click(await screen.findByRole('button', { name: /actions\.redeem/ }))
  fireEvent.click(within(await ventana()).getByRole('button', { name: 'redeem.confirm' }))
  expect(
    await within(await pregunta()).findByText(`repetido.descontado:Lupita:1:Yoga:H(${A_LAS}) repetido.otroPaquete`),
  ).toBeInTheDocument()
})

// hz:b32ef103:D4: el crédito se descontó al reservar; la hora que ayuda a contestar es la de la clase, no la de cuando reservó. Y si además hay uno hecho
// a mano, van los dos: con uno solo, quien toma dos clases el mismo día parecería deber la otra.
it.each([
  ['sólo su reserva', { createdByName: null, quantity: -2 }, { count: 1, quantity: -2, only: true }, 'repetido.reserva:1:2:Yoga:H(CLASE)'],
  ['a mano y dos reservas', {}, { count: 2, quantity: -3, only: false }, `repetido.descontado:Lupita:1:Yoga:H(${A_LAS}) repetido.reserva:2:3:Yoga:H(CLASE)`],
  ['tres a mano', { earlierQuantity: -2 }, null, `repetido.descontado:Lupita:1:Yoga:H(${A_LAS}) repetido.antesDescontado:2`],
  ['sumó dos veces', { quantity: 2, earlierQuantity: 3 }, null, `repetido.agregado:Lupita:2:Yoga:H(${A_LAS}) repetido.antesAgregado:3`],
  // hz:cf6cbc51:D5: otro de sus paquetes también paga esta clase; se nombra lo que de verdad se movió, no el paquete que se está tocando.
  // Y los que quedan dicen de cuál son: «Quedan 4» parecería de aquél.
  ['a mano, de un paquete para varias clases', { productName: 'Hatha o Yoga' }, null, `repetido.descontado:Lupita:1:Hatha o Yoga:H(${A_LAS})`, 'repetido.quedanDe:4:Yoga'],
  [
    'sus reservas, de clases distintas',
    { createdByName: null, quantity: -2 },
    { count: 2, quantity: -2, only: true, productName: 'Hatha y Yoga' },
    'repetido.reserva:2:2:Hatha y Yoga:H(CLASE)',
    'repetido.quedanDe:4:Yoga',
  ],
])('dice todo lo que ya se le descontó hoy: %s', async (_n, hecho, reservas, texto, quedan = 'repetido.quedan:4') => {
  const CLASE = '2026-12-22T16:00:00.000Z'
  paquetes.redeemItem.mockRejectedValueOnce(yaHayOtro('t1', { ...hecho, ...(reservas && { reservations: { ...reservas, startsAt: CLASE } }) }))
  await pintar()
  fireEvent.click(await screen.findByRole('button', { name: /actions\.redeem/ }))
  fireEvent.click(within(await ventana()).getByRole('button', { name: 'redeem.confirm' }))
  expect(await within(await pregunta()).findByText(`${texto.replace('CLASE', CLASE)} ${quedan}`)).toBeInTheDocument()
})
