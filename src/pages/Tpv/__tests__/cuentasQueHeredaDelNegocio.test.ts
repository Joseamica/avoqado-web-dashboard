import { describe, expect, it } from 'vitest'

import { cuentasQueHeredaDelNegocio } from '../deviceListPresentation'

// Caso real (1-dic-2026): una N86 sin cuentas propias llevaba 130 cobros con tarjeta con la cuenta principal de su negocio,
// y la lista decía «Sin asignar». El SERVIDOR (`terminal.tpv.controller.ts`) le manda las del negocio cuando no tiene propias.
const principal = { id: 'principal', active: true }
const secundaria = { id: 'secundaria', active: true }

describe('cuentasQueHeredaDelNegocio (la misma regla con la que el SERVIDOR configura la terminal)', () => {
  it('sin cuentas propias cobra con las del negocio, en su orden', () => {
    expect(cuentasQueHeredaDelNegocio([], [principal, secundaria, null])).toEqual([principal, secundaria])
  })

  it('con al menos una propia cobra SÓLO con las suyas: no hereda nada', () => {
    expect(cuentasQueHeredaDelNegocio(['propia'], [principal, secundaria])).toEqual([])
  })

  it('una propia que ya no está en el catálogo sigue contando como propia: el SERVIDOR tampoco hereda', () => {
    expect(cuentasQueHeredaDelNegocio(['id-colgado'], [principal])).toEqual([])
  })

  it('una cuenta del negocio inactiva no cobra: no se muestra', () => {
    expect(cuentasQueHeredaDelNegocio([], [{ id: 'apagada', active: false }, secundaria])).toEqual([secundaria])
  })

  it('la misma cuenta en dos posiciones sale una vez', () => {
    expect(cuentasQueHeredaDelNegocio([], [principal, principal])).toEqual([principal])
  })

  it('sin propias y sin configuración de pagos del negocio: nada', () => {
    expect(cuentasQueHeredaDelNegocio([], [])).toEqual([])
    expect(cuentasQueHeredaDelNegocio([], [null, undefined])).toEqual([])
  })
})
