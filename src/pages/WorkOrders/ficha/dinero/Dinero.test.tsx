// El bloque «Dinero»: pinta lo que contesta el SERVIDOR, sin restar nada. Textos reales de es/.
import { fireEvent, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'
import workOrders from '@/locales/es/workOrders.json'
import type { FichaVista, MovimientoVista } from '@/types/workOrder'
import { fichaConDinero, fichaReal } from '../../__fixtures__/fichaConDinero'

const h = vi.hoisted(() => ({ sin: [] as string[] }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !h.sin.includes(p), isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))

import { Dinero } from './Dinero'

const alPedir = vi.fn()
const alCorregirLoDeAntes = vi.fn()
function pintar(ficha: FichaVista, apagado = false) {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, payment, workOrders } },
  })
  return render(
    <I18nextProvider i18n={i18n}>
      <Dinero ficha={ficha} apagado={apagado} alPedir={alPedir} alCorregirLoDeAntes={alCorregirLoDeAntes} />
    </I18nextProvider>,
  )
}
const bloque = () => screen.getByRole('region', { name: 'Dinero' })
const hoyEs = (dia: string) => vi.setSystemTime(new Date(`${dia}T18:00:00Z`))
/** «Recibido» → «$500.00». */
const cifras = () =>
  Object.fromEntries(
    within(bloque())
      .getAllByRole('term')
      .map(dt => [dt.textContent, dt.nextElementSibling?.textContent]),
  )
const movimientos = () => within(bloque()).queryAllByRole('listitem')
const conMovimiento = (mas: Partial<MovimientoVista>): FichaVista => {
  const { conDosAbonos } = fichaConDinero
  const [, efectivo] = conDosAbonos.money.movements
  return { ...conDosAbonos, money: { ...conDosAbonos.money, movements: [{ ...efectivo, ...mas }] } }
}
const NADA = { correctable: false, refundWays: [], stillOwedAvailable: false } satisfies Partial<MovimientoVista>
/** Como la contesta el SERVIDOR a quien no tiene `:refund` ni `:credit`. */
const sinPermisos = (ficha: FichaVista): FichaVista => ({
  ...ficha,
  actions: ficha.actions!.filter(a => a !== 'FORGIVE' && a !== 'DELIVER_OWING' && a !== 'CANCEL_WITH_MONEY'),
  money: { ...ficha.money!, movements: ficha.money!.movements.map(m => ({ ...m, ...NADA })) },
})
const {
  porAprobar,
  sinCuenta,
  conDosAbonos,
  listoYPagado,
  devueltoQueVuelveADeber,
  corregido,
  perdonado,
  pagadoConDevolucion,
  entregadoQueDebe,
  entregadoYPagado,
  enLaTerminal,
  canceladoConAlgo,
  con25Abonos,
} = fichaConDinero

beforeEach(() => {
  h.sin = []
  alPedir.mockClear()
  alCorregirLoDeAntes.mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  hoyEs('2027-01-10')
})
afterEach(() => void vi.useRealTimers())

