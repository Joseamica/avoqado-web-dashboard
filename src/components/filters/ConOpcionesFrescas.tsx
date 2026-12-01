import { cloneElement, useEffect, useState, type ReactElement } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * Vuelve a pedir las opciones de un filtro cada vez que se abre su píldora (el contenido sólo se monta al abrir), y no enseña
 * el selector hasta que llegan: así no se puede aplicar con nombres viejos mientras se refresca (Codex r4 #2). Si la lectura
 * falla, enseña lo que ya había y el propio selector avisa del fallo. `refrescar` debe reusar una lectura en curso
 * (`refetch({ cancelRefetch: false })`): abrir y cerrar rápido no duplica la consulta (Codex r4 #3).
 * Le pasa al hijo lo que la píldora le inyecta (`onClose`).
 */
export function ConOpcionesFrescas({
  refrescar,
  children,
  ...inyectado
}: { refrescar: () => Promise<unknown>; children: ReactElement } & Record<string, unknown>) {
  const [listo, setListo] = useState(false)
  useEffect(() => {
    let vivo = true
    refrescar()
      .catch(() => undefined)
      .finally(() => {
        if (vivo) setListo(true)
      })
    return () => {
      vivo = false
    }
  }, [refrescar])
  if (!listo) return <Skeleton className="m-2 h-16" aria-busy="true" />
  return cloneElement(children, inyectado)
}
