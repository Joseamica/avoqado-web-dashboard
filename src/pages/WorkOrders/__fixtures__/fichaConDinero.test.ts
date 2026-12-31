// Que la muestra no mienta: con cifras que no cuadran, las pruebas de las ventanas pasarían con algo que el SERVIDOR nunca contesta.
import { expect, it } from 'vitest'
import { fichaConDinero } from './fichaConDinero'

const pesos = (n: number) => Math.round(n * 100) / 100
const suma = (importes: number[]) => pesos(importes.reduce((s, n) => s + n, 0))

it.each(Object.entries(fichaConDinero))('%s: sus cifras cuadran', (_, ficha) => {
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
  expect(m.returned).toBe(suma(regresos.map(x => x.amount)))

  if (accounts.length) expect(m.remaining).toBe(suma(accounts.map(a => a.remaining)))
  if (accounts.length && !cancelado) expect(suma(accounts.map(a => a.total))).toBe(pesos(m.agreed - m.receivedBefore))
  for (const a of accounts) {
    expect(a.additional).toBe(a.folio !== ficha.folio)
    expect([a.remaining === 0, a.saleOn !== null], a.folio).toEqual([a.state === 'PAID', a.state === 'PAID'])
  }
  for (const x of movements) {
    expect(accounts.map(a => a.orderId)).toContain(x.orderId)
    expect(x.amount).toBeGreaterThan(0)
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
  if (atTerminal) {
    expect(actions).toEqual(['TERMINAL_REMOVE'])
    for (const x of movements) expect(x).toMatchObject({ refundWays: [], correctable: false, stillOwedAvailable: false })
  } else expect(actions).not.toContain('TERMINAL_REMOVE')
  expect(actions!.includes('COLLECT')).toBe(m.remaining > 0 && !atTerminal && !cancelado)
})

it('trae las siete situaciones', () => {
  const { sinCuenta, conDosAbonos, pagadoConDevolucion, entregadoQueDebe, enLaTerminal, canceladoConAlgo, conAdicional } = fichaConDinero
  expect(sinCuenta).toMatchObject({ status: 'ACCEPTED', money: { accounts: [], movements: [] } })
  expect(conDosAbonos.money!.movements.map(m => m.kind)).toEqual(['PAYMENT', 'PAYMENT'])
  expect(pagadoConDevolucion.money).toMatchObject({ remaining: 0, returned: 100 })
  expect(entregadoQueDebe).toMatchObject({ status: 'DELIVERED', money: { remaining: 500 } })
  expect(enLaTerminal.money!.atTerminal).not.toBeNull()
  expect(canceladoConAlgo).toMatchObject({ status: 'CANCELLED', money: { received: 200, returned: 100 } })
  expect(conAdicional.money!.accounts.map(a => a.folio)).toEqual(['E-0142', 'E-0142-2'])
})
