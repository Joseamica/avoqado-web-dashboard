/**
 * hz:16b4e757:D3 · La clienta usa UNA clase y la persona tiene el panel en dos pestañas. Se recorren TODOS los órdenes posibles de tocar,
 * cambiar de pestaña, llegar al SERVIDOR, contestar, perderse, llegar tarde, recargar, releer la lista, vencer la sesión y que otra persona
 * use un crédito (no unos cuantos escogidos: cada ronda de revisión encontraba otro). En ninguno se descuentan dos, y desde cualquiera se
 * puede terminar en una: nadie se queda atorado.
 *
 * Lo que NO cubre, a propósito: quien manda en una pestaña, se va sin ver en qué acabó, abre la otra ventana ya con uno menos y tampoco lo
 * nota. Eso, para el SERVIDOR, es igual a que la clienta tome dos clases. Ni que en medio alguien regrese el saldo justo al que se vio.
 */
import { AxiosError } from 'axios'
import { expect, it, vi } from 'vitest'
import type { IntentoDeCredito } from '../intentoDeCredito'

type Modulo = typeof import('../intentoDeCredito')
/** `dijo`: lo que contestó el SERVIDOR y todavía va de regreso: «sí», o cuántos quedan si ya no eran los que se vieron. */
type Envio = { intento: IntentoDeCredito; dijo?: 'sí' | number; ok: () => void; no: (status?: number) => void }
/**
 * `quedan`: el número del renglón, el de la última vez que esa pestaña leyó la lista. `visto`: el de la ventana, que es el del renglón al
 * abrirla y sólo lo cambia el SERVIDOR. `sinVer`: en qué acabó lo que mandó, mientras la persona miraba la otra.
 */
type Pestana = {
  m: Modulo
  vive: boolean
  ocupada: boolean
  abierta: boolean
  quedan: number
  visto?: number
  ve?: IntentoDeCredito
  envio?: Envio
  sinVer?: 'se cerró' | 'sigue abierta'
}
type Paso =
  | `${0 | 1} ${'toca' | 'llega' | 'contesta' | 'se pierde' | 'recarga' | 'relee'}`
  | 'mira la otra'
  | 'vence la sesión'
  | 'llega uno huérfano'
  | 'otra persona usa uno'

/**
 * Las dos distracciones, una a la vez:
 * - `número`: no ve ningún aviso, pero si ya no dice «5 restantes» abre el historial de la compra;
 * - `avisos`: nunca nota que el número cambió, pero hace caso de lo que dice la pestaña que tiene enfrente, y no empieza OTRO canje sin ver
 *   en qué acabó el que mandó en la otra (si la ventana se cerró, es que quedó).
 */
type SeFijaEn = 'número' | 'avisos'

const ID = 'redeem:v1:b1'
const pagina = async (): Promise<Modulo> => {
  vi.resetModules()
  return import('../intentoDeCredito')
}
/** Deja correr todas las promesas pendientes, sin reloj. */
const asentar = async () => {
  for (let i = 0; i < 12; i++) await null
}

