import i18n from 'i18next'
import { guardados } from '@/api'
import { toast } from '@/hooks/use-toast'
import { getIntlLocale } from '@/utils/i18n-locale'
import type { Desenlace } from './guardadoSeguro'

/** `dichoA`: cuándo se le dijo. */
type Dicho = Desenlace & { dichoA: number }
type Texto = 'porConfirmar' | 'llego' | 'listo' | 'conProblema' | 'noLlego' | 'noSabemos'
const queDecir = (d: Desenlace): Texto | undefined => {
  if (d.tipo === 'hecho') return d.bien ? (d.enPantalla ? 'listo' : 'llego') : 'conProblema'
  return ({ 'por-confirmar': 'porConfirmar', cerrado: 'noLlego', 'sin-saber': 'noSabemos', olvidado: undefined } as const)[d.tipo]
}

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Si una pantalla lleva esperando más de lo normal, dice por qué. De lo que quedó de antes de recargar hay UN aviso que se queda, y al saberse se cambia
 * por lo que pasó. No se relee ni se recarga nada por ella: pisaría lo que ya está escribiendo. Nunca se mira si la pantalla ya lo dijo: dos avisos
 * verdaderos valen más que ninguno. Un «no llegó» sólo se quita solo si después de leerlo guardó exactamente lo mismo; si no, lo cierra la persona. Lo que
 * digan las pantallas no se toca, y al entrar otra persona, o al cerrar la sesión, se quita lo que se le dijo a la anterior.
 */
export function avisarDeGuardados() {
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
    const aviso = toast({
      title: i18n.t(`guardado.${texto}`, { count, hora: [...new Set(horas)].join(', ') }),
      description:
        (count === 1 && 'mensaje' in de[0] && de[0].mensaje) ||
        (texto === 'listo' ? undefined : i18n.t(`guardado.${texto}Descripcion`, { count })),
      // Quedarse sin conexión no es un error.
      variant: ['llego', 'listo', 'porConfirmar'].includes(texto) ? undefined : 'destructive',
      // Llega solo, minutos después de haber tocado «Guardar»: se queda hasta que la persona lo cierre. Si salió bien y su pantalla lo sabe, no hace falta.
      duration: texto === 'listo' ? 10_000 : Infinity,
      fijo: true,
      onOpenChange: abierto => !abierto && dichos.get(texto)?.aviso === aviso && dichos.delete(texto),
    })
    dichos.set(texto, { de, aviso })
  }
  guardados.alEntrarOtra(() => [...dichos.keys()].forEach(texto => decir(texto, [])))

  /** Los que acaban de no llegar, en un corte corto: ya lo dijo su pantalla. */
  let seguidos: Dicho[] = []
  // Uno por cada vez: dos ajustes iguales a propósito son dos.
  guardados.alGuardarse((que, desde) => {
    const noLlegaron = dichos.get('noLlego')?.de ?? []
    const ya = [...noLlegaron, ...seguidos].find(d => d.que === que && d.dichoA <= desde)
    seguidos = seguidos.filter(d => d !== ya)
    if (ya && noLlegaron.includes(ya)) decir('noLlego', noLlegaron.filter(d => d !== ya))
  })
  guardados.alSaberse(sabido => {
    const d = { ...sabido, dichoA: Date.now() }
    const dudas = dichos.get('porConfirmar')?.de ?? []
    const siguen = dudas.filter(o => o.numero !== d.numero)
    if (siguen.length < dudas.length) decir('porConfirmar', siguen)
    const texto = queDecir(d)
    if (!texto) return
    let nuevos = [d]
    if (texto === 'noLlego' && d.enPantalla === 'pronto') {
      // Uno solo ya lo dijo su pantalla. De varios seguidos sólo caben dos avisos: aquí se dice cuántos fueron.
      nuevos = seguidos = [...seguidos.filter(o => d.dichoA - o.dichoA < 10_000), d]
      if (seguidos.length < 2) return
    }
    decir(texto, [...(dichos.get(texto)?.de ?? []).filter(o => !nuevos.includes(o)), ...nuevos])
  })
}
