import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import {
  purchaseOrderService,
  PurchaseOrderItemStatus,
  PurchaseOrderStatus,
  Unit,
  type PurchaseOrder,
  type VistaPreviaDelCierre,
} from '@/services/purchaseOrder.service'
import { CerrarLoQueFaltaDialog } from './CerrarLoQueFaltaDialog'

// «Cerrar lo que falta» (hz:5e629f81:D1): la ventana enseña lo que diría el SERVIDOR (vista previa) y cierra con el mismo número
// de operación y la versión de esa vista previa.
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-unit-translation', () => ({ useUnitTranslation: () => ({ formatUnitWithQuantity: () => 'kg' }) }))
vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/purchaseOrders.json')
  const { default: common } = await import('@/locales/es/common.json')
  const leer = (fuente: unknown, llave: string) => llave.split('.').reduce((n: any, k) => n?.[k], fuente)
  const t = (llave: string, valores: Record<string, unknown> = {}) => {
    const [fuente, ruta] = llave.startsWith('common:') ? [common, llave.slice(7)] : [es, llave]
    const plural = valores.count === undefined ? undefined : leer(fuente, `${ruta}_${valores.count === 1 ? 'one' : 'other'}`)
    const texto: string = plural ?? leer(fuente, ruta) ?? llave
    return texto.replace(/{{(\w+)}}/g, (_, k) => String(valores[k]))
  }
  return { useTranslation: () => ({ t }) }
})

afterEach(() => {
  cleanup()
  toast.mockReset()
})

const renglon = (id: string, nombre: string, extra: Record<string, unknown>) => ({
  id,
  purchaseOrderId: 'po',
  rawMaterialId: id,
  unit: Unit.KILOGRAM,
  unitPrice: '10',
  rawMaterial: { id, name: nombre, unit: Unit.KILOGRAM },
  ...extra,
})
const orden = {
  id: 'po',
  status: PurchaseOrderStatus.PARTIAL,
  updatedAt: '2026-12-14T10:00:00.000Z',
  total: '510.40',
  items: [
    renglon('a-harina', 'Harina', {
      quantityOrdered: 10,
      quantityReceived: 9,
      total: '340',
      receiveStatus: PurchaseOrderItemStatus.RECEIVED,
    }),
    renglon('b-azucar', 'Azúcar', {
      quantityOrdered: 5,
      quantityReceived: 0,
      total: '100',
      receiveStatus: PurchaseOrderItemStatus.PENDING,
    }),
    renglon('c-leche', 'Leche', { quantityOrdered: 1, quantityReceived: 0, total: '100', receiveStatus: PurchaseOrderItemStatus.DAMAGED }),
    renglon('d-huevo', 'Huevo', { quantityOrdered: 2, quantityReceived: 2, total: '20', receiveStatus: PurchaseOrderItemStatus.RECEIVED }),
  ],
} as unknown as PurchaseOrder

const filas: Record<string, VistaPreviaDelCierre['renglones'][number]> = {
  'a-harina': fila('a-harina', 'Harina', 'pendiente', 10, 9, 340, 306),
  'b-azucar': fila('b-azucar', 'Azúcar', 'pendiente', 5, 0, 100, 0),
  'c-leche': fila('c-leche', 'Leche', 'descartado', 1, 0, 100, 0),
}
function fila(
  id: string,
  nombre: string,
  tipo: 'pendiente' | 'descartado',
  pedido: number,
  recibido: number,
  antes: number,
  despues: number,
) {
  return {
    id,
    nombre,
    unidad: 'kg',
    tipo,
    receiveStatus: PurchaseOrderItemStatus.RECEIVED,
    pedido,
    recibido,
    cerrado: pedido - recibido,
    original: pedido,
    importeAntes: antes,
    importeDespues: despues,
  }
}
const vista = (itemIds: string[], totalDespues = 354.96, version = '2026-12-14T10:00:05.000Z') => ({
  success: true,
  data: {
    vistaPrevia: {
      version,
      itemIds,
      renglones: itemIds.map(id => filas[id]),
      totalAntes: 510.4,
      totalDespues,
      subtotalDespues: 306,
      impuestoDespues: 48.96,
    },
  },
})
const cerrada = { success: true, data: { ...orden, id: 'po', status: PurchaseOrderStatus.RECEIVED, total: '354.96' } }

