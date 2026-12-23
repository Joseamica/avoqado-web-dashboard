// @vitest-environment jsdom
// D46 (hz:77bc0e80:D46): el lápiz de «Editar proveedor» sólo le salía al superadmin, así que un dueño podía crear un proveedor pero
// no corregirlo (ni cambiar o quitar su orden mínima). El servidor ya pide `inventory:update` para editar: el lápiz pide lo mismo.
// Borrar sigue siendo sólo del superadmin, como estaba.
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import SuppliersPage from './SuppliersPage'

const m = vi.hoisted(() => ({
  role: 'OWNER',
  permisos: ['inventory:update'] as string[],
  t: (k: string) => k,
}))
const proveedor = { id: 's1', name: 'Molinos del Sur', active: true }
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn(), deleteSupplier: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.role === 'SUPERADMIN' || m.permisos.includes(p) }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: m.role } }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/filters/FilterPill', () => ({ FilterPill: () => null }))
vi.mock('@/components/filters/CheckboxFilterContent', () => ({ CheckboxFilterContent: () => null }))
vi.mock('@/components/filters/ColumnCustomizer', () => ({ ColumnCustomizer: () => null }))
vi.mock('./components/SupplierDialog', () => ({
  SupplierDialog: ({ open, supplier }: { open: boolean; supplier: { name: string } | null }) =>
    open ? <div>ventana:{supplier?.name ?? 'nuevo'}</div> : null,
}))
// La tabla: sólo la columna de acciones de cada fila, que es lo que se prueba.
vi.mock('@/components/data-table', () => ({
  default: ({ columns }: { columns: { id?: string; cell?: (c: unknown) => ReactNode }[] }) => (
    <div>{columns.find(c => c.id === 'actions')?.cell?.({ row: { original: proveedor } })}</div>
  ),
}))

const pinta = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SuppliersPage />
    </QueryClientProvider>,
  )

beforeEach(() => {
  m.role = 'OWNER'
  m.permisos = ['inventory:update']
})

describe('Proveedores · quién puede editar', () => {
  it('🔴 quien tiene permiso de editar inventario ve el lápiz y abre el proveedor; no ve «borrar»', () => {
    pinta()
    fireEvent.click(screen.getByRole('button', { name: 'edit' }))
    expect(screen.getByText('ventana:Molinos del Sur')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'delete.confirm.action' })).toBeNull()
  })

  it('sin ese permiso no hay lápiz', () => {
    m.role = 'WAITER'
    m.permisos = ['inventory:read']
    pinta()
    expect(screen.queryByRole('button', { name: 'edit' })).toBeNull()
  })

  it('REGRESIÓN: el superadmin sigue viendo editar y borrar', () => {
    m.role = 'SUPERADMIN'
    m.permisos = []
    pinta()
    expect(screen.getByRole('button', { name: 'edit' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'delete.confirm.action' })).toBeTruthy()
  })
})