describe('Dinero · las cifras', () => {
  it.each<[string, FichaVista, Record<string, string>]>([
    ['sin abonos', sinCuenta, { Acordado: '$1,000.00', Falta: '$1,000.00' }],
    ['con dos abonos', conDosAbonos, { Acordado: '$1,000.00', Recibido: '$500.00', Falta: '$500.00' }],
    ['pagado', listoYPagado, { Acordado: '$1,000.00', Recibido: '$1,000.00' }],
    ['perdonado', perdonado, { Acordado: '$1,000.00', Recibido: '$700.00', Perdonado: '$300.00' }],
    ['con una devolución', pagadoConDevolucion, { Acordado: '$1,000.00', Recibido: '$900.00', Regresado: '$100.00' }],
    ['lo regresado volvió a deberse', devueltoQueVuelveADeber, { Acordado: '$1,000.00', Recibido: '$200.00', Falta: '$800.00' }],
    ['entregado', entregadoQueDebe, { Acordado: '$1,000.00', 'Recibido antes de usar Avoqado': '$200.00', Recibido: '$300.00' }],
    ['cancelado', canceladoConAlgo, { Acordado: '$1,000.00', Recibido: '$200.00', Regresado: '$100.00' }],
  ])('%s: sólo los renglones que tienen algo', (_, ficha, renglones) => {
    pintar(ficha)
    expect(cifras()).toEqual(renglones)
  })

  it('«Acordado» sale siempre, también en $0', () => {
    pintar({ ...sinCuenta, money: { ...sinCuenta.money, agreed: 0, remaining: 0, depositMissing: 0 } })
    expect(cifras()).toEqual({ Acordado: '$0.00' })
    expect(bloque()).toHaveTextContent('Pagado completo')
  })

  it('las pinta como llegan: la pantalla no resta', () => {
    pintar({ ...conDosAbonos, money: { ...conDosAbonos.money, remaining: 123.45 } })
    expect(cifras().Falta).toBe('$123.45')
  })

  it('falta el anticipo: cuánto; completo, ya no se menciona', () => {
    const { unmount } = pintar(sinCuenta)
    expect(bloque()).toHaveTextContent('Falta $300.00 del anticipo')
    unmount()
    pintar(conDosAbonos)
    expect(bloque()).not.toHaveTextContent('anticipo')
  })

  it.each([
    ['pagado', listoYPagado],
    ['entregado y pagado', entregadoYPagado],
  ])('%s: «Pagado completo», sin «Falta» ni «Debe»', (_, ficha) => {
    pintar(ficha)
    expect(bloque()).toHaveTextContent('Pagado completo')
    expect(bloque()).not.toHaveTextContent(/Falta|Debe|anticipo/)
  })

  it('se perdonó sin completar el anticipo: ya no se pide', () => {
    pintar({ ...perdonado, money: { ...perdonado.money, depositMissing: 200 } })
    expect(bloque()).not.toHaveTextContent('anticipo')
  })

  it.each([
    ['2027-01-10', 'Debe $500.00 · vence el 12 de enero'],
    ['2027-01-12', 'Debe $500.00 · vence el 12 de enero'],
    ['2027-01-13', 'Debe $500.00 · venció el 12 de enero'],
    ['2028-02-01', 'Debe $500.00 · venció el 12 de enero de 2027'],
  ])('entregado que debe, visto el %s: «%s»', (dia, texto) => {
    hoyEs(dia)
    pintar(entregadoQueDebe)
    expect(within(bloque()).getByText(texto)).toBeInTheDocument()
    expect(bloque()).not.toHaveTextContent('Falta')
  })

  it('cancelado: nada de «Falta», «Debe» ni «Pagado completo»', () => {
    pintar(canceladoConAlgo)
    expect(bloque()).not.toHaveTextContent(/Falta|Debe|Pagado completo/)
  })

  it('antes de aprobar no hay bloque: sólo «Recibido antes de usar Avoqado», y sólo si se recibió algo', () => {
    pintar(porAprobar)
    expect(screen.queryByRole('region', { name: 'Dinero' })).toBeNull()
    expect(screen.getByRole('term')).toHaveTextContent('Recibido antes de usar Avoqado')
    expect(screen.getByRole('definition')).toHaveTextContent('$200.00')
  })
  it.each<[string, FichaVista]>([
    ['sin aprobar', porAprobar],
    ['aprobado, sin cuenta', { ...sinCuenta, receivedBefore: 200, money: { ...sinCuenta.money, receivedBefore: 200, remaining: 800 } }],
  ])('lo de antes se puede corregir si el SERVIDOR lo ofrece: %s', (_, ficha) => {
    const { unmount } = pintar(ficha)
    fireEvent.click(screen.getByRole('button', { name: 'Corregir lo recibido antes de usar Avoqado' }))
    expect(alCorregirLoDeAntes).toHaveBeenCalledTimes(1)
    unmount()
    pintar({ ...ficha, actions: ficha.actions!.filter(a => a !== 'RECEIVED_BEFORE') })
    expect(screen.getByText('Recibido antes de usar Avoqado')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Corregir/ })).toBeNull()
  })
  it('un SERVIDOR de antes no manda dinero: no se pinta nada', () => {
    const { container } = pintar({ ...porAprobar, receivedBefore: undefined })
    expect(container).toBeEmptyDOMElement()
  })
})

