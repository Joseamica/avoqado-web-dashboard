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
vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => true }))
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
  'c-leche': { ...fila('c-leche', 'Leche', 'descartado', 1, 0, 100, 0), receiveStatus: PurchaseOrderItemStatus.DAMAGED },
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
      // El SERVIDOR cierra siempre lo ya descartado: viene en la vista previa aunque no vaya en itemIds (Codex r3 #2).
      renglones: [...itemIds.map(id => filas[id]), filas['c-leche']],
      totalAntes: 510.4,
      totalDespues,
      subtotalDespues: 306,
      impuestoDespues: 48.96,
    },
  },
})
const cerrada = { success: true, data: { ...orden, id: 'po', status: PurchaseOrderStatus.RECEIVED, total: '354.96' } }

type Cuerpo = Parameters<typeof purchaseOrderService.closeRemaining>[2]
function montar(responder: (cuerpo: Cuerpo) => Promise<unknown>, order: PurchaseOrder = orden) {
  const espia = vi.spyOn(purchaseOrderService, 'closeRemaining').mockImplementation((_v, _p, cuerpo) => responder(cuerpo) as never)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(client, 'invalidateQueries')
  const onClose = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <CerrarLoQueFaltaDialog venueId="venue" order={order} onClose={onClose} />
    </QueryClientProvider>,
  )
  const previas = () => espia.mock.calls.map(c => c[2]).filter(c => c.dryRun)
  const cierres = () => espia.mock.calls.map(c => c[2]).filter(c => !c.dryRun)
  return { espia, invalidar, onClose, previas, cierres, client }
}
// El importe va en su propio elemento (no se parte entre renglones): se busca el elemento más chico con todo el texto.
const enUnRenglon = (texto: string) => (_: string, el: Element | null) =>
  el?.textContent === texto && !Array.from(el.children).some(hijo => hijo.textContent === texto)
const casilla = (nombre: string) => screen.getByRole('checkbox', { name: nombre })
const boton = () => screen.getByRole('button', { name: 'Cerrar lo que falta' })
// Sin «corrígelo antes»: la ficha no tiene cómo deshacer un descarte ya guardado (Codex r4 #5).
const NOTA_DESCARTADOS = 'Lo marcado como Dañado o No se tramitará también se cierra y deja de contar en el total.'
const sinConfirmar = 'No se pudo confirmar el cierre. Vuelve a intentar.'
const nada = () =>
  Object.assign(new AxiosError('Bad Request'), {
    response: { status: 400, data: { code: 'PURCHASE_ORDER_NOTHING_TO_CLOSE', message: 'Esta orden ya no tiene nada que cerrar.' } },
  })

it('pinta lo de la vista previa: cada renglón, lo que se cierra y el total de la orden', async () => {
  const { previas } = montar(async c => vista(c.itemIds))
  expect(
    screen.getByText('Usa esto cuando el proveedor ya no va a mandar lo que falta. La orden se queda con lo que sí llegó.'),
  ).toBeVisible()
  expect(await screen.findByText('Total de la orden: $510.40 → $354.96')).toBeVisible()
  expect(screen.getByText(enUnRenglon('Harina · llegaron 9 de 10 kg · se cierra 1 kg · −$34.00'))).toBeVisible()
  expect(screen.getByText(enUnRenglon('Azúcar · no llegó nada · se cierran 5 kg · −$100.00'))).toBeVisible()
  expect(screen.getByText(enUnRenglon('Leche · Dañado · no se paga · −$100.00'))).toBeVisible()
  // El importe va en su propio elemento, que no se parte entre renglones (Codex r6).
  expect(screen.getByText('−$34.00')).toHaveClass('whitespace-nowrap')
  expect(screen.queryByText(/Huevo/)).toBeNull() // ya llegó todo: no hay nada que cerrar
  // Lo ya descartado no se elige: va siempre, sin casilla, y la ventana lo dice (Codex r3 #2).
  expect(screen.queryByRole('checkbox', { name: 'Leche' })).toBeNull()
  expect(screen.getByText(NOTA_DESCARTADOS)).toBeVisible()
  expect(previas()).toEqual([{ itemIds: ['a-harina', 'b-azucar'], version: orden.updatedAt, dryRun: true }])
  expect(boton()).toBeEnabled()
})

