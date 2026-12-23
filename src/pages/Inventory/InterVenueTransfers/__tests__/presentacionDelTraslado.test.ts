/** CEDIS fase 2 (hz:5e629f81:D4): el panel manda lo que se contó y el SERVIDOR hace la cuenta. */
import { describe, expect, it } from 'vitest'

import type { InterVenueTransferItem } from '@/services/interVenueTransfer.service'
import type { RawMaterialPresentation } from '@/services/inventory.service'
import {
  alElegir,
  cambioLoElegido,
  cantidadCapturada,
  EN_LA_UNIDAD,
  enLaUnidad,
  paraSurtir,
  presentacionesDisponibles,
  presentacionesQueCuadran,
  renglonDelAlta,
} from '../presentacionDelTraslado'

const presentacion = (extra: Partial<RawMaterialPresentation>): RawMaterialPresentation => ({
  id: 'p1',
  rawMaterialId: 'huevo',
  venueId: 'cedis',
  name: 'caja',
  factorToBase: '21.96',
  transferPrice: '600',
  isPurchase: false,
  isDefaultOut: false,
  ...extra,
})
const item = (extra: Partial<InterVenueTransferItem>) =>
  ({ presentationName: 'caja', presentationFactor: '21.96', quantityRequested: '65.88', ...extra }) as InterVenueTransferItem

describe('surtir en presentación', () => {
  const huevo = { sourceRawMaterialId: 'a', destinationRawMaterialId: 'b', quantity: 3 }

  it('manda las cajas con la equivalencia que se vio, nunca los kilos ya multiplicados', () => {
    const caja = { ...huevo, presentationName: 'caja', ...alElegir('caja', [presentacion({})]) }
    expect(renglonDelAlta({ ...caja, destinationArea: ' Pastelería ' })).toEqual({
      sourceRawMaterialId: 'a',
      destinationRawMaterialId: 'b',
      destinationArea: 'Pastelería',
      notes: undefined,
      presentationName: 'caja',
      presentationQuantity: 3,
      presentationFactor: 21.96,
      presentationPrice: 600,
    })
  })

  // Codex r3 E: el catálogo se refresca solo al volver a la pestaña.
  it('si la caja cambia con la ventana abierta, lo elegido no cambia solo: pide volver a elegir', () => {
    const caja = { ...huevo, presentationName: 'caja', ...alElegir('caja', [presentacion({})]) }
    expect(cambioLoElegido(caja, [presentacion({ transferPrice: '600.00', factorToBase: '21.960000' })])).toBe(false)
    expect(cambioLoElegido(caja, undefined)).toBe(false)
    for (const otra of [{ factorToBase: '20' }, { transferPrice: '700' }, { transferPrice: null }, { name: 'caja grande' }])
      expect(cambioLoElegido(caja, [presentacion(otra)])).toBe(true)
    expect(cambioLoElegido(caja, [])).toBe(true)
    expect(cambioLoElegido({ ...huevo, presentationName: EN_LA_UNIDAD }, [])).toBe(false)
    expect(renglonDelAlta(caja)).toMatchObject({ presentationFactor: 21.96, presentationPrice: 600 })
  })

  it('en la unidad del insumo (elegida, o sin presentaciones) manda la cantidad de siempre', () => {
    for (const presentationName of [EN_LA_UNIDAD, '', undefined]) {
      const enviado = renglonDelAlta({ ...huevo, presentationName })
      expect(enviado).toMatchObject({ quantity: 3 })
      expect(enviado).not.toHaveProperty('presentationName')
    }
  })

  it('con un SERVIDOR que todavía no surte en presentación no se ofrecen', () => {
    expect(paraSurtir([presentacion({ transferPrice: undefined })])).toEqual([])
    expect(paraSurtir([presentacion({ transferPrice: null })])).toHaveLength(1)
    expect(paraSurtir(undefined)).toEqual([])
  })

  it('despachar ofrece lo pedido y recibir lo que falta; una diferencia siempre va en la unidad del insumo', () => {
    const renglon = item({ presentationQuantityRequested: '3.000', presentationQuantityPending: '1.000' })
    expect(presentacionesDisponibles('dispatch', renglon)).toBe(3)
    expect(presentacionesDisponibles('receive', renglon)).toBe(1)
    expect(presentacionesDisponibles('variance', renglon)).toBeNull()
    expect(presentacionesDisponibles('receive', item({ presentationQuantityPending: null }))).toBeNull()
    expect(presentacionesDisponibles('dispatch', item({ presentationQuantityRequested: undefined }))).toBeNull()
  })

  it('manda una sola de las dos cantidades', () => {
    expect(cantidadCapturada({ quantity: 2, enPresentacion: true })).toEqual({ presentationQuantity: 2 })
    expect(cantidadCapturada({ quantity: 2 })).toEqual({ quantity: 2 })
  })

  it('enseña la cuenta con 3 decimales, sin el ruido del flotante', () => {
    expect(enLaUnidad(3, 21.96)).toBe(65.88)
    expect(enLaUnidad(2, 1 / 3)).toBe(0.667)
    expect(enLaUnidad(3, 0.3335)).toBe(1.001)
  })

  // Codex r3 D: lo que entra es la diferencia del acumulado, como en el SERVIDOR.
  it('la segunda y la tercera caja dicen los kilos que de verdad van a entrar', () => {
    expect([0, 1, 2].map(yaIban => enLaUnidad(1, 21.9605, yaIban))).toEqual([21.961, 21.96, 21.961])
  })

  it('en la tabla, las cajas sólo salen si cuadran con los kilos', () => {
    expect(presentacionesQueCuadran(item({}), '3.000', '65.880')).toBe(3)
    // 2 cajas y 10 kg recibidos desde la tablet: decir «2 cajas» escondería los 10 kg.
    expect(presentacionesQueCuadran(item({}), '2.000', '53.920')).toBeNull()
    expect(presentacionesQueCuadran(item({}), null, '65.880')).toBeNull()
    expect(presentacionesQueCuadran(item({ presentationFactor: undefined }), '3', '65.88')).toBeNull()
  })
})
