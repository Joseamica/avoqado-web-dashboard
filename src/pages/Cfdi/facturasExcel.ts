import { DateTime } from 'luxon'
import type { Cfdi } from '@/services/cfdi.service'
import { conDudaConocida, insigniaDeEstatus, ticketDeLaVenta } from './cfdiListFilters'

type T = (clave: string, opciones?: Record<string, unknown>) => string

const serieFolio = (f: { serie: string | null; folio: string | null }) => [f.serie, f.folio].filter(Boolean).join('-')

const tipoDe = (f: Cfdi) => {
  if (f.esExtraccion) return 'extraccion'
  if (f.type === 'EGRESO') return 'notaDeCredito'
  return f.isGlobal ? 'global' : 'factura'
}

/**
 * El Excel de Facturas (hz:eebc2dd4:D1): el contador que hace la global por fuera resta de sus ventas las que ya tienen factura. Por eso
 * lleva el ticket como sale impreso, el folio completo (el del Excel de ventas, para cruzarlos) y la fecha de la VENTA además de la de la factura.
 */
export function renglonesDelExcel(facturas: Cfdi[], t: T, zona: string): Record<string, string | number>[] {
  const fecha = (iso?: string | null) => (iso ? DateTime.fromISO(iso).setZone(zona).toFormat('yyyy-MM-dd HH:mm') : '')
  const col = (c: string) => t(`excel.columnas.${c}`)
  return facturas.map(f => ({
    [col('ticket')]: ticketDeLaVenta(f.orderNumber) ?? '',
    [col('folioVenta')]: f.orderNumber ?? '',
    [col('fechaVenta')]: fecha(f.saleDate),
    [col('tipo')]: t(`excel.tipos.${tipoDe(f)}`),
    [col('estatus')]: t(`statusLabel.${insigniaDeEstatus(conDudaConocida(f)).clave}`, { defaultValue: f.status }),
    [col('factura')]: serieFolio(f),
    [col('sustituidaPor')]: f.replacedBy?.[0] ? serieFolio(f.replacedBy[0]) || (f.replacedBy[0].uuid ?? '') : '',
    [col('uuid')]: f.uuid ?? '',
    [col('fechaFactura')]: fecha(f.stampedAt),
    [col('rfc')]: f.receptorRfc ?? '',
    [col('receptor')]: f.receptorNombre ?? '',
    [col('subtotal')]: f.subtotalCents / 100,
    [col('impuestos')]: f.taxCents / 100,
    [col('total')]: f.totalCents / 100,
  }))
}