type Cuerpo = Parameters<typeof purchaseOrderService.closeRemaining>[2]
function montar(responder: (cuerpo: Cuerpo) => Promise<unknown>) {
  const espia = vi.spyOn(purchaseOrderService, 'closeRemaining').mockImplementation((_v, _p, cuerpo) => responder(cuerpo) as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(client, 'invalidateQueries')
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <CerrarLoQueFaltaDialog venueId="venue" order={orden} onClose={onClose} />
    </QueryClientProvider>,
  )
  const previas = () => espia.mock.calls.map(c => c[2]).filter(c => c.dryRun)
  const cierres = () => espia.mock.calls.map(c => c[2]).filter(c => !c.dryRun)
  return { espia, invalidar, onClose, previas, cierres }
}
const casilla = (nombre: string) => screen.getByRole('checkbox', { name: nombre })
const boton = () => screen.getByRole('button', { name: 'Cerrar lo que falta' })

it('pinta lo de la vista previa: cada renglón, lo que se cierra y el total de la orden', async () => {
  const { previas } = montar(async c => vista(c.itemIds))
  expect(
    screen.getByText('Usa esto cuando el proveedor ya no va a mandar lo que falta. La orden se queda con lo que sí llegó.'),
  ).toBeVisible()
  expect(await screen.findByText('Total de la orden: $510.40 → $354.96')).toBeVisible()
  expect(screen.getByText('Harina · llegaron 9 de 10 kg · se cierra 1 kg · −$34.00')).toBeVisible()
  expect(screen.getByText('Azúcar · no llegó nada · se cierran 5 kg · −$100.00')).toBeVisible()
  expect(screen.getByText('Leche · Dañado · no se paga · −$100.00')).toBeVisible()
  expect(screen.queryByText(/Huevo/)).toBeNull() // ya llegó todo: no hay nada que cerrar
  expect(previas()).toEqual([{ itemIds: ['a-harina', 'b-azucar', 'c-leche'], version: orden.updatedAt, dryRun: true }])
  expect(boton()).toBeEnabled()
})

it('mientras llega la vista previa dice «Calculando…» y el botón está apagado', async () => {
  let responder: (v: unknown) => void = () => {}
  montar(() => new Promise(resolve => (responder = resolve)))
  expect(screen.getByText('Calculando…')).toBeVisible()
  expect(boton()).toBeDisabled()
  await act(async () => responder(vista(['a-harina', 'b-azucar', 'c-leche'])))
  expect(await screen.findByText('Total de la orden: $510.40 → $354.96')).toBeVisible()
  expect(boton()).toBeEnabled()
})

it('desmarcar espera 300 ms sin cambios, pide otra vista previa, y la respuesta vieja que llega tarde no pisa la nueva', async () => {
  let responderLaVieja: (v: unknown) => void = () => {}
  const { previas } = montar(c =>
    c.itemIds.length === 3 ? new Promise(resolve => (responderLaVieja = resolve)) : Promise.resolve(vista(c.itemIds, 254.96)),
  )
  fireEvent.click(casilla('Leche'))
  fireEvent.click(casilla('Azúcar'))
  expect(previas()).toHaveLength(1) // todavía dentro de los 300 ms
  expect(boton()).toBeDisabled()
  expect(await screen.findByText('Total de la orden: $510.40 → $254.96')).toBeVisible()
  expect(previas()).toHaveLength(2) // una sola por las dos casillas
  expect(previas()[1].itemIds).toEqual(['a-harina'])
  // Desmarcado: sin la línea de dinero.
  expect(screen.getByText('Leche · Dañado · no se paga')).toBeVisible()
  expect(screen.getByText('Azúcar · no llegó nada')).toBeVisible()

  await act(async () => responderLaVieja(vista(['a-harina', 'b-azucar', 'c-leche'], 999.99)))
  expect(screen.getByText('Total de la orden: $510.40 → $254.96')).toBeVisible()
  expect(screen.queryByText(/\$999\.99/)).toBeNull()
})

