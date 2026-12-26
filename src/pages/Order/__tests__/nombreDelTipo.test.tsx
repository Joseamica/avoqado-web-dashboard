// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import esOrders from '@/locales/es/orders.json'
import type { Order } from '@/types'

const m = vi.hoisted(() => ({ category: 'FOOD_SERVICE' }))
vi.mock('@/hooks/use-terminology', () => ({
  useTerminology: () => ({ category: m.category, term: (k: string) => (k === 'order' ? 'Cita/Orden' : k) }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: { defaultValue?: string }) =>
      k.split('.').reduce<unknown>((nodo, parte) => (nodo as Record<string, unknown> | undefined)?.[parte], esOrders) ??
      o?.defaultValue ??
      k,
  }),
}))

import { DetailsSection } from '@/pages/Order/components/sections/DetailsSection'
import { useNombreDelTipo } from '@/pages/Order/tiposDeVenta'

afterEach(() => {
  cleanup()
  m.category = 'FOOD_SERVICE'
})

// hz:0dc01bdd:D2 (Codex r1 #2): un pago rápido se guarda TAKEOUT; la lista le decía «Venta sin productos» y su detalle, «Para llevar».
describe('el tipo de una venta se llama igual en la lista, en su detalle y en su pago', () => {
  const nombre = () => renderHook(() => useNombreDelTipo()).result.current

  it('en un restaurante, las palabras del glosario', () => {
    expect(['DINE_IN', 'TAKEOUT', 'DELIVERY', 'PICKUP'].map(tipo => nombre()(tipo, 'ORD-1'))).toEqual([
      'En el local',
      'Para llevar',
      'Entrega',
      'Recoger',
    ])
  })

  it('un pago rápido es «Venta sin productos», nunca «Para llevar»', () => {
    expect(nombre()('TAKEOUT', 'FAST-1766')).toBe('Venta sin productos')
  })

  it('fuera de los giros de comida, la palabra del giro', () => {
    m.category = 'SERVICES'
    expect([nombre()('DINE_IN', 'ORD-1'), nombre()('TAKEOUT', 'ORD-1'), nombre()('PICKUP', 'ORD-1')]).toEqual([
      'Cita/Orden',
      'Cita/Orden',
      'Recoger',
    ])
  })

  it('sin tipo, un guion; un tipo nuevo del servidor se enseña tal cual', () => {
    expect([nombre()(null, 'ORD-1'), nombre()('CURBSIDE', 'ORD-1')]).toEqual(['-', 'CURBSIDE'])
  })

  it('el detalle de un pago rápido dice lo mismo que la lista', () => {
    const venta = { id: 'o1', type: 'TAKEOUT', orderNumber: 'FAST-1766', source: 'TPV', createdAt: '2026-12-26T12:00:00Z' }
    render(<DetailsSection order={venta as unknown as Order} venueTimezone="America/Mexico_City" />)
    expect(screen.getByText('Venta sin productos')).toBeTruthy()
    expect(screen.queryByText('Para llevar')).toBeNull()
  })
})