it('🔴 lo que contesta el SERVIDOR de verdad se lee completo', () => {
  pintar(fichaReal)
  expect(cifras()).toEqual({
    Acordado: '$1,500.00',
    'Recibido antes de usar Avoqado': '$200.00',
    Recibido: '$700.00',
    Falta: '$600.00',
  })
  expect(bloque()).toHaveTextContent('Falta $100.00 del anticipo')
  const dicen = [
    'Regresado · Transferencia Bancaria−$100.00',
    'Transferencia Bancaria$300.00',
    'Corrección · Efectivo$200.00',
    'Efectivo$300.00',
  ]
  expect(movimientos()).toHaveLength(4)
  movimientos().forEach((m, i) => expect(m.textContent?.startsWith(dicen[i]), m.textContent!).toBe(true))
  // La nota, sólo en el que la lleva.
  expect(movimientos().map(m => m.textContent?.endsWith('La mandó su hermana'))).toEqual([false, true, false, false])
  expect(bloque()).not.toHaveTextContent(/undefined|null|NaN/)
})

describe('Dinero · los movimientos', () => {
  it('cada uno dice forma, importe, fecha, quién y caja, en el orden en que llegan', () => {
    pintar(conDosAbonos)
    const [tarjeta, efectivo] = movimientos()
    for (const dato of ['Efectivo', '$300.00', '9 ene 2027, 11:12', 'María', 'Caja principal']) expect(efectivo).toHaveTextContent(dato)
    for (const dato of ['Tarjeta de Crédito', '$200.00', 'María']) expect(tarjeta).toHaveTextContent(dato)
    expect(tarjeta).not.toHaveTextContent('Caja')
    expect(bloque()).not.toHaveTextContent(/undefined|null|propina|Corrección|Regresado|−/)
  })

  it('lo que cobró la terminal lleva su propina aparte del abono', () => {
    pintar(listoYPagado)
    expect(within(movimientos()[0]).getByText('$700.00')).toBeInTheDocument()
    expect(movimientos()[0]).toHaveTextContent('+ $70.00 de propina')
  })

  it('una devolución va con «−», también en su propina', () => {
    pintar(devueltoQueVuelveADeber)
    expect(within(movimientos()[0]).getByText('−$300.00')).toBeInTheDocument()
    expect(movimientos()[0]).toHaveTextContent('Regresado · Efectivo')
    pintar(conMovimiento({ kind: 'REFUND', tip: 50 }))
    expect(screen.getByText(/− \$50\.00 de propina/)).toBeInTheDocument()
  })

  it('la nota del abono se lee en su renglón tal cual la escribieron; sin nota, nada', () => {
    const note = `Transferencia de la hermana,\nref. ${'0123456789'.repeat(12)}`
    const { unmount } = pintar(conMovimiento({ note }))
    const nota = within(movimientos()[0]).getByText((_, el) => el?.textContent === note && el.tagName === 'P')
    expect(nota).toHaveClass('whitespace-pre-wrap', 'break-words')
    expect(nota.className).not.toMatch(/truncate|line-clamp/)
    unmount()

    pintar(conMovimiento({}))
    expect(movimientos()[0].children).toHaveLength(2)
  })

  it('una corrección lo dice, y no se confunde con dinero regresado', () => {
    pintar(corregido)
    const [deMas, deMenos] = movimientos()
    expect(deMenos).toHaveTextContent('Corrección · Efectivo')
    expect(within(deMenos).getByText('$200.00')).toBeInTheDocument()
    expect(deMas).toHaveTextContent('Corrección · Transferencia Bancaria')
    expect(within(deMas).getByText('−$300.00')).toBeInTheDocument()
    expect(bloque()).not.toHaveTextContent('Regresado')
  })

  it.each<[number, FichaVista]>([
    [0, sinCuenta],
    [1, perdonado],
    [4, corregido],
    [25, con25Abonos],
  ])('con %i, salen todos', (cuantos, ficha) => {
    pintar(ficha)
    expect(movimientos()).toHaveLength(cuantos)
  })
})

