/**
 * hz:16b4e757:D3 · La clienta usa UNA clase y la persona tiene el panel en dos pestañas: toca donde sea hasta que alguna le diga que ya
 * quedó. Se recorren TODOS los órdenes posibles de tocar, llegar al SERVIDOR, contestar, perderse, vencer la sesión, recargar y cerrar la
 * ventana (no unos cuantos escogidos: cada ronda de revisión encontraba otro). En ninguno se descuentan dos.
 */
import { AxiosError } from 'axios'
import { expect, it, vi } from 'vitest'
import type { IntentoDeCredito } from '../intentoDeCredito'

type Modulo = typeof import('../intentoDeCredito')
type Envio = { clave: string; ok: () => void; no: (status?: number) => void }
type Pestana = { m: Modulo; vive: boolean; ocupada: boolean; abierta: boolean; ve?: IntentoDeCredito; envio?: Envio }
type Paso = `${0 | 1} ${'toca' | 'llega' | 'contesta' | 'se pierde' | 'recarga' | 'cierra'}` | 'vence la sesión' | 'llega uno huérfano'

const ID = 'redeem:v1:b1'
const pagina = async (): Promise<Modulo> => {
  vi.resetModules()
  return import('../intentoDeCredito')
}
/** Deja correr todas las promesas pendientes, sin reloj. */
const asentar = async () => {
  for (let i = 0; i < 40; i++) await null
}

/** Repite los pasos desde cero. Dice en qué quedó todo (con las llaves renombradas por orden) y qué puede pasar después. */
async function jugar(modulos: Modulo[], pasos: Paso[]) {
  localStorage.clear()
  const aplicadas = new Set<string>()
  /** Lo que iba en camino de una página que ya no está: puede llegar después. */
  const huerfanos = new Set<string>()
  let listo = false // alguna ventana ya le dijo que quedó: deja de tocar, pero lo que iba en camino sigue su curso
  const pestanas: Pestana[] = modulos.map(m => (m.olvidarIntentos(), { m, vive: true, ocupada: false, abierta: false }))

  // El candado del navegador: uno a la vez por nombre, y la pestaña que se va suelta el suyo y pierde su turno.
  let fila: Promise<unknown> = Promise.resolve()
  let quien = pestanas[0]
  const seVa = new Map<Pestana, () => void>()
  const locks = {
    request: (nombre: string, _opciones: LockOptions, f: () => Promise<void>) => {
      expect(nombre).toContain(ID) // uno por saldo: el paquete de otra clienta no espera a éste
      const p = quien
      const ida = new Promise<void>(r => seVa.set(p, r))
      const turno = fila.then(() => (p.vive ? Promise.race([f(), ida]) : undefined))
      fila = turno.catch(() => {})
      return turno
    },
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })

  const tocar = (p: Pestana) => {
    if (!p.abierta) {
      p.abierta = true
      p.ve = p.m.intentoEnDuda(ID)
      return
    }
    p.ocupada = true
    quien = p
    p.m
      .enviarIntento(ID, p.ve ?? { quantity: 1, reason: '' }, i => {
        return new Promise<void>((ok, no) => {
          const falla = (status?: number) =>
            no(status ? new AxiosError('No', undefined, undefined, null, { status } as never) : new AxiosError('Network Error'))
          p.envio = { clave: i.clave, ok, no: falla }
        })
      })
      .then(
        () => p.vive && (listo = true), // «Crédito redimido»
        error => {
          if (!p.vive) return
          p.ve = p.m.intentoEnDuda(ID)
          if (p.ve || error.response) return // «quedó sin confirmar», o un «no» claro: sigue tocando
          // «Ya no estaba pendiente, revisa cuántos quedan»: la ventana se cierra y lo revisa.
          p.abierta = false
          listo ||= aplicadas.size > 0
        },
      )
      .finally(() => Object.assign(p, { ocupada: false, envio: undefined }))
  }

  for (const paso of pasos) {
    if (paso === 'llega uno huérfano') huerfanos.forEach(c => aplicadas.add(c))
    else if (paso === 'vence la sesión') {
      // La sesión es la misma en las dos: lo que no ha llegado se rechaza, y las dos se van a «Iniciar sesión».
      for (const p of pestanas) if (p.envio && !aplicadas.has(p.envio.clave)) p.envio.no(401)
      await asentar()
      for (const p of pestanas) if (!p.ocupada) p.abierta = false
    } else {
      const n = Number(paso[0])
      const p = pestanas[n]
      const que = paso.slice(2)
      if (que === 'toca') tocar(p)
      else if (que === 'cierra') p.abierta = false
      else if (que === 'llega') aplicadas.add(p.envio!.clave)
      else if (que === 'contesta') p.envio!.ok()
      else if (que === 'se pierde') p.envio!.no()
      else {
        // Recargar: la memoria se va y el navegador suelta su candado.
        if (p.envio) huerfanos.add(p.envio.clave)
        p.vive = false
        seVa.get(p)?.()
        p.m.olvidarIntentos()
        pestanas[n] = { m: p.m, vive: true, ocupada: false, abierta: false }
      }
    }
    await asentar()
    aplicadas.forEach(c => huerfanos.delete(c))
  }

  const siguientes: Paso[] = []
  if (huerfanos.size) siguientes.push('llega uno huérfano')
  if (pestanas.some(p => p.envio)) siguientes.push('vence la sesión')
  pestanas.forEach((p, i) => {
    const n = i as 0 | 1
    if (p.envio) siguientes.push(`${n} se pierde`, aplicadas.has(p.envio.clave) ? `${n} contesta` : `${n} llega`)
    if (listo) return
    siguientes.push(p.ocupada ? `${n} recarga` : `${n} toca`)
    if (p.abierta && !p.ocupada) siguientes.push(`${n} cierra`)
  })
  const nombres = new Map<string, number>()
  const llave = (c?: string) => (c ? (nombres.get(c) ?? (nombres.set(c, nombres.size), nombres.size - 1)) : '-')
  const estado = JSON.stringify([
    pestanas.map(p => [p.ocupada, p.abierta, llave(p.ve?.clave), llave(p.envio?.clave), llave(p.m.intentoEnDuda(ID)?.clave)]),
    [...huerfanos].map(llave),
    [...aplicadas].map(llave),
    listo,
  ])
  return { estado, siguientes, descontadas: aplicadas.size }
}

it('dos pestañas, todos los órdenes posibles: una clase nunca descuenta dos', async () => {
  // El de `src/test/setup.ts` no guarda nada: aquí hace falta el del navegador (jsdom).
  Object.defineProperty(window, 'localStorage', { value: jsdom.window.localStorage, configurable: true })
  const modulos = [await pagina(), await pagina()]
  const vistos = new Set<string>()
  const porRevisar: Paso[][] = [[]]
  for (let pasos = porRevisar.shift(); pasos; pasos = porRevisar.shift()) {
    await new Promise(r => setImmediate(r)) // todo lo demás son promesas: sin esto, el tope de tiempo de la prueba nunca corre
    const { estado, siguientes, descontadas } = await jugar(modulos, pasos)
    expect(descontadas, pasos.join(' → ')).toBeLessThanOrEqual(1)
    if (vistos.has(estado)) continue
    vistos.add(estado)
    for (const s of siguientes) porRevisar.push([...pasos, s])
  }
  // Que de verdad recorrió: si un cambio deja la prueba sin caminos, esto lo dice.
  expect(vistos.size).toBeGreaterThan(100)
}, 60_000)
