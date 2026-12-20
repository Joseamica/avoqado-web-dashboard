import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { OFERTA_CON_LISTAS, OFERTA_V1, OFERTA_V2_PLUS, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string, o?: { plan?: string }) => (o?.plan ? `${k}:${o.plan}` : k) }) }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

// Planes libres: el plan que abre cada función según /plan-tier; por defecto, sin v2 (como hoy).
const venue = vi.hoisted(() => ({ tier: {} as Record<string, unknown> }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => venue.tier }))

import { NavMain } from '../nav-main'

const pintar = (gatedFeature = 'PROMOTIONS') =>
  render(
    <MemoryRouter initialEntries={['/venues/demo/home']}>
      <SidebarProvider>
        <NavMain items={[{ title: 'Función', url: 'funcion', premiumLocked: true, gatedFeature }]} />
      </SidebarProvider>
    </MemoryRouter>,
  )

describe('NavMain — ícono del plan de cada renglón', () => {
  afterEach(() => {
    ofertaActual.valor = OFERTA_V1
    venue.tier = {}
  })

  it('sin listas del servidor, Promociones lleva la estrella de Pro (como hoy)', () => {
    pintar()
    expect(screen.getByLabelText('includedInPlan:plan.tiers.pro.name')).toBeInTheDocument()
  })

  it('con Promociones movida a Premium, lleva la corona', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    pintar()
    expect(screen.getByLabelText('includedInPlan:Premium')).toBeInTheDocument()
  })

  it('una función que ya no trae ningún plan lleva el candado sin plan, ni corona ni «plan Premium»', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    pintar('VARIABLE_WEIGHT_BARCODE')
    expect(screen.getByLabelText('notInPlans')).toBeInTheDocument()
    expect(screen.queryByLabelText(/^includedInPlan/)).not.toBeInTheDocument()
  })

  it('una función que bajó a Gratis no lleva insignia de plan', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    pintar('RESERVATIONS')
    for (const etiqueta of [/^includedInPlan/, /^notInPlans$/]) expect(screen.queryByLabelText(etiqueta)).not.toBeInTheDocument()
  })

  it('D7 · con la v1 el nombre sale del mapa de hoy (Pro/Premium); con un plan renombrado, el del servidor', () => {
    ofertaActual.valor = OFERTA_V2_PLUS
    pintar()
    expect(screen.getByLabelText('includedInPlan:Plus')).toBeInTheDocument()
  })

  it('planes libres: el renglón nombra el plan que la trae (Básico) y, si ninguno la trae, el candado', () => {
    const basico = { id: 'BASICO_2', nombre: 'Básico', rango: 1 }
    venue.tier = { planDeLaFuncion: (c: string) => (c === 'PROMOTIONS' ? basico : c === 'CFDI' ? null : undefined) }
    pintar()
    expect(screen.getByLabelText('includedInPlan:Básico')).toBeInTheDocument()
  })

  it("planes libres: 'NONE' pone el candado aunque las listas de hoy digan Pro", () => {
    venue.tier = { planDeLaFuncion: () => null }
    pintar()
    expect(screen.getByLabelText('notInPlans')).toBeInTheDocument()
    expect(screen.queryByLabelText(/^includedInPlan/)).not.toBeInTheDocument()
  })
})
