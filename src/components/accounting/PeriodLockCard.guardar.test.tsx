/**
 * hz:e25d6dd7:D2 · si cerrar (o reabrir) el mes falla, el motivo que escribió la persona sigue ahí para reintentar.
 * hz:5c5a6715:D10 · con red lenta, «Cerrar mes» no se vuelve «Reabrir» mientras se confirma.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import es from '@/locales/es/reports.json'

const traducir = (key: string, opts?: Record<string, unknown>) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  return typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? '')) : key
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }) }))

const m = vi.hoisted(() => ({
  locks: [] as any[],
  posts: [] as Array<{ url: string; body: any }>,
  avisos: [] as any[],
  falla: false,
  sinRfc: false,
  perdida: false,
  espera: null as null | Promise<void>,
  lista: null as null | Promise<void>,
  listaFalla: false,
  listaSinRfc: false,
  sucursal: 'v1',
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: m.sucursal, venue: { id: m.sucursal, timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: any) => void m.avisos.push(a) }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: any) => children }))
vi.mock('@/api', () => ({
  default: {
    get: async () => {
      if (m.lista) await m.lista
      if (m.listaFalla) throw { response: { status: 500 } }
      if (m.listaSinRfc) return { data: { needsFiscalSetup: true, rfc: null, locks: [] } }
      return { data: { needsFiscalSetup: false, rfc: 'XAXX010101000', locks: m.locks } }
    },
    post: async (url: string, body: any) => {
      m.posts.push({ url, body })
      if (m.espera) await m.espera
      if (m.falla) throw { response: { status: 500, data: { message: 'Error interno' } } }
      if (m.sinRfc) return { data: { needsFiscalSetup: true, period: body.period, status: null } }
      const status = url.endsWith('/close') ? 'CLOSED' : 'OPEN'
      m.locks = [{ period: body.period, status, closedAt: '', reopenedAt: null, reason: body.reason ?? null }]
      if (m.perdida) throw new Error('Network Error')
      return { data: { needsFiscalSetup: false, period: body.period, status } }
    },
  },
}))

import { PeriodLockCard } from './PeriodLockCard'

const PERIODO = '2026-10'
const MOTIVO = 'Cierre mensual ya declarado'

const montar = () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { container } = render(
    <QueryClientProvider client={cliente}>
      <PeriodLockCard mesActual="2026-12" />
    </QueryClientProvider>,
  )
  fireEvent.change(container.querySelector('input[type="month"]')!, { target: { value: PERIODO } })
  return cliente
}
const abrir = async (boton: string) => {
  await waitFor(() => expect(screen.getByRole('button', { name: boton })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: boton }))
  return (await screen.findByPlaceholderText(es.periodLock.reasonPh)) as HTMLInputElement
}
const confirmar = async (boton: string) => {
  const avisosAntes = m.avisos.length
  fireEvent.click(screen.getByRole('button', { name: boton }))
  await waitFor(() => expect(m.avisos).toHaveLength(avisosAntes + 1))
}

beforeEach(() => {
  m.locks = []
  m.posts = []
  m.avisos = []
  m.falla = false
  m.sinRfc = false
  m.perdida = false
  m.espera = null
  m.lista = null
  m.listaFalla = false
  m.listaSinRfc = false
  m.sucursal = 'v1'
})

describe('D2 · el motivo del cierre de mes no se pierde si el guardado falla', () => {
  it.each([
    ['cerrar', [] as any[], es.periodLock.close, '/close', `Periodo ${PERIODO} cerrado`],
    ['reabrir', [{ period: PERIODO, status: 'CLOSED', reason: null }], es.periodLock.reopen, '/reopen', `Periodo ${PERIODO} reabierto`],
  ])('🔴 %s falla: avisa el error, conserva el motivo y el reintento lo manda', async (_n, locks, boton, ruta, listo) => {
    m.locks = locks
    m.falla = true
    montar()
    fireEvent.change(await abrir(boton), { target: { value: MOTIVO } })
    await confirmar(boton)
    expect(m.avisos).toEqual([{ title: es.periodLock.toast.error, description: 'Error interno', variant: 'destructive' }])

    expect(await abrir(boton)).toHaveValue(MOTIVO)

    m.falla = false
    await confirmar(boton)
    expect(m.posts.map(p => [p.url.endsWith(ruta), p.body])).toEqual([
      [true, { period: PERIODO, reason: MOTIVO }],
      [true, { period: PERIODO, reason: MOTIVO }],
    ])
    expect(m.avisos[1]).toEqual({ title: listo })
  })

  it('🔴 falla y cambia de mes: el motivo del mes anterior no pasa al nuevo', async () => {
    m.falla = true
    montar()
    fireEvent.change(await abrir(es.periodLock.close), { target: { value: MOTIVO } })
    await confirmar(es.periodLock.close)
    fireEvent.change(document.querySelector('input[type="month"]')!, { target: { value: '2026-11' } })
    expect(await abrir(es.periodLock.close)).toHaveValue('')
  })

  it('🔴 cambia de mes mientras se guarda y falla: al volver a su mes, el motivo sigue escrito', async () => {
    let soltar = () => {}
    m.espera = new Promise(r => (soltar = r))
    m.falla = true
    montar()
    fireEvent.change(await abrir(es.periodLock.close), { target: { value: MOTIVO } })
    fireEvent.click(screen.getByRole('button', { name: es.periodLock.close }))
    await waitFor(() => expect(m.posts).toHaveLength(1))
    const mes = document.querySelector('input[type="month"]')!
    fireEvent.change(mes, { target: { value: '2026-11' } })
    soltar()
    await waitFor(() => expect(m.avisos).toHaveLength(1))
    fireEvent.change(mes, { target: { value: PERIODO } })
    expect(await abrir(es.periodLock.close)).toHaveValue(MOTIVO)
  })

  it('🔴 falla, escribe otro motivo en otro mes y cancela: cada mes conserva el suyo', async () => {
    m.falla = true
    montar()
    const mes = document.querySelector('input[type="month"]')!
    fireEvent.change(await abrir(es.periodLock.close), { target: { value: MOTIVO } })
    await confirmar(es.periodLock.close)
    fireEvent.change(mes, { target: { value: '2026-11' } })
    fireEvent.change(await abrir(es.periodLock.close), { target: { value: 'Otro motivo' } })
    fireEvent.click(screen.getByRole('button', { name: es.periodLock.cancel }))
    fireEvent.change(mes, { target: { value: PERIODO } })
    expect(await abrir(es.periodLock.close)).toHaveValue(MOTIVO)
  })

  it('🔴 se cerró pero se perdió la respuesta: el motivo del cierre no pasa a la reapertura', async () => {
    m.perdida = true
    const cliente = montar()
    fireEvent.change(await abrir(es.periodLock.close), { target: { value: MOTIVO } })
    await confirmar(es.periodLock.close)
    await cliente.invalidateQueries()
    expect(await abrir(es.periodLock.reopen)).toHaveValue('')
  })

  it('🔴 sin RFC el SERVIDOR contesta 200 sin cerrar nada: lo dice como error y conserva el motivo', async () => {
    m.sinRfc = true
    montar()
    fireEvent.change(await abrir(es.periodLock.close), { target: { value: MOTIVO } })
    await confirmar(es.periodLock.close)
    expect(m.avisos).toEqual([{ title: es.periodLock.toast.error, description: es.periodLock.toast.needsFiscalSetup, variant: 'destructive' }])
    expect(es.periodLock.toast.needsFiscalSetup).toBeTruthy()
    expect(await abrir(es.periodLock.close)).toHaveValue(MOTIVO)
  })

  it('camino bueno: cerrado el mes, el motivo se limpia y no pasa a la reapertura', async () => {
    montar()
    fireEvent.change(await abrir(es.periodLock.close), { target: { value: MOTIVO } })
    await confirmar(es.periodLock.close)
    expect(m.posts).toHaveLength(1)
    expect(await abrir(es.periodLock.reopen)).toHaveValue('')
  })
})

describe('D10 · con red lenta, «Cerrar mes» no se vuelve «Reabrir» mientras se confirma', () => {
  const CERRADO = [{ period: PERIODO, status: 'CLOSED', reason: null }]
  const boton = (name: string) => screen.queryByRole('button', { name })

  it('🔴 la lista de meses cerrados no ha llegado: no dice «Abierto» ni deja cerrar o reabrir', async () => {
    let soltar = () => {}
    m.lista = new Promise(r => (soltar = r))
    m.locks = CERRADO
    montar()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText(es.periodLock.statusOpen)).toBeNull()
    expect(boton(es.periodLock.close)).toBeNull()
    expect(boton(es.periodLock.reopen)).toBeNull()

    soltar()
    expect(await screen.findByText(es.periodLock.statusClosed)).toBeInTheDocument()
    expect(boton(es.periodLock.reopen)).toBeEnabled()
    expect(screen.queryByText('Cargando…')).toBeNull()
  })

  it.each([
    ['cerrar', 'la cierra', [] as any[], CERRADO, es.periodLock.close, `¿Cerrar el periodo ${PERIODO}?`, '/close'],
    ['reabrir', 'la reabre', CERRADO, [] as any[], es.periodLock.reopen, `¿Reabrir el periodo ${PERIODO}?`, '/reopen'],
  ])('🔴 con la ventana de %s abierta, otra persona %s: ni la pregunta, ni el motivo, ni lo que hace cambian', async (_a, _b, antes, despues, accion, pregunta, ruta) => {
    m.locks = antes
    const cliente = montar()
    fireEvent.change(await abrir(accion), { target: { value: MOTIVO } })
    m.locks = despues
    await act(() => cliente.invalidateQueries())
    await waitFor(() => expect(screen.getByText(antes.length ? es.periodLock.statusOpen : es.periodLock.statusClosed)).toBeInTheDocument())

    expect(screen.getByText(pregunta)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(es.periodLock.reasonPh)).toHaveValue(MOTIVO)
    await confirmar(accion)
    expect(m.posts.map(p => [p.url.endsWith(ruta), p.body])).toEqual([[true, { period: PERIODO, reason: MOTIVO }]])
  })

  it('🔴 la lista falló: lo dice, no deja cerrar ni reabrir, y «Reintentar» la trae', async () => {
    m.listaFalla = true
    m.locks = CERRADO
    montar()
    expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
    expect(screen.queryByText('Cargando…')).toBeNull()
    expect(screen.queryByText(es.periodLock.statusOpen)).toBeNull()
    expect(boton(es.periodLock.close)).toBeNull()

    m.listaFalla = false
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    expect(await screen.findByText(es.periodLock.statusClosed)).toBeInTheDocument()
    expect(boton(es.periodLock.reopen)).toBeEnabled()
  })

  it.each([
    ['cerrar', [] as any[], es.periodLock.close, es.periodLock.statusClosed, es.periodLock.reopen],
    ['reabrir', CERRADO, es.periodLock.reopen, es.periodLock.statusOpen, es.periodLock.close],
  ])('🔴 %s quedó guardado y la lista ya no llega: la tarjeta dice lo que contestó el SERVIDOR, no lo de antes', async (_n, locks, accion, queda, sigue) => {
    m.locks = locks
    montar()
    await abrir(accion)
    m.listaFalla = true
    await confirmar(accion)
    expect(await screen.findByText(queda)).toBeInTheDocument()
    expect(boton(sigue)).toBeEnabled()
    expect(boton(accion)).toBeNull()
    expect(await screen.findByText('loadFailure.partial')).toBeInTheDocument()
    expect(m.posts).toHaveLength(1)
  })

  it('🔴 cambia de sucursal mientras se cierra: el mes no sale cerrado en la otra', async () => {
    let soltar = () => {}
    m.espera = new Promise(r => (soltar = r))
    const cliente = montar()
    await abrir(es.periodLock.close)
    fireEvent.click(screen.getByRole('button', { name: es.periodLock.close }))
    await waitFor(() => expect(m.posts).toHaveLength(1))
    m.sucursal = 'v2'
    fireEvent.change(document.querySelector('input[type="month"]')!, { target: { value: '2026-11' } })
    fireEvent.change(document.querySelector('input[type="month"]')!, { target: { value: PERIODO } })
    await waitFor(() => expect(cliente.getQueryData(['period-locks', 'v2'])).toBeTruthy())
    m.listaFalla = true
    soltar()
    await waitFor(() => expect(m.avisos).toHaveLength(1))
    const cerrados = (v: string) => (cliente.getQueryData<any>(['period-locks', v])?.locks ?? []).map((l: any) => [l.period, l.status])
    expect(cerrados('v2')).toEqual([])
    expect(cerrados('v1')).toEqual([[PERIODO, 'CLOSED']])
  })

  it('🔴 la sucursal no tiene RFC: no ofrece cerrar un mes', async () => {
    m.listaSinRfc = true
    montar()
    await waitFor(() => expect(screen.queryByText('Cargando…')).toBeNull())
    expect(screen.queryByText(es.periodLock.statusOpen)).toBeNull()
    expect(boton(es.periodLock.close)).toBeNull()
  })

  it('🔴 ya configuró su RFC y la lista nueva falla: sale el aviso con «Reintentar», sin ofrecer cerrar', async () => {
    m.listaSinRfc = true
    const cliente = montar()
    await waitFor(() => expect(cliente.getQueryData(['period-locks', 'v1'])).toBeTruthy())
    m.listaSinRfc = false
    m.listaFalla = true
    await cliente.invalidateQueries({ queryKey: ['period-locks'] })
    const reintentar = await screen.findByRole('button', { name: /retry|reintentar/i })
    expect(boton(es.periodLock.close)).toBeNull()
    m.listaFalla = false
    fireEvent.click(reintentar)
    expect(await screen.findByRole('button', { name: es.periodLock.close })).toBeEnabled()
  })
})