it('sin ninguna casilla, el botón se apaga y no pide vista previa', async () => {
  const { previas } = montar(async c => vista(c.itemIds))
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  ;['Harina', 'Azúcar', 'Leche'].forEach(n => fireEvent.click(casilla(n)))
  await new Promise(r => setTimeout(r, 400))
  expect(previas()).toHaveLength(1)
  expect(boton()).toBeDisabled()
})

it('red caída: avisa, apaga las casillas y el reintento manda el MISMO cuerpo (número, renglones y versión de la vista previa)', async () => {
  let cierre = 0
  const { cierres } = montar(async c => {
    if (c.dryRun) return vista(c.itemIds)
    if (++cierre === 1) throw new AxiosError('Network Error', 'ERR_NETWORK')
    return cerrada
  })
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  expect(await screen.findByText('No se pudo confirmar el cierre. Vuelve a intentar.')).toBeVisible()
  expect(casilla('Harina')).toBeDisabled()
  expect(casilla('Leche')).toBeDisabled()

  fireEvent.click(screen.getByRole('button', { name: 'Volver a intentar' }))
  await waitFor(() => expect(cierres()).toHaveLength(2))
  const [primero, segundo] = cierres()
  expect(primero).toMatchObject({ itemIds: ['a-harina', 'b-azucar', 'c-leche'], version: '2026-12-14T10:00:05.000Z' })
  expect(primero.operationId).toMatch(/^[0-9a-f-]{36}$/)
  expect(segundo).toEqual(primero)
})

it('409 «la orden cambió»: avisa con el texto del SERVIDOR, relee la orden y pide otra vista previa con otro número', async () => {
  let cierre = 0
  const { cierres, previas, invalidar } = montar(async c => {
    if (c.dryRun) return vista(c.itemIds)
    if (++cierre === 1) {
      throw Object.assign(new AxiosError('Conflict'), {
        response: { status: 409, data: { code: 'PURCHASE_ORDER_CHANGED', message: 'La orden cambió mientras la veías.' } },
      })
    }
    return cerrada
  })
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'La orden cambió mientras la veías.', variant: 'destructive' }))
  expect(invalidar).toHaveBeenCalledWith({ queryKey: ['purchase-order', 'venue', 'po'] })
  await waitFor(() => expect(previas()).toHaveLength(2))
  await waitFor(() => expect(boton()).toBeEnabled())
  expect(casilla('Harina')).toBeEnabled()

  fireEvent.click(boton())
  await waitFor(() => expect(cierres()).toHaveLength(2))
  expect(cierres()[1].operationId).not.toBe(cierres()[0].operationId)
})

it('éxito: avisa el total nuevo, pone al día la orden, la lista y sus facturas, y cierra la ventana', async () => {
  const { invalidar, onClose, cierres } = montar(async c => (c.dryRun ? vista(c.itemIds) : cerrada))
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  fireEvent.click(boton()) // doble clic: sale uno
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(cierres()).toHaveLength(1)
  expect(toast).toHaveBeenCalledWith({ description: 'Listo: la orden quedó en $354.96.' })
  for (const queryKey of [
    ['purchase-order', 'venue', 'po'],
    ['purchase-orders', 'venue'],
    ['purchase-order-invoices', 'venue', 'po'],
  ]) {
    expect(invalidar).toHaveBeenCalledWith({ queryKey })
  }
})
