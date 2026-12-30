import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { purchaseOrderService, type PurchaseOrder } from '@/services/purchaseOrder.service'
import en from '@/locales/en/purchaseOrders.json'
import es from '@/locales/es/purchaseOrders.json'
import { LabelPrintDialog } from '../LabelPrintDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

// hz:5e629f81:D1 · Un renglón con lo pedido en 0 (lo que falta se cerró y no llegó nada) no se precarga: no lleva etiqueta.
// Lo pedido llega como el SERVIDOR lo manda (Decimal en texto).
it('la precarga se salta los renglones con lo pedido en 0', async () => {
  const generar = vi.spyOn(purchaseOrderService, 'generateLabels').mockResolvedValue({ blob: new Blob(), totalLabels: 3 })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  const order = {
    id: 'po',
    orderNumber: 'OC-1',
    items: [
      { id: 'r1', quantityOrdered: '0', rawMaterial: { id: 'm1', name: 'Azúcar' } },
      { id: 'r2', quantityOrdered: '3', rawMaterial: { id: 'm2', name: 'Harina' } },
    ],
  } as unknown as PurchaseOrder
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LabelPrintDialog open onOpenChange={() => {}} purchaseOrder={order} venueId="venue" />
    </QueryClientProvider>,
  )
  expect(screen.getByText('labels.totalLabels', { exact: false }).textContent).toBe('labels.totalLabels: 3')
  fireEvent.click(screen.getByRole('button', { name: 'labels.createLabels' }))
  await waitFor(() => expect(generar).toHaveBeenCalled())
  expect(generar.mock.calls[0][2].items).toEqual([{ itemId: 'r2', quantity: 3 }])
})

// Codex r3 #7: el diálogo vive montado en la ficha; si la orden cambió (se cerró lo que falta) entre aperturas, la selección se
// vuelve a armar con la orden vigente al abrir, no con la que había al montarse.
it('al volver a abrirse, la selección sale de la orden vigente', async () => {
  const generar = vi.spyOn(purchaseOrderService, 'generateLabels').mockResolvedValue({ blob: new Blob(), totalLabels: 9 })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  const orden = (harina: string, azucar: string) =>
    ({
      id: 'po',
      orderNumber: 'OC-1',
      items: [
        { id: 'r1', quantityOrdered: harina, rawMaterial: { id: 'm1', name: 'Harina' } },
        { id: 'r2', quantityOrdered: azucar, rawMaterial: { id: 'm2', name: 'Azúcar' } },
      ],
    }) as unknown as PurchaseOrder
  const montar = (order: PurchaseOrder, open: boolean) => (
    <QueryClientProvider client={client}>
      <LabelPrintDialog open={open} onOpenChange={() => {}} purchaseOrder={order} venueId="venue" />
    </QueryClientProvider>
  )
  const client = new QueryClient()
  const { rerender } = render(montar(orden('10', '5'), false))
  rerender(montar(orden('9', '0'), true))
  expect(screen.getByText('labels.totalLabels', { exact: false }).textContent).toBe('labels.totalLabels: 9')
  fireEvent.click(screen.getByRole('button', { name: 'labels.createLabels' }))
  await waitFor(() => expect(generar).toHaveBeenCalled())
  expect(generar.mock.calls[0][2].items).toEqual([{ itemId: 'r1', quantity: 9 }])
})

// Codex r4 #6: abierto justo después de «Listo», la ficha al día llega con el diálogo ya abierto: la selección se rearma.
it('si la orden cambia con el diálogo abierto, la selección se rearma con la nueva', async () => {
  const orden = (harina: string, azucar: string, updatedAt: string) =>
    ({
      id: 'po',
      orderNumber: 'OC-1',
      updatedAt,
      items: [
        { id: 'r1', quantityOrdered: harina, rawMaterial: { id: 'm1', name: 'Harina' } },
        { id: 'r2', quantityOrdered: azucar, rawMaterial: { id: 'm2', name: 'Azúcar' } },
      ],
    }) as unknown as PurchaseOrder
  const client = new QueryClient()
  const montar = (order: PurchaseOrder) => (
    <QueryClientProvider client={client}>
      <LabelPrintDialog open onOpenChange={() => {}} purchaseOrder={order} venueId="venue" />
    </QueryClientProvider>
  )
  const { rerender } = render(montar(orden('10', '5', 'v1')))
  expect(screen.getByText('labels.totalLabels', { exact: false }).textContent).toBe('labels.totalLabels: 15')
  rerender(montar(orden('9', '0', 'v2')))
  expect(screen.getByText('labels.totalLabels', { exact: false }).textContent).toBe('labels.totalLabels: 9')
})

// Codex r5 #3: la orden cambia sin tocar lo pedido (alguien guardó una nota) → la selección hecha a mano se respeta; sólo se rearma si
// cambian las cantidades pedidas.
it('una orden que cambia sin tocar lo pedido conserva la selección hecha a mano', () => {
  const orden = (harina: string, azucar: string, updatedAt: string) =>
    ({
      id: 'po',
      orderNumber: 'OC-1',
      updatedAt,
      items: [
        { id: 'r1', quantityOrdered: harina, rawMaterial: { id: 'm1', name: 'Harina' } },
        { id: 'r2', quantityOrdered: azucar, rawMaterial: { id: 'm2', name: 'Azúcar' } },
      ],
    }) as unknown as PurchaseOrder
  const client = new QueryClient()
  const montar = (order: PurchaseOrder) => (
    <QueryClientProvider client={client}>
      <LabelPrintDialog open onOpenChange={() => {}} purchaseOrder={order} venueId="venue" />
    </QueryClientProvider>
  )
  const total = () => screen.getByText('labels.totalLabels', { exact: false }).textContent
  const { rerender } = render(montar(orden('10', '5', 'v1')))
  fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '2' } })
  expect(total()).toBe('labels.totalLabels: 7')
  rerender(montar(orden('10', '5', 'v2')))
  expect(total()).toBe('labels.totalLabels: 7')
  rerender(montar(orden('9', '0', 'v3')))
  expect(total()).toBe('labels.totalLabels: 9')
})

// hz:20bf198f:D14: picar el cuadrito no hacía nada, sólo su texto; y la casilla de la variante enseñaba su clave.
it('🔴 cada casilla cambia al picar su cuadrito o su texto, una sola vez, y todas tienen nombre', async () => {
  const generar = vi.spyOn(purchaseOrderService, 'generateLabels').mockResolvedValue({ blob: new Blob(), totalLabels: 3 })
  generar.mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  const items = [{ id: 'r1', quantityOrdered: '3', product: { id: 'p1', name: 'Playera · M' } }]
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LabelPrintDialog
        open
        onOpenChange={() => {}}
        purchaseOrder={{ id: 'po', orderNumber: 'OC-1', items } as unknown as PurchaseOrder}
        venueId="venue"
      />
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('checkbox', { name: 'labels.details.variantName' }))
  fireEvent.click(screen.getByText('labels.details.itemName'))
  fireEvent.click(screen.getByRole('button', { name: 'labels.createLabels' }))
  await waitFor(() => expect(generar).toHaveBeenCalled())
  expect(generar.mock.calls[0][2].details).toMatchObject({ variantName: true, itemName: false, price: true })
  for (const textos of [es, en])
    for (const clave of ['itemName', 'variantName', 'price', 'unitAbbr'] as const) expect(textos.labels.details[clave]).toBeTruthy()
})
