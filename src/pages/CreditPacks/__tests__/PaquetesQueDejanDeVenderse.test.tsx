/**
 * hz:3a184f5b:D5: al apagar «Acepta paquetes de créditos» en una clase, la ficha dice qué paquetes A LA VENTA la incluyen
 * (el SERVIDOR deja de venderlos). Con el interruptor prendido, sin paquetes o sólo con paquetes apagados, no dice nada.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/creditPacks.json'

const estables = vi.hoisted(() => ({
  i18n: {
    t: (k: string, o?: Record<string, unknown>) => (o ? [k, ...Object.values(o).map(String)].join(':') : k),
  },
}))
const paquetes = vi.hoisted(() => ({ getCreditPacks: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))

import { PaquetesQueDejanDeVenderse } from '../PaquetesQueDejanDeVenderse'

const pintar = (acepta: boolean) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PaquetesQueDejanDeVenderse venueId="v1" productId="yoga" acepta={acepta} />
    </QueryClientProvider>,
  )

const paquete = (name: string, active: boolean, productIds: string[], noAceptan: string[] = []) => ({
  id: name,
  name,
  active,
  items: productIds.map(productId => ({ productId, product: { allowCreditRedemption: !noAceptan.includes(productId), deletedAt: null } })),
})

describe('PaquetesQueDejanDeVenderse', () => {
  beforeEach(() => {
    paquetes.getCreditPacks.mockReset()
    paquetes.getCreditPacks.mockResolvedValue([
      paquete('Yoga y Spinning', true, ['yoga', 'spinning']),
      paquete('Sólo Spinning', true, ['spinning']),
      paquete('Viejo de Yoga', false, ['yoga']),
      paquete('Yoga y Box', true, ['yoga', 'box'], ['box']), // ya no se vende por Box (Codex D5 r2 #6)
      paquete('Yoga ya apagada', true, ['zumba', 'yoga'], ['yoga']), // Yoga ya guardada apagada (Codex D5 r3 #3)
    ])
  })

  it('apagado: nombra sólo los paquetes a la venta que la incluyen', async () => {
    pintar(false)
    expect(await screen.findByText(/notSold\.whenOff:1:«Yoga y Spinning»/)).toBeInTheDocument()
    expect(screen.queryByText(/Sólo Spinning|Viejo de Yoga|Yoga y Box|Yoga ya apagada/)).not.toBeInTheDocument()
  })

  it('prendido: no consulta ni dice nada', () => {
    pintar(true)
    expect(paquetes.getCreditPacks).not.toHaveBeenCalled()
    expect(screen.queryByText(/notSold/)).not.toBeInTheDocument()
  })

  it('los textos existen en español, en singular y plural', () => {
    expect(es.notSold.whenOff_one).toContain('{{paquetes}}')
    expect(es.notSold.whenOff_other).toContain('{{count}}')
    expect(es.notSold.detail).toContain('{{clases}}')
  })
})

describe('soloEnCaja', () => {
  it('nombra las clases no «Disponible» que sí aceptan paquetes; la que ya no acepta, no', async () => {
    const { soloEnCaja } = await import('../paqueteVendible')
    const items = [
      { productId: 'a', product: { name: 'Yoga', active: false, allowCreditRedemption: true, deletedAt: null } },
      { productId: 'b', product: { name: 'Box', active: false, allowCreditRedemption: false, deletedAt: null } },
      { productId: 'c', product: { name: 'Spinning', active: true, allowCreditRedemption: true, deletedAt: null } },
    ]
    expect(soloEnCaja({ items } as never)).toEqual(['Yoga'])
  })
})
