/**
 * hz:16b4e757:D3 · «Redimir» y «Ajustar» se aplican una sola vez aunque se pierda la respuesta. Lo que no tiene una respuesta cierta
 * conserva su llave y sus datos: repetir (en la misma ventana o al volver a abrirla) termina ESE intento, nunca empieza otro. Y cada uno
 * dice cuántos enseñaba la pantalla: si ya son otros, el SERVIDOR no mueve nada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@/locales/en/creditPacks.json'
import es from '@/locales/es/creditPacks.json'
import type { CreditPackPurchase } from '@/types/creditPack'

const estables = vi.hoisted(() => ({
  i18n: {
    t: (k: string, o?: Record<string, unknown> | string) =>
      typeof o === 'object' ? [k, ...Object.entries(o).flatMap(([c, v]) => (c === 'defaultValue' ? [] : [String(v)]))].join(':') : k,
    i18n: { language: 'es' },
  },
  toast: vi.fn(),
}))
const paquetes = vi.hoisted(() => ({ getPurchases: vi.fn(), redeemItem: vi.fn(), adjustBalance: vi.fn(), refundPurchase: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: estables.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
const permisos = vi.hoisted(() => ({ lista: new Set<string>() }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => permisos.lista.has(p) }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => `F(${d})` }) }))

import CreditPackPurchasesTab from '../CreditPackPurchases'
import { enviarIntento, intentoEnDuda, olvidarIntentos } from '../intentoDeCredito'

// Abren y cierran varias ventanas: con la máquina cargada pasan de los 5 s de fábrica.
vi.setConfig({ testTimeout: 20_000 })

const compra = (quedan: number): CreditPackPurchase => ({
  id: 'c1',
  venueId: 'v1',
  customerId: 'cu1',
  customer: { id: 'cu1', firstName: 'Ana', lastName: 'López' },
  creditPackId: 'pk1',
  creditPack: { name: '10 clases' },
  purchasedAt: '2026-11-22T06:00:00.000Z',
  expiresAt: '2027-01-22T06:00:00.000Z',
  status: 'ACTIVE',
  amountPaid: 2500,
  itemBalances: [
    { id: 'b1', productId: 'p1', product: { id: 'p1', name: 'Yoga', type: 'CLASS' }, originalQuantity: 10, remainingQuantity: quedan },
  ],
  createdAt: '2026-11-22T06:00:00.000Z',
})
const pagina = (...data: CreditPackPurchase[]) => ({ data, meta: { page: 1, limit: 20, total: data.length, totalPages: 1 } })
const lista = (quedan: number) => pagina(compra(quedan))

const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const contesta = (status: number, message = 'No', details?: object) =>
  Object.assign(new Error(message), { response: { status, data: { message, details } } })

async function pintar(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const { unmount } = render(
    <QueryClientProvider client={qc}>
      <CreditPackPurchasesTab />
    </QueryClientProvider>,
  )
  await screen.findByText('Ana López')
  fireEvent.click(within(screen.getAllByRole('row')[1]).getAllByRole('button')[0])
  return {
    /** La lista se relee sola: al volver a esta pestaña, por ejemplo. */
    releer: () => qc.invalidateQueries(),
    /** Atrás y Adelante del navegador: la misma sesión y el mismo cliente de datos, otra pantalla. */
    irYVolver: async () => {
      unmount()
      await pintar(qc)
    },
    /** Recargar, o volver a entrar tras vencer o cerrar la sesión: la memoria de la página y su cliente de datos se fueron. */
    entrarOtraVez: async () => {
      unmount()
      olvidarIntentos()
      await pintar()
    },
  }
}

const ventana = () => screen.findByRole('dialog')
const cerrar = async (accion: 'redeem' | 'adjust') => {
  fireEvent.click(within(await ventana()).getByRole('button', { name: `${accion}.cancel` }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}
const abrir = async (accion: 'redeem' | 'adjust') => {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`actions\\.${accion}`) }))
  return ventana()
}
const confirmar = async (accion: 'redeem' | 'adjust') =>
  fireEvent.click(within(await ventana()).getByRole('button', { name: `${accion}.confirm` }))
