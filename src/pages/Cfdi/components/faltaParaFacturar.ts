import { useEffect } from 'react'

import { useFiscalConfig } from '@/hooks/use-cfdi'
import type { FiscalConfig } from '@/services/cfdi.service'

export type FaltaParaFacturar = 'emisor' | 'csd' | 'comercio'

/**
 * Qué le falta al negocio para poder facturar ALGUNA venta, o `null` si ya puede. La misma regla que el SERVIDOR
 * (`loadOrderForCfdiFromDb` + `validateBeforeStamp`): con UN RFC basta su CSD activo (D11 opción A, founder 5-nov: «el RFC basta»), aunque
 * todos los comercios agregados estén apagados: lo que se le apaga a uno es sólo de ese (hz:9d7aece9:D2). Con varios RFC hace falta un
 * comercio encendido de un emisor con CSD activo.
 *
 * 🔴 Basta una pareja lista: con varios emisores o comercios, sólo el servidor sabe si ESTA venta se puede facturar.
 */
export function queFaltaParaFacturar({ emisores, merchantConfigs }: FiscalConfig): FaltaParaFacturar | null {
  if (emisores.length === 0) return 'emisor'
  const conCsd = emisores.filter(emisor => emisor.csdStatus === 'ACTIVE')
  if (conCsd.length === 0) return 'csd'
  if (emisores.length === 1) return null
  return conCsd.some(emisor => merchantConfigs.some(c => c.fiscalEmisorId === emisor.id && c.facturacionEnabled)) ? null : 'comercio'
}

/**
 * `null` también mientras carga o si la lectura falla: aquí no se bloquea sin saber, el candado de verdad es el servidor.
 * Al abrir se vuelve a leer: otra persona pudo dejarlo listo en otra pestaña después de la última lectura.
 */
export function useFaltaParaFacturar({ enabled, abierto }: { enabled: boolean; abierto: boolean }): FaltaParaFacturar | null {
  const { data, isError, refetch } = useFiscalConfig({ enabled })
  useEffect(() => {
    if (abierto) void refetch({ cancelRefetch: false })
  }, [abierto, refetch])
  return isError || !data ? null : queFaltaParaFacturar(data)
}
