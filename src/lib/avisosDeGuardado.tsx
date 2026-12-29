import type { QueryClient } from '@tanstack/react-query'
import i18n from 'i18next'
import { guardados } from '@/api'
import { toast } from '@/hooks/use-toast'
import { AUTH_STATUS_QUERY_KEY } from '@/services/auth.service'
import { getIntlLocale } from '@/utils/i18n-locale'
import type { Desenlace } from './guardadoSeguro'

/** `dichoA`: cuándo se le dijo. */
type Dicho = Desenlace & { dichoA: number }
type Texto = 'porConfirmar' | 'llego' | 'conProblema' | 'noLlego' | 'noSabemos'
const queDecir = (d: Desenlace): Texto | undefined => {
  if (d.tipo === 'hecho') return d.bien ? 'llego' : 'conProblema'
  return ({ 'por-confirmar': 'porConfirmar', cerrado: 'noLlego', 'sin-saber': 'noSabemos', olvidado: undefined } as const)[d.tipo]
}

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Si una pantalla lleva esperando más de lo normal, dice por qué. Todo lo que se cortó, o que tardó, dice cómo acabó, y sólo se cuenta aquí:
 * nunca se mira si la pantalla ya lo dijo, porque dos avisos verdaderos valen más que ninguno. Dice «sí llegó» y no «se guardó»: el SERVIDOR puede
 * contestar bien y no haber aplicado nada, y eso lo dice su pantalla. No se relee ni se recarga nada por la persona: pisaría lo que está escribiendo.
 * Un «no llegó» se queda hasta que ella lo cierre, o hasta que después de leerlo mande exactamente lo mismo y llegue. Lo que digan las pantallas no se
 * toca, y al entrar otra persona, o al cerrar la sesión, se quita lo que se le dijo a la anterior.
 */
export function avisarDeGuardados(queryClient: QueryClient) {
  // Como aviso y no en la franja de arriba: ésa queda detrás de las ventanas, que es donde casi siempre se está guardando.
  let tarda: ReturnType<typeof toast> | undefined
  guardados.subscribe(() => {
    if (guardados.estado().tarda) {
      tarda ??= toast({ title: i18n.t('guardado.tarda'), description: i18n.t('guardado.tardaPorque'), duration: Infinity, fijo: true })
    } else if (tarda) tarda = void tarda.dismiss()
  })
  guardados.alFallar(mensaje => void toast({ title: mensaje, variant: 'destructive' }))

  /** Uno por cada cosa que decir, con todos los guardados de los que habla: tres que sí llegaron no tapan al que no. */
  const dichos = new Map<Texto, { de: Dicho[]; aviso: ReturnType<typeof toast> }>()
  const decir = (texto: Texto, de: Dicho[]) => {
    const antes = dichos.get(texto)
    dichos.delete(texto)
    antes?.aviso.dismiss()
    if (de.length === 0) return
    // La hora dice cuál: mientras tanto la persona pudo guardar otras cosas.
    const horas = de.map(d => new Date(d.desde).toLocaleTimeString(getIntlLocale(i18n.language), { hour: 'numeric', minute: '2-digit' }))
    const count = de.length
    const pasajero = texto === 'llego' && de.every(d => d.enPantalla) // llegó, y su pantalla ya dijo cómo quedó
    const aviso = toast({
      title: i18n.t(`guardado.${texto}`, { count, hora: [...new Set(horas)].join(', ') }),
      description: pasajero
        ? undefined
        : (count === 1 && 'mensaje' in de[0] && de[0].mensaje) || i18n.t(`guardado.${texto}Descripcion`, { count }),
      // Quedarse sin conexión no es un error.
      variant: ['llego', 'porConfirmar'].includes(texto) ? undefined : 'destructive',
      // Llega solo, minutos después de haber tocado «Guardar»: se queda hasta que la persona lo cierre.
      duration: pasajero ? 10_000 : Infinity,
      fijo: true,
      onOpenChange: abierto => !abierto && dichos.get(texto)?.aviso === aviso && dichos.delete(texto),
    })
    dichos.set(texto, { de, aviso })
  }
  guardados.alEntrarOtra(enOtraPestana => {
    ;[...dichos.keys()].forEach(texto => decir(texto, []))
    // Aquí sigue la pantalla de la anterior, quizá en «Guardando…», y esa respuesta ya no se le va a dar: el panel vuelve a preguntar quién está.
    if (enOtraPestana) void queryClient.invalidateQueries({ queryKey: AUTH_STATUS_QUERY_KEY })
  })

  const agregar = (texto: Texto, d: Dicho) => decir(texto, [...(dichos.get(texto)?.de ?? []).filter(o => o.numero !== d.numero), d])
  const quitar = (texto: Texto, esEl: (d: Dicho) => boolean) => {
    const de = dichos.get(texto)?.de ?? []
    const ya = de.find(esEl)
    const quedan = de.filter(o => o !== ya)
    if (ya) decir(texto, quedan)
    return !!ya
  }
  /** Leyó que no llegó y mandó otra vez exactamente lo mismo: lo que se sepa de ese intento lo reemplaza. Uno por cada vez: dos «+10» son dos. */
  const reemplaza = (que: string | undefined, desde: number) => quitar('noLlego', d => !!que && d.que === que && d.dichoA <= desde)

  guardados.alGuardarse((que, desde, numero) => {
    if (reemplaza(que, desde)) agregar('llego', { tipo: 'hecho', bien: true, numero, que, desde, enPantalla: true, dichoA: Date.now() })
  })
  guardados.alSaberse(sabido => {
    quitar('porConfirmar', d => d.numero === sabido.numero)
    const texto = queDecir(sabido)
    if (!texto) return
    reemplaza(sabido.que, sabido.desde)
    agregar(texto, { ...sabido, dichoA: Date.now() })
  })
}
