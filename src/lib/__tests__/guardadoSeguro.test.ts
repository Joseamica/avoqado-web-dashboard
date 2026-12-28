/**
 * hz:dffff673:D9 — si se pierde la respuesta de un guardado, el panel lo repite con el mismo número o pregunta si llegó, y dice la verdad. Aquí el SERVIDOR es de mentira pero hace lo
 * que hace el de verdad (`envioUnico.middleware.ts`): aparta cada número, contesta lo ya contestado y cierra los que no llegaron. Lo que se cuenta
 * al final de cada caso es `servidor.hechas`: cuántas veces se guardó de verdad.
 */
import axios, { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearGuardadoSeguro, type Desenlace } from '../guardadoSeguro'
import { guardadoSinConfirmar } from '../sinRespuestaClara'

const DESCUENTOS = '/api/v1/dashboard/venues/v1/discounts'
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
  terminar: Array<() => void> = []

  mandar = (config: InternalAxiosRequestConfig): Promise<any> =>
    new Promise((ok, mal) => {
      const unaVez = config.url!.includes('/dashboard/una-vez/')
      const url = config.url!.replace('/una-vez/', '/')
      const llave = AxiosHeaders.from(config.headers).get('Idempotency-Key') as string | undefined
      const [, numero = llave, huella] = /^(envio_[0-9a-f-]+)(?:_(.+))?$/.exec(llave ?? '') ?? []
      const sinRed = () => mal(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config))
      const responder = (status: number, data: string, estado?: string, tipo = 'application/json') => {
        const headers: Record<string, string> = { 'content-type': tipo }
        if (this.sesion && !this.anterior && tipo === 'application/json')
          headers['x-envio-unico'] = (this.apagado ? 'off_' : '') + this.sesion
        if (estado) headers['x-envio-estado'] = estado
        const response = { status, statusText: '', headers, config, data, request: {} }
        const vale = config.validateStatus ? config.validateStatus(status) : true
        setTimeout(
          () => (vale ? ok(response) : mal(new AxiosError(`status ${status}`, 'ERR_BAD_REQUEST', config, {}, response as any))),
          10,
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
        if (!n) this.numeros.set(numero!, { estado: 'cerrado', status: 0, data: '' })
        if (n?.estado === 'hecho') return responder(n.status, n.data, 'hecho')
        const estado = n?.estado ?? 'cerrado'
        return responder(409, '{"message":"x"}', estado)
      }
      if (config.method === 'get') return responder(this.lecturas, '[]')

      const paso = this.guion.shift() ?? 'bien'
      if (paso === 'no-llega') return void setTimeout(sinRed, 10)
      if (paso === 'se-traga') {
        return void setTimeout(() => mal(new AxiosError('timeout', AxiosError.ECONNABORTED, config)), config.timeout || 1e9)
      }
      if (huella && huella !== this.sesion) return responder(409, '{"message":"x"}', 'ajeno')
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
      if (paso === 'demasiadas') return responder(429, '{"message":"Demasiadas peticiones"}')
      if (paso === 'atorada')
        return void setTimeout(
          () =>
            this.numeros.get(numero!)?.estado === 'cerrado' ? responder(409, '{}', 'cerrado') : responder(this.contesta, hacer(), 'nuevo'),
          15_000,
        )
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

const abrirPanel = ({ otraPestana = false } = {}) => {
  const suyos: Desenlace[] = (sabidos = [])
  const susDudas: Desenlace[] = (dudas = [])
  const susFallas: unknown[] = (fallas = [])
  alcanzable = vi.fn()
  sinSesion = vi.fn()
  if (!otraPestana) vivo = ++abiertos // al recargar, lo que hacía la página anterior muere con ella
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
const leer = () => void api.get('/api/v1/dashboard/venues/v1').catch(() => undefined)

beforeEach(async () => {
  vi.useFakeTimers()
  sessionStorage.clear()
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
    expect(servidor.hechas).toHaveLength(1)
  })

  it('sí había llegado y era un rechazo: la pantalla recibe ese rechazo', async () => {
    servidor.guion = ['pierde-la-respuesta']
    servidor.contesta = 400
    const g = crear()
    await pasan(3)
    expect(g.error.response).toMatchObject({ status: 400, data: { message: 'Ese nombre ya existe' } })
  })

  it.each(['no-llega', 'html-502'] as const)('%s: lo manda otra vez con el mismo número; queda uno', async paso => {
    servidor.guion = [paso]
    const g = crear()
    await pasan(3)
    expect(g.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toHaveLength(1)
    const numeros = servidor.recibidas.filter(r => r.url === DESCUENTOS).map(r => r.numero)
    expect([numeros.length, new Set(numeros).size]).toEqual([2, 1])
  })

  it('se la traga la red sin decir nada: se repite solo y queda uno', async () => {
    servidor.guion = ['se-traga']
    const g = crear()
    await pasan(25)
    expect(g.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toHaveLength(1)
  })

  it('20 s sin red: se resuelve solo al volver, sin esperar a la siguiente vuelta', async () => {
    servidor.guion = ['no-llega']
    const g = crear()
    await pasan(0.005)
    servidor.red = false
    await pasan(20)
    expect(g.lista).toBe(false)
    servidor.red = true
    window.dispatchEvent(new Event('online'))
    await pasan(0.1)
    expect(g.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toHaveLength(1)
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
  it.each([20, 60, 290])('sin red %i s: lo dice mientras espera, y al volver queda guardado solo', async segundos => {
    servidor.guion = ['no-llega']
    const g = crear()
    await pasan(0.05)
    servidor.red = false
    expect(seguro.estado()).toEqual({ tarda: false, pendiente: true })
    await pasan(segundos)
    expect([g.lista, seguro.estado()]).toEqual([false, { tarda: true, pendiente: true }])
    servidor.red = true
    await pasan(6)
    expect(g.valor).toMatchObject({ status: 201 })
    expect([servidor.hechas.length, seguro.estado(), sabidos, dudas]).toEqual([1, NADA, [], []])
  })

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
    expect([servidor.hechas.length, sabidos]).toEqual([1, []])
  })

  it.each([
    ['sin red', async () => pasan(305)],
    // La computadora durmió: los relojes despiertan todos juntos.
    ['dormida', async () => void vi.setSystemTime(Date.now() + 6 * 60_000)],
  ])('más de 5 minutos (%s), y no había llegado: ya no lo manda, y dice que no se guardó', async (_como, dejarPasar) => {
    servidor.guion = ['no-llega']
    const g = crear()
    await pasan(0.05)
    servidor.red = false
    await dejarPasar()
    servidor.red = true
    await pasan(6)
    expect(g.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_NO_LLEGO' } })
    expect([servidor.hechas.length, seguro.estado()]).toEqual([0, NADA])
    // Quien esperó tanto quizá ya no está mirando: el error de la pantalla dura 5 s, así que también sale el aviso que se queda.
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
  })

  it('nadie contesta nada: a los 5 minutos deja de mandarlo, y se sabe', async () => {
    servidor.guion = Array<Paso>(40).fill('se-traga')
    const g = crear()
    await pasan(330)
    expect(servidor.hechas).toHaveLength(0)
    expect(g.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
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

  // Un bloqueo de un intermediario se contesta igual siempre: insistir sería hacerla esperar 5 minutos por nada.
  it('un intermediario lo rechaza (403 en HTML): no insiste, pregunta y lo dice', async () => {
    servidor.guion = Array<Paso>(20).fill('html-403')
    const g = crear()
    await pasan(3)
    expect(g.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
    expect(servidor.recibidas.filter(r => r.url === DESCUENTOS)).toHaveLength(1)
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
    const g = crear()
    await pasan(0.05)
    servidor.soloLectura = true
    await pasan(5)
    expect([g.error.response.status, g.error.response.data.code]).toEqual([503, 'GUARDADO_SIN_SABER'])
    expect([servidor.hechas.length, seguro.estado()]).toEqual([1, NADA])
  })
})

describe('el SERVIDOR lo está haciendo, sólo va lento', () => {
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

describe('no manda otra vez lo que ya no corresponde', () => {
  // Van a direcciones distintas, pero son la misma cosa.
  it.each([
    ['activate', 'deactivate'],
    ['enable', 'disable'],
    ['approve', 'reject'],
  ])('%s se pierde y luego %s sí llega: el primero ya no se manda, y lo dice', async (uno, otro) => {
    servidor.guion = ['se-traga']
    const primero = crear('', `/api/v1/dashboard/venues/v1/x/${uno}`)
    await pasan(1)
    const segundo = crear('', `/api/v1/dashboard/venues/v1/x/${otro}`)
    await pasan(1)
    expect(segundo.valor).toMatchObject({ status: 201 })
    await pasan(20)
    expect(primero.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_NO_LLEGO' } })
    expect(servidor.hechas).toHaveLength(1)
  })

  // Codex código r6 #7: el precio corregido salió por el camino de siempre (sin internet) y el viejo, que seguía en camino, se guardaba encima.
  it('lo nuevo salió sin número (el SERVIDOR acaba de apagarlo): lo viejo tampoco se manda otra vez', async () => {
    servidor.guion = ['atorada']
    const viejo = precio(11)
    servidor.apagado = true
    leer()
    await pasan(1)
    void precio(12) // sale como antes, sin número
    await pasan(6)
    expect(viejo.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
    expect(servidor.hechas).toEqual([guardado(12)])
  })

  // Codex código r2 #1: abrir «Pagos» lee las comisiones con un POST, y eso contaba como otro guardado.
  it('lo que sólo lee, aunque sea un POST, no le quita el turno', async () => {
    servidor.guion = ['no-llega', 'bien', 'no-llega', 'bien']
    const g = crear()
    await pasan(0.5)
    void crear('ids', '/api/v1/dashboard/venues/v1/payments/commissions/batch')
    await pasan(5)
    expect(g.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas.filter(h => h.includes(DESCUENTOS))).toHaveLength(1)
  })

  // Codex código r5 #1 y #2: el recorrido de bienvenida se marca solo, y le quitaba el turno a lo que la persona guardó.
  it('lo que el panel recuerda de los recorridos sale como hoy y no le quita el turno', async () => {
    servidor.guion = ['no-llega', 'bien', 'bien']
    const g = crear()
    await pasan(0.5)
    void api.put('/api/v1/dashboard/venues/v1/onboarding-state/platform-welcome-completed', { state: true })
    await pasan(0.05)
    expect(servidor.recibidas.find(r => r.url.includes('onboarding-state'))).toMatchObject({ unaVez: false, numero: undefined })
    await pasan(5)
    expect(g.valor).toMatchObject({ status: 201 })
  })

  it('entró otra persona en otra pestaña, y este panel no lo sabe: no se hace a su nombre', async () => {
    servidor.guion = ['no-llega']
    const g = crear()
    servidor.sesion = 'sesion-b'
    await pasan(6)
    expect(g.error.response).toMatchObject({ status: 503, data: { code: 'GUARDADO_OTRA_SESION' } })
    expect(guardadoSinConfirmar(g.error)).toBe(true)
    expect([servidor.hechas, sabidos, seguro.estado()]).toEqual([[], [], NADA]) // a la otra persona no se le cuenta
    expect(fallas).toHaveLength(1) // pero la pantalla que esperaba no se queda callada (Codex código r10 #3)
    expect(servidor.recibidas.filter(r => r.url === CERRAR)).toHaveLength(0)
  })

  // Codex código r8 #1: al regresar a la sucursal volvía a mandar el contenido.
  it('🔴 fue a otra sucursal y regresó: sólo se pregunta', async () => {
    servidor.guion = Array<Paso>(9).fill('no-llega')
    const g = crear()
    await pasan(4)
    servidor.sesion = 'sesion-a, sucursal 2'
    leer()
    servidor.red = false // la pregunta que sale al cambiar de sucursal tampoco llega
    await pasan(1)
    Object.assign(servidor, { sesion: 'sesion-a', red: true, guion: [] })
    leer()
    await pasan(10)
    expect(g.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
    expect(servidor.hechas).toEqual([])
  })
})

// Codex código r8 #1, r9 #1 y r10 #1, #4 y #5: aquí hubo una fila (lo nuevo esperaba a lo viejo) y lo que esperaba se perdía. Ahora todo sale al
// momento, y lo que ya se reemplazó con algo más nuevo nunca se manda otra vez.
describe('corrige lo mismo mientras el primero está en duda: queda lo último', () => {
  it('🔴 el primero no había llegado: sólo se manda el último, y las dos pantallas reciben lo que le pasó a ése', async () => {
    servidor.guion = Array<Paso>(4).fill('no-llega') // a los 0, 1, 3 y 7 s
    const once = precio(11)
    await pasan(10)
    const trece = precio(13)
    await pasan(6)
    expect([once.valor?.status, trece.valor?.status]).toEqual([201, 201])
    expect(servidor.hechas).toEqual([guardado(13)])
    expect([sabidos, fallas]).toEqual([[], []]) // no «tu cambio no llegó»: el que importa sí
  })

  // Lo nuevo no trae todo lo viejo: si se callara, el nombre se perdería sin que nadie lo dijera.
  it.each([
    ['otro campo: se guardan los dos', { name: 'Café' }, { price: 13 }, [{ price: 13 }, { name: 'Café' }], 201],
    ['sólo una parte: lo viejo ya no se manda y se dice', { name: 'Café', price: 11 }, { price: 13 }, [{ price: 13 }], 'GUARDADO_NO_LLEGO'],
    ['todo y más: cuenta lo nuevo', { price: 11 }, { name: 'Té', price: 13 }, [{ name: 'Té', price: 13 }], 201],
    ['una lista de valores se cambia entera', { dias: [1, 2] }, { dias: [3] }, [{ dias: [3] }], 201],
    [
      'otras cosas de la misma lista: lo viejo se dice',
      { precios: [{ id: 'a', p: 1 }] },
      { precios: [{ id: 'b', p: 2 }] },
      [{ precios: [{ id: 'b', p: 2 }] }],
      'GUARDADO_NO_LLEGO',
    ],
    ['ordena otra categoría: se guardan los dos', [{ id: 'a' }], [{ id: 'b' }], [[{ id: 'b' }], [{ id: 'a' }]], 201],
  ])('🔴 corrige %s', async (_como, viejo, nuevo, quedan, primero) => {
    servidor.guion = ['no-llega']
    const uno = siguiendo(api.put(producto('p1'), viejo))
    await pasan(0.5)
    const dos = siguiendo(api.put(producto('p1'), nuevo))
    await pasan(6)
    expect(dos.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toEqual(quedan.map(q => `put ${producto('p1')} ${JSON.stringify(q)}`))
    expect(uno.valor?.status ?? uno.error.response.data.code).toBe(primero)
  })

  it('🔴 el primero sí había llegado: se guardan los dos, en orden (la misma clase arrastrada dos veces)', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const once = precio(11)
    await pasan(0.5)
    const trece = precio(13)
    await pasan(5)
    expect([once.valor?.status, trece.valor?.status]).toEqual([201, 201])
    expect(servidor.hechas).toEqual([guardado(11), guardado(13)])
  })

  it('🔴 cinco precios capturados sin internet: al volver queda el último de cada producto, una vez', async () => {
    servidor.red = false
    const todos = [precio(1, 'a')]
    for (const [p, id] of [
      [2, 'b'],
      [3, 'a'],
      [4, 'c'],
      [5, 'a'],
    ] as const) {
      await pasan(3)
      todos.push(precio(p, id))
    }
    await pasan(20)
    expect([servidor.hechas, seguro.estado()]).toEqual([[], { tarda: true, pendiente: true }])
    servidor.red = true
    await pasan(10)
    expect([...servidor.hechas].sort()).toEqual([guardado(5, 'a'), guardado(2, 'b'), guardado(4, 'c')])
    expect(todos.map(g => g.valor?.status)).toEqual([201, 201, 201, 201, 201])
    expect([sabidos, fallas, seguro.estado()]).toEqual([[], [], NADA])
  })

  // Codex código r9 #1: atorada en la red, la de $11 llegaba después de la de $13 y quedaba encima.
  it.each([[[13]], [[13, 15]], [[13, 14, 15, 16]]])('🔴 el 11 sigue atorado en la red y salen %j: el 11 ya no entra', async siguen => {
    servidor.guion = ['atorada']
    const once = precio(11)
    await pasan(4)
    for (const p of siguen) void precio(p)
    await pasan(1)
    expect(servidor.hechas).toEqual(siguen.map(p => guardado(p)))
    await pasan(15) // aquí llega
    expect(servidor.hechas).toEqual(siguen.map(p => guardado(p)))
    expect(once.valor).toMatchObject({ status: 201 })
  })

  it('el SERVIDOR lo está haciendo, sólo va lento: nadie espera, a nadie se le dice que no', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    const once = precio(11)
    await pasan(4)
    const trece = precio(13)
    await pasan(1)
    expect(trece.valor).toMatchObject({ status: 201 })
    servidor.terminar[0]()
    await pasan(6)
    expect([once.valor?.status, sabidos, fallas]).toEqual([201, [], []])
  })

  // Codex código r10 #4: B esperaba detrás de la corrección de A, 60 s, y a los 5 min se perdían los dos.
  it('🔴 otro producto no espera a nadie', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    precio(11)
    await pasan(1)
    precio(13)
    leer()
    await pasan(1)
    const otro = precio(33, 'p2')
    await pasan(1)
    expect(otro.valor).toMatchObject({ status: 201 })
  })

  // Codex código r10 #5: ordenar es un POST, y el segundo orden se tiraba por «repetido».
  it.each([
    ['no llegó', 'no-llega', [2]],
    ['sí llegó', 'pierde-la-respuesta', [1, 2]],
  ] as const)('🔴 ordena dos veces y el primero %s: queda el segundo orden', async (_como, paso, quedan) => {
    const ORDEN = '/api/v1/dashboard/venues/v1/menus/reorder'
    const ordenar = (n: number) => siguiendo(api.post(ORDEN, [{ id: 'm1', displayOrder: n }]))
    servidor.guion = [paso]
    ordenar(1)
    await pasan(0.5)
    const dos = ordenar(2)
    await pasan(6)
    expect(dos.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toEqual(quedan.map(n => `post ${ORDEN} [{"id":"m1","displayOrder":${n}}]`))
  })

  it('crear dos cosas en el mismo lugar no es corregir: las dos se guardan', async () => {
    servidor.guion = ['no-llega']
    const uno = crear('SKU-1')
    await pasan(0.5)
    const dos = crear('SKU-2')
    await pasan(6)
    expect([uno.valor?.status, dos.valor?.status, servidor.hechas.length]).toEqual([201, 201, 2])
  })

  // Codex código r1 y r3: la persona no ve que se guardó, toca otra vez, y quedaban dos.
  it.each([
    ['ya se sabe que se perdió', 'pierde-la-respuesta', 0.5],
    ['la red se lo tragó y ya se le dijo que tarda', 'se-cuelga-y-lo-hace', 9],
  ] as const)('🔴 toca otra vez lo mismo cuando %s: se crea uno, y las dos veces se le dice', async (_como, paso, cuando) => {
    servidor.guion = [paso]
    const uno = crear('SKU-1')
    await pasan(cuando)
    const dos = crear('SKU-1')
    await pasan(1)
    servidor.terminar.forEach(fn => fn())
    await pasan(20)
    expect([uno.valor?.status, dos.valor?.status, servidor.hechas.length]).toEqual([201, 201, 1])
  })

  it('con la red bien, dos toques iguales son dos (sumar una pieza y otra)', async () => {
    crear('+1')
    await pasan(0.005)
    crear('+1')
    await pasan(1)
    expect(servidor.hechas).toHaveLength(2)
  })

  it('su sesión venció con el primero en duda, vuelve y lo corrige: del viejo ya no se dice que no llegó', async () => {
    servidor.guion = ['no-llega']
    const once = precio(11)
    await pasan(0.5)
    servidor.vencida = true
    await pasan(1)
    expect(once.error.response.status).toBe(401)
    servidor.vencida = false
    precio(13)
    await pasan(6)
    expect(servidor.hechas).toEqual([guardado(13)])
    expect(sabidos.map(d => d.tipo)).toEqual(['olvidado'])
  })

  it('A, B y otra vez A: queda A', async () => {
    servidor.red = false
    precio(11)
    await pasan(0.3)
    precio(13)
    await pasan(0.3)
    const otra = precio(11)
    await pasan(1)
    servidor.red = true
    await pasan(6)
    expect(otra.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas[servidor.hechas.length - 1]).toBe(guardado(11))
  })

  it('el último tampoco se pudo guardar: a las dos se les dice que no, y el aviso sale una vez', async () => {
    servidor.red = false
    const once = precio(11)
    await pasan(1)
    const trece = precio(13)
    await pasan(400)
    servidor.red = true
    await pasan(40)
    expect([once, trece].map(g => g.error.response.data.code)).toEqual(['GUARDADO_NO_LLEGO', 'GUARDADO_NO_LLEGO'])
    expect([servidor.hechas, sabidos.map(d => d.tipo)]).toEqual([[], ['cerrado']])
  })

  it('🔴 con el WiFi apagado, lo que se pide después también espera a que vuelva, y se guardan los dos', async () => {
    servidor.guion = ['no-llega']
    const once = precio(11)
    await pasan(0.5)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    servidor.red = false
    const doce = precio(12, 'p2')
    await pasan(10)
    expect([once.lista, doce.lista]).toEqual([false, false])
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    servidor.red = true
    await pasan(6)
    expect([once.valor?.status, doce.valor?.status]).toEqual([201, 201])
    expect([...servidor.hechas].sort()).toEqual([guardado(11), guardado(12, 'p2')])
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

  it('avisa dónde se está guardando y desde cuándo se pidió', async () => {
    const lugares: Array<[string, number]> = []
    seguro.alIntentar((l, desde) => lugares.push([l, desde]))
    const inicio = Date.now()
    servidor.guion = ['no-llega']
    precio(11)
    await pasan(0.5)
    precio(13)
    await pasan(5)
    expect(lugares).toEqual([
      [`put ${producto('p1')}`, inicio],
      [`put ${producto('p1')}`, inicio + 500],
    ])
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

describe('recargar a medio guardado', () => {
  it('ya lo había corregido: al volver sólo se habla de lo último', async () => {
    servidor.red = false
    precio(11)
    await pasan(1)
    precio(13)
    await pasan(1)
    servidor.red = true
    abrirPanel()
    leer()
    await pasan(2)
    expect(sabidos).toHaveLength(1)
  })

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
  // Codex código r8 #3: la persona ya estaba en otra página y sólo veía desaparecer «Seguimos guardando tu cambio».
  it('🔴 además de contestarle a la pantalla, se dice; un rechazo al momento, no', async () => {
    servidor.contesta = 400
    crear()
    await pasan(1)
    expect(sabidos).toEqual([])
    servidor.guion = ['no-llega']
    const g = crear()
    await pasan(3)
    expect(g.error.response.status).toBe(400)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: false, enPantalla: true, mensaje: 'Ese nombre ya existe' }])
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
    expect(servidor.recibidas.filter(r => r.url === DESCUENTOS)).toHaveLength(2)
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
  // Codex código r10 #1: la copia cerraba el número de $113, que todavía esperaba su turno.
  it('🔴 $111 tarda y ya se corrigió a $113: la copia no le quita el $113', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    precio(111)
    await pasan(1)
    const corregido = precio(113)
    await pasan(2)
    abrirPanel({ otraPestana: true })
    leer()
    await pasan(5)
    expect(corregido.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toEqual([guardado(113)])
    expect(sabidos.some(d => d.tipo === 'cerrado')).toBe(false)
  })

  it.each([0, 0.5, 1.5])('las dos dicen lo mismo (la copia abre a los %s s)', async cuando => {
    servidor.guion = ['no-llega']
    const original = crear()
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

  it('sin internet desde antes: falla al momento y no sale nada', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    servidor.red = false
    const g = crear()
    await pasan(0.1)
    expect(g.error).toMatchObject({ code: 'ERR_NETWORK' })
    expect(seguro.estado().pendiente).toBe(false)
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

it('sin HTTPS no hay `randomUUID`: se guarda igual', async () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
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
