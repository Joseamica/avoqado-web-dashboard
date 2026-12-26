import { describe, expect, it } from 'vitest'

import esOrders from '@/locales/es/orders.json'
import esReports from '@/locales/es/reports.json'
import { tiposQueSeFiltran, tiposQueSeOfrecen } from '@/pages/Order/tiposDeVenta'

const TODOS = ['DINE_IN', 'TAKEOUT', 'DELIVERY', 'PICKUP']

// hz:ce881108:D3: en un salón «Tipo» enseñaba dos «Cita/Orden» iguales.
describe('tipos de venta fuera de los giros de comida', () => {
  it('un restaurante ve los cuatro', () => expect(tiposQueSeOfrecen(TODOS, true)).toEqual(TODOS))

  it('otro giro ve una sola de «comer aquí» y «llevar»', () => {
    expect(tiposQueSeOfrecen(TODOS, false)).toEqual(['DINE_IN', 'DELIVERY', 'PICKUP'])
  })

  it('al editar se conserva la que la venta ya trae', () => {
    expect(tiposQueSeOfrecen(TODOS, false, 'TAKEOUT')).toEqual(['TAKEOUT', 'DELIVERY', 'PICKUP'])
  })

  it('si en los datos sólo hay «llevar», no desaparece del filtro', () => {
    expect(tiposQueSeOfrecen(['TAKEOUT', 'PICKUP'], false)).toEqual(['TAKEOUT', 'PICKUP'])
  })

  it('filtrar por la opción única pide las dos', () => {
    expect(tiposQueSeFiltran(['DINE_IN'], TODOS, false)).toEqual(['DINE_IN', 'TAKEOUT'])
    expect(tiposQueSeFiltran(['DELIVERY'], TODOS, false)).toEqual(['DELIVERY'])
    expect(tiposQueSeFiltran(['DINE_IN'], TODOS, true)).toEqual(['DINE_IN'])
  })
})

// hz:0dc01bdd:D2: Pedidos llamaba «Venta con productos» a una venta para llevar y «Servicio de mesa» a una de mostrador sin mesa.
it('Pedidos llama igual que el Resumen de ventas a «En el local» y «Para llevar»', () => {
  const palabras = { DINE_IN: 'En el local', TAKEOUT: 'Para llevar' }
  expect(esOrders.types).toMatchObject(palabras)
  expect(esReports.salesSummary.channels.orderTypes).toMatchObject(palabras)
})
