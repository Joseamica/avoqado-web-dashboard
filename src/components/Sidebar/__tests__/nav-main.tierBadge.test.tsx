import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { OFERTA_CON_LISTAS, OFERTA_V1, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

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
  })

  it('sin listas del servidor, Promociones lleva la estrella de Pro (como hoy)', () => {
    pintar()
    expect(screen.getByLabelText('premiumPro')).toBeInTheDocument()
  })

  it('con Promociones movida a Premium, lleva la corona', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    pintar()
    expect(screen.getByLabelText('premiumPremium')).toBeInTheDocument()
    expect(screen.queryByLabelText('premiumPro')).not.toBeInTheDocument()
  })

  it('una función que ya no trae ningún plan lleva el candado sin plan, ni corona ni «plan Premium»', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    pintar('VARIABLE_WEIGHT_BARCODE')
    expect(screen.getByLabelText('notInPlans')).toBeInTheDocument()
    expect(screen.queryByLabelText('premiumPremium')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('premiumPro')).not.toBeInTheDocument()
  })

  it('una función que bajó a Gratis no lleva insignia de plan', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    pintar('RESERVATIONS')
    for (const etiqueta of ['premiumPro', 'premiumPremium', 'notInPlans']) expect(screen.queryByLabelText(etiqueta)).not.toBeInTheDocument()
  })
})
