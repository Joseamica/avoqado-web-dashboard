import i18n from 'i18next'
import { guardados } from '@/api'
import { ToastAction } from '@/components/ui/toast'
import { toast } from '@/hooks/use-toast'
import { getIntlLocale } from '@/utils/i18n-locale'
import type { Desenlace } from './guardadoSeguro'

/** Lo que tarda una pantalla en enseñar su propio error. */
const YA_LO_DIJO_MS = 500

type Texto = 'porConfirmar' | 'llego' | 'conProblema' | 'noLlego' | 'noSabemos'
const PUDO_CAMBIAR: Texto[] = ['llego', 'conProblema', 'noSabemos']
const queDecir = (d: Desenlace): Texto | undefined => {
  if (d.tipo === 'hecho') return d.bien ? 'llego' : 'conProblema'
  return ({ 'por-confirmar': 'porConfirmar', cerrado: 'noLlego', 'sin-saber': 'noSabemos', olvidado: undefined } as const)[d.tipo]
}

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Si una pantalla lleva esperando más de lo normal, dice por qué. De lo que quedó de antes de recargar hay UN aviso que se queda, y al saberse se cambia
 * por lo que pasó, con «Recargar» si algo pudo cambiar: releer solo pisaba lo que la persona ya estaba escribiendo. Si algo no se mandó y medio segundo
 * después el motivo no está en la página, se dice aquí. Lo que digan las pantallas no se toca.
 */
export function avisarDeGuardados() {
  // Como aviso y no en la franja de arriba: ésa queda detrás de las ventanas, que es donde casi siempre se está guardando.
  let tarda: ReturnType<typeof toast> | undefined
  guardados.subscribe(() => {
    if (guardados.estado().tarda) {
      tarda ??= toast({ title: i18n.t('guardado.tarda'), description: i18n.t('guardado.tardaPorque'), duration: Infinity, fijo: true })
    } else if (tarda) tarda = void tarda.dismiss()
  })
  guardados.alFallar(mensaje => {
    setTimeout(() => {
      if (!document.body.textContent?.includes(mensaje)) toast({ title: mensaje, variant: 'destructive' })
    }, YA_LO_DIJO_MS)
  })

  /** Uno por cada cosa que decir, con todos los guardados de los que habla: tres que sí llegaron no tapan al que no. */
  const dichos = new Map<Texto, { de: Desenlace[]; aviso: ReturnType<typeof toast> }>()
  const decir = (texto: Texto, de: Desenlace[]) => {
    const antes = dichos.get(texto)
    dichos.delete(texto)
    antes?.aviso.dismiss()
    if (de.length === 0) return
    // La hora dice cuál: mientras tanto la persona pudo guardar otras cosas.
    const horas = de.map(d => new Date(d.desde).toLocaleTimeString(getIntlLocale(i18n.language), { hour: 'numeric', minute: '2-digit' }))
    const count = de.length
    const aviso = toast({
      title: i18n.t(`guardado.${texto}`, { count, hora: [...new Set(horas)].join(', ') }),
      description: (count === 1 && 'mensaje' in de[0] && de[0].mensaje) || i18n.t(`guardado.${texto}Descripcion`, { count }),
      action: PUDO_CAMBIAR.includes(texto) ? (
        <ToastAction altText={i18n.t('guardado.recargar')} onClick={() => window.location.reload()}>
          {i18n.t('guardado.recargar')}
        </ToastAction>
      ) : undefined,
      // Quedarse sin conexión no es un error.
      variant: texto === 'llego' || texto === 'porConfirmar' ? undefined : 'destructive',
      // Llega solo, minutos después de haber tocado «Guardar»: se queda hasta que la persona lo cierre.
      duration: Infinity,
      fijo: true,
      onOpenChange: abierto => !abierto && dichos.get(texto)?.aviso === aviso && dichos.delete(texto),
    })
    dichos.set(texto, { de, aviso })
  }
  // Ya lo está haciendo otra vez: lo que se dijo de ese lugar sobra.
  guardados.alIntentar(lugar =>
    dichos.forEach(
      ({ de }, texto) =>
        de.some(d => d.lugar === lugar) &&
        decir(
          texto,
          de.filter(d => d.lugar !== lugar),
        ),
    ),
  )

  guardados.alSaberse(d => {
    const dudas = dichos.get('porConfirmar')?.de ?? []
    const siguen = dudas.filter(o => o.numero !== d.numero)
    if (siguen.length < dudas.length) decir('porConfirmar', siguen)
    const texto = queDecir(d)
    if (texto) decir(texto, [...(dichos.get(texto)?.de ?? []), d])
  })
}
