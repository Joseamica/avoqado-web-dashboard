/**
 * hz:3d4be3d8:D3: qué descuento puede ponerse solo en la caja. La MISMA tabla de casos que el SERVIDOR
 * (`tests/unit/services/shared/descuentoSoloEnLaCaja.test.ts`): si allá cambia un caso, cambia aquí.
 */
import { describe, expect, it } from 'vitest'

import en from '@/locales/en/promotions.json'
import es from '@/locales/es/promotions.json'
import { motivoNoEntraSolo, type MotivoNoEntraSolo } from '../motivoNoEntraSolo'

type Valores = Parameters<typeof motivoNoEntraSolo>[0]

const valida: Valores = {
  active: true,
  type: 'PERCENTAGE',
  value: 20,
  scope: 'ITEM',
  minPurchaseAmount: null,
  maxDiscountAmount: null,
  maxTotalUses: null,
  maxUsesPerCustomer: null,
  minQuantity: null,
  customerGroupId: null,
  requiresApproval: false,
  source: null,
  hasActiveCoupon: false,
  hasAssignedCustomers: false,
}

describe('motivoNoEntraSolo', () => {
  it('un % de productos sin condiciones entra solo, y uno de categorías también', () => {
    expect(motivoNoEntraSolo(valida)).toBeNull()
    expect(motivoNoEntraSolo({ ...valida, scope: 'CATEGORY' })).toBeNull()
  })

  it.each<[Partial<Valores>, MotivoNoEntraSolo]>([
    [{ active: false }, 'APAGADO'],
    [{ type: 'FIXED_AMOUNT' }, 'TIPO'],
    [{ type: 'COMP' }, 'TIPO'],
    [{ value: 0 }, 'PORCENTAJE'],
    [{ value: 100 }, 'PORCENTAJE'],
    // La caja lo recibe firmado a 2 decimales: éstos llegarían como 100 % y 0 %.
    [{ value: 99.996 }, 'PORCENTAJE'],
    [{ value: 99.995 }, 'PORCENTAJE'],
    [{ value: 0.004 }, 'PORCENTAJE'],
    [{ scope: 'ORDER' }, 'ALCANCE'],
    [{ scope: 'QUANTITY' }, 'ALCANCE'],
    [{ minPurchaseAmount: 100 }, 'COMPRA_MINIMA'],
    [{ maxDiscountAmount: 50 }, 'TOPE_DE_PESOS'],
    [{ maxTotalUses: 10 }, 'TOPE_DE_USOS'],
    [{ maxUsesPerCustomer: 1 }, 'TOPE_DE_USOS'],
    [{ minQuantity: 2 }, 'CANTIDAD_MINIMA'],
    [{ customerGroupId: 'g' }, 'GRUPO'],
    [{ requiresApproval: true }, 'APROBACION'],
    [{ hasActiveCoupon: true }, 'CUPON'],
    [{ hasAssignedCustomers: true }, 'CLIENTES'],
    // Un tope en 0 sí es tope.
    [{ maxDiscountAmount: 0 }, 'TOPE_DE_PESOS'],
    [{ maxTotalUses: 0 }, 'TOPE_DE_USOS'],
    [{ maxUsesPerCustomer: 0 }, 'TOPE_DE_USOS'],
  ])('con %o no entra solo: %s', (cambio, motivo) => {
    expect(motivoNoEntraSolo({ ...valida, ...cambio })).toBe(motivo)
  })

  it('cero y vacío no son condición', () => {
    expect(motivoNoEntraSolo({ ...valida, minPurchaseAmount: 0, minQuantity: 1 })).toBeNull()
  })

  it.each([0.01, 99.99, 99.994, 0.005])('un %s %% entra solo', porcentaje => {
    expect(motivoNoEntraSolo({ ...valida, value: porcentaje })).toBeNull()
  })

  it('un premio de referidos se dice como premio, no por su alcance, sus topes ni su cupón', () => {
    const premio: Valores = {
      ...valida,
      source: 'REFERRAL_TIER',
      scope: 'ORDER',
      maxTotalUses: 1,
      maxUsesPerCustomer: 1,
      hasActiveCoupon: true,
    }
    expect(motivoNoEntraSolo(premio)).toBe('REFERIDOS')
  })

  it('uno de toda la cuenta con cupón se dice como cupón', () => {
    expect(motivoNoEntraSolo({ ...valida, scope: 'ORDER', hasActiveCoupon: true })).toBe('CUPON')
  })

  it('uno asignado a clientes lo dice antes que sus demás condiciones, y después del cupón', () => {
    const asignado: Valores = { ...valida, scope: 'ORDER', hasAssignedCustomers: true }
    expect(motivoNoEntraSolo(asignado)).toBe('CLIENTES')
    expect(motivoNoEntraSolo({ ...asignado, hasActiveCoupon: true })).toBe('CUPON')
  })

  it('apagado se dice al último: una condición manda sobre él', () => {
    expect(motivoNoEntraSolo({ ...valida, active: false, minPurchaseAmount: 100 })).toBe('COMPRA_MINIMA')
  })

  // Lo propio del formulario: sus campos vacíos llegan como undefined o null.
  it('un campo del formulario sin llenar no es condición', () => {
    expect(motivoNoEntraSolo({ type: 'PERCENTAGE', value: 20, scope: 'ITEM' })).toBeNull()
  })

  it('el porcentaje a medio escribir (borrado para poner otro) todavía no es motivo', () => {
    expect(motivoNoEntraSolo({ ...valida, value: null })).toBeNull()
  })
})

// Copia exacta de `TEXTO_NO_ENTRA_SOLO` del SERVIDOR: la razón se lee igual en la casilla y en el rechazo al guardar.
const DEL_SERVIDOR: Record<MotivoNoEntraSolo, string> = {
  APAGADO: 'El descuento está apagado.',
  TIPO: 'Por ahora sólo un descuento en porcentaje se pone solo en la caja: éste lo escoge tu equipo al cobrar.',
  PORCENTAJE: 'El porcentaje debe ser mayor que 0 y menor que 100.',
  ALCANCE: 'Por ahora sólo un descuento de productos o de categorías se pone solo en la caja: éste lo escoge tu equipo al cobrar.',
  COMPRA_MINIMA: 'Con compra mínima todavía no se pone solo en la caja: tu equipo lo escoge al cobrar.',
  TOPE_DE_PESOS: 'Con un máximo en pesos todavía no se pone solo en la caja: tu equipo lo escoge al cobrar.',
  TOPE_DE_USOS: 'Con un tope de usos todavía no se pone solo en la caja: tu equipo lo escoge al cobrar.',
  CANTIDAD_MINIMA: 'Con cantidad mínima todavía no se pone solo en la caja: tu equipo lo escoge al cobrar.',
  GRUPO: 'Para un grupo de clientes todavía no se pone solo en la caja: tu equipo lo escoge al cobrar.',
  APROBACION: 'Pide la aprobación de un gerente, así que no se puede poner solo.',
  CUPON: 'Tiene un cupón: se pone con su código.',
  CLIENTES: 'Está asignado a clientes: se pone al elegir a uno de ellos.',
  REFERIDOS: 'Es un premio de referidos: se pone al usar el premio.',
}

describe('Textos de los motivos', () => {
  it('en español dicen lo mismo que el SERVIDOR', () => {
    expect(es.discounts.form.autoApply.reasons).toEqual(DEL_SERVIDOR)
  })

  it('en inglés están los mismos', () => {
    expect(Object.keys(en.discounts.form.autoApply.reasons)).toEqual(Object.keys(DEL_SERVIDOR))
  })
})