const llenar = async (accion: 'redeem' | 'adjust') => {
  if (accion === 'redeem') return
  const d = await ventana()
  fireEvent.change(within(d).getByRole('spinbutton'), { target: { value: '-1' } })
  fireEvent.change(within(d).getByRole('textbox'), { target: { value: 'Merma' } })
}
const llaves = (servicio: ReturnType<typeof vi.fn>) => servicio.mock.calls.map(c => c[3])

beforeEach(() => {
  vi.clearAllMocks()
  // El de `src/test/setup.ts` no guarda nada: aquí hace falta el del navegador (jsdom).
  Object.defineProperty(window, 'localStorage', { value: jsdom.window.localStorage, configurable: true })
  localStorage.clear()
  olvidarIntentos()
  permisos.lista = new Set(['creditPacks:redeem', 'creditPacks:update'])
  for (const f of Object.values(paquetes)) f.mockReset()
  paquetes.getPurchases.mockResolvedValue(lista(5))
})

describe('«Redimir» una sola vez', () => {
  it('se pierde la respuesta: la ventana sigue abierta, lo dice, relee la lista y repetir lleva la MISMA llave', async () => {
    paquetes.redeemItem.mockRejectedValueOnce(sinRespuesta()).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir('redeem')
    paquetes.getPurchases.mockResolvedValue(lista(4))
    await confirmar('redeem')

    expect(await within(await ventana()).findByText('redeem.enDuda')).toBeInTheDocument()
    expect(estables.toast).not.toHaveBeenCalled()
    // La lista de atrás se relee; la ventana ya no enseña un restante: no se sabe cuál es.
    expect(await screen.findByText('purchases.remaining:4:10')).toBeInTheDocument()
    expect(within(await ventana()).queryByText(/purchases\.remaining/)).not.toBeInTheDocument()

    await confirmar('redeem')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(estables.toast).toHaveBeenCalledWith({ title: 'toasts.redeemSuccess' })
    const [primera, segunda] = llaves(paquetes.redeemItem)
    expect(primera).toMatch(/^[0-9a-f-]{36}$/)
    expect(segunda).toBe(primera)
  })

  it('cerrar en la duda y volver a abrir, aunque el saldo ya cambió, termina el mismo intento; el siguiente es otro', async () => {
    paquetes.redeemItem.mockRejectedValueOnce(sinRespuesta()).mockResolvedValue(undefined)
    await pintar()
    await abrir('redeem')
    paquetes.getPurchases.mockResolvedValue(lista(4))
    await confirmar('redeem')
    await within(await ventana()).findByText('redeem.enDuda')
    await cerrar('redeem')

    expect(within(await abrir('redeem')).getByText('redeem.enDuda')).toBeInTheDocument()
    await confirmar('redeem')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(within(await abrir('redeem')).queryByText('redeem.enDuda')).not.toBeInTheDocument()
    await confirmar('redeem')
    await waitFor(() => expect(paquetes.redeemItem).toHaveBeenCalledTimes(3))
    const [a, b, c] = llaves(paquetes.redeemItem)
    expect(b).toBe(a)
    expect(c).not.toBe(a)
  })

  it('un «no» claro del SERVIDOR es un «no»: dice el motivo y el siguiente intento lleva otra llave', async () => {
    paquetes.redeemItem.mockRejectedValue(contesta(400, 'Los creditos han expirado'))
    await pintar()
    await abrir('redeem')
    await confirmar('redeem')
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Los creditos han expirado' })))
    expect(within(await ventana()).queryByText('redeem.enDuda')).not.toBeInTheDocument()
    await confirmar('redeem')
    await waitFor(() => expect(paquetes.redeemItem).toHaveBeenCalledTimes(2))
    const [a, b] = llaves(paquetes.redeemItem)
    expect(b).not.toBe(a)
  })

  it.each([401, 403, 429])('después de una duda, un %s no dice nada del envío anterior: conserva la llave', async status => {
    paquetes.redeemItem.mockRejectedValueOnce(sinRespuesta()).mockRejectedValueOnce(contesta(status)).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir('redeem')
    await confirmar('redeem')
    await within(await ventana()).findByText('redeem.enDuda')
    await confirmar('redeem')
    await waitFor(() => expect(paquetes.redeemItem).toHaveBeenCalledTimes(2))
    await waitFor(async () => expect(within(await ventana()).getByRole('button', { name: 'redeem.confirm' })).toBeEnabled())
    await confirmar('redeem')
    await waitFor(() => expect(paquetes.redeemItem).toHaveBeenCalledTimes(3))
    expect(new Set(llaves(paquetes.redeemItem)).size).toBe(1)
  })

  it('un doble clic manda un solo canje y un solo aviso', async () => {
    let soltar!: () => void
    paquetes.redeemItem.mockReturnValue(new Promise<void>(r => (soltar = r)))
    await pintar()
    const boton = within(await abrir('redeem')).getByRole('button', { name: 'redeem.confirm' })
    fireEvent.click(boton)
    fireEvent.click(boton)
    await waitFor(() => expect(paquetes.redeemItem).toHaveBeenCalled())
    expect(within(await ventana()).queryByText('redeem.enDuda')).not.toBeInTheDocument()
    soltar()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(paquetes.redeemItem).toHaveBeenCalledTimes(1)
    expect(estables.toast).toHaveBeenCalledTimes(1)
  })

  it('mientras guarda no se cierra: lo que diga al terminar siempre es de ESTE paquete', async () => {
    let tronar!: (e: unknown) => void
    paquetes.redeemItem.mockReturnValue(new Promise<void>((_r, no) => (tronar = no)))
    await pintar()
    await abrir('redeem')
    await confirmar('redeem')
    await waitFor(() => expect(paquetes.redeemItem).toHaveBeenCalled())
    expect(await within(await ventana()).findByRole('button', { name: 'common.saving' })).toBeDisabled()
    expect(within(await ventana()).getByRole('button', { name: 'redeem.cancel' })).toBeDisabled()
    fireEvent.keyDown(await ventana(), { key: 'Escape' })
    expect(within(await ventana()).getByRole('spinbutton')).toBeDisabled()
    // Va en camino por primera vez: todavía no hay ninguna duda que decir.
    expect(within(await ventana()).queryByText('redeem.enDuda')).not.toBeInTheDocument()
    expect(within(await ventana()).getByText('purchases.remaining:5:10')).toBeInTheDocument()
    tronar(sinRespuesta())
    expect(await within(await ventana()).findByText('redeem.enDuda')).toBeInTheDocument()
  })

  it('se pierde la respuesta y vence la sesión: al volver a entrar la ventana lo dice y termina el MISMO canje', async () => {
    paquetes.redeemItem.mockRejectedValueOnce(sinRespuesta()).mockResolvedValue(undefined)
    const { entrarOtraVez } = await pintar()
    await abrir('redeem')
    paquetes.getPurchases.mockResolvedValue(lista(4))
    await confirmar('redeem')
    await within(await ventana()).findByText('redeem.enDuda')
    await entrarOtraVez()

    expect(within(await abrir('redeem')).getByText('redeem.enDuda')).toBeInTheDocument()
    await confirmar('redeem')
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith({ title: 'toasts.redeemSuccess' }))
    const [a, b] = llaves(paquetes.redeemItem)
    expect(b).toBe(a)
  })

  it('el canje que agotó el paquete lo saca del filtro «Activo»: la ventana no enseña el saldo viejo', async () => {
    paquetes.getPurchases.mockResolvedValue(lista(1))
    paquetes.redeemItem.mockRejectedValueOnce(sinRespuesta())
    await pintar()
    await abrir('redeem')
    paquetes.getPurchases.mockResolvedValue(pagina())
    await confirmar('redeem')
    await waitFor(() => expect(screen.queryByText('Ana López')).not.toBeInTheDocument())
    expect(within(await ventana()).getByText('redeem.enDuda')).toBeInTheDocument()
    expect(within(await ventana()).queryByText(/purchases\.remaining/)).not.toBeInTheDocument()
  })

  it('la computadora se durmió un día con el canje en camino: sigue sin confirmar, y el siguiente toque pregunta por ESE', async () => {
    let tronar!: (e: unknown) => void
    paquetes.redeemItem.mockReturnValueOnce(new Promise<void>((_r, no) => (tronar = no))).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir('redeem')
    await confirmar('redeem')
    await waitFor(() => expect(paquetes.redeemItem).toHaveBeenCalled())
    const unDia = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 3_600_000)
    tronar(sinRespuesta())
    expect(await within(await ventana()).findByText('redeem.enDuda')).toBeInTheDocument()
    unDia.mockRestore()
    expect(estables.toast).not.toHaveBeenCalled()
    await confirmar('redeem')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(new Set(llaves(paquetes.redeemItem)).size).toBe(1)
  })

  it('sin permiso al terminar un canje en duda: lo dice (el SERVIDOR lo manda en inglés) y sigue diciendo que hay una duda', async () => {
    paquetes.redeemItem
      .mockRejectedValueOnce(sinRespuesta())
      .mockRejectedValueOnce(contesta(403, "Permission 'creditPacks:redeem' required"))
    await pintar()
    await abrir('redeem')
    await confirmar('redeem')
    await within(await ventana()).findByText('redeem.enDuda')
    await confirmar('redeem')
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'errors.noPermission' })))
    expect(await within(await ventana()).findByText('redeem.enDuda')).toBeInTheDocument()
  })
})

