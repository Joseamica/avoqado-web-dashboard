/**
 * hz:dffff673:D9 — si se pierde la respuesta de un guardado, el panel pregunta si llegó y dice la verdad; nunca lo manda después por su cuenta. Aquí el SERVIDOR es de mentira pero hace lo
 * que hace el de verdad (`envioUnico.middleware.ts`): aparta cada número, contesta lo ya contestado y cierra los que no llegaron. Lo que se cuenta
 * al final de cada caso es `servidor.hechas`: cuántas veces se guardó de verdad.
 */
import axios, { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import i18n from 'i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearGuardadoSeguro, type Desenlace } from '../guardadoSeguro'
import { guardadoSinConfirmar } from '../sinRespuestaClara'

const DESCUENTOS = '/api/v1/dashboard/venues/v1/discounts'
const ESTADO = '/api/v1/dashboard/auth/status'
const CERRAR = '/api/v1/dashboard/envios/cerrar'
type Paso =
  | 'bien'
  | 'se-traga'
  | 'pierde-la-respuesta'
  | 'no-llega'
  | 'se-cuelga-y-lo-hace'
  | 'se-corta-y-sigue-haciendolo'
  | 'html-502'
  | 'html-403'
  | 'va-en-camino'
  | 'atorada'
  | 'en-la-puerta'
  | 'demasiadas'

class Servidor {
  hechas: string[] = []
  recibidas: Array<{ url: string; numero?: string; timeout?: number; unaVez: boolean }> = []
  numeros = new Map<string, { estado: 'hecho' | 'en-curso' | 'cerrado'; status: number; data: string }>()
  guion: Paso[] = []
  red = true
  sesion: string | null = 'sesion-a'
  apagado = false // `ENVIO_UNICO=off`: ya no ofrece números, pero sigue diciendo de quién es la sesión
  contesta = 201
  lecturas = 200
  vencida = false // la sesión venció: 401 a todo, sin huella
  noDejaPreguntar = false // un intermediario tampoco deja pasar la pregunta
  soloLectura = false // «Ver como»: 403 del propio SERVIDOR a todo lo que no sea leer
  anterior = false // una versión que no conoce ni los números ni `/una-vez`
  tarda = 10 // ms que tarda en llegar cada respuesta
  terminar: Array<() => void> = []
  puerta = new Set<string>() // llegaron y todavía revisa su sesión: no los cierra

  mandar = (config: InternalAxiosRequestConfig): Promise<any> =>
    new Promise((ok, mal) => {
      const unaVez = config.url!.includes('/dashboard/una-vez/')
      const url = config.url!.replace('/una-vez/', '/')
      const llave = AxiosHeaders.from(config.headers).get('Idempotency-Key') as string | undefined
      const [, numero = llave, huella] = /^(envio_[0-9a-f-]+)(?:_(.+))?$/.exec(llave ?? '') ?? []
      const sinRed = () => mal(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config))
      const responder = (status: number, data: string, estado?: string, tipo = 'application/json') => {
        const headers: Record<string, string> = { 'content-type': tipo }
        const deQuien = /\/auth\/(?!status)/.test(url) || (url === ESTADO && !this.sesion) ? '1' : this.sesion // entrar y salir no dicen quién es
        if (deQuien && !this.anterior && tipo === 'application/json') headers['x-envio-unico'] = (this.apagado ? 'off_' : '') + deQuien
        if (estado) headers['x-envio-estado'] = estado
        const response = { status, statusText: '', headers, config, data, request: {} }
        const vale = config.validateStatus ? config.validateStatus(status) : true
        setTimeout(
          () => (vale ? ok(response) : mal(new AxiosError(`status ${status}`, 'ERR_BAD_REQUEST', config, {}, response as any))),
          this.tarda,
        )
      }
      if (!this.red) return void setTimeout(sinRed, 10)
      this.recibidas.push({ url, numero, timeout: config.timeout, unaVez })
      if (this.vencida) {
        const response = { status: 401, statusText: '', headers: { 'x-envio-unico': '1' }, config, data: '{"message":"Sesión vencida"}' }
        const vale = config.validateStatus?.(401)
        return void setTimeout(() => (vale ? ok(response) : mal(new AxiosError('401', 'ERR_BAD_REQUEST', config, {}, response as any))), 10)
      }
      if (this.soloLectura && config.method !== 'get') return responder(403, '{"message":"Sólo lectura"}')
      if (this.anterior && unaVez) return responder(404, 'Cannot POST', undefined, 'text/html')

      if (url === CERRAR) {
        if (this.anterior) return responder(404, '{"message":"Not found"}')
        if (this.noDejaPreguntar) return responder(403, '<html>Blocked</html>', undefined, 'text/html')
        const n = this.numeros.get(numero!)
        if (this.puerta.has(numero!)) return responder(409, '{"message":"x"}', 'en-curso')
        if (!n) this.numeros.set(numero!, { estado: 'cerrado', status: 0, data: '' })
        if (n?.estado === 'hecho') return responder(n.status, n.data, 'hecho')
        const estado = n?.estado ?? 'cerrado'
        return responder(409, '{"message":"x"}', estado)
      }
      if (url === ESTADO) return responder(200, `{"authenticated":${!!this.sesion},"user":null}`)
      if (config.method === 'get') return responder(this.lecturas, '[]')

      const paso = this.guion.shift() ?? 'bien'
      if (paso === 'no-llega') return void setTimeout(sinRed, 10)
      if (paso === 'se-traga') {
        return void setTimeout(() => mal(new AxiosError('timeout', AxiosError.ECONNABORTED, config)), config.timeout || 1e9)
      }
      if (huella && !this.sesion?.startsWith(huella)) return responder(409, '{"message":"x"}', 'ajeno') // «sesion-a» es la persona; lo demás, su sucursal
      const ya = unaVez && this.numeros.get(numero!)
      if (ya) return ya.estado === 'hecho' ? responder(ya.status, ya.data, 'hecho') : responder(409, '{"message":"x"}', ya.estado)
      if (paso === 'html-502') return responder(502, '<html>Bad gateway</html>', undefined, 'text/html')
      if (paso === 'html-403') return responder(403, '<html>Blocked</html>', undefined, 'text/html')
      const hacer = () => {
        this.hechas.push(`${config.method} ${url} ${config.data ?? ''}`.trim())
        const data =
          this.contesta === 207
            ? '{"success":false}'
            : this.contesta < 400
              ? `{"id":${this.hechas.length}}`
              : '{"message":"Ese nombre ya existe"}'
        if (numero) this.numeros.set(numero, { estado: 'hecho', status: this.contesta, data })
        return data
      }
      if (paso === 'se-corta-y-sigue-haciendolo' || paso === 'se-cuelga-y-lo-hace') {
        this.numeros.set(numero!, { estado: 'en-curso', status: 0, data: '' })
        this.terminar.push(hacer)
        if (paso === 'se-corta-y-sigue-haciendolo') return void setTimeout(sinRed, 10)
        return void setTimeout(() => mal(new AxiosError('timeout', AxiosError.ECONNABORTED, config)), config.timeout || 1e9)
      }
      if (paso === 'va-en-camino') {
        const conQueSalio = this.sesion
        return void setTimeout(() => {
          const ahora = this.sesion
          this.sesion = conQueSalio
          responder(this.contesta, hacer(), 'nuevo')
          this.sesion = ahora
        }, 12_000) // tarda 12 s en llegar, y contesta con la sesión que traía
      }
      if (paso === 'en-la-puerta') {
        this.puerta.add(numero!)
        this.terminar.push(() => (this.puerta.delete(numero!), hacer()))
        return void setTimeout(sinRed, 10)
      }
      if (paso === 'demasiadas') return responder(429, '{"message":"Demasiadas peticiones"}')
      if (paso === 'atorada') {
        setTimeout(() => mal(new AxiosError('timeout', AxiosError.ECONNABORTED, config)), config.timeout || 1e9)
        return void setTimeout(
          () =>
            this.numeros.get(numero!)?.estado === 'cerrado' ? responder(409, '{}', 'cerrado') : responder(this.contesta, hacer(), 'nuevo'),
          25_000,
        )
      }
      const data = hacer()
      if (paso === 'pierde-la-respuesta') return void setTimeout(sinRed, 10)
      responder(this.contesta, data, numero && !this.anterior ? 'nuevo' : undefined)
    })
}

