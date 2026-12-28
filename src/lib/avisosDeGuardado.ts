import type { QueryClient } from '@tanstack/react-query'
import i18n from 'i18next'
import { guardados } from '@/api'
import { toast } from '@/hooks/use-toast'

/** Lo que tarda una pantalla en enseñar su propio error. */
const YA_LO_DIJO_MS = 500

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Muchas dicen un «No se pudo guardar» fijo sin leer el motivo: con «no sabemos si llegó», eso invita a repetir lo que quizá ya se guardó. Si
 * medio segundo después el motivo no está en la página, se dice aquí.
 */
export function avisarDeGuardados(qc: QueryClient) {
  guardados.alFallar(mensaje => {
    setTimeout(() => {
      if (!document.body.textContent?.includes(mensaje)) toast({ title: mensaje, variant: 'destructive' })
    }, YA_LO_DIJO_MS)
  })
  guardados.alSaberse(d => {
    const rechazado = d.tipo === 'hecho' && d.status >= 400
    const texto = rechazado ? 'conProblema' : { hecho: 'llego', cerrado: 'noLlego', 'sin-saber': 'noSabemos' }[d.tipo]
    toast({
      title: i18n.t(`guardado.${texto}`),
      description: (d.tipo === 'hecho' && d.mensaje) || i18n.t(`guardado.${texto}Descripcion`),
      variant: texto === 'llego' ? undefined : 'destructive',
      // Llega solo, minutos después de haber tocado «Guardar»: se queda hasta que la persona lo cierre.
      duration: Infinity,
    })
    // Pudo cambiar algo que ya está en pantalla.
    if (d.tipo !== 'cerrado' && !rechazado) void qc.invalidateQueries()
  })
}
