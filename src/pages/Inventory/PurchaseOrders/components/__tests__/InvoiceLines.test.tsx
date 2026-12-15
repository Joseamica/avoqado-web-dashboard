import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { PurchaseOrderInvoice } from '@/services/purchaseOrderInvoice.service'
import { InvoiceLines } from '../InvoiceLines'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../InvoiceLineEditor', () => ({ InvoiceLineEditor: () => null }))

// hz:5e629f81:D1 · Codex r4 #4: la liga a un renglón cerrado en 0 se conserva como evidencia, pero ese concepto ya no «casa»: la
// factura cobra algo que nunca llegó. El veredicto dice «Renglones sin casar» y la línea tiene que decir lo mismo.
it('una línea ligada a un renglón cerrado en 0 dice «Por revisar», no «Casado con la orden»', () => {
  const linea = (id: string, descripcion: string, purchaseOrderItemId: string) => ({
    id,
    descripcion,
    purchaseOrderItemId,
    rawMaterialId: 'rm',
    productId: null,
    supplierItemCode: null,
    claveUnidad: null,
    cantidad: 1,
    valorUnitarioCents: 100,
    importeCents: 100,
    descuentoCents: 0,
  })
  const invoice = {
    id: 'inv',
    lines: [linea('l1', 'Harina', 'po-harina'), linea('l2', 'Azúcar', 'po-azucar')],
  } as unknown as PurchaseOrderInvoice
  render(<InvoiceLines venueId="venue" invoice={invoice} editable renglonesEnCero={new Set(['po-azucar'])} />)
  fireEvent.click(screen.getByRole('button', { name: /invoices\.lines\.toggle/ }))
  const fila = (texto: string) => screen.getByText(texto).closest('li')!
  expect(within(fila('Harina')).getByText('invoices.lines.matched')).toBeInTheDocument()
  expect(within(fila('Azúcar')).queryByText('invoices.lines.matched')).toBeNull()
  expect(within(fila('Azúcar')).getByText('invoices.lines.toReview')).toBeInTheDocument()
})

// Codex r5 #4: la bandeja «Compras desde XML» no tiene la ficha de la orden: lo sabe por la línea, que trae cuánto quedó pedido de
// su renglón. Debe decir lo mismo que la ficha.
it('en la bandeja, sin la ficha, una línea cuyo renglón quedó en 0 también dice «Por revisar»', () => {
  const linea = (id: string, descripcion: string, purchaseOrderItemId: string, quantityOrdered: string) => ({
    id,
    descripcion,
    purchaseOrderItemId,
    purchaseOrderItem: { quantityOrdered },
    rawMaterialId: 'rm',
    productId: null,
    supplierItemCode: null,
    claveUnidad: null,
    cantidad: 1,
    valorUnitarioCents: 100,
    importeCents: 100,
    descuentoCents: 0,
  })
  const invoice = {
    id: 'inv',
    lines: [linea('l1', 'Harina', 'po-harina', '9.000'), linea('l2', 'Azúcar', 'po-azucar', '0.000')],
  } as unknown as PurchaseOrderInvoice
  render(<InvoiceLines venueId="venue" invoice={invoice} editable={false} />)
  fireEvent.click(screen.getByRole('button', { name: /invoices\.lines\.toggle/ }))
  const fila = (texto: string) => screen.getByText(texto).closest('li')!
  expect(within(fila('Harina')).getByText('invoices.lines.matched')).toBeInTheDocument()
  expect(within(fila('Azúcar')).getByText('invoices.lines.toReview')).toBeInTheDocument()
})