let servidor: Servidor
let seguro: ReturnType<typeof crearGuardadoSeguro>
let api: ReturnType<typeof axios.create>
let sabidos: Desenlace[]
let dudas: Desenlace[]
let fallas: unknown[]
let alcanzable: ReturnType<typeof vi.fn<(si: boolean) => void>>
let sinSesion: ReturnType<typeof vi.fn<(r: AxiosResponse) => void>>
let abiertos = 0
let vivo = 0
/** Los del navegador (`navigator.locks`): los comparten las pestañas, y los de una página se sueltan cuando muere. */
const ponerCandados = (hay = true) => {
  const colas = new Map<string, Promise<unknown>>()
  const request = (nombre: string, fn: () => Promise<unknown>) => {
    const mio = (colas.get(nombre) ?? Promise.resolve()).then(fn)
    colas.set(
      nombre,
      mio.catch(() => undefined),
    )
    return mio
  }
  Object.defineProperty(navigator, 'locks', { configurable: true, value: hay ? { request } : undefined })
}

const abrirPanel = ({ otraPestana = false } = {}) => {
  const suyos: Desenlace[] = (sabidos = [])
  const susDudas: Desenlace[] = (dudas = [])
  const susFallas: unknown[] = (fallas = [])
  alcanzable = vi.fn()
  sinSesion = vi.fn()
  if (!otraPestana) {
    vivo = ++abiertos // al recargar, lo que hacía la página anterior muere con ella
    ponerCandados()
  }
  const yo = vivo
  seguro = crearGuardadoSeguro({
    mandar: config => (yo === vivo ? servidor.mandar(config) : new Promise(() => undefined)),
    base: { withCredentials: true },
    traeProteccion: config => !!AxiosHeaders.from(config.headers).get('Idempotency-Key'),
    alcanzable,
    sinSesion,
  })
  seguro.alSaberse(d => (d.tipo === 'por-confirmar' ? susDudas : suyos).push(d))
  seguro.alFallar(m => susFallas.push(m))
  api = axios.create({ adapter: seguro.adaptador })
  seguro.alEntrarOtra(enOtraPestana => enOtraPestana && void api.get(ESTADO).catch(() => undefined)) // como `avisarDeGuardados`
}
/** La promesa, sin que un rechazo se quede suelto mientras corre el reloj. */
const siguiendo = <T>(p: Promise<T>) => {
  const v: { valor?: T; error?: any; lista: boolean } = { lista: false }
  p.then(
    valor => Object.assign(v, { valor, lista: true }),
    error => Object.assign(v, { error, lista: true }),
  )
  return v
}
const NADA = { tarda: false, pendiente: false }
const ultima = () => servidor.recibidas[servidor.recibidas.length - 1]
const pasan = (segundos: number) => vi.advanceTimersByTimeAsync(segundos * 1000)
const crear = (nombre = 'A', url = DESCUENTOS) => siguiendo(api.post(url, { nombre }))
const producto = (id: string) => `/api/v1/dashboard/venues/v1/products/${id}`
const precio = (price: number, id = 'p1') => siguiendo(api.put(producto(id), { price }))
const guardado = (price: number, id = 'p1') => `put ${producto(id)} {"price":${price}}`
const preguntas = () => servidor.recibidas.filter(r => r.url === CERRAR).length
/** El de `src/test/setup.ts` no guarda nada. */
const ponerAlmacen = (deja = true) => {
  const guardado = new Map<string, string>()
  const almacen = () => {
    if (!deja) throw new Error('SecurityError')
    return guardado
  }
  vi.mocked(localStorage.getItem).mockImplementation(k => almacen().get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void almacen().set(k, v))
  vi.mocked(localStorage.removeItem).mockImplementation(k => void almacen().delete(k))
}
/** Otra pestaña de este navegador: es otro panel, con las mismas cookies y el mismo almacén. */
const otraPestana = () => {
  const mio = sessionStorage.getItem('guardados-pendientes')
  sessionStorage.clear() // cada pestaña trae el suyo
  const otra = crearGuardadoSeguro({
    mandar: servidor.mandar,
    base: {},
    traeProteccion: () => false,
    alcanzable: vi.fn(),
    sinSesion: vi.fn(),
  })
  if (mio) sessionStorage.setItem('guardados-pendientes', mio)
  return axios.create({ adapter: otra.adaptador })
}
/** El aviso del navegador a las demás pestañas: cambió el almacén. */
const avisar = () =>
  window.dispatchEvent(new StorageEvent('storage', { key: 'quien-esta', newValue: localStorage.getItem('quien-esta') as string }))
const enOtraPestana = async (quien: string | null, { avisa = true } = {}) => {
  servidor.sesion = quien
  void otraPestana().get(ESTADO)
  await pasan(0.02)
  if (avisa) avisar()
  await pasan(0.02)
}
const leer = () => void api.get('/api/v1/dashboard/venues/v1').catch(() => undefined)

beforeEach(async () => {
  vi.useFakeTimers()
  sessionStorage.clear()
  ponerAlmacen()
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  servidor = new Servidor()
  abrirPanel()
  const primera = api.get('/api/v1/dashboard/venues/v1') // trae el aviso y la huella de la sesión
  await pasan(1)
  await primera
})
afterEach(() => vi.useRealTimers())

describe('cuando todo va bien', () => {
  it('sale una vez, con su número, y la pantalla recibe lo de siempre', async () => {
    const g = crear()
    await pasan(1)
    expect(g.valor).toMatchObject({ status: 201, data: { id: 1 } })
    expect(ultima().numero).toMatch(/^envio_[0-9a-f-]{36}$/)
    expect(ultima().unaVez).toBe(true)
    expect([servidor.hechas.length, seguro.estado(), sessionStorage.length]).toEqual([1, NADA, 0])
  })

  it('dos toques son dos números, aunque manden lo mismo', async () => {
    crear()
    crear()
    await pasan(1)
    expect(servidor.hechas).toHaveLength(2)
  })

  it('dice qué se guardó y desde cuándo se pidió; un rechazo, no', async () => {
    const guardadas: unknown[] = []
    seguro.alGuardarse((que, desde) => guardadas.push([que, desde]))
    const que = (n: number) => `put ${window.location.origin}${producto('p1')} {"price":${n}}`
    const inicio = Date.now()
    precio(11)
    await pasan(1)
    servidor.contesta = 400
    precio(12)
    await pasan(1)
    expect(guardadas).toEqual([[que(11), inicio]])
    servidor.guion = ['no-llega', 'no-llega']
    precio(13)
    await pasan(5)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado', que: que(13) }])
  })

  // Codex código r13 #5: el mes va en los parámetros, y al generar diciembre se quitaba el aviso de noviembre.
  // Codex código r14 #2: por los dos caminos quitaba dos «no llegó», y sólo se había hecho uno.
  it('🔴 si el panel va a decir que sí llegó, lo dice una sola vez y por un solo camino', async () => {
    const guardadas: string[] = []
    seguro.alGuardarse(que => guardadas.push(que))
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(5)
    expect([sabidos.length, guardadas]).toEqual([1, []])
  })

  it('🔴 lo que va en los parámetros también es parte de lo que se guardó', async () => {
    const guardadas: string[] = []
    seguro.alGuardarse(que => guardadas.push(que))
    for (const month of [11, 12]) void api.post('/api/v1/dashboard/venues/v1/polizas', null, { params: { month } })
    await pasan(1)
    expect(new Set(guardadas).size).toBe(2)
  })

  it('un rechazo del SERVIDOR llega tal cual', async () => {
    servidor.contesta = 400
    const g = crear()
    await pasan(1)
    expect(g.error.response).toMatchObject({ status: 400, data: { message: 'Ese nombre ya existe' } })
  })
})