describe('«Ajustar» una sola vez', () => {
  const capturar = async (cantidad: string, razon: string) => {
    const d = await ventana()
    fireEvent.change(within(d).getByRole('spinbutton'), { target: { value: cantidad } })
    fireEvent.change(within(d).getByRole('textbox'), { target: { value: razon } })
  }

  it('enseña cuántos quedan antes de ajustar', async () => {
    await pintar()
    expect(within(await abrir('adjust')).getByText('purchases.remaining:5:10')).toBeInTheDocument()
  })

  it('con Atrás y Adelante a media petición no se abre otra ventana: al fallar, abre con lo que de verdad se mandó', async () => {
    let tronar!: (e: unknown) => void
    paquetes.adjustBalance.mockReturnValueOnce(new Promise<void>((_r, no) => (tronar = no)))
    const { irYVolver } = await pintar()
    await abrir('adjust')
    await capturar('2', 'Cortesía')
    await confirmar('adjust')
    await waitFor(() => expect(paquetes.adjustBalance).toHaveBeenCalled())
    await irYVolver()

    expect(await screen.findByRole('button', { name: /actions\.adjust/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /actions\.redeem/ })).toBeDisabled()
    tronar(sinRespuesta())
    await waitFor(() => expect(screen.getByRole('button', { name: /actions\.adjust/ })).toBeEnabled())
    const d = await abrir('adjust')
    expect(within(d).getByText('adjust.enDuda')).toBeInTheDocument()
    expect(within(d).getByRole('spinbutton')).toHaveValue(2)
    expect(within(d).getByRole('textbox')).toHaveValue('Cortesía')
  })

  it('cerrar sesión con +2 en camino: al volver, la ventana enseña ese +2 y repetir manda lo mismo, nunca otra cosa', async () => {
    paquetes.adjustBalance.mockReturnValueOnce(new Promise<void>(() => {})).mockResolvedValue(undefined)
    const { entrarOtraVez } = await pintar()
    await abrir('adjust')
    await capturar('2', 'Cortesía')
    await confirmar('adjust')
    await waitFor(() => expect(paquetes.adjustBalance).toHaveBeenCalled())
    await entrarOtraVez()

    const d = await abrir('adjust')
    expect(within(d).getByText('adjust.enDuda')).toBeInTheDocument()
    expect(within(d).queryByText(/purchases\.remaining/)).not.toBeInTheDocument()
    expect(within(d).getByRole('spinbutton')).toHaveValue(2)
    expect(within(d).getByRole('spinbutton')).toBeDisabled()
    expect(within(d).getByRole('textbox')).toHaveValue('Cortesía')
    await confirmar('adjust')
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith({ title: 'toasts.adjustSuccess' }))
    const [a, b] = paquetes.adjustBalance.mock.calls
    expect(b).toEqual(a)
  })

  it('otra pestaña dejó un +2 sin confirmar: el −1 capturado aquí no sale; primero se enseña y se termina el +2', async () => {
    paquetes.adjustBalance.mockResolvedValue(undefined)
    await pintar()
    await abrir('adjust')
    await capturar('-1', 'Merma')
    let suLlave = ''
    await enviarIntento('adjust:v1:b1', { quantity: 2, reason: 'Cortesía', visto: 6 }, i => {
      suLlave = i.clave
      return Promise.reject(sinRespuesta())
    }).catch(() => {})
    await confirmar('adjust')

    expect(await within(await ventana()).findByText('adjust.enDuda')).toBeInTheDocument()
    expect(paquetes.adjustBalance).not.toHaveBeenCalled()
    expect(within(await ventana()).getByRole('spinbutton')).toHaveValue(2)
    expect(within(await ventana()).getByRole('textbox')).toHaveValue('Cortesía')
    await confirmar('adjust')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(paquetes.adjustBalance.mock.calls).toEqual([['v1', 'b1', { quantity: 2, reason: 'Cortesía', expectedRemaining: 6 }, suLlave]])
  })

  it('desde que se toca, los datos ya no se cambian: la pantalla enseña lo mismo que se mandó', async () => {
    paquetes.adjustBalance.mockReturnValue(new Promise<void>(() => {}))
    await pintar()
    await abrir('adjust')
    await capturar('2', 'Cortesía')
    await confirmar('adjust')
    await waitFor(async () => expect(within(await ventana()).getByRole('spinbutton')).toBeDisabled())
    expect(within(await ventana()).getByRole('textbox')).toBeDisabled()
  })

  it('en la duda los datos se quedan fijos, también al reabrir, y repetir manda lo mismo con la misma llave', async () => {
    paquetes.adjustBalance.mockRejectedValueOnce(contesta(504)).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir('adjust')
    await capturar('2', 'Cortesía')
    paquetes.getPurchases.mockResolvedValue(lista(7))
    await confirmar('adjust')
    expect(await within(await ventana()).findByText('adjust.enDuda')).toBeInTheDocument()
    expect(within(await ventana()).getByRole('spinbutton')).toBeDisabled()
    expect(within(await ventana()).getByRole('textbox')).toBeDisabled()
    await cerrar('adjust')

    const otraVez = await abrir('adjust')
    expect(within(otraVez).getByRole('spinbutton')).toHaveValue(2)
    expect(within(otraVez).getByRole('spinbutton')).toBeDisabled()
    expect(within(otraVez).getByRole('textbox')).toHaveValue('Cortesía')
    await confirmar('adjust')
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith({ title: 'toasts.adjustSuccess' }))
    const [a, b] = paquetes.adjustBalance.mock.calls
    expect(b).toEqual(a)
    // También los 5 que se veían al tocar, aunque la lista ya diga 7: si lo perdido no llegó y el saldo es otro, tampoco entra ahora.
    expect(a).toEqual(['v1', 'b1', { quantity: 2, reason: 'Cortesía', expectedRemaining: 5 }, expect.stringMatching(/^[0-9a-f-]{36}$/)])
  })
})

