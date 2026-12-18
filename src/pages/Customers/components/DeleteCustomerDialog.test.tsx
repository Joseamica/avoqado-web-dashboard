/**
 * «Eliminar cliente» (hz:575c6f3a:D1): como Square, dice qué pierde y pide marcar que se entiende; como Toast, no deja si hay algo
 * pendiente. Si algo cambió entre abrir y confirmar, el SERVIDOR contesta 409 con los frenos y el diálogo los pinta.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DeleteCustomerDialog } from './DeleteCustomerDialog'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o?.list ? `${key}:${o.list}` : key) }),
}))
const mockToast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }))

const mockPreview = vi.fn()
const mockDelete = vi.fn()
vi.mock('@/services/customer.service', () => ({
  default: {
    getDeletionPreview: (...a: unknown[]) => mockPreview(...a),
    deleteCustomer: (...a: unknown[]) => mockDelete(...a),
  },
}))

function pintar(onDeleted = vi.fn(), client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <DeleteCustomerDialog venueId="v1" customerId="c1" name="Ana" open onOpenChange={vi.fn()} onDeleted={onDeleted} />
    </QueryClientProvider>,
  )
  return onDeleted
}

describe('DeleteCustomerDialog', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sin frenos: dice lo que pierde y no deja eliminar hasta marcar la casilla', async () => {
    mockPreview.mockResolvedValue({ puntos: 120, sellos: 0, premios: 0, frenos: [] })
    mockDelete.mockResolvedValue(undefined)
    const onDeleted = pintar()
    await screen.findByText('delete.understand')
    expect(screen.getByText(/delete.consequenceLoyalty/)).toBeTruthy()
    const boton = screen.getByRole('button', { name: 'delete.confirm' })
    expect(boton).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(boton).toHaveProperty('disabled', false)
    fireEvent.click(boton)
    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    expect(mockDelete).toHaveBeenCalledWith('v1', 'c1')
  })

  it('al eliminar refresca cada lista y buscador que la ofrecía (Codex código r1 #9 y r2 #4)', async () => {
    mockPreview.mockResolvedValue({ puntos: 0, sellos: 0, premios: 0, frenos: [] })
    mockDelete.mockResolvedValue(undefined)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const refresca = vi.spyOn(client, 'invalidateQueries')
    const onDeleted = pintar(vi.fn(), client)
    await screen.findByText('delete.understand')
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'delete.confirm' }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    const claves = refresca.mock.calls.map(([f]) => JSON.stringify(f?.queryKey))
    for (const k of [
      ['customers', 'v1'],
      ['customer-stats', 'v1'],
      ['customer', 'v1', 'c1'],
      ['customer-groups', 'v1'],
      ['customers-awaiting-approval', 'v1'],
      ['customers-search', 'v1'],
      ['customers-for-group', 'v1'],
      ['group-customers', 'v1'],
    ])
      expect(claves).toContain(JSON.stringify(k))
  })

  it('con frenos: los enumera y no ofrece eliminar', async () => {
    mockPreview.mockResolvedValue({
      puntos: 0,
      sellos: 0,
      premios: 0,
      frenos: [{ tipo: 'SALDO', texto: 'Tiene $50.00 de saldo a favor.' }],
    })
    pintar()
    await screen.findByText('Tiene $50.00 de saldo a favor.')
    expect(screen.queryByRole('button', { name: 'delete.confirm' })).toBeNull()
  })

  it('si el servidor contesta 409 con frenos, los pinta en vez de un error genérico', async () => {
    mockPreview.mockResolvedValue({ puntos: 0, sellos: 0, premios: 0, frenos: [] })
    mockDelete.mockRejectedValue({
      response: {
        data: {
          code: 'CUSTOMER_HAS_PENDING',
          details: { frenos: [{ tipo: 'CUENTA', texto: 'Tiene una cuenta abierta por pagar.' }] },
        },
      },
    })
    const onDeleted = pintar()
    await screen.findByText('delete.understand')
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'delete.confirm' }))
    await screen.findByText('Tiene una cuenta abierta por pagar.')
    expect(onDeleted).not.toHaveBeenCalled()
    expect(mockToast).not.toHaveBeenCalled()
  })
})