describe('se pierde la respuesta', () => {
  it('sí había llegado: la pantalla recibe la respuesta original y queda uno', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(3)
    expect(g.valor).toMatchObject({ status: 201, data: { id: 1 } })
    // Codex código r13 #7: la franja ya había dicho «te decimos si se guardó», y si la persona se fue a otra página nadie se lo decía.
    expect([servidor.hechas.length, sabidos]).toMatchObject([1, [{ tipo: 'hecho', bien: true, enPantalla: true }]])
  })

  it('sí había llegado y era un rechazo: la pantalla recibe ese rechazo', async () => {
    servidor.guion = ['pierde-la-respuesta']
    servidor.contesta = 400
    const g = crear()
    await pasan(3)
    expect(g.error.response).toMatchObject({ status: 400, data: { message: 'Ese nombre ya existe' } })
  })

  // Lo que hacía el panel antes de esto: un cambio que choca con un corte se repite una vez, al segundo. Ahora con su número.
  it('un parpadeo de la red al cambiar algo: se repite una vez, con el mismo número, y dice que sí llegó', async () => {
    servidor.guion = ['no-llega']
    const g = precio(11)
    await pasan(3)
    expect(g.valor).toMatchObject({ status: 201 })
    // La franja ya había dicho «te decimos si se guardó» (Codex código r14 #3).
    expect([servidor.hechas, preguntas(), sabidos]).toMatchObject([[guardado(11)], 0, [{ tipo: 'hecho', bien: true, enPantalla: true }]])
    const numeros = servidor.recibidas.map(r => r.numero).filter(Boolean)
    expect([numeros.length, new Set(numeros).size]).toEqual([2, 1])
  })

  it.each([
    ['un cambio, los dos intentos', () => precio(11), ['no-llega', 'no-llega'], 2],
    ['un alta: no se repite, como siempre', () => crear(), ['no-llega'], 1],
    ['un intermediario contesta 502', () => precio(11), ['html-502'], 1],
    ['la red se lo traga sin decir nada', () => precio(11), ['se-traga'], 1],
  ] as const)('🔴 no llegó (%s): se dice, y nunca se manda después', async (_como, tocar, guion, veces) => {
    servidor.guion = [...guion]
    const g = tocar()
    await pasan(50)
    expect(g.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_NO_LLEGO' } })
    await pasan(600)
    expect([servidor.hechas, servidor.recibidas.filter(r => r.unaVez).length, seguro.estado()]).toEqual([[], veces, NADA])
  })

  it('20 s sin red: lo dice en cuanto vuelve, sin esperar a la siguiente vuelta', async () => {
    servidor.guion = ['no-llega']
    const g = precio(11)
    await pasan(0.005)
    servidor.red = false
    await pasan(20)
    expect(g.lista).toBe(false)
    servidor.red = true
    window.dispatchEvent(new Event('online'))
    await pasan(0.1)
    expect(g.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
  })

  it('regresó la versión anterior antes de guardar: sale como hoy, sin número, y nunca se repite solo', async () => {
    servidor.anterior = true
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(60)
    expect([g.error.code, g.error.response]).toEqual(['ERR_NETWORK', undefined])
    expect([ultima().unaVez, ultima().numero, servidor.hechas.length]).toEqual([false, undefined, 1])
  })

  it('regresó la versión anterior después: no lo repite y lo dice', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(0.005)
    servidor.anterior = true
    await pasan(5)
    expect(g.error.response).toMatchObject({ status: 503, data: { code: 'GUARDADO_SIN_SABER' } })
    // Lo que dice la pantalla dura 5 s y su botón queda listo: el aviso que se queda también sale (caso 43 del recorrido).
    expect(sabidos).toMatchObject([{ tipo: 'sin-saber' }])
    expect(servidor.hechas).toHaveLength(1)
  })
})

// Dirección 5 (28-dic). Contestarle «no sabemos» a la pantalla (rondas 3 a 5) o dejar que la persona siguiera tocando mientras se averiguaba (ronda 6)
// acababa en un aviso falso, en algo que escribió y se borraba o en un precio viejo encima del nuevo.
describe('mientras no se sabe, la pantalla espera la verdad', () => {
  it.each([20, 60, 3600])(
    'sin red %i s, y no había llegado: lo dice mientras espera; al volver no lo manda, dice que no se guardó',
    async segundos => {
      servidor.guion = ['no-llega']
      const g = precio(11)
      await pasan(0.05)
      servidor.red = false
      expect(seguro.estado()).toEqual({ tarda: false, pendiente: true })
      await pasan(segundos)
      expect([g.lista, seguro.estado()]).toEqual([false, { tarda: true, pendiente: true }])
      servidor.red = true
      await pasan(6)
      expect(g.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_NO_LLEGO' } })
      expect([servidor.hechas, seguro.estado(), dudas]).toEqual([[], NADA, []])
      // Ya se le había dicho «Seguimos guardando tu cambio», y quizá ya no está mirando: el error de la pantalla dura 5 s, el aviso se queda.
      expect(sabidos).toMatchObject([{ tipo: 'cerrado', enPantalla: true }])
    },
  )

  it('más de 5 minutos, y sí había llegado: la pantalla recibe la respuesta de verdad', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(0.05)
    servidor.red = false
    await pasan(3600)
    expect(g.lista).toBe(false)
    servidor.red = true
    await pasan(6)
    expect(g.valor).toMatchObject({ status: 201, data: { id: 1 } })
    // Codex código r12 #5: se le había dicho «Seguimos guardando tu cambio», se fue a otra página, y el aviso sólo desaparecía.
    expect([servidor.hechas.length, sabidos]).toMatchObject([1, [{ tipo: 'hecho', bien: true, enPantalla: true }]])
  })

  it('cualquier respuesta buena del panel lo despierta', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(0.05)
    servidor.red = false
    await pasan(600)
    servidor.red = true
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(0.1)
    expect(g.valor).toMatchObject({ status: 201 })
  })

  it('un intermediario lo rechaza (403 en HTML): pregunta y lo dice', async () => {
    servidor.guion = Array<Paso>(20).fill('html-403')
    const g = crear()
    await pasan(3)
    expect(g.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
    expect([servidor.recibidas.filter(r => r.url === DESCUENTOS).length, sabidos]).toMatchObject([
      1,
      [{ tipo: 'cerrado', enPantalla: true }],
    ])
  })

  // Codex dirección r2 #6: sin esto la pantalla esperaba hasta 23 h, con el internet funcionando.
  it('🔴 y tampoco deja preguntar: dice que no se sabe', async () => {
    servidor.guion = Array<Paso>(20).fill('html-403')
    servidor.noDejaPreguntar = true
    const g = crear()
    await pasan(3)
    expect([g.error.response.status, g.error.response.data.code]).toEqual([503, 'GUARDADO_SIN_SABER'])
    expect([seguro.estado(), sabidos]).toMatchObject([NADA, [{ tipo: 'sin-saber' }]])
  })

  // Codex código r7 #6: en «Ver como» el SERVIDOR rechaza todo lo que no sea leer, también la pregunta, y lo contesta igual siempre.
  it('🔴 el SERVIDOR mismo ya no deja ni repetir ni preguntar (403): dice que no se sabe', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const g = precio(11)
    await pasan(0.05)
    servidor.soloLectura = true
    await pasan(5)
    expect([g.error.response.status, g.error.response.data.code]).toEqual([503, 'GUARDADO_SIN_SABER'])
    expect([servidor.hechas.length, seguro.estado()]).toEqual([1, NADA])
  })
})

describe('el SERVIDOR lo está haciendo, sólo va lento', () => {
  // Preguntar lo cierra si todavía no entraba: con 20 s, un SERVIDOR atorado 25 perdía un guardado que hoy sí entra.
  it('🔴 se atora 25 s con el guardado en la puerta: entra, y nadie pregunta antes', async () => {
    servidor.guion = ['atorada']
    const g = crear()
    await pasan(26)
    expect([g.valor?.status, servidor.hechas.length, servidor.recibidas.filter(r => r.url === CERRAR).length]).toEqual([201, 1, 0])
  })

  it.each(['se-cuelga-y-lo-hace', 'se-corta-y-sigue-haciendolo'] as const)('%s: espera a que termine, tarde lo que tarde', async paso => {
    servidor.guion = [paso]
    const g = crear()
    await pasan(400)
    expect([g.lista, seguro.estado().tarda]).toEqual([false, true])
    servidor.terminar[0]()
    await pasan(6)
    expect(g.valor).toMatchObject({ status: 201 })
  })
})