describe('Dinero · qué se le puede hacer a cada uno', () => {
  const menuDe = (renglon: HTMLElement) => within(renglon).queryByRole('button', { name: /^Más acciones/ })
  const opciones = async (renglon: HTMLElement) => {
    fireEvent.keyDown(menuDe(renglon)!, { key: 'Enter' })
    return (await screen.findAllByRole('menuitem')).map(o => o.textContent)
  }

  it.each<[Partial<MovimientoVista>, string[], string]>([
    [{ ...NADA, correctable: true }, ['Lo anoté mal'], 'correct'],
    [{ ...NADA, refundWays: ['CASH'] }, ['Le regreso dinero'], 'refund'],
    [{ ...NADA, kind: 'REFUND', stillOwedAvailable: true }, ['Todavía lo debe'], 'stillOwed'],
  ])('%j → %j', async (mas, textos, pedido) => {
    const ficha = conMovimiento(mas)
    pintar(ficha)
    expect(await opciones(movimientos()[0])).toEqual(textos)
    fireEvent.click(screen.getByRole('menuitem'))
    expect(alPedir).toHaveBeenCalledExactlyOnceWith(ficha.money!.movements[0], pedido)
  })
  it('lo que se puede corregir y regresar ofrece las dos', async () => {
    pintar(conDosAbonos)
    expect(await opciones(movimientos()[1])).toEqual(['Lo anoté mal', 'Le regreso dinero'])
  })
  it('sin nada que hacerle, no hay «⋯» vacío', () => {
    pintar(enLaTerminal)
    expect(menuDe(movimientos()[0])).toBeNull()
  })
  it('cada «⋯» dice de cuál es', () => {
    pintar(conDosAbonos)
    expect(menuDe(movimientos()[1])).toHaveAccessibleName(/^Más acciones: Efectivo, \$300\.00, 9 ene 2027/)
    expect(menuDe(movimientos()[0])).toHaveAccessibleName(/^Más acciones: Tarjeta de Crédito, \$200\.00/)
  })
  it('mientras algo va en camino, no se abre otra cosa', () => {
    pintar(conDosAbonos, true)
    expect(menuDe(movimientos()[0])).toBeDisabled()
  })
})

describe('Dinero · lo que falta por permiso se dice', () => {
  const DEVOLVER = 'Para corregir o regresar un abono hace falta el permiso de devolver. Pídeselo a tu gerente.'
  const PERDONAR = 'Para perdonar lo que falta hace falta el permiso de entregar debiendo. Pídeselo a tu gerente.'

  it('con todos los permisos no se menciona ninguno', () => {
    pintar(conDosAbonos)
    expect(bloque()).not.toHaveTextContent('permiso')
  })
  it('sin `:refund`, con abonos: para corregir o regresar', () => {
    h.sin = ['work-orders:refund']
    pintar(sinPermisos(conDosAbonos))
    expect(within(bloque()).getByText(DEVOLVER)).toBeInTheDocument()
    expect(bloque()).not.toHaveTextContent(PERDONAR)
  })
  it('sin `:credit`, debiendo: para perdonar', () => {
    h.sin = ['work-orders:credit']
    pintar(sinPermisos(conDosAbonos))
    expect(within(bloque()).getByText(PERDONAR)).toBeInTheDocument()
    expect(bloque()).not.toHaveTextContent(DEVOLVER)
  })
  it('si el SERVIDOR ya deja, no se dice que falta: el permiso que recuerda el panel puede ser viejo', () => {
    h.sin = ['work-orders:refund', 'work-orders:credit']
    const deja = { ...sinPermisos(conDosAbonos), actions: conDosAbonos.actions }
    const [m, ...los] = deja.money!.movements
    for (const uno of [{ correctable: true }, { refundWays: ['CASH' as const] }]) {
      const { unmount } = pintar({ ...deja, money: { ...deja.money!, movements: [{ ...m, ...uno }, ...los] } })
      expect(bloque()).not.toHaveTextContent('permiso')
      unmount()
    }
  })
  it.each<[string, FichaVista]>([
    ['espera la terminal', enLaTerminal],
    ['falta que aprueben un cambio', { ...sinCuenta, pending: porAprobar.pending }],
    ['falta mandar un cambio', { ...sinCuenta, draft: porAprobar.pending }],
    ['no hay abonos ni nada que perdonar', { ...sinCuenta, money: { ...sinCuenta.money, remaining: 0 } }],
  ])('no es cosa del permiso si %s', (_, ficha) => {
    h.sin = ['work-orders:refund', 'work-orders:credit']
    pintar(sinPermisos(ficha))
    expect(bloque()).not.toHaveTextContent('permiso')
  })
})