/** Repite los pasos desde cero. Dice en qué quedó todo (con las llaves renombradas por orden) y qué puede pasar después. */
async function jugar(modulos: Modulo[], pasos: Paso[], seFijaEn: SeFijaEn) {
  localStorage.clear()
  // El SERVIDOR (llaveDeCanjeYAjuste.http.integration.test.ts): cada llave una vez, y sólo sobre el número que enseñaba la pantalla.
  let saldo = 5
  const hechas = new Set<string>()
  const recibe = ({ clave, visto }: IntentoDeCredito): 'sí' | number => {
    if (hechas.has(clave)) return 'sí'
    if (visto !== saldo) return saldo
    saldo--
    hechas.add(clave)
    return 'sí'
  }
  /** Lo que iba en camino cuando la página dejó de esperarlo: puede llegar después. */
  const huerfanos = new Map<string, IntentoDeCredito>()
  const dejarSolo = ({ envio }: Pestana) => envio && envio.dijo === undefined && huerfanos.set(envio.intento.clave, envio.intento)
  // Una vez cada una: repetidas sin fin sólo agregan envíos perdidos iguales.
  let otraPersona = false
  let vencio = false

  const nueva = (m: Modulo): Pestana => (m.olvidarIntentos(), { m, vive: true, ocupada: false, abierta: false, quedan: saldo })
  const pestanas = modulos.map(nueva)
  let mira: 0 | 1 = 0 // la que tiene enfrente quien se fija en los avisos
  let recuerda = saldo // los que quedaban cuando empezó, o cuando lo revisó
  let listo = false // ya sabe que quedó: deja de tocar, pero lo que iba en camino sigue su curso
  /** Abre el historial de la compra: ahí está la verdad. */
  const revisa = () => {
    recuerda = saldo
    listo = hechas.size > 0
  }

  const tocar = (p: Pestana) => {
    if (!p.abierta) {
      Object.assign(p, { abierta: true, visto: p.quedan, ve: p.m.intentoEnDuda(ID) })
      return
    }
    // «4 restantes» y se acordaba de 5. (La ventana de «quedó sin confirmar» no enseña el número.)
    if (seFijaEn === 'número' && !p.ve && p.visto !== recuerda) return revisa()
    p.ocupada = true
    p.m
      .enviarIntento(
        ID,
        p.ve ?? { quantity: 1, reason: '', visto: p.visto! },
        intento =>
          new Promise<void>((ok, no) => {
            const falla = (status?: number) =>
              no(status ? new AxiosError('No', undefined, undefined, null, { status } as never) : new AxiosError('Network Error'))
            p.envio = { intento, ok, no: falla }
          }),
      )
      .then(
        () => {
          if (!p.vive) return
          p.abierta = false // la lista puede no contestar: hasta que relea, el renglón sigue con el de antes
          if (seFijaEn === 'número') return
          if (p === pestanas[mira]) listo = true // «Crédito redimido»
          else p.sinVer = 'se cerró'
        },
        error => {
          if (!p.vive) return
          p.ve = p.m.intentoEnDuda(ID)
          const cambio = error.response?.status === 409
          if (cambio) p.visto = p.envio!.dijo as number // viene en el rechazo
          if (seFijaEn === 'número') return
          if (p !== pestanas[mira]) p.sinVer = 'sigue abierta'
          else if (cambio && !p.ve) revisa() // «ahora quedan 4. No se movió nada; revísalo antes de volver a intentarlo»
        },
      )
      .finally(() => Object.assign(p, { ocupada: false, envio: undefined }))
  }

  for (const paso of pasos) {
    if (paso === 'otra persona usa uno') {
      saldo--
      otraPersona = true
    } else if (paso === 'llega uno huérfano') {
      huerfanos.forEach(recibe)
      huerfanos.clear()
    } else if (paso === 'mira la otra') {
      mira = mira ? 0 : 1
      if (pestanas[mira].sinVer === 'se cerró') listo = true
      pestanas[mira].sinVer = undefined
    } else if (paso === 'vence la sesión') {
      // La sesión es la misma en las dos: lo que no ha llegado se rechaza, y las dos se van a «Iniciar sesión» (al volver leen la lista).
      vencio = true
      for (const p of pestanas) if (p.envio && p.envio.dijo === undefined) p.envio.no(401)
      await asentar()
      if (pestanas.some(p => p.sinVer)) revisa() // ya no puede ver en qué acabó: lo busca en el historial
      for (const p of pestanas) if (!p.ocupada) Object.assign(p, { abierta: false, quedan: saldo, sinVer: undefined })
    } else {
      const n = Number(paso[0])
      const p = pestanas[n]
      const que = paso.slice(2)
      if (que === 'toca') tocar(p)
      else if (que === 'relee') p.quedan = saldo
      else if (que === 'llega') p.envio!.dijo = recibe(p.envio!.intento)
      else if (que === 'contesta') p.envio!.dijo === 'sí' ? p.envio!.ok() : p.envio!.no(409)
      else if (que === 'se pierde') {
        dejarSolo(p)
        p.envio!.no()
      } else {
        // Recargar: la memoria de la página se va.
        dejarSolo(p)
        p.vive = false
        pestanas[n] = nueva(p.m)
      }
    }
    await asentar()
    hechas.forEach(c => huerfanos.delete(c)) // si llega otra vez, el SERVIDOR contesta lo mismo: ya no cambia nada
  }

  const siguientes: Paso[] = []
  if (huerfanos.size) siguientes.push('llega uno huérfano')
  if (!vencio && pestanas.some(p => p.envio && p.envio.dijo === undefined)) siguientes.push('vence la sesión')
  if (!otraPersona) siguientes.push('otra persona usa uno')
  if (seFijaEn === 'avisos' && !listo) siguientes.push('mira la otra')
  pestanas.forEach((p, i) => {
    const n = i as 0 | 1
    const otra = pestanas[1 - i]
    const sabeEnQueAcabo = !otra.ocupada && !otra.sinVer
    if (p.envio) siguientes.push(`${n} se pierde`, p.envio.dijo === undefined ? `${n} llega` : `${n} contesta`)
    if (!p.abierta && p.quedan !== saldo) siguientes.push(`${n} relee`) // con la ventana abierta el renglón no cuenta: da igual cuándo
    if (listo) return
    if (p.ocupada) siguientes.push(`${n} recarga`)
    // Abrir la ventana no mueve nada, y terminar el que «quedó sin confirmar» no es empezar otro.
    else if (seFijaEn === 'número' || (mira === i && (!p.abierta || p.ve || sabeEnQueAcabo))) siguientes.push(`${n} toca`)
  })
  // Las dos pestañas son iguales: «la 0 espera y la 1 recargó» es el mismo caso que al revés.
  const foto = (orden: Pestana[]) => {
    const nombres = new Map<string, number>()
    const llave = (i?: IntentoDeCredito) => {
      if (!i) return '-'
      if (!nombres.has(i.clave)) nombres.set(i.clave, nombres.size)
      return `${nombres.get(i.clave)}${hechas.has(i.clave) ? '✓' : ''}/${i.visto}`
    }
    const deCada = orden.map(p => [p.ocupada, p.abierta && [llave(p.ve), p.visto], p.quedan, llave(p.envio?.intento), p.envio?.dijo, p.sinVer])
    const enfrente = seFijaEn === 'avisos' && orden.indexOf(pestanas[mira])
    const pendiente = llave(orden[0].m.intentoEnDuda(ID)) // el mismo para las dos: está en el navegador
    const enCamino = [...huerfanos.values()].map(llave).sort()
    const seAcuerdaDe = seFijaEn === 'número' && recuerda
    return JSON.stringify([deCada, enfrente, pendiente, enCamino, saldo, hechas.size, otraPersona, vencio, seAcuerdaDe, listo])
  }
  const estado = [foto(pestanas), foto([...pestanas].reverse())].sort()[0]
  return { estado, siguientes, descontadas: hechas.size }
}