// Codex código r11: el panel comparaba direcciones y contenidos para adivinar qué corregía a qué, y confirmaba dos guardados cuando sólo hubo uno.
describe('cada guardado es el suyo: nadie adivina', () => {
  const REGLAS = '/api/v1/dashboard/venues/v1/merchant-rules'
  const regla = (merchantAccountId: string) => siguiendo(api.put(REGLAS, { merchantAccountId, min: 100 }))

  it('🔴 dos reglas distintas en la misma dirección, la primera se corta: se guardan las dos, cada una con su respuesta', async () => {
    servidor.guion = ['no-llega']
    const a = regla('a')
    await pasan(0.05)
    const b = regla('b')
    await pasan(5)
    expect(servidor.hechas.map(h => h.includes('"a"'))).toEqual([false, true])
    expect([a.valor?.data, b.valor?.data]).toEqual([{ id: 2 }, { id: 1 }])
  })

  it('🔴 no llegó, y luego se quita esa regla: no vuelve a aparecer', async () => {
    servidor.guion = ['no-llega', 'no-llega']
    regla('a')
    await pasan(1.05)
    const quita = siguiendo(api.delete(`${REGLAS}/r1`))
    await pasan(600)
    expect(quita.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toEqual([`delete ${REGLAS}/r1`])
  })

  it('🔴 dos ajustes iguales a propósito, con el primero sin confirmar: son dos', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    const uno = crear('+10')
    await pasan(9)
    const dos = crear('+10')
    await pasan(1)
    servidor.terminar[0]()
    await pasan(50)
    expect([uno.valor?.status, dos.valor?.status, servidor.hechas.length]).toEqual([201, 201, 2])
  })

  it('🔴 se perdió la respuesta de $11 y ya se corrigió a $13: la repetición no pone $11 encima', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const once = precio(11)
    await pasan(0.5)
    const trece = precio(13)
    await pasan(5)
    expect([once.valor?.status, trece.valor?.status]).toEqual([201, 201])
    expect(servidor.hechas).toEqual([guardado(11), guardado(13)])
  })

  // Codex código r10 #4: B esperaba detrás de la corrección de A, 60 s, y a los 5 min se perdían los dos.
  it('🔴 otro producto no espera a nadie', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    precio(11)
    await pasan(1)
    const otro = precio(33, 'p2')
    await pasan(1)
    expect(otro.valor).toMatchObject({ status: 201 })
  })

  it('cinco precios capturados sin internet: al volver se sabe de cada uno, y ninguno se manda', async () => {
    servidor.red = false
    const todos = [1, 2, 3, 4, 5].map(n => precio(n, `p${n}`))
    await pasan(20)
    expect([servidor.hechas, seguro.estado()]).toEqual([[], { tarda: true, pendiente: true }])
    servidor.red = true
    await pasan(10)
    expect(todos.map(g => g.error.response.data.code)).toEqual(Array(5).fill('GUARDADO_NO_LLEGO'))
    expect([servidor.hechas, sabidos.map(d => d.tipo), seguro.estado()]).toEqual([[], Array(5).fill('cerrado'), NADA])
  })

  it.each([
    ['un cambio', () => precio(11)],
    ['un alta', () => crear()],
  ])('entró otra persona en otra pestaña, y este panel no lo sabe (%s): no se hace a su nombre', async (_como, tocar) => {
    servidor.guion = ['no-llega']
    const g = tocar()
    servidor.sesion = 'sesion-b'
    await pasan(6)
    expect(g.error.response).toMatchObject({ status: 503, data: { code: 'GUARDADO_OTRA_SESION' } })
    expect(guardadoSinConfirmar(g.error)).toBe(true)
    expect([servidor.hechas, sabidos, seguro.estado()]).toEqual([[], [], NADA]) // a la otra persona no se le cuenta
    expect(fallas).toHaveLength(1) // pero la pantalla que esperaba no se queda callada (Codex código r10 #3)
  })

  it('entró otra persona mientras tanto: ya no se manda, y a ella no se le cuenta', async () => {
    servidor.red = false
    precio(11)
    await pasan(1)
    precio(12, 'p2')
    await pasan(1)
    Object.assign(servidor, { red: true, sesion: 'sesion-b' })
    leer()
    await pasan(10)
    expect([servidor.hechas, sabidos, seguro.estado()]).toEqual([[], [], NADA])
  })
})

// Codex código r12 #1: la repetición del segundo esperaba junto con las preguntas. Una lectura la adelantaba, y si la persona cerraba sesión salía al
// volver a entrar, minutos después: por primera vez, con la regla ya quitada desde otro aparato.
describe('la repetición es al segundo, o ya no es', () => {
  const repetidas = () => servidor.recibidas.filter(r => r.unaVez).length
  it('🔴 cierra su sesión antes: ya no se manda, ni al volver a entrar', async () => {
    servidor.guion = ['no-llega']
    precio(11)
    await pasan(0.1)
    void api.post('/api/v1/dashboard/auth/logout', {})
    await pasan(310)
    leer()
    await pasan(10)
    expect([servidor.hechas.filter(h => h.startsWith('put')), repetidas(), sabidos]).toMatchObject([[], 1, [{ tipo: 'cerrado' }]])
  })

  it('🔴 una lectura que contesta, o la red que vuelve, no la adelantan', async () => {
    servidor.guion = ['no-llega']
    precio(11)
    await pasan(0.1)
    leer()
    window.dispatchEvent(new Event('online'))
    await pasan(0.7)
    expect(repetidas()).toBe(1)
    await pasan(0.5)
    expect(repetidas()).toBe(2)
  })

  it('🔴 la computadora se durmió en ese segundo: al despertar sólo pregunta', async () => {
    servidor.guion = ['no-llega']
    const g = precio(11)
    await pasan(0.1)
    vi.setSystemTime(Date.now() + 20 * 60_000)
    await pasan(5)
    expect([repetidas(), servidor.hechas, g.error?.response.data.code]).toEqual([1, [], 'GUARDADO_NO_LLEGO'])
  })
})

// Codex código r12 #3: preguntar cierra lo que no ha entrado, y una lectura buena adelantaba la pregunta a los 80 ms.
describe('preguntar no cancela lo que sí venía', () => {
  it('🔴 se corta y contesta otra lectura: no pregunta antes de un segundo', async () => {
    servidor.guion = ['no-llega']
    crear()
    await pasan(0.05)
    leer()
    await pasan(0.8)
    expect(servidor.recibidas.filter(r => r.url === CERRAR)).toHaveLength(0)
  })

  it('ya había llegado a la puerta del SERVIDOR: espera a que termine, y es la respuesta de verdad', async () => {
    servidor.guion = ['en-la-puerta']
    const g = crear()
    await pasan(4)
    expect(g.lista).toBe(false)
    servidor.terminar[0]()
    await pasan(6)
    expect([g.valor?.status, servidor.hechas.length]).toEqual([201, 1])
  })
})

