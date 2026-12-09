// @vitest-environment jsdom
// D46 (hz:77bc0e80:D46): la «Orden Mínima» del proveedor se captura en su formulario. Antes sólo entraba por la API, así que el
// reorden y la compra manual respetaban un mínimo que nadie podía poner ni quitar desde el panel.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import type { Supplier } from '@/services/supplier.service'
import { SupplierDialog } from './SupplierDialog'

const m = vi.hoisted(() => ({
  post: vi.fn(),
  put: vi.fn(),
  toast: vi.fn(),
  t: (k: string) => k,
}))
vi.mock('@/api', () => ({ default: { get: vi.fn(), post: m.post, put: m.put } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

const proveedor = (minimumOrder: unknown) => ({ id: 's1', name: 'Molinos del Sur', minimumOrder }) as unknown as Supplier

function abre(supplier: Supplier | null) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SupplierDialog open onClose={vi.fn()} supplier={supplier} />
    </QueryClientProvider>,
  )
  return screen.getByLabelText('fields.minimumOrder') as HTMLInputElement
}
const escribe = (campo: HTMLInputElement, valor: string) => fireEvent.change(campo, { target: { value: valor } })
const guarda = () => fireEvent.click(screen.getByText('save'))

beforeEach(() => {
  vi.clearAllMocks()
  m.post.mockResolvedValue({ data: {} })
  m.put.mockResolvedValue({ data: {} })
})

describe('Formulario del proveedor · Orden Mínima', () => {
  it('🔴 al editar enseña la orden mínima guardada (la API la manda como texto) y guarda la nueva', async () => {
    const campo = abre(proveedor('500'))
    expect(campo.value).toBe('500')
    escribe(campo, '750.50')
    guarda()
    await waitFor(() => expect(m.put).toHaveBeenCalled())
    expect(m.put.mock.calls[0][1]).toMatchObject({ name: 'Molinos del Sur', minimumOrder: 750.5 })
  })

  it('🔴 borrar el campo quita la orden mínima (manda 0, que el servidor trata como «sin mínimo»)', async () => {
    const campo = abre(proveedor(500))
    escribe(campo, '')
    guarda()
    await waitFor(() => expect(m.put).toHaveBeenCalled())
    expect(m.put.mock.calls[0][1]).toMatchObject({ minimumOrder: 0 })
  })

  it('si no se tocó, no se manda: guardar otro dato no cambia la orden mínima', async () => {
    abre(proveedor(500))
    guarda()
    await waitFor(() => expect(m.put).toHaveBeenCalled())
    expect(m.put.mock.calls[0][1]).not.toHaveProperty('minimumOrder')
  })

  it('un proveedor sin mínimo sale con el campo vacío y guardarlo así no manda nada', async () => {
    const campo = abre(proveedor(null))
    expect(campo.value).toBe('')
    guarda()
    await waitFor(() => expect(m.put).toHaveBeenCalled())
    expect(m.put.mock.calls[0][1]).not.toHaveProperty('minimumOrder')
  })

  it('al crear: con mínimo lo manda; vacío no manda nada', async () => {
    const campo = abre(null)
    escribe(screen.getByLabelText(/fields\.name/), 'Dulces SA')
    escribe(campo, '300')
    guarda()
    await waitFor(() => expect(m.post).toHaveBeenCalled())
    expect(m.post.mock.calls[0][1]).toEqual({ name: 'Dulces SA', minimumOrder: 300 })
  })

  it('un mínimo negativo no se guarda: el campo no lo deja pasar (mínimo 0)', async () => {
    const campo = abre(proveedor(null))
    escribe(campo, '-5')
    expect(campo.validity.valid).toBe(false)
    guarda()
    await new Promise(r => setTimeout(r, 50))
    expect(m.put).not.toHaveBeenCalled()
  })
})
