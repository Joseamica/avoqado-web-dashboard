// Que la muestra no mienta: con algo que el SERVIDOR nunca contesta, las pruebas de las ventanas pasarían y la pantalla de verdad no.
import { expect, it } from 'vitest'
import { fichaConDinero, fichaReal } from './fichaConDinero'

const pesos = (n: number) => Math.round(n * 100) / 100
const suma = (importes: number[]) => pesos(importes.reduce((s, n) => s + n, 0))
const { porAprobar, ...muestras } = fichaConDinero
/** La de verdad pasa por las mismas reglas: si no las cumple, son las reglas las que mienten. */
const conMoney = { ...muestras, fichaReal }

it.each(Object.entries(conMoney))('%s: sus cifras cuadran', (_, ficha) => {
  const { status, agreed, receivedBefore, actions } = ficha
  const { accounts, movements, ...m } = ficha.money!
  const cancelado = status === 'CANCELLED'
  const cobros = movements.filter(x => x.kind === 'PAYMENT')
  const regresos = movements.filter(x => x.kind === 'REFUND')

  expect(m.agreed).toBe(agreed!.total)
  expect(receivedBefore ?? 0).toBe(m.receivedBefore)
  expect(m.remaining).toBe(cancelado ? 0 : pesos(m.agreed - m.receivedBefore - m.received - m.returned - m.forgiven))
  expect(m.depositMissing).toBe(cancelado ? 0 : Math.max(0, pesos(agreed!.depositAmount - m.receivedBefore - m.received)))
  expect(m.received).toBe(pesos(suma(cobros.map(x => x.amount)) - suma(regresos.map(x => x.amount))))
  // Lo que volvió a deberse no está regresado; en un cancelado ya nada se debe. Una corrección nunca es dinero que salió.
  expect(m.returned).toBe(suma(regresos.filter(x => !x.correction && (cancelado || !x.reopened)).map(x => x.amount)))

  if (accounts.length) expect(m.remaining).toBe(suma(accounts.map(a => a.remaining)))
  if (accounts.length && !cancelado) expect(suma(accounts.map(a => a.total))).toBe(pesos(m.agreed - m.receivedBefore - m.forgiven))
  for (const a of accounts) {
    expect(a.additional).toBe(a.folio !== ficha.folio)
    expect([a.remaining === 0, a.saleOn !== null], a.folio).toEqual([a.state === 'PAID', a.state === 'PAID'])
  }
  // Lo que todavía se puede regresar de todos los abonos: lo que entró con su propina, menos lo que ya salió.
  expect(suma(cobros.map(x => x.refundable))).toBe(
    pesos(suma(cobros.map(x => x.amount + x.tip)) - suma(regresos.map(x => x.amount + x.tip))),
  )

  const { atTerminal, deliveredAt, dueOn } = m
  expect(deliveredAt !== null).toBe(status === 'DELIVERED')
  if (dueOn) expect(status).toBe('DELIVERED')
  if (status === 'DELIVERED') expect(actions).not.toContain('TERMINAL')
  if (cancelado) expect(actions).toEqual([])
  if (atTerminal) expect(actions).toEqual(['TERMINAL_REMOVE'])
  else expect(actions).not.toContain('TERMINAL_REMOVE')
  expect(actions!.includes('COLLECT')).toBe(m.remaining > 0 && !atTerminal && !cancelado)
})

it.each(Object.entries(conMoney))('%s: del movimiento más nuevo al más viejo, y al empate por id', (_, { money }) => {
  const llaves = money!.movements.map(m => `${m.at} ${m.id}`)
  expect(llaves).toEqual([...llaves].sort().reverse())
})