// Codex código r13 #1 y #2. Dirección 9: cada guardado viaja con la persona que lo pidió, desde el primer intento.
describe('de quién es cada guardado', () => {
  it('🔴 entró otra persona en otra pestaña y este panel no lo sabe: no se hace a su nombre, y se dice', async () => {
    vi.spyOn(i18n, 't').mockImplementation(((llave: string) => llave) as never)
    servidor.sesion = 'sesion-b'
    const g = precio(11)
    await pasan(1)
    expect(servidor.hechas).toEqual([])
    expect(g.error.response).toMatchObject({ data: { code: 'GUARDADO_OTRA_SESION' } })
    expect(fallas).toEqual(['guardado.OTRA_SESION_NO']) // aquí sí se sabe que no se guardó
    expect(sabidos).toEqual([]) // a ella no se le cuenta
    const suyo = precio(12)
    await pasan(1)
    expect([suyo.valor?.status, servidor.hechas]).toEqual([201, [guardado(12)]]) // ya se sabe quién es
    servidor.sesion = 'sesion-a'
    leer()
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
  })

  // Codex código r14 #1: el panel ya había visto a B en `/auth/status` y le contó lo de A, y A se quedó sin saber.
  it('🔴 `/auth/status` dice que ya entró otra persona: la respuesta que venía en camino no se le cuenta, y espera a quien lo pidió', async () => {
    servidor.guion = ['se-corta-y-sigue-haciendolo']
    crear()
    await pasan(3)
    servidor.sesion = 'sesion-b'
    void api.get(ESTADO)
    await pasan(1)
    servidor.sesion = 'sesion-a' // las preguntas que ya habían salido contestan con la de antes
    servidor.terminar.forEach(fn => fn())
    servidor.sesion = 'sesion-b'
    await pasan(20)
    expect(sabidos).toEqual([])
    servidor.sesion = 'sesion-a'
    void api.get(ESTADO)
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
  })

  it('🔴 cerró su sesión en otra pestaña: aquí también se quita lo que se le dijo', async () => {
    const quitar = vi.fn()
    seguro.alEntrarOtra(quitar)
    void api.get(ESTADO)
    await pasan(1)
    expect(quitar).not.toHaveBeenCalled()
    servidor.sesion = null
    void api.get(ESTADO)
    await pasan(1)
    expect(quitar).toHaveBeenCalledTimes(1)
  })

  // Codex código r15 #2: en la pantalla de entrar salía «No sabemos si se guardó», y a quien entraba, que «su» cambio no se guardó.
  it('🔴 cerró su sesión en otra pestaña con uno por saberse: nadie más se entera; se guarda para quien lo pidió', async () => {
    servidor.guion = ['se-corta-y-sigue-haciendolo']
    const g = crear()
    await pasan(3)
    servidor.sesion = null
    void api.get(ESTADO)
    await pasan(1)
    servidor.sesion = 'sesion-b'
    void api.get(ESTADO)
    servidor.terminar.forEach(fn => fn())
    await pasan(10)
    expect([g.lista, sabidos, fallas]).toEqual([false, [], []])
    servidor.sesion = 'sesion-a'
    void api.get(ESTADO)
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
  })

  // Codex código r15 #1 y r16 #2 y #3: la sesión es del navegador, no de la pestaña. Cada una adivinaba por su cuenta quién estaba.
  describe('en otra pestaña del mismo navegador entra otra persona, y ésta no ha pedido nada desde entonces', () => {
    it.each([
      ['se cortó y se supo', ['se-corta-y-sigue-haciendolo'], 201, true],
      ['tardó 12 s, sin cortarse, y salió bien', ['va-en-camino'], 201, true],
      ['tardó 12 s, sin cortarse, y la rechazó', ['va-en-camino'], 422, false],
    ] as const)('🔴 %s: a ella no se le cuenta nada; a quien lo pidió, cuando vuelva', async (_como, guion, contesta, bien) => {
      servidor.contesta = contesta
      servidor.guion = [...guion]
      const g = precio(11)
      await pasan(0.5)
      await enOtraPestana(null) // la primera cierra su sesión
      await enOtraPestana('sesion-b')
      servidor.terminar.forEach(fn => fn())
      await pasan(30)
      expect([g.lista, sabidos, dudas, fallas, seguro.estado()]).toEqual([false, [], [], [], NADA])
      await enOtraPestana(null)
      await enOtraPestana('sesion-a')
      await pasan(6)
      expect(sabidos).toMatchObject([{ tipo: 'hecho', bien }])
    })

    it('🔴 aunque el aviso del navegador no llegue: se lee antes de contar algo', async () => {
      servidor.guion = ['va-en-camino']
      const g = precio(11)
      await pasan(0.5)
      await enOtraPestana('sesion-b', { avisa: false })
      await pasan(20)
      expect([g.error.response.data.code, sabidos]).toEqual(['GUARDADO_OTRA_SESION', []])
    })

    it('🔴 lo que ya se le había dicho a la anterior se quita al momento, y el panel vuelve a preguntar quién está', async () => {
      const cambio = vi.fn()
      seguro.alEntrarOtra(cambio)
      await enOtraPestana('sesion-a, sucursal 2') // la misma, en otra sucursal
      expect(cambio).not.toHaveBeenCalled()
      await enOtraPestana(null)
      expect(cambio.mock.calls).toEqual([[true]])
      servidor.sesion = 'sesion-b'
      leer()
      await pasan(1)
      expect(cambio.mock.calls).toEqual([[true], [false]]) // esta vez lo supo por su propia respuesta
    })

    it('🔴 una lectura lenta de la anterior, que salió antes, no la regresa', async () => {
      servidor.guion = ['va-en-camino']
      void crear('de a')
      await pasan(1)
      await enOtraPestana('sesion-b')
      const cambio = vi.fn()
      seguro.alEntrarOtra(cambio)
      await pasan(20)
      expect(cambio).not.toHaveBeenCalled()
    })

    // Codex código r17 #2: el orden iba por la hora de la computadora, y un dato de ayer seguía con la hora de ayer.
    it('🔴 la computadora corrige su hora hacia atrás y luego llega la respuesta lenta de la anterior: no la regresa', async () => {
      servidor.guion = ['va-en-camino'] // tarda 12 s
      const g = precio(11)
      await pasan(1)
      await enOtraPestana(null)
      await enOtraPestana('sesion-b')
      vi.setSystemTime(Date.now() - 3_600_000)
      await pasan(20)
      expect([g.lista, sabidos]).toEqual([false, []])
      await enOtraPestana('sesion-a')
      await pasan(6)
      expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
    })

    it('🔴 «sin sesión» de una consulta vieja llega cuando la misma persona ya volvió a entrar: no le interrumpe lo que guarda', async () => {
      const otra = otraPestana()
      servidor.sesion = null
      servidor.tarda = 5_000
      void otra.get(ESTADO)
      servidor.tarda = 10
      servidor.sesion = 'sesion-a'
      leer()
      await pasan(1)
      servidor.guion = ['va-en-camino']
      const g = precio(11)
      await pasan(5)
      avisar()
      await pasan(10)
      expect(g.valor?.status).toBe(201)
    })

    // Codex código r17 #1: publicaba «ya no hay nadie» desde que se tocaba «Cerrar sesión», y la pantalla se quedaba en «Guardando…» para siempre.
    it.each([
      ['no se pudo', 'no-llega'],
      ['tardó y no se pudo', 'se-traga'],
    ] as const)('🔴 en la otra pestaña tocan «Cerrar sesión» y %s: esta pantalla recibe su respuesta', async (_como, paso) => {
      servidor.guion = ['va-en-camino', paso]
      const g = precio(11)
      await pasan(0.5)
      const otra = otraPestana()
      void otra.get(ESTADO)
      await pasan(0.1)
      otra.post('/api/v1/dashboard/auth/logout', undefined, { timeout: 5_000 }).catch(() => undefined)
      await pasan(0.1)
      avisar()
      await pasan(6)
      avisar()
      await pasan(8)
      expect([g.valor?.status, sabidos.length]).toEqual([201, 1])
    })

    it('🔴 cerró su sesión en la otra y volvió a entrar antes de que este panel se enterara: su pantalla recibe la respuesta', async () => {
      servidor.guion = ['va-en-camino']
      const g = precio(11)
      await pasan(0.5)
      servidor.red = false // este panel no alcanza a preguntar quién está
      localStorage.setItem('quien-esta', JSON.stringify({ huella: '--------', turno: 1e6 }))
      avisar()
      await pasan(1)
      servidor.red = true
      localStorage.setItem('quien-esta', JSON.stringify({ huella: 'sesion-a', turno: 1e6 + 1 }))
      avisar()
      await pasan(15)
      expect(g.valor?.status).toBe(201)
    })

    it('se vacía el almacén a media tarde: cada pestaña sigue sabiendo quién está', async () => {
      ponerAlmacen()
      servidor.guion = ['pierde-la-respuesta']
      precio(11)
      await pasan(0.1)
      servidor.sesion = 'sesion-b'
      leer()
      await pasan(10)
      expect(sabidos).toEqual([])
    })
  })

  it('el navegador no deja usar su almacén: cada pestaña lo sabe por sus propias respuestas', async () => {
    ponerAlmacen(false)
    abrirPanel()
    leer()
    await pasan(1)
    servidor.guion = ['pierde-la-respuesta']
    precio(11)
    await pasan(0.1)
    servidor.sesion = 'sesion-b'
    leer()
    await pasan(10)
    expect([servidor.hechas.length, sabidos]).toEqual([1, []])
    servidor.sesion = 'sesion-a'
    leer()
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
  })

  // Codex código r16 #1: al traer la copia al frente, preguntaba por el que todavía iba en camino, y así lo cerraba.
  it('🔴 volver a una pestaña no pregunta por nada', async () => {
    servidor.guion = ['atorada'] // tarda 25 s en llegar
    const corregido = precio(113)
    await pasan(0.1)
    abrirPanel({ otraPestana: true })
    leer()
    await pasan(9)
    expect(dudas).toHaveLength(1)
    document.dispatchEvent(new Event('visibilitychange'))
    await pasan(20)
    expect([corregido.valor?.status, servidor.hechas]).toEqual([201, [guardado(113)]])
  })

  it('la misma persona cambió de sucursal en otra pestaña: se guarda, como siempre', async () => {
    servidor.sesion = 'sesion-a, sucursal 2'
    const g = precio(11)
    await pasan(1)
    expect([g.valor?.status, servidor.hechas.length, fallas]).toEqual([201, 1, []])
  })

  it('🔴 todavía no se sabe quién es: sale como hoy, sin número, y no queda nada anotado', async () => {
    abrirPanel()
    void api.post('/api/v1/dashboard/auth/login', {})
    await pasan(1)
    servidor.guion = ['no-llega']
    const g = crear()
    await pasan(1)
    expect([g.error.code, ultima().numero, sessionStorage.length]).toEqual(['ERR_NETWORK', undefined, 0])
  })

  it('🔴 la computadora durmió un día con la pantalla esperando y ya entró otra persona: recibe «cambió la cuenta»', async () => {
    servidor.guion = ['se-corta-y-sigue-haciendolo']
    const g = precio(11)
    await pasan(3)
    servidor.sesion = 'sesion-b'
    leer()
    vi.setSystemTime(Date.now() + 24 * 3_600_000)
    await pasan(10)
    expect(g.error.response.data.code).toBe('GUARDADO_OTRA_SESION')
  })
})