it('mientras llega la vista previa dice «Calculando…» y el botón está apagado', async () => {
  let responder: (v: unknown) => void = () => {}
  montar(() => new Promise(resolve => (responder = resolve)))
  expect(screen.getByText('Calculando…')).toBeVisible()
  expect(boton()).toBeDisabled()
  await act(async () => responder(vista(['a-harina', 'b-azucar'])))
  expect(await screen.findByText('Total de la orden: $510.40 → $354.96')).toBeVisible()
  expect(boton()).toBeEnabled()
})

it('desmarcar espera 300 ms sin cambios, pide otra vista previa, y la respuesta vieja que llega tarde no pisa la nueva', async () => {
  let responderLaVieja: (v: unknown) => void = () => {}
  const { previas } = montar(c =>
    c.itemIds.length === 2 ? new Promise(resolve => (responderLaVieja = resolve)) : Promise.resolve(vista(c.itemIds, 254.96)),
  )
  fireEvent.click(casilla('Azúcar'))
  fireEvent.click(casilla('Azúcar'))
  fireEvent.click(casilla('Azúcar'))
  expect(previas()).toHaveLength(1) // todavía dentro de los 300 ms
  expect(boton()).toBeDisabled()
  expect(await screen.findByText('Total de la orden: $510.40 → $254.96')).toBeVisible()
  expect(previas()).toHaveLength(2) // una sola por los tres toques
  expect(previas()[1].itemIds).toEqual(['a-harina'])
  // Desmarcado: sin la línea de dinero. Lo descartado sigue con la suya.
  expect(screen.getByText('Azúcar · no llegó nada')).toBeVisible()
  expect(screen.getByText(enUnRenglon('Leche · Dañado · no se paga · −$100.00'))).toBeVisible()

  await act(async () => responderLaVieja(vista(['a-harina', 'b-azucar'], 999.99)))
  expect(screen.getByText('Total de la orden: $510.40 → $254.96')).toBeVisible()
  expect(screen.queryByText(/\$999\.99/)).toBeNull()
})

it('sin ningún pendiente marcado, el botón se apaga y no pide vista previa (aunque haya algo descartado)', async () => {
  const { previas } = montar(async c => vista(c.itemIds))
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  ;['Harina', 'Azúcar'].forEach(n => fireEvent.click(casilla(n)))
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
  expect(casilla('Azúcar')).toBeDisabled()

  fireEvent.click(screen.getByRole('button', { name: 'Volver a intentar' }))
  await waitFor(() => expect(cierres()).toHaveLength(2))
  const [primero, segundo] = cierres()
  expect(primero).toMatchObject({ itemIds: ['a-harina', 'b-azucar'], version: '2026-12-14T10:00:05.000Z' })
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
    // La bandeja «Compras desde XML» también pinta si la línea casa (Codex r6 #2).
    ['supplier-invoice-inbox', 'venue'],
  ]) {
    expect(invalidar).toHaveBeenCalledWith({ queryKey })
  }
})

// Codex r5 #2: entre el «Listo» y la relectura (red lenta), la ficha y las etiquetas seguían con lo pedido de antes. La orden que
// devuelve el cierre entra a la ficha en ese momento, sin perder lo que sólo trae la lectura de la ficha (la revisión del reorden).
it('éxito: la ficha toma la orden cerrada al momento, sin esperar la relectura y sin perder lo que trae la ficha', async () => {
  const { client, onClose } = montar(async c => (c.dryRun ? vista(c.itemIds) : cerrada))
  const llave = ['purchase-order', 'venue', 'po']
  client.setQueryData(llave, { success: true, data: { ...orden, total: '510.40', autoReorderReview: { state: 'SENT' } } })
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(client.getQueryData(llave)).toMatchObject({
    data: { status: PurchaseOrderStatus.RECEIVED, total: '354.96', autoReorderReview: { state: 'SENT' } },
  })
})

