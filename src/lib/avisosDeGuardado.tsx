import axios, { type AxiosError } from 'axios'
import i18n from 'i18next'
import { guardados } from '@/api'
import { toast } from '@/hooks/use-toast'
import { getIntlLocale } from '@/utils/i18n-locale'
import type { Desenlace } from './guardadoSeguro'

/** `dichoA`: cuándo se le dijo. */
type Dicho = Desenlace & { dichoA: number }
type Texto = 'porConfirmar' | 'llego' | 'conProblema' | 'noLlego' | 'noSabemos'
const queDecir = (d: Desenlace): Texto | undefined => {
  if (d.tipo === 'hecho') return d.bien ? 'llego' : 'conProblema'
  return ({ 'por-confirmar': 'porConfirmar', cerrado: 'noLlego', 'sin-saber': 'noSabemos' } as const)[d.tipo]
}

/** Mandarlo otra vez tal cual no lo hace dos veces: lleva su llave o la versión que se vio, o dice cómo queda (`outside`). Escrito por la persona no cuenta: ahí las comillas llevan `\`. */
const seRepite = ({ que }: Dicho) => /"(moneyKey|expectedVersion|outside)":/.test(que ?? '')

let olvidar: (que: string) => void = () => undefined
/**
 * La pantalla que lo mandó ya sabe en qué quedó, o lo está diciendo, y en un teléfono el aviso la tapa: se quita lo que sigue en rojo de ESE guardado
 * (el «no sabemos», y el «no llegó» de cuando lo repitió). `que`: el de `queSeMando`. Sólo para lo que lleva su llave o la versión: sin ellas, dos
 * iguales pueden ser dos cosas.
 */
export const yaSeSupo = (que: string | undefined) => void (que && olvidar(que))
/** Cuál fue el que falló. Es `Desenlace.que`, armado igual que en `guardadoSeguro.ts`. */
export function queSeMando(error: unknown): string | undefined {
  const { config } = error as AxiosError
  return (
    config && `${config.method!.toLowerCase()} ${new URL(axios.getUri(config), window.location.origin).href} ${config.data ?? ''}`.trim()
  )
}

/**
 * Los avisos de `guardadoSeguro.ts`, en un solo lugar para todas las pantallas (hz:dffff673:D9).
 *
 * Si una pantalla lleva esperando más de lo normal, dice por qué. Todo lo que se cortó, o que tardó, dice cómo acabó, y sólo se cuenta aquí:
 * nunca se mira si la pantalla ya lo dijo, porque dos avisos verdaderos valen más que ninguno. Dice «sí llegó» y no «se guardó»: el SERVIDOR puede
 * contestar bien y no haber aplicado nada, y eso lo dice su pantalla. No se relee ni se recarga nada por la persona: pisaría lo que está escribiendo.
 * Un «no llegó» se queda hasta que ella lo cierre, o hasta que después de leerlo mande exactamente lo mismo y llegue; un «no sabemos», también, si
 * repetirlo no lo hace dos veces, o hasta que su pantalla sepa en qué quedó (`yaSeSupo`). Lo que digan las pantallas no se toca, y al
 * entrar otra persona, o al cerrar la sesión, se quita lo que se le dijo a la anterior.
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
    const descripcion = texto === 'noSabemos' && de.every(seRepite) ? 'noSabemosSeRepite' : `${texto}Descripcion`
    const pasajero = texto === 'llego' && de.every(d => d.enPantalla) // llegó, y su pantalla ya dijo cómo quedó
    const aviso = toast({
      title: i18n.t(`guardado.${texto}`, { count, hora: [...new Set(horas)].join(', ') }),
      description: pasajero
        ? undefined
        : (count === 1 && 'mensaje' in de[0] && de[0].mensaje) || i18n.t(`guardado.${descripcion}`, { count }),
      // Quedarse sin conexión no es un error.
      variant: ['llego', 'porConfirmar'].includes(texto) ? undefined : 'destructive',
      // Llega solo, minutos después de haber tocado «Guardar»: se queda hasta que la persona lo cierre.
      duration: pasajero ? 10_000 : Infinity,
      fijo: true,
      onOpenChange: abierto => !abierto && dichos.get(texto)?.aviso === aviso && dichos.delete(texto),
    })
    dichos.set(texto, { de, aviso })
  }
  guardados.alEntrarOtra(() => [...dichos.keys()].forEach(texto => decir(texto, [])))

  const agregar = (texto: Texto, d: Dicho) => decir(texto, [...(dichos.get(texto)?.de ?? []).filter(o => o.numero !== d.numero), d])
  const quitar = (texto: Texto, esEl: (d: Dicho) => boolean) => {
    const de = dichos.get(texto)?.de ?? []
    const ya = de.find(esEl)
    const quedan = de.filter(o => o !== ya)
    if (ya) decir(texto, quedan)
    return !!ya
  }
  olvidar = que => (['noSabemos', 'noLlego'] as const).forEach(texto => quitar(texto, d => d.que === que))
  /**
   * Leyó que no llegó y mandó otra vez exactamente lo mismo: lo que se sepa de ese intento lo reemplaza. Uno por cada vez: dos «+10» son dos.
   * Si no se sabía del primero, que el segundo no llegara no dice nada de él: ahí sólo lo reemplaza que llegue, o que tampoco se sepa.
   */
  const reemplaza = (que: string | undefined, desde: number, como: Texto) => {
    const esEl = (d: Dicho) => !!que && d.que === que && d.dichoA <= desde
    const deLaDuda = (como === 'llego' || como === 'noSabemos') && quitar('noSabemos', d => esEl(d) && seRepite(d))
    return quitar('noLlego', esEl) || deLaDuda
  }

  guardados.alGuardarse((que, desde, numero) => {
    if (reemplaza(que, desde, 'llego'))
      agregar('llego', { tipo: 'hecho', bien: true, numero, que, desde, enPantalla: true, dichoA: Date.now() })
  })
  guardados.alSaberse(sabido => {
    quitar('porConfirmar', d => d.numero === sabido.numero)
    const texto = queDecir(sabido)
    if (!texto) return
    reemplaza(sabido.que, sabido.desde, texto)
    agregar(texto, { ...sabido, dichoA: Date.now() })
  })
}