// Codex código r12 #2: el resultado de A se le entregaba a la pantalla con B ya adentro, y un lote seguía con el siguiente renglón a nombre de B.
describe('entra otra persona mientras una pantalla espera', () => {
  it('🔴 contesta que sí con B adentro: la pantalla recibe «cambió la cuenta», y a A se le dice al volver', async () => {
    servidor.guion = ['va-en-camino'] // tarda 12 s
    const g = precio(11)
    await pasan(1)
    servidor.sesion = 'sesion-b'
    leer()
    await pasan(20)
    expect(g.error.response).toMatchObject({ status: 503, data: { code: 'GUARDADO_OTRA_SESION' } })
    expect([sabidos, dudas, fallas.length]).toEqual([[], [], 1])
    servidor.sesion = 'sesion-a'
    leer()
    await pasan(6)
    expect([sabidos, sessionStorage.length]).toMatchObject([[{ tipo: 'hecho', bien: true }], 0])
  })

  it('🔴 cierra su sesión y se confirma sin nadie adentro: al volver ella, se le dice', async () => {
    servidor.guion = ['va-en-camino']
    precio(11)
    await pasan(1)
    void api.post('/api/v1/dashboard/auth/logout', {})
    await pasan(1)
    servidor.sesion = null
    await pasan(30)
    expect(sabidos).toEqual([])
    servidor.sesion = 'sesion-a'
    leer()
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
  })
})

it('dos en duda y el SERVIDOR contesta «demasiadas peticiones»: no se despiertan uno al otro sin parar', async () => {
  servidor.guion = ['no-llega', 'no-llega', ...Array<Paso>(500).fill('demasiadas')]
  precio(11)
  precio(12, 'p2')
  await pasan(10)
  expect(servidor.recibidas.length).toBeLessThan(15)
})

// Codex código r10 #2: una lectura lenta de la persona anterior llegaba al final y el panel creía que había vuelto a entrar ella.
describe('quién está', () => {
  it('🔴 lo que contesta tarde algo que salió antes de que entrara la persona de ahora no la cambia', async () => {
    const cambio = vi.fn()
    servidor.guion = ['va-en-camino'] // la de A tarda 12 s
    void crear('de a')
    await pasan(1)
    servidor.sesion = 'sesion-b'
    leer()
    await pasan(1)
    seguro.alEntrarOtra(cambio)
    servidor.guion = ['no-llega']
    const de = precio(11)
    await pasan(12)
    expect(cambio).not.toHaveBeenCalled()
    expect(de.valor).toMatchObject({ status: 201 })
  })

  it('🔴 el cierre va lento y mientras contestan dos lecturas de antes, en desorden: en la pantalla de entrar no sale nada', async () => {
    servidor.tarda = 3_000
    leer()
    servidor.tarda = 10
    servidor.guion = ['pierde-la-respuesta', 'se-traga']
    crear()
    await pasan(0.5)
    leer() // contesta antes que la primera
    await pasan(0.1)
    api.post('/api/v1/dashboard/auth/logout', {}, { timeout: 10_000 }).catch(() => undefined)
    await pasan(8)
    expect([sabidos, dudas, fallas]).toEqual([[], [], []])
  })

  it('🔴 cierra su sesión: se quita lo que se le dijo, y en la pantalla de entrar no sale nada; al volver ella, se le dice', async () => {
    const quitar = vi.fn()
    seguro.alEntrarOtra(quitar)
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.5)
    leer() // ésta y la siguiente todavía salen con la sesión de antes
    void api.post('/api/v1/dashboard/auth/logout', {})
    leer()
    await pasan(0.001)
    expect(quitar).toHaveBeenCalledTimes(1)
    servidor.vencida = true
    await pasan(20)
    expect([sabidos, dudas, fallas, seguro.estado()]).toEqual([[], [], [], NADA])
    servidor.vencida = false
    leer()
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
  })
})

// Codex código r11 #6: la respuesta de A llegaba con B ya adentro, y a B le salía «Regla guardada».
it.each([
  ['contesta que sí', 201],
  ['la rechaza', 400],
])('🔴 cierra su sesión y %s después: a ninguna pantalla se le entrega nada', async (_como, contesta) => {
  servidor.contesta = contesta
  servidor.guion = ['va-en-camino'] // tarda 12 s
  const g = precio(11)
  await pasan(1)
  api.post('/api/v1/dashboard/auth/logout', {}).catch(() => undefined) // en el segundo caso también se rechaza
  await pasan(1)
  servidor.sesion = 'sesion-b'
  leer()
  await pasan(30)
  expect([g.lista, sabidos, dudas, fallas, seguro.estado()]).toEqual([false, [], [], [], NADA])
})