it.each<SeFijaEn>(['número', 'avisos'])(
  'dos pestañas, todos los órdenes posibles, quien sólo se fija en: %s',
  async seFijaEn => {
    // El de `src/test/setup.ts` no guarda nada, y el de jsdom es lento para miles de repeticiones.
    const cajon = new Map<string, string>()
    const almacen = {
      getItem: (k: string) => cajon.get(k) ?? null,
      setItem: (k: string, v: string) => cajon.set(k, v),
      removeItem: (k: string) => cajon.delete(k),
      clear: () => cajon.clear(),
    }
    Object.defineProperty(window, 'localStorage', { value: almacen, configurable: true })
    const modulos = [await pagina(), await pagina()]
    /** De cada situación: desde cuáles se llega a ella, y cómo se llegó la primera vez. */
    const vistos = new Map<string, { desde: string[]; pasos: Paso[] }>()
    const conUna: string[] = []
    const porRevisar: { pasos: Paso[]; anterior?: string }[] = [{ pasos: [] }]
    for (let i = 0; i < porRevisar.length; i++) {
      const { pasos, anterior } = porRevisar[i]
      if (i % 500 === 0) await new Promise(r => setImmediate(r)) // todo lo demás son promesas: sin esto, el tope de tiempo nunca corre
      const { estado, siguientes, descontadas } = await jugar(modulos, pasos, seFijaEn)
      if (descontadas > 1) expect.fail(`Se descontaron ${descontadas}: ${pasos.join(' → ')}`)
      const ya = vistos.get(estado)
      if (ya) {
        ya.desde.push(anterior!)
        continue
      }
      vistos.set(estado, { desde: anterior === undefined ? [] : [anterior], pasos })
      if (descontadas === 1) conUna.push(estado)
      for (const s of siguientes) porRevisar.push({ pasos: [...pasos, s], anterior: estado })
    }
    if (process.env.CUANTAS) console.log(`${seFijaEn}: ${vistos.size} situaciones`)
    // Hacia atrás desde las que ya descontaron una: la que falte es una sin salida.
    const conSalida = new Set(conUna)
    for (const estado of conSalida) for (const d of vistos.get(estado)!.desde) conSalida.add(d)
    const atorada = [...vistos].find(([estado]) => !conSalida.has(estado))
    expect(atorada?.[1].pasos.join(' → '), 'aquí ya no se puede registrar la clase').toBeUndefined()
    // Que de verdad recorrió: si un cambio deja la prueba sin caminos, esto lo dice.
    expect(vistos.size).toBeGreaterThan(1000)
  },
  60_000,
)
