/** CEDIS fase 2 (hz:5e629f81:D4): el panel manda lo que se contó y el SERVIDOR hace la cuenta. */
import { describe, expect, it } from 'vitest'

import type { InterVenueTransferItem } from '@/services/interVenueTransfer.service'
import type { RawMaterialPresentation } from '@/services/inventory.service'
import {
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
    expect(renglonDelAlta({ ...huevo, presentationName: 'caja', destinationArea: ' Pastelería ' }, [presentacion({})])).toEqual({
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

  it('si alguien quitó la presentación con la ventana abierta, «3 cajas» nunca se vuelve «3 kg»', () => {
    const enviado = renglonDelAlta({ ...huevo, presentationName: 'caja' }, [])
    expect(enviado).toMatchObject({ presentationName: 'caja', presentationQuantity: 3 })
    expect(enviado).not.toHaveProperty('quantity')
  })

  it('en la unidad del insumo (elegida, o sin presentaciones) manda la cantidad de siempre', () => {
    for (const presentationName of [EN_LA_UNIDAD, '', undefined]) {
      const enviado = renglonDelAlta({ ...huevo, presentationName }, [presentacion({})])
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
  })

  it('en la tabla, las cajas sólo salen si cuadran con los kilos', () => {
    expect(presentacionesQueCuadran(item({}), '3.000', '65.880')).toBe(3)
    // 2 cajas y 10 kg recibidos desde la tablet: decir «2 cajas» escondería los 10 kg.
    expect(presentacionesQueCuadran(item({}), '2.000', '53.920')).toBeNull()
    expect(presentacionesQueCuadran(item({}), null, '65.880')).toBeNull()
    expect(presentacionesQueCuadran(item({ presentationFactor: undefined }), '3', '65.88')).toBeNull()
  })
})