describe('recargar a medio guardado', () => {
  // Codex código r8 #4: a quien entraba después le salía «Tu cambio no llegó» de otra persona.
  it('🔴 entra otra persona: a ella no se le cuenta ni se pregunta a su nombre; al volver la primera, se le dice', async () => {
    servidor.guion = ['no-llega']
    crear()
    await pasan(0.005)
    abrirPanel()
    servidor.sesion = 'sesion-b'
    leer()
    await pasan(60)
    expect([sabidos, dudas, seguro.estado()]).toEqual([[], [], NADA])
    expect(servidor.recibidas.filter(r => r.url === CERRAR)).toHaveLength(0)
    const suyo = crear('de b') // el mismo lugar: no espera a lo de otra persona
    await pasan(1)
    expect(suyo.valor).toMatchObject({ status: 201 })
    abrirPanel()
    servidor.sesion = 'sesion-a, sucursal 2' // la misma persona, en otra sucursal
    leer()
    await pasan(3)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
    expect(sessionStorage.length).toBe(0)
  })

  it('al volver, con sesión, dice si llegó; sin mandar nada', async () => {
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.005)
    expect(JSON.stringify(sessionStorage)).not.toContain('nombre')
    abrirPanel()
    await pasan(10)
    expect(servidor.recibidas.filter(r => r.url === CERRAR)).toHaveLength(0) // todavía no se sabe quién es
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(2)
    expect(sabidos).toMatchObject([{ tipo: 'hecho' }])
    expect([servidor.hechas.length, sessionStorage.length]).toEqual([1, 0])
  })

  // Codex código r5 #6: tras recargar, el panel seguía averiguando sin decirlo.
  it('si todavía se está haciendo, dice que falta confirmarlo; y al saberse, en qué quedó', async () => {
    servidor.guion = ['se-corta-y-sigue-haciendolo']
    crear()
    await pasan(0.05)
    abrirPanel()
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(20)
    expect(dudas).toMatchObject([{ tipo: 'por-confirmar' }])
    servidor.terminar[0]()
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', numero: dudas[0].numero }])
    expect(dudas).toHaveLength(1)
  })

  it('y si no había llegado, la misma pantalla lo puede guardar sin duplicar', async () => {
    servidor.guion = ['no-llega']
    crear()
    await pasan(0.005)
    abrirPanel()
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(0.05)
    const otra = crear()
    await pasan(1)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
    expect(otra.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toHaveLength(1)
  })
})

// Codex código r1 #5: con lo de antes de recargar sin averiguar, el mismo botón quedaba bloqueado para siempre.
describe('recargar cuando el SERVIDOR ya no habla de números', () => {
  it.each([
    ['está apagado (los sigue respetando)', () => (servidor.apagado = true), 0, 'hecho'],
    ['regresó la versión anterior', () => (servidor.anterior = true), 0, 'sin-saber'],
    ['y ya pasó un día', () => (servidor.apagado = true), 24, 'sin-saber'],
  ] as const)('%s: igual lo averigua, y se puede volver a guardar', async (_nombre, cambiar, horas, tipo) => {
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.005)
    vi.setSystemTime(Date.now() + horas * 3_600_000)
    cambiar()
    abrirPanel()
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(2)
    expect(sabidos).toMatchObject([{ tipo }])
    const otra = crear()
    await pasan(1)
    expect(otra.valor).toMatchObject({ status: 201 })
  })
})

// Codex código r9 #5: apagado no decía de quién era la sesión, y a quien entraba después le salía «Tu cambio no llegó» de otra persona.
it('🔴 apagado, y entra otra persona: ni se le cuenta ni se pregunta a su nombre; lo suyo sale como antes', async () => {
  servidor.guion = ['no-llega']
  crear()
  await pasan(0.005)
  servidor.apagado = true
  servidor.sesion = 'sesion-b'
  abrirPanel()
  leer()
  await pasan(60)
  expect([sabidos, dudas, seguro.estado()]).toEqual([[], [], NADA])
  expect(servidor.recibidas.filter(r => r.url === CERRAR)).toHaveLength(0)
  crear('de b')
  await pasan(1)
  expect(ultima()).toMatchObject({ unaVez: false, numero: undefined })
})

// Codex código r9 #4: los avisos que ya estaban seguían a la vista de quien entraba después.
it('🔴 avisa cuando entra otra persona; si sólo cambió de sucursal, no', async () => {
  const cambio = vi.fn()
  seguro.alEntrarOtra(cambio)
  servidor.sesion = 'sesion-a, sucursal 2'
  leer()
  await pasan(1)
  expect(cambio).not.toHaveBeenCalled()
  servidor.guion = ['se-traga']
  crear()
  await pasan(9)
  const pantalla = vi.fn(() => seguro.estado().tarda)
  seguro.subscribe(pantalla)
  servidor.sesion = 'sesion-b'
  leer()
  await pasan(1)
  expect(cambio).toHaveBeenCalledTimes(1)
  expect(pantalla).toHaveLastReturnedWith(false) // y se quita «Seguimos guardando tu cambio»
})

// Codex código r1 #4 y visto en el navegador (caso 30): la persona veía «Guardando…» 45 s y luego «cuando vuelva la conexión», con la conexión bien.
it('lo que quedó de otra persona vence, y no se dice', async () => {
  servidor.guion = ['no-llega']
  crear()
  await pasan(0.005)
  abrirPanel()
  servidor.sesion = 'sesion-b'
  leer()
  await pasan(23 * 3600 + 60)
  expect([sabidos, sessionStorage.length]).toEqual([[], 0])
})

describe('un rechazo que llega tarde', () => {
  // Codex código r8 #3 y r11 #4 y #7: la persona ya estaba en otra página, o la pantalla no decía nada.
  it('🔴 el panel dice por qué; uno al momento, no: ése lo dice su pantalla', async () => {
    servidor.contesta = 400
    const alMomento = precio(11)
    await pasan(1)
    expect([alMomento.error.response.status, sabidos]).toEqual([400, []])
    servidor.guion = ['no-llega']
    const g = precio(12)
    await pasan(3)
    expect([g.error.response.status, sabidos]).toMatchObject([400, [{ tipo: 'hecho', bien: false, mensaje: 'Ese nombre ya existe' }]])
  })

  it('🔴 y si ya se le había dicho que tardaba, también sale el aviso que se queda', async () => {
    servidor.contesta = 400
    servidor.guion = ['pierde-la-respuesta']
    precio(11)
    await pasan(0.05)
    servidor.red = false
    await pasan(20)
    servidor.red = true
    await pasan(6)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: false, mensaje: 'Ese nombre ya existe', enPantalla: true }])
  })
})

describe('la sesión venció a medio guardado', () => {
  it('la pantalla recibe el 401 de siempre (manda a iniciar sesión) y no se insiste; al entrar, dice si llegó', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(0.5)
    servidor.vencida = true
    await pasan(1)
    // El 401 es de la sesión; del guardado todavía no se sabe (Codex código r3 #3C).
    expect(g.error.response).toMatchObject({ status: 401, data: { code: 'GUARDADO_POR_CONFIRMAR' } })
    expect(guardadoSinConfirmar(g.error)).toBe(true)
    await pasan(60)
    expect(servidor.recibidas.filter(r => r.url === DESCUENTOS)).toHaveLength(1)
    expect(sabidos).toEqual([])

    abrirPanel() // la página de iniciar sesión
    servidor.vencida = false
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(2)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
    expect([servidor.hechas.length, sessionStorage.length]).toEqual([1, 0])
  })
})

