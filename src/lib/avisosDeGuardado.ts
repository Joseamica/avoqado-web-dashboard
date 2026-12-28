import type { QueryClient } from '@tanstack/react-query'
import i18n from 'i18next'
import { guardados } from '@/api'
import { corregirAvisos, toast } from '@/hooks/use-toast'
import { getIntlLocale } from '@/utils/i18n-locale'
import type { Desenlace } from './guardadoSeguro'

/** Lo que tarda una pantalla en enseñar su propio error. */
const YA_LO_DIJO_MS = 500
/** Al volver la conexión suelen saberse varios juntos: se relee una vez. */
const JUNTOS_MS = 300

const MOTIVOS = ['POR_CONFIRMAR', 'SIN_SABER', 'NO_LLEGO', 'ANTERIOR_LLEGO', 'ANTERIOR_EN_CURSO', 'SIN_CONEXION'] as const

type Texto = 'llego' | 'conProblema' | 'noLlego' | 'noSabemos'
const queDecir = (d: Desenlace): Texto =>
  d.tipo === 'hecho' ? (d.bien ? 'llego' : 'conProblema') : d.tipo === 'cerrado' ? 'noLlego' : 'noSabemos'

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Muchas dicen un «No se pudo guardar» fijo, con o sin el motivo abajo: con «no sabemos si llegó», eso invita a repetir lo que quizá ya se guardó.
 * El error que la pantalla enseña por ese guardado se cambia por el motivo. Si medio segundo después no está en la página, se dice aquí.
 */
export function avisarDeGuardados(qc: QueryClient) {
  // Como aviso y no en la franja de arriba: ésa queda detrás de las ventanas, que es donde casi siempre se está guardando.
  let tarda: ReturnType<typeof toast> | undefined
  guardados.subscribe(() => {
    if (guardados.estado().tarda) tarda ??= toast({ title: i18n.t('guardado.tarda'), duration: Infinity })
    else if (tarda) tarda = void tarda.dismiss()
  })
  /** El motivo del que acaba de fallar, mientras su pantalla lo enseña. */
  let reciente: string | undefined
  guardados.alFallar(mensaje => {
    reciente = mensaje
    setTimeout(() => {
      reciente = undefined
      if (!document.body.textContent?.includes(mensaje)) toast({ title: mensaje, variant: 'destructive' })
    }, YA_LO_DIJO_MS)
  })

  corregirAvisos(aviso => {
    const { title, description, variant } = aviso
    const dicho = MOTIVOS.map(motivo => i18n.t(`guardado.${motivo}`)).find(motivo => `${title} ${description}`.includes(motivo))
    // Con algo más que el motivo («Café: …»), la pantalla sabe más que nosotros.
    const nuestro = dicho ? (description === dicho ? dicho : undefined) : variant === 'destructive' ? reciente : undefined
    if (dicho || nuestro) reciente = undefined
    return nuestro ? { ...aviso, title: nuestro, description: undefined } : aviso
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
      variant: texto === 'llego' ? undefined : 'destructive',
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

  let releer: ReturnType<typeof setTimeout> | undefined
  guardados.alSaberse(d => {
    const texto = queDecir(d)
    decir(texto, [...(dichos.get(texto)?.de ?? []), d])
    if (d.tipo === 'cerrado') return
    // Pudo cambiar algo que ya está en pantalla.
    clearTimeout(releer)
    releer = setTimeout(() => ponerAlDia(qc), JUNTOS_MS)
  })
}

function ponerAlDia(qc: QueryClient) {
  // Lo que se está leyendo por primera vez, o ya sin nadie mirando, trae la foto de antes del guardado y TanStack la daría por buena: al terminar
  // cada una se marca otra vez.
  const leyendo = qc.getQueryCache().findAll({ fetchStatus: 'fetching', predicate: q => q.state.data === undefined || !q.isActive() })
  void qc.invalidateQueries()
  for (const q of leyendo) {
    const otraVez = () => setTimeout(() => void qc.invalidateQueries({ queryKey: q.queryKey, exact: true }))
    q.promise?.then(otraVez, otraVez)
  }
}
