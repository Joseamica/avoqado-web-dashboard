import type { QueryClient } from '@tanstack/react-query'
import i18n from 'i18next'
import { guardados } from '@/api'
import { toast } from '@/hooks/use-toast'
import { getIntlLocale } from '@/utils/i18n-locale'
import type { Desenlace } from './guardadoSeguro'

/** Lo que tarda una pantalla en enseñar su propio error. */
const YA_LO_DIJO_MS = 500
/** Al volver la conexión suelen saberse varios juntos: se relee una vez. */
const JUNTOS_MS = 300

type Texto = 'porConfirmar' | 'llego' | 'conProblema' | 'noLlego' | 'noSabemos'
const queDecir = (d: Desenlace): Texto | undefined => {
  if (d.tipo === 'hecho') return d.bien ? 'llego' : 'conProblema'
  return ({ 'por-confirmar': 'porConfirmar', cerrado: 'noLlego', 'sin-saber': 'noSabemos', olvidado: undefined } as const)[d.tipo]
}

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Si una pantalla espera porque el SERVIDOR va lento, lo dice (sin respuesta la página se queda en pausa: `PausaAlGuardar.tsx`). De lo que quedó de antes
 * de recargar hay UN aviso que se queda, y al saberse se cambia por lo que pasó. Si algo no se mandó y medio segundo después el motivo no está en la
 * página, se dice aquí. Lo que digan las pantallas no se toca.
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

  // Hay formularios que se llenan con cada lectura: releer le borraría a la persona lo que ya está escribiendo.
  let escribe = false
  let releyendo = false
  const alEscribir = () => {
    escribe = true
    if (releyendo) void qc.cancelQueries({ predicate: q => q.state.data !== undefined })
  }
  window.addEventListener('input', alEscribir, { capture: true, once: true })

  let releer: ReturnType<typeof setTimeout> | undefined
  let porRevisar = false
  guardados.alSaberse(d => {
    const dudas = dichos.get('porConfirmar')?.de ?? []
    const siguen = dudas.filter(o => o.numero !== d.numero)
    if (siguen.length < dudas.length) decir('porConfirmar', siguen)
    const texto = queDecir(d)
    if (texto) decir(texto, [...(dichos.get(texto)?.de ?? []), d])
    if (d.tipo !== 'hecho' && d.tipo !== 'sin-saber') return
    // Pudo cambiar algo que ya está en pantalla; y si no se sabe, se le está pidiendo que lo revise.
    porRevisar ||= d.tipo === 'sin-saber'
    clearTimeout(releer)
    releer = setTimeout(() => {
      releyendo = !porRevisar
      ponerAlDia(qc, () => (escribe && !porRevisar ? 'none' : 'active')).finally(() => (releyendo = porRevisar = false))
    }, JUNTOS_MS)
  })
}

async function ponerAlDia(qc: QueryClient, como: () => 'none' | 'active') {
  // Lo que se está leyendo por primera vez, o ya sin nadie mirando, trae la foto de antes del guardado y TanStack la daría por buena: al terminar
  // cada una se marca otra vez.
  const leyendo = qc.getQueryCache().findAll({ fetchStatus: 'fetching', predicate: q => q.state.data === undefined || !q.isActive() })
  for (const q of leyendo) {
    const otraVez = () => setTimeout(() => void qc.invalidateQueries({ queryKey: q.queryKey, exact: true, refetchType: como() }))
    q.promise?.then(otraVez, otraVez)
  }
  await qc.invalidateQueries({ refetchType: como() })
}
