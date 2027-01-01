import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Product } from '@/types'

/**
 * `?existencia=agotados`: la liga del aviso de existencias (hz:fefe1a4f:D11). Las dos reglas son las del SERVIDOR, que cuenta el
 * aviso: si cambia una, cambian las dos, o la lista enseña otro número.
 */
export function useFiltroAgotados() {
  const [searchParams, setSearchParams] = useSearchParams()
  const soloAgotados = searchParams.get('existencia') === 'agotados'
  const quitarAgotados = useCallback(() => {
    // «Borrar filtros» lo llama siempre: sin el parámetro no hay que navegar.
    if (!soloAgotados) return
    setSearchParams(
      previos => {
        const sin = new URLSearchParams(previos)
        sin.delete('existencia')
        return sin
      },
      { replace: true },
    )
  }, [soloAgotados, setSearchParams])
  return { soloAgotados, quitarAgotados }
}

// El SERVIDOR manda los Decimal como texto; los borrados ya no vienen en la lista.
export const productoAgotado = (p: Product) =>
  p.active &&
  !!p.trackInventory &&
  p.inventoryMethod === 'QUANTITY' &&
  Number(p.inventory?.minimumStock) > 0 &&
  Number(p.inventory?.currentStock) <= 0

export const insumoAgotado = (m: { active: boolean; reorderPoint: number; currentStock: number }) =>
  m.active && Number(m.reorderPoint) > 0 && Number(m.currentStock) <= 0
