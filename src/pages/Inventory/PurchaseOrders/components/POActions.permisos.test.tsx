import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { PurchaseOrderStatus, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { POActions } from './POActions'

// D56 (hz:77bc0e80:D56, #15): no se ofrecen botones que el SERVIDOR va a rechazar por permiso.
const permisos = vi.hoisted(() => new Set<string>())
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => permisos.has(p), access: { costosOcultos: permisos.has('sin-costos') } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue', fullBasePath: '/venue' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('./PurchaseOrderWizard', () => ({ PurchaseOrderWizard: () => null }))
vi.mock('./LabelPrintDialog', () => ({ LabelPrintDialog: () => null }))

afterEach(() => {
  cleanup()
  permisos.clear()
})

const DE_EDITAR = [
  'wizard.submit',
  'actions.edit',
  'actions.save',
  'actions.approve',
  'actions.reject',
  'actions.sendToSupplier',
  'actions.cancel',
  'actions.markConfirmed',
  'actions.resubmit',
]
const montar = (status: PurchaseOrderStatus) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <POActions purchaseOrder={{ id: 'order', status, items: [] } as unknown as PurchaseOrder} onSave={() => {}} />
      </QueryClientProvider>
    </MemoryRouter>,
  )
const botonesDeEditar = () => DE_EDITAR.filter(name => screen.queryByRole('button', { name }))

it.each(Object.values(PurchaseOrderStatus))('sin permiso de editar, una orden %s no ofrece cambiarla', async status => {
  montar(status)
  expect(botonesDeEditar()).toEqual([])
  // El menú de «más» sigue (duplicar, PDF), sin cancelar ni eliminar.
  await userEvent.setup().click(screen.getAllByRole('button')[0])
  expect(screen.getByRole('menuitem', { name: 'actions.saveAsPDF' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: 'actions.cancelOrder' })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: 'actions.delete' })).toBeNull()
})

it('con permiso de editar, una orden Enviada ofrece confirmar, cancelar y guardar', () => {
  permisos.add('inventory:update')
  montar(PurchaseOrderStatus.SENT)
  expect(botonesDeEditar()).toEqual(['actions.save', 'actions.cancel', 'actions.markConfirmed'])
})

it.each([
  [[], false],
  [['inventory:delete'], true],
])(
  'un borrador con permiso de editar y %j ofrece eliminar: %s; sin él, cancelar (su único renglón no se puede quitar con «Editar»)',
  async (extra, puede) => {
    permisos.add('inventory:update')
    extra.forEach(p => permisos.add(p))
    montar(PurchaseOrderStatus.DRAFT)
    const mas = screen.getAllByRole('button').slice(-1)[0]
    await userEvent.setup().click(mas)
    expect(!!screen.queryByRole('menuitem', { name: 'actions.delete' })).toBe(puede)
    expect(!!screen.queryByRole('menuitem', { name: 'actions.cancelOrder' })).toBe(!puede)
  },
)

// hz:e255fb63:D1 · Quien no ve costos no pone ni manda un precio de compra; confirmar y cancelar no llevan precio y siguen.
it.each([
  [PurchaseOrderStatus.DRAFT, ['actions.cancel']],
  [PurchaseOrderStatus.SENT, ['actions.save', 'actions.cancel', 'actions.markConfirmed']],
])('sin ver costos, una orden %s sólo ofrece lo que no lleva precio', async (status, quedan) => {
  permisos.add('inventory:update')
  permisos.add('sin-costos')
  montar(status)
  const vistos = botonesDeEditar()
  for (const conPrecio of ['wizard.submit', 'actions.edit', 'actions.approve', 'actions.sendToSupplier', 'actions.resubmit'])
    expect(vistos).not.toContain(conPrecio)
  if (status === PurchaseOrderStatus.SENT) expect(vistos).toEqual(quedan)
  await userEvent.setup().click(screen.getAllByRole('button').slice(status === PurchaseOrderStatus.DRAFT ? -1 : 0)[0])
  expect(screen.queryByRole('menuitem', { name: 'actions.saveAsPDF' })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: 'actions.duplicate' })).toBeNull()
})