// Codex r6 #1: el reintento devuelve la respuesta GUARDADA del primer cierre. Si la ficha ya tiene una versión más nueva (otra persona
// cambió la orden después), esa respuesta vieja no la pisa.
it('éxito con una respuesta guardada más vieja que la ficha: la ficha se queda con la versión nueva', async () => {
  const vieja = { success: true, data: { ...cerrada.data, status: PurchaseOrderStatus.PARTIAL, updatedAt: '2026-12-14T10:00:00.000Z' } }
  const { client, onClose } = montar(async c => (c.dryRun ? vista(c.itemIds) : vieja))
  const llave = ['purchase-order', 'venue', 'po']
  const nueva = { success: true, data: { ...orden, status: PurchaseOrderStatus.RECEIVED, updatedAt: '2026-12-14T11:00:00.000Z' } }
  client.setQueryData(llave, nueva)
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(client.getQueryData(llave)).toEqual(nueva)
})

// Codex r7: si la bandeja «Compras desde XML» tenía una lectura en camino al cerrar, esa respuesta tardía no debe dejarla como fresca
// (seguiría diciendo «Casado con la orden» hasta 30 s).
it('éxito con una lectura de la bandeja en camino: su respuesta tardía no la deja como fresca', async () => {
  const { client, onClose } = montar(async c => (c.dryRun ? vista(c.itemIds) : cerrada))
  const bandeja = ['supplier-invoice-inbox', 'venue', 1, '']
  let soltar: (valor: unknown) => void = () => {}
  const lecturaVieja = client
    .fetchQuery({ queryKey: bandeja, queryFn: () => new Promise(r => (soltar = r)), staleTime: 30_000 })
    .catch(() => undefined)
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  soltar({ rows: [], total: 0 })
  await lecturaVieja
  await waitFor(() => expect(client.getQueryState(bandeja)?.isInvalidated).toBe(true))
})

// Codex r3 #4: salir con el cierre en camino o en duda perdía el número y el cuerpo con que se puede repetir.
it.each(['en camino', 'en duda'])('con el cierre %s, la ventana no se cierra: «Cancelar» apagado y Escape no la cierra', async caso => {
  const { onClose } = montar(c =>
    c.dryRun
      ? Promise.resolve(vista(c.itemIds))
      : caso === 'en camino'
        ? new Promise(() => {})
        : Promise.reject(new AxiosError('Network Error')),
  )
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  if (caso === 'en duda') await screen.findByText('No se pudo confirmar el cierre. Vuelve a intentar.')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled())
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog')).toBeVisible()
})

it('sin nada en camino, «Cancelar» y Escape sí la cierran', async () => {
  const { onClose } = montar(async c => vista(c.itemIds))
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(onClose).toHaveBeenCalledTimes(1)
})

// Codex r3 #5: la orden ya no tiene nada que cerrar (otra persona terminó de recibirla): «Volver a intentar» no serviría.
it.each(['la vista previa', 'el cierre'])(
  '400 «nada que cerrar» en %s: avisa con el texto del SERVIDOR, relee la orden y cierra la ventana',
  async donde => {
    const nada = Object.assign(new AxiosError('Bad Request'), {
      response: { status: 400, data: { code: 'PURCHASE_ORDER_NOTHING_TO_CLOSE', message: 'Esta orden ya no tiene nada que cerrar.' } },
    })
    const { onClose, invalidar } = montar(async c => {
      if (c.dryRun && donde === 'la vista previa') throw nada
      if (c.dryRun) return vista(c.itemIds)
      throw nada
    })
    if (donde === 'el cierre') {
      await screen.findByText('Total de la orden: $510.40 → $354.96')
      fireEvent.click(boton())
    }
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(toast).toHaveBeenCalledWith({ description: 'Esta orden ya no tiene nada que cerrar.', variant: 'destructive' })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['purchase-order', 'venue', 'po'] })
  },
)