describe('lo que quedó sin confirmar se termina antes de empezar otro, aunque se toque el otro botón', () => {
  const dejarEnDuda = (accion: 'redeem' | 'adjust') =>
    enviarIntento(`${accion}:v1:b1`, { quantity: 2, reason: 'Corrección', visto: 5 }, () => Promise.reject(sinRespuesta())).catch(() => {})
  const tocar = async (accion: 'redeem' | 'adjust') =>
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`actions\\.${accion}`) }))

  it.each([
    ['redeem', 'adjust', paquetes.redeemItem],
    ['adjust', 'redeem', paquetes.adjustBalance],
  ] as const)(
    'queda en duda «%s» y se toca «%s»: enseña y termina ése; ya resuelto, abre el que se toca',
    async (enDuda, otro, servicio) => {
      servicio.mockResolvedValue(undefined)
      await dejarEnDuda(enDuda)
      await pintar()
      await tocar(otro)
      expect(within(await ventana()).getByText(`${enDuda}.enDuda`)).toBeInTheDocument()
      await confirmar(enDuda)
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(servicio).toHaveBeenCalledTimes(1)

      await waitFor(() => expect(screen.getByRole('button', { name: new RegExp(`actions\\.${otro}`) })).toBeEnabled())
      await tocar(otro)
      expect(within(await ventana()).getByText(`${otro}.title`)).toBeInTheDocument()
      expect(within(await ventana()).queryByText(/enDuda/)).not.toBeInTheDocument()
    },
  )

  it.each([
    ['adjust', 'redeem', paquetes.adjustBalance],
    ['redeem', 'adjust', paquetes.redeemItem],
  ] as const)(
    'la ventana de «%s» ya estaba abierta cuando otra pestaña dejó en duda «%s»: no manda el suyo, enseña ése',
    async (abierta, enDuda, servicio) => {
      await pintar()
      await tocar(abierta)
      await llenar(abierta)
      await dejarEnDuda(enDuda)
      await confirmar(abierta)
      expect(within(await ventana()).getByText(`${enDuda}.enDuda`)).toBeInTheDocument()
      expect(servicio).not.toHaveBeenCalled()
    },
  )

  it('quien no puede ajustar no se queda sin redimir por un ajuste que dejó otra persona en este navegador', async () => {
    permisos.lista = new Set(['creditPacks:redeem'])
    await dejarEnDuda('adjust')
    await pintar()
    await tocar('redeem')
    expect(within(await ventana()).getByText('redeem.title')).toBeInTheDocument()
    expect(within(await ventana()).queryByText(/enDuda/)).not.toBeInTheDocument()
  })
})