it.each(Object.entries(conMoney))('%s: cada movimiento permite sólo lo que el SERVIDOR acepta', (_, { status, money }) => {
  const { accounts, movements, atTerminal } = money!
  for (const x of movements) {
    const suCuenta = accounts.find(a => a.orderId === x.orderId)
    expect(suCuenta, x.id).toBeDefined()
    expect(x.amount, x.id).toBeGreaterThan(0)
    if (x.method.endsWith('_CARD')) expect(['SAME', undefined], x.id).toContain(x.refundWays.join() || undefined)
    if (x.tip) expect(x.manual, x.id).toBe(false)
    if (!x.manual) expect(x.correctable, x.id).toBe(false)
    if (x.kind === 'REFUND') expect(x, x.id).toMatchObject({ manual: false, refundable: 0, refundWays: [], correctable: false })
    else {
      expect(x.reopened, x.id).toBe(false)
      if (!x.manual) expect(suCuenta!.state, x.id).toBe('PAID') // la terminal cobra todo lo que falta
    }
    if (x.stillOwedAvailable) expect(x, x.id).toMatchObject({ kind: 'REFUND', reopened: false, correction: false })
    if (status === 'CANCELLED') expect(x, x.id).toMatchObject({ correctable: false, stillOwedAvailable: false })
    if (atTerminal) expect(x, x.id).toMatchObject({ refundWays: [], correctable: false, stillOwedAvailable: false })

    expect(x.of !== null, x.id).toBe(x.correction || x.kind === 'REFUND')
    if (x.of) expect(movements.find(o => o.id === x.of)).toMatchObject({ kind: 'PAYMENT', correction: false })
    if (x.correction) {
      expect(movements.find(o => o.id === x.of)!.method, x.id).toBe(x.method)
      expect(x.correctable, x.id).toBe(false)
    }
    const suyos = movements.filter(o => o.of === x.id)
    if (x.kind === 'PAYMENT' && !x.correction) {
      // Una devolución nombra al original aunque salga de su corrección: se cuadran juntos.
      const entro = [x, ...suyos.filter(o => o.kind === 'PAYMENT')]
      const salio = suma(suyos.filter(o => o.kind === 'REFUND').map(o => o.amount + o.tip))
      expect(suma(entro.map(o => o.refundable)), x.id).toBe(pesos(suma(entro.map(o => o.amount + o.tip)) - salio))
    }
    const correcciones = suyos.filter(o => o.correction)
    expect(x.enteredAmount, x.id).toBe(suma([x.amount, ...correcciones.map(o => (o.kind === 'PAYMENT' ? o.amount : -o.amount))]))
  }
})

it('trae todas las situaciones', () => {
  const f = fichaConDinero
  expect(f.sinCuenta).toMatchObject({ status: 'ACCEPTED', money: { accounts: [], movements: [] } })
  expect(f.conDosAbonos.money!.movements.map(m => [m.method, m.correctable])).toEqual([
    ['CREDIT_CARD', true],
    ['CASH', true],
  ])
  expect(f.listoYPagado).toMatchObject({ items: [{ ready: true }], money: { remaining: 0, movements: [{ manual: false, tip: 70 }, {}] } })
  expect(f.listoYDebe).toMatchObject({ status: 'ACCEPTED', items: [{ ready: true }], money: { remaining: 700 } })
  expect(f.con25Abonos.money!.movements).toHaveLength(25)
  expect(f.entregadoYPagado).toMatchObject({ status: 'DELIVERED', money: { remaining: 0, dueOn: null } })
  expect(f.pagadoConDevolucion.money).toMatchObject({ remaining: 0, returned: 100 })
  expect(f.devueltoQueVuelveADeber.money).toMatchObject({
    remaining: 800,
    returned: 0,
    movements: [{ kind: 'REFUND', reopened: true }, {}],
  })
  expect(f.corregido.money!.movements.filter(m => m.correction).map(m => m.kind)).toEqual(['REFUND', 'PAYMENT']) // de más y de menos
  expect(f.perdonado.money).toMatchObject({ forgiven: 300, remaining: 0 })
  expect(f.entregadoQueDebe).toMatchObject({ status: 'DELIVERED', items: [{ ready: true }], money: { remaining: 500 } })
  expect(f.enLaTerminal.money!.atTerminal).not.toBeNull()
  expect(f.canceladoConAlgo).toMatchObject({
    status: 'CANCELLED',
    money: { received: 200, returned: 100, movements: [{ reopened: true }, {}] },
  })
  expect(f.conAdicional.money!.accounts.map(a => a.folio)).toEqual(['E-0142', 'E-0142-2'])
})

it('por aprobar, lo recibido antes va en la raíz: todavía no hay `money`', () => {
  expect(porAprobar).toMatchObject({ status: 'QUOTED', agreed: null, items: [], receivedBefore: 200, pending: { state: 'SENT' } })
  expect(porAprobar.money).toBeUndefined()
})
