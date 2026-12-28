import type { QueryClient } from '@tanstack/react-query'
import i18n from 'i18next'
import { guardados } from '@/api'
import { toast } from '@/hooks/use-toast'
import { getIntlLocale } from '@/utils/i18n-locale'

/** Lo que tarda una pantalla en enseñar su propio error. */
const YA_LO_DIJO_MS = 500

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Muchas dicen un «No se pudo guardar» fijo sin leer el motivo: con «no sabemos si llegó», eso invita a repetir lo que quizá ya se guardó. Si
 * medio segundo después el motivo no está en la página, se dice aquí.
 */
export function avisarDeGuardados(qc: QueryClient) {
  // Como aviso y no en la franja de arriba: ésa queda detrás de las ventanas, que es donde casi siempre se está guardando.
  let tarda: ReturnType<typeof toast> | undefined
  guardados.subscribe(() => {
    if (guardados.estado().tarda) tarda ??= toast({ title: i18n.t('guardado.tarda'), duration: Infinity })
    else if (tarda) tarda = void tarda.dismiss()
  })
  guardados.alFallar(mensaje => {
    setTimeout(() => {
      if (!document.body.textContent?.includes(mensaje)) toast({ title: mensaje, variant: 'destructive' })
    }, YA_LO_DIJO_MS)
  })
  const dichos = new Map<string, ReturnType<typeof toast>>()
  guardados.alIntentar(lugar => {
    dichos.get(lugar)?.dismiss() // ya lo está haciendo otra vez
    dichos.delete(lugar)
  })
  guardados.alSaberse(d => {
    const texto = d.tipo === 'hecho' ? (d.bien ? 'llego' : 'conProblema') : d.tipo === 'cerrado' ? 'noLlego' : 'noSabemos'
    // La hora dice cuál: mientras tanto la persona pudo guardar otras cosas.
    const hora = new Date(d.desde).toLocaleTimeString(getIntlLocale(i18n.language), { hour: 'numeric', minute: '2-digit' })
    const aviso = toast({
      title: i18n.t(`guardado.${texto}`, { hora }),
      description: (d.tipo === 'hecho' && d.mensaje) || i18n.t(`guardado.${texto}Descripcion`),
      variant: texto === 'llego' ? undefined : 'destructive',
      // Llega solo, minutos después de haber tocado «Guardar»: se queda hasta que la persona lo cierre.
      duration: Infinity,
    })
    dichos.set(d.lugar, aviso)
    // Pudo cambiar algo que ya está en pantalla.
    if (d.tipo !== 'cerrado') void qc.invalidateQueries()
  })
}