/** Cómo terminó lo sabe el SERVIDOR: esta ventana se lo pregunta otra vez con la misma llave, y nunca manda a la persona a averiguarlo. */
describe('otra pestaña ya resolvió el mismo movimiento', () => {
  const LAS_DOS = [
    ['redeem', paquetes.redeemItem],
    ['adjust', paquetes.adjustBalance],
  ] as const
  /** La otra pestaña termina lo que esté pendiente, y el SERVIDOR le dice que sí. */
  const laOtraRecibeSuSi = (id: string) => enviarIntento(id, intentoEnDuda(id)!, async () => {})
  const enDudaDesdeAntes = (id: string) =>
    enviarIntento(id, { quantity: -1, reason: 'Merma', visto: 5 }, () => Promise.reject(sinRespuesta())).catch(() => {})

  it.each(LAS_DOS)(
    '«%s»: las dos iban en camino, la otra recibió su «sí» y ésta perdió el suyo → sin confirmar (no «Ocurrió un error»), y repetir es ESE',
    async (accion, servicio) => {
      let perder!: (e: unknown) => void
      servicio.mockReturnValueOnce(new Promise<void>((_ok, no) => (perder = no))).mockResolvedValueOnce(undefined)
      await pintar()
      await abrir(accion)
      await llenar(accion)
      await confirmar(accion)
      await waitFor(() => expect(servicio).toHaveBeenCalled())
      await laOtraRecibeSuSi(`${accion}:v1:b1`)
      paquetes.getPurchases.mockResolvedValue(lista(4))
      perder(sinRespuesta())

      expect(await within(await ventana()).findByText(`${accion}.enDuda`)).toBeInTheDocument()
      expect(estables.toast).not.toHaveBeenCalled()
      await confirmar(accion)
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(estables.toast.mock.calls).toEqual([[{ title: `toasts.${accion}Success` }]])
      const [a, b] = servicio.mock.calls
      expect(b).toEqual(a)
    },
  )

  it.each(LAS_DOS)('«%s»: ésta todavía lo enseña sin confirmar → lo pregunta con la misma llave y el «sí» la cierra', async (accion, servicio) => {
    servicio.mockResolvedValue(undefined)
    await enDudaDesdeAntes(`${accion}:v1:b1`)
    const suLlave = intentoEnDuda(`${accion}:v1:b1`)!.clave
    await pintar()
    expect(within(await abrir(accion)).getByText(`${accion}.enDuda`)).toBeInTheDocument()
    await laOtraRecibeSuSi(`${accion}:v1:b1`)
    await confirmar(accion)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(llaves(servicio)).toEqual([suLlave])
    expect(estables.toast.mock.calls).toEqual([[{ title: `toasts.${accion}Success` }]])
  })

  it.each(LAS_DOS)('«%s»: el SERVIDOR ya lo había rechazado → contesta lo mismo, lo dice y la ventana queda lista para otro', async (accion, servicio) => {
    servicio.mockRejectedValueOnce(contesta(400, 'Los creditos han expirado'))
    await enDudaDesdeAntes(`${accion}:v1:b1`)
    await pintar()
    await abrir(accion)
    await confirmar(accion)
    await waitFor(() => expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Los creditos han expirado' })))
    expect(within(await ventana()).queryByText(`${accion}.enDuda`)).not.toBeInTheDocument()
    expect(within(await ventana()).getByRole('spinbutton')).toBeEnabled()
  })
})

describe('cada movimiento dice cuántos enseñaba la pantalla', () => {
  const YA_SON_4 = 'Este saldo cambió mientras lo veías: ahora quedan 4. No se movió nada; revísalo antes de volver a intentarlo.'
  const mandados = (servicio: ReturnType<typeof vi.fn>) => servicio.mock.calls.map(c => c[2].expectedRemaining)
  it.each([
    ['redeem', paquetes.redeemItem, 1],
    ['adjust', paquetes.adjustBalance, -1],
  ] as const)(
    '«%s»: el saldo ya es otro → dice cuántos quedan, no se cierra y el siguiente toque lleva ese número',
    async (accion, servicio, cantidad) => {
      servicio.mockRejectedValueOnce(contesta(409, YA_SON_4, { remaining: 4 })).mockResolvedValueOnce(undefined)
      await pintar()
      expect(within(await abrir(accion)).getByText('purchases.remaining:5:10')).toBeInTheDocument()
      await llenar(accion)
      paquetes.getPurchases.mockResolvedValue(lista(4)) // otra persona usó uno con esta ventana abierta
      await confirmar(accion)

      expect(await within(await ventana()).findByText('purchases.remaining:4:10')).toBeInTheDocument()
      expect(estables.toast.mock.calls).toEqual([[expect.objectContaining({ description: YA_SON_4 })]])
      expect(within(await ventana()).getByRole('spinbutton')).toHaveValue(cantidad)
      await confirmar(accion)
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(mandados(servicio)).toEqual([5, 4])
      expect(new Set(llaves(servicio)).size).toBe(2)
    },
  )

  it('el número nuevo viene en el rechazo: con la lista colgada, la ventana ya lo enseña y lo manda', async () => {
    paquetes.redeemItem.mockRejectedValueOnce(contesta(409, YA_SON_4, { remaining: 4 })).mockResolvedValueOnce(undefined)
    await pintar()
    await abrir('redeem')
    paquetes.getPurchases.mockReturnValue(new Promise(() => {}))
    await confirmar('redeem')
    expect(await within(await ventana()).findByText('purchases.remaining:4:10')).toBeInTheDocument()
    await confirmar('redeem')
    await waitFor(() => expect(mandados(paquetes.redeemItem)).toEqual([5, 4]))
  })

  it('otra persona usó el último y el filtro «Activo» lo quitó de la lista: «Ajustar» no se queda mandando el número viejo', async () => {
    paquetes.getPurchases.mockResolvedValue(lista(1))
    paquetes.adjustBalance
      .mockRejectedValueOnce(contesta(409, 'Este saldo cambió mientras lo veías: ahora quedan 0.', { remaining: 0 }))
      .mockResolvedValueOnce(undefined)
    await pintar()
    await abrir('adjust')
    await llenar('adjust')
    paquetes.getPurchases.mockResolvedValue(pagina())
    await confirmar('adjust')
    await waitFor(() => expect(screen.queryByText('Ana López')).not.toBeInTheDocument())
    expect(within(await ventana()).getByText('purchases.remaining:0:10')).toBeInTheDocument()
    await confirmar('adjust')
    await waitFor(() => expect(mandados(paquetes.adjustBalance)).toEqual([1, 0]))
  })

  it('la lista se relee con la ventana abierta: el número no cambia en silencio, sigue y se manda el que se vio al abrirla', async () => {
    paquetes.redeemItem.mockRejectedValueOnce(contesta(409, YA_SON_4, { remaining: 4 })).mockResolvedValueOnce(undefined)
    const { releer } = await pintar()
    await abrir('redeem')
    paquetes.getPurchases.mockResolvedValue(lista(4)) // otra persona usó uno, y esta pestaña releyó al volver a mirarla
    await releer()
    expect(await screen.findByText('purchases.remaining:4:10')).toBeInTheDocument()
    expect(within(await ventana()).getByText('purchases.remaining:5:10')).toBeInTheDocument()
    await confirmar('redeem')
    expect(await within(await ventana()).findByText('purchases.remaining:4:10')).toBeInTheDocument()
    expect(estables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: YA_SON_4 }))
    await confirmar('redeem')
    await waitFor(() => expect(mandados(paquetes.redeemItem)).toEqual([5, 4]))
  })

  it('un «no alcanza» también trae cuántos quedan: la ventana los enseña y el siguiente toque ya va con ese número', async () => {
    paquetes.redeemItem
      .mockRejectedValueOnce(contesta(400, 'Sólo quedan 2 créditos: no alcanzan para canjear 3', { remaining: 2 }))
      .mockResolvedValueOnce(undefined)
    await pintar()
    fireEvent.change(within(await abrir('redeem')).getByRole('spinbutton'), { target: { value: '3' } })
    await confirmar('redeem')
    expect(await within(await ventana()).findByText('purchases.remaining:2:10')).toBeInTheDocument()
    fireEvent.change(within(await ventana()).getByRole('spinbutton'), { target: { value: '2' } })
    await confirmar('redeem')
    await waitFor(() => expect(mandados(paquetes.redeemItem)).toEqual([5, 2]))
  })

  it('un Ilimitado enseña cuántos usos lleva: si otra persona registró el primero, el toque lo dice y no registra otro', async () => {
    const ilimitado = (usos: number): CreditPackPurchase => ({
      ...compra(0),
      expiresAt: usos ? '2027-01-22T06:00:00.000Z' : null,
      daysFromFirstClass: 30,
      itemBalances: [{ ...compra(0).itemBalances[0], unlimited: true, originalQuantity: 99_999, remainingQuantity: 99_999 - usos }],
    })
    paquetes.redeemItem.mockRejectedValueOnce(contesta(409, 'ahora lleva 1 uso', { remaining: 99_998 })).mockResolvedValueOnce(undefined)
    paquetes.getPurchases.mockResolvedValue(pagina(ilimitado(0)))
    await pintar()
    expect(within(await abrir('redeem')).getByText('unlimited.notStarted:30')).toBeInTheDocument()
    paquetes.getPurchases.mockResolvedValue(pagina(ilimitado(1)))
    await confirmar('redeem')
    // Ya no «empieza en su primera clase»: la vigencia sí es la de la lista de ahora.
    expect(await within(await ventana()).findByText('unlimited.active:F(2027-01-22T06:00:00.000Z):1')).toBeInTheDocument()
    await confirmar('redeem')
    await waitFor(() => expect(mandados(paquetes.redeemItem)).toEqual([99_999, 99_998]))
  })

  it.each([
    ['redeem', paquetes.redeemItem],
    ['adjust', paquetes.adjustBalance],
  ] as const)(
    '«%s» dos veces seguidas con la lista lenta: son dos, y el segundo no se abre con el número de antes',
    async (accion, servicio) => {
      servicio.mockResolvedValue(undefined)
      await pintar()
      await abrir(accion)
      await llenar(accion)
      let llegar!: (l: ReturnType<typeof lista>) => void
      paquetes.getPurchases.mockReturnValue(new Promise(r => (llegar = r)))
      await confirmar(accion)
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(estables.toast).toHaveBeenCalledWith({ title: `toasts.${accion}Success` })
      expect(screen.getByRole('button', { name: new RegExp(`actions\\.${accion}`) })).toBeDisabled()
      llegar(lista(4))
      await waitFor(() => expect(screen.getByRole('button', { name: new RegExp(`actions\\.${accion}`) })).toBeEnabled())
      expect(within(await abrir(accion)).getByText('purchases.remaining:4:10')).toBeInTheDocument()
      await llenar(accion)
      await confirmar(accion)
      await waitFor(() => expect(mandados(servicio)).toEqual([5, 4]))
      expect(new Set(llaves(servicio)).size).toBe(2)
    },
  )

  it('salió bien y la lista no contesta: a los 10 s los botones vuelven; con la red mala nadie se queda sin poder redimir', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      paquetes.redeemItem.mockResolvedValue(undefined)
      await pintar()
      await abrir('redeem')
      paquetes.getPurchases.mockReturnValue(new Promise(() => {}))
      await confirmar('redeem')
      await waitFor(() => expect(estables.toast).toHaveBeenCalledWith({ title: 'toasts.redeemSuccess' }))
      expect(screen.getByRole('button', { name: /actions\.redeem/ })).toBeDisabled()
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(screen.getByRole('button', { name: /actions\.redeem/ })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })
})

it('los textos de la duda existen en español y en inglés', () => {
  for (const l of [es, en]) {
    expect(l.redeem.enDuda).toBeTruthy()
    expect(l.adjust.enDuda).toBeTruthy()
  }
  expect(es.redeem.enDuda).toContain('«Redimir»')
  expect(es.adjust.enDuda).toContain('«Ajustar»')
})
