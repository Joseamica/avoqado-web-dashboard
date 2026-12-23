/**
 * hz:e9a77248:D2 (2-dic): un negocio preguntó dónde ver «las cancelaciones». En la actividad de la cuenta, un producto anulado
 * salía como «VOID: motivo» (en inglés y sin qué producto ni cuánto). Ahora dice qué se anuló, cuánto, el motivo y quién.
 * Con los textos reales en español, para que la prueba cace una llave mal escrita o un plural roto.
 */
import { render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { describe, expect, it } from 'vitest'
import esOrders from '@/locales/es/orders.json'
import esPayment from '@/locales/es/payment.json'
import { ActivitySection } from '../ActivitySection'

const i18n = i18next.createInstance()
i18n.use(initReactI18next).init({
  lng: 'es',
  resources: { es: { orders: esOrders, payment: esPayment } },
  interpolation: { escapeValue: false },
})

const pintar = (actions: unknown[]) =>
  render(
    <I18nextProvider i18n={i18n}>
      <ActivitySection
        order={{ id: 'o1', createdAt: '2026-12-02T18:00:00.000Z', items: [], payments: [], actions } as never}
        venueTimezone="America/Mexico_City"
      />
    </I18nextProvider>,
  )

const accion = (over: Record<string, unknown>) => ({
  id: 'a1',
  createdAt: '2026-12-02T18:05:00.000Z',
  performedBy: { firstName: 'Ana', lastName: 'Ruiz' },
  ...over,
})

describe('ActivitySection · anulaciones y cortesías', () => {
  it('un producto anulado dice cuál, el motivo y quién; nunca «VOID» ni un monto que confunda', () => {
    pintar([accion({ actionType: 'VOID', reason: 'Se equivocó de mesa', metadata: { voidAmount: 45, itemNames: ['Tacos al pastor'] } })])
    expect(screen.getByText('Producto cancelado: Tacos al pastor')).toBeInTheDocument()
    expect(screen.getByText('Motivo: Se equivocó de mesa · Ana Ruiz')).toBeInTheDocument()
    expect(screen.queryByText(/VOID/)).not.toBeInTheDocument()
    expect(screen.queryByText(/\$45/)).not.toBeInTheDocument()
  })

  it('varios productos van en plural', () => {
    pintar([accion({ actionType: 'VOID', reason: 'Cliente se fue', metadata: { voidAmount: 90, itemNames: ['Tacos', 'Agua'] } })])
    expect(screen.getByText('Productos cancelados: Tacos, Agua')).toBeInTheDocument()
  })

  it('una anulación vieja sin metadata no inventa producto ni monto', () => {
    pintar([accion({ actionType: 'VOID', reason: 'Viejo', metadata: null })])
    expect(screen.getByText('Producto cancelado')).toBeInTheDocument()
    expect(screen.getByText('Motivo: Viejo · Ana Ruiz')).toBeInTheDocument()
  })

  // Codex r1 #1 y r2 #1: el monto de VOID/COMP es el total del renglón, no lo que bajó la cuenta: no se enseña. El del descuento sí.
  it('sólo el descuento enseña su monto', () => {
    pintar([accion({ actionType: 'DISCOUNT', reason: 'Discount applied', metadata: { discountAmount: 20 } })])
    expect(screen.getByText('Descuento')).toBeInTheDocument()
    expect(screen.getByText('$20.00 · Ana Ruiz')).toBeInTheDocument()
  })

  it('la cortesía dice su producto', () => {
    pintar([accion({ actionType: 'COMP', reason: 'Cumpleaños', metadata: { productName: 'Pastel', lineSubtotalGivenAway: 75.5 } })])
    expect(screen.getByText('Cortesía: Pastel')).toBeInTheDocument()
    expect(screen.getByText('Motivo: Cumpleaños · Ana Ruiz')).toBeInTheDocument()
  })
})