// Codex r4 #1: lo descartado sale de la vista previa del SERVIDOR, que es lo que se va a cerrar, no de la ficha (pudo marcarse
// «Dañado» en otra pestaña después de abrirla).
it('un renglón que el SERVIDOR ya tiene como descartado sale fijo con su importe, sin casilla, aunque la ficha lo tenga pendiente', async () => {
  const sinLeche = { ...orden, items: orden.items.filter(i => i.id !== 'c-leche') } as PurchaseOrder
  const azucarDanada = { ...filas['b-azucar'], tipo: 'descartado' as const, receiveStatus: PurchaseOrderItemStatus.DAMAGED, cerrado: 5 }
  montar(async c => {
    const v = vista(c.itemIds)
    v.data.vistaPrevia.renglones = [filas['a-harina'], azucarDanada]
    return v
  }, sinLeche)
  fireEvent.click(casilla('Azúcar'))
  expect(await screen.findByText(enUnRenglon('Azúcar · Dañado · no se paga · −$100.00'))).toBeVisible()
  expect(screen.queryByRole('checkbox', { name: 'Azúcar' })).toBeNull()
  expect(screen.getByText(NOTA_DESCARTADOS)).toBeVisible()
  expect(screen.queryByText(/Leche/)).toBeNull()
})

// Codex r4 #2: con un cierre en camino o en duda, sólo cuenta la respuesta del cierre.
it.each(['en camino', 'en duda'])('una vista previa vieja que llega con el cierre %s no cierra la ventana ni avisa', async caso => {
  let fallarLaVieja: (e: unknown) => void = () => {}
  const { onClose, cierres } = montar(c => {
    if (c.dryRun && c.itemIds.length === 2) return new Promise((_, reject) => (fallarLaVieja = reject))
    if (c.dryRun) return Promise.resolve(vista(c.itemIds, 254.96))
    return caso === 'en camino' ? new Promise(() => {}) : Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK'))
  })
  fireEvent.click(casilla('Azúcar'))
  await screen.findByText('Total de la orden: $510.40 → $254.96')
  fireEvent.click(boton())
  await waitFor(() => expect(cierres()).toHaveLength(1))
  if (caso === 'en duda') await screen.findByText(sinConfirmar)
  await act(async () => fallarLaVieja(nada()))
  expect(onClose).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
  expect(screen.getByText('Total de la orden: $510.40 → $254.96')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
})

// Codex r4 #3: sin red el cierre ni salió del navegador; no hay nada en duda y se puede salir.
it('sin red antes de enviar: «Sin conexión: no se envió el cierre», sin duda y con «Cancelar» y las casillas libres', async () => {
  const { onClose } = montar(async c => {
    if (c.dryRun) return vista(c.itemIds)
    throw new AxiosError('Offline', 'ERR_INTERNET_DISCONNECTED')
  })
  await screen.findByText('Total de la orden: $510.40 → $354.96')
  fireEvent.click(boton())
  expect(await screen.findByText('Sin conexión: no se envió el cierre. Vuelve a intentar.')).toBeVisible()
  expect(screen.queryByText(sinConfirmar)).toBeNull()
  expect(casilla('Harina')).toBeEnabled()
  expect(boton()).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('🔴 le quitan «Ver costos» mientras la cierra: confirma sin importe, nunca «quedó en $0.00» (hz:e255fb63:D1, Codex panel r2 #2)', async () => {
  const sinImportes = { ...cerrada, data: { ...cerrada.data, total: null } }
  const { onClose } = montar(async c => (c.dryRun ? vista(c.itemIds) : sinImportes))
  await waitFor(() => expect(boton()).toBeEnabled())
  fireEvent.click(boton())
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(toast).toHaveBeenCalledWith({ description: 'Listo: la orden quedó con lo que sí llegó.' })
})