describe('la misma pestaña duplicada a medio guardado', () => {
  // Codex código r10 #1 y r11 #5: la copia preguntaba por $113, y con eso lo cerraba antes de que llegara.
  it('🔴 $113 todavía va en camino: la copia no se lo quita, y al saberse dice que sí llegó', async () => {
    servidor.guion = ['atorada'] // tarda 25 s en llegar
    const corregido = precio(113)
    await pasan(0.1)
    abrirPanel({ otraPestana: true })
    leer()
    await pasan(23)
    expect(servidor.recibidas.filter(r => r.url === CERRAR)).toHaveLength(0)
    await pasan(8)
    expect(corregido.valor).toMatchObject({ status: 201 })
    expect([servidor.hechas, sabidos]).toMatchObject([[guardado(113)], [{ tipo: 'hecho' }]])
  })

  it.each([0, 0.5, 1.5])('las dos dicen lo mismo (la copia abre a los %s s)', async cuando => {
    servidor.guion = ['no-llega']
    const original = precio(11)
    await pasan(0.005)
    const copia = sessionStorage.getItem('guardados-pendientes')!
    await pasan(cuando)
    sessionStorage.setItem('guardados-pendientes', copia)
    abrirPanel({ otraPestana: true })
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(8)
    const llego = servidor.hechas.length === 1
    expect(original.lista).toBe(true)
    expect(original.valor?.status === 201).toBe(llego)
    expect(sabidos).toMatchObject([{ tipo: llego ? 'hecho' : 'cerrado' }])
  })

  // Codex código r12 #4: la original dejó de mandar (cerró su sesión, se durmió) y seguía con el candado: la copia esperaba sin decir nada.
  it('🔴 la original ya no manda nada, sólo pregunta: la copia no la espera', async () => {
    servidor.guion = ['no-llega']
    precio(11)
    await pasan(0.005)
    const copia = sessionStorage.getItem('guardados-pendientes')!
    void api.post('/api/v1/dashboard/auth/logout', {})
    await pasan(5)
    sessionStorage.setItem('guardados-pendientes', copia)
    abrirPanel({ otraPestana: true })
    leer()
    await pasan(3)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
  })

  it('🔴 la original lo sigue mandando: la copia lo dice a los 8 s; y si nunca suelta el candado, pregunta cuando ya no puede llegar', async () => {
    servidor.guion = ['se-traga']
    precio(11)
    await pasan(0.1)
    ponerCandados()
    void (navigator.locks as any).request(
      JSON.parse(sessionStorage.getItem('guardados-pendientes')!)[0].numero,
      () => new Promise(() => undefined),
    )
    abrirPanel({ otraPestana: true })
    leer()
    await pasan(7)
    expect(dudas).toEqual([])
    await pasan(2)
    expect(dudas).toMatchObject([{ tipo: 'por-confirmar' }])
    await pasan(90)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
  })

  it('🔴 sin candados y con un cuerpo grande, que tiene más plazo: la copia le da todo su tiempo', async () => {
    ponerCandados(false)
    servidor.guion = ['se-traga']
    crear('x'.repeat(900 * 1024)) // ~137 s por intento
    await pasan(0.1)
    abrirPanel({ otraPestana: true })
    leer()
    await pasan(200)
    expect(sabidos).toEqual([])
    await pasan(120)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
  })

  it('🔴 sin candados, la copia no se lo quita a la original', async () => {
    ponerCandados(false)
    servidor.guion = ['atorada'] // tarda 25 s en llegar
    const g = precio(113)
    await pasan(0.1)
    abrirPanel({ otraPestana: true })
    leer()
    await pasan(30)
    expect([g.valor?.status, servidor.hechas]).toEqual([201, [guardado(113)]])
    await pasan(70)
    expect(sabidos).toMatchObject([{ tipo: 'hecho' }])
  })

  it('la copia abre con otra persona y luego vuelve quien lo pidió: a los 8 s se le dice (Codex código r13 #8)', async () => {
    ponerCandados(false)
    servidor.guion = ['se-traga']
    precio(11)
    await pasan(0.1)
    abrirPanel({ otraPestana: true })
    servidor.sesion = 'sesion-b'
    leer()
    await pasan(12)
    servidor.sesion = 'sesion-a'
    leer()
    await pasan(9)
    expect(dudas).toMatchObject([{ tipo: 'por-confirmar' }])
    // Entra otra (el aviso se quita) y vuelve otra vez: se le dice otra vez (Codex código r14 #4).
    for (const quien of ['sesion-b', 'sesion-a']) {
      servidor.sesion = quien
      leer()
      await pasan(9)
    }
    expect(dudas).toHaveLength(2)
  })

  it('el navegador no deja sostener candados: se guarda igual', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: () => Promise.reject(new Error('SecurityError')) } })
    const g = precio(11)
    await pasan(1)
    expect([g.valor?.status, servidor.hechas.length]).toEqual([201, 1])
  })
})

describe('lo que sale igual que hoy', () => {
  it('un SERVIDOR sin el aviso: sin número, y el error de red llega como siempre', async () => {
    servidor.sesion = null
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(1)
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(1)
    expect([g.error.code, g.error.response]).toEqual(['ERR_NETWORK', undefined])
    expect(ultima().numero).toBeUndefined()
  })

  it.each([
    ['con su propia llave', DESCUENTOS, { headers: { 'Idempotency-Key': 'mia' } }, {}],
    ['con plazo propio', DESCUENTOS, { timeout: 5000 }, {}],
    ['que se puede cancelar', DESCUENTOS, { signal: new AbortController().signal }, {}],
    ['marcado repetible', DESCUENTOS, { repetible: true }, {}],
    ['marcado no repetible', DESCUENTOS, { repetible: false }, {}],
    ['con el reintento apagado (`_retry`)', DESCUENTOS, { _retry: true }, {}],
    ['de fondo', DESCUENTOS, { deFondo: true }, {}],
    ['con su contraseña', DESCUENTOS, { conCredencial: true }, {}],
    ['que baja un archivo', DESCUENTOS, { responseType: 'blob' }, {}],
    ['que sube un archivo', DESCUENTOS, {}, new FormData()],
    ['la sesión', '/api/v1/dashboard/auth/switch-venue', {}, {}],
    ['«Ver como»', '/api/v1/dashboard/superadmin/impersonation/start', {}, {}],
    ['el asistente', '/api/v1/dashboard/assistant/actions/confirm', {}, {}],
    ['qué recorridos vio', '/api/v1/dashboard/venues/v1/onboarding-state/platform-welcome-completed', {}, {}],
    ['una vista previa', '/api/v1/dashboard/venues/v1/customers/import/preview', {}, {}],
    ['fuera de /dashboard', '/api/v1/superadmin/venues', {}, {}],
    // Censo del 28-dic: los POST que sólo leen, o que el panel manda sin que nadie los pida.
    ...[
      'venues/v1/payments/commissions/batch',
      'venues/v1/inventory/market-benchmark/bulk',
      'venues/v1/product-groups/shopify-file/proposals',
      'venues/v1/features/f1/proration-preview',
      'organizations/o1/terminals/t1/migrate-preflight',
      'venues/v1/setup-intent',
      'venues/v1/plan/tarjeta/preparar',
      'reviews/r1/generate-response',
      'venues/v1/plan/compra/cotizar',
    ].map((ruta): [string, string, object, object] => [ruta, `/api/v1/dashboard/${ruta}`, {}, {}]),
  ])('%s', async (_nombre, url, config, cuerpo) => {
    const g = siguiendo(api.post(url, cuerpo, config as any))
    await pasan(1)
    expect(g.valor).toMatchObject({ status: 201 })
    expect(ultima().numero ?? '').not.toMatch(/^envio_/)
    expect(sessionStorage.length).toBe(0)
  })

  it('sin internet desde antes: falla al momento y no sale nada, aunque haya otro por confirmar', async () => {
    servidor.guion = ['no-llega']
    precio(11)
    await pasan(0.5)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    servidor.red = false
    const g = crear()
    await pasan(0.1)
    expect(g.error).toMatchObject({ code: 'ERR_NETWORK' })
  })

  it('una respuesta de otra parte no apaga la protección', async () => {
    servidor.sesion = null
    void api.get('/api/v1/me/access')
    await pasan(1)
    servidor.sesion = 'sesion-a'
    crear()
    await pasan(1)
    expect(ultima().numero).toMatch(/^envio_/)
  })
})

it('sin HTTPS no hay `randomUUID` ni candados: se guarda igual', async () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  ponerCandados(false)
  const g = crear()
  await pasan(1)
  vi.unstubAllGlobals()
  expect(g.valor).toMatchObject({ status: 201 })
  expect(ultima().numero).toMatch(/^envio_[0-9a-f]{32}$/)
})

describe('lo que ve la persona mientras tanto', () => {
  it('a los 8 s avisa que tarda; al terminar se quita', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    crear()
    const vistos: unknown[] = []
    seguro.subscribe(() => vistos.push(seguro.estado().tarda))
    await pasan(7.9)
    expect(seguro.estado().tarda).toBe(false)
    await pasan(0.2)
    expect(seguro.estado().tarda).toBe(true)
    servidor.terminar[0]()
    await pasan(40)
    expect(seguro.estado()).toEqual(NADA)
    expect(vistos).toContain(true)
  })

  it('un corte prende «Sin conexión» y la primera respuesta lo apaga', async () => {
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.5)
    expect(alcanzable).toHaveBeenLastCalledWith(false)
    await pasan(2)
    expect(alcanzable).toHaveBeenLastCalledWith(true)
  })

  it('un cuerpo grande tiene más plazo: aguanta una subida de 10 KB/s', async () => {
    void crear('x'.repeat(900 * 1024))
    await pasan(1)
    expect(ultima().timeout).toBeGreaterThan(110_000)
  })
})
