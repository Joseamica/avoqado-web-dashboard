/**
 * hz:dffff673:D9 — si se pierde la respuesta de un guardado, el panel lo repite con el mismo número o pregunta si llegó, y dice la verdad. Aquí el SERVIDOR es de mentira pero hace lo
 * que hace el de verdad (`envioUnico.middleware.ts`): aparta cada número, contesta lo ya contestado y cierra los que no llegaron. Lo que se cuenta
 * al final de cada caso es `servidor.hechas`: cuántas veces se guardó de verdad.
 */
import axios, { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearGuardadoSeguro, type Desenlace } from '../guardadoSeguro'
import { guardadoSinConfirmar } from '../sinRespuestaClara'

const DESCUENTOS = '/api/v1/dashboard/venues/v1/discounts'
const CERRAR = '/api/v1/dashboard/envios/cerrar'
type Paso = 'bien' | 'se-traga' | 'pierde-la-respuesta' | 'no-llega' | 'se-cuelga-y-lo-hace' | 'se-corta-y-sigue-haciendolo' | 'html-502'

class Servidor {
  hechas: string[] = []
  recibidas: Array<{ url: string; numero?: string; timeout?: number; unaVez: boolean }> = []
  numeros = new Map<string, { estado: 'hecho' | 'en-curso' | 'cerrado'; status: number; data: string }>()
  guion: Paso[] = []
  red = true
  sesion: string | null = 'sesion-a'
  contesta = 201
  lecturas = 200
  vencida = false // la sesión venció: 401 a todo, sin huella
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
        if (this.sesion && !this.anterior && tipo === 'application/json') headers['x-envio-unico'] = this.sesion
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
      if (this.anterior && unaVez) return responder(404, 'Cannot POST', undefined, 'text/html')

      if (url === CERRAR) {
        if (this.anterior) return responder(404, '{"message":"Not found"}')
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
let alcanzable: ReturnType<typeof vi.fn<(si: boolean) => void>>
let sinSesion: ReturnType<typeof vi.fn<(r: AxiosResponse) => void>>
let abiertos = 0
let vivo = 0

const abrirPanel = ({ otraPestana = false } = {}) => {
  const suyos: Desenlace[] = (sabidos = [])
  const susDudas: Desenlace[] = (dudas = [])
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
const ultima = () => servidor.recibidas[servidor.recibidas.length - 1]
const pasan = (segundos: number) => vi.advanceTimersByTimeAsync(segundos * 1000)
const crear = (nombre = 'A', url = DESCUENTOS) => siguiendo(api.post(url, { nombre }))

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
    expect([servidor.hechas.length, seguro.estado(), sessionStorage.length]).toEqual([1, { tarda: undefined, pendiente: false }, 0])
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

// Dirección 4 (28-dic): a los 45 s se le contestaba «no sabemos» a cada pantalla, y cada una lo decía a su modo. Square espera y se resuelve sola.
describe('la pantalla espera la verdad', () => {
  it.each([60, 290])('sin red %i s: al volver queda guardado solo, como si nada', async segundos => {
    servidor.guion = ['no-llega']
    const g = crear()
    await pasan(0.005)
    servidor.red = false
    await pasan(segundos)
    expect(g.lista).toBe(false)
    servidor.red = true
    await pasan(6)
    expect(g.valor).toMatchObject({ status: 201 })
    expect([servidor.hechas.length, sabidos, dudas]).toEqual([1, [], []])
  })

  // Codex dirección r1: la computadora durmió seis minutos y el reintento despertaba antes que el tope.
  it('si la computadora durmió más del tope, al despertar ya no lo manda: pregunta', async () => {
    servidor.guion = ['no-llega']
    const g = crear()
    await pasan(0.5)
    vi.setSystemTime(Date.now() + 6 * 60_000)
    await pasan(6)
    expect(servidor.hechas).toHaveLength(0)
    expect(g.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
  })
})

// Codex código r5 #3 y dirección r1 #1 y #2: la respuesta tardía borraba la corrección (guardó 10, escribió 20, quedaba 10) o cerraba otra ventana.
describe('ya escribió otra cosa mientras se averiguaba', () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
  let el: HTMLElement
  beforeEach(() => {
    el = document.body.appendChild(document.createElement('div'))
    el.innerHTML =
      '<input /><button role="switch"></button><div role="option">Otra</div><button id="otro"></button><input type="checkbox" aria-hidden="true" />'
  })
  afterEach(() => el.remove())

  it.each(['escribe', 'mueve un interruptor', 'elige de una lista', 'elige de una lista con el teclado'])(
    '%s: su pantalla no recibe el «ya quedó»; se dice aparte',
    async que => {
      servidor.guion = ['pierde-la-respuesta']
      const g = crear()
      await pasan(0.05)
      if (que === 'escribe') await user.type(el.querySelector('input')!, '20')
      else if (que === 'mueve un interruptor') await user.click(el.querySelector('[role=switch]')!)
      else {
        // Medido en Chromium: la lista de Radix se quita al soltar el ratón (o con Enter) y nunca llega el `click`.
        const opcion = el.querySelector<HTMLElement>('[role=option]')!
        for (const e of ['pointerup', 'keydown']) opcion.addEventListener(e, () => opcion.remove())
        opcion.tabIndex = 0
        if (que.endsWith('teclado')) {
          opcion.focus()
          await user.keyboard('{Enter}')
        } else await user.click(opcion)
      }
      await pasan(5)
      expect(g.error.response).toMatchObject({ status: 503, data: { code: 'GUARDADO_SI_LLEGO' } })
      expect(guardadoSinConfirmar(g.error)).toBe(true) // no es un «no»: la que distingue relee en vez de decir que falló
      expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true, escribio: true }])
      expect(servidor.hechas).toHaveLength(1)
    },
  )

  it('sólo tocó otro botón, o la pantalla movió sola un interruptor: recibe su resultado', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(0.05)
    await user.click(el.querySelector('#otro')!)
    el.querySelector('[aria-hidden]')!.dispatchEvent(new Event('click', { bubbles: true })) // lo que hace Radix al cambiar por código
    await pasan(5)
    expect(g.valor).toMatchObject({ status: 201 })
  })

  it('un rechazo sí le llega: no borra nada', async () => {
    servidor.contesta = 409
    servidor.guion = ['pierde-la-respuesta']
    const g = crear()
    await pasan(0.05)
    await user.type(el.querySelector('input')!, '20')
    await pasan(5)
    expect(g.error.response).toMatchObject({ status: 409, data: { message: 'Ese nombre ya existe' } })
    expect(sabidos).toEqual([])
  })

  it('sin ningún corte, sólo lento: como hoy', async () => {
    servidor.guion = ['bien']
    const g = crear()
    await user.type(el.querySelector('input')!, '20')
    await pasan(1)
    expect(g.valor).toMatchObject({ status: 201 })
  })
})

describe('más de 5 minutos sin saber', () => {
  const cortar = async (paso: Paso) => {
    servidor.guion = [paso]
    const g = crear()
    await pasan(0.05)
    servidor.red = false
    await pasan(299)
    expect(g.lista).toBe(false)
    await pasan(2)
    expect(g.error.response).toMatchObject({ status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR' } })
    expect(guardadoSinConfirmar(g.error)).toBe(true)
    expect(seguro.estado().pendiente).toBe(true)
  }

  it('suelta la pantalla y, al volver la red, dice que sí llegó', async () => {
    await cortar('pierde-la-respuesta')
    await pasan(120)
    servidor.red = true
    await pasan(31)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true, desde: expect.any(Number), lugar: `post ${DESCUENTOS}` }])
    // El mismo del que se dijo «no pudimos confirmar»: así ese aviso se cambia por éste.
    expect(dudas).toMatchObject([{ tipo: 'por-confirmar', numero: sabidos[0].numero }])
    expect([servidor.hechas.length, seguro.estado().pendiente, sessionStorage.length]).toEqual([1, false, 0])
  })

  it('sí llegó, pero no salió bien (rechazo, o un 207 con algo que falló): lo dice', async () => {
    servidor.contesta = 409
    await cortar('pierde-la-respuesta')
    servidor.red = true
    await pasan(31)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: false, mensaje: 'Ese nombre ya existe' }])
    servidor.contesta = 207
    await cortar('pierde-la-respuesta')
    servidor.red = true
    await pasan(31)
    expect(sabidos[1]).toMatchObject({ tipo: 'hecho', bien: false })
  })

  // Codex código r2 #5 y r3 #4: hay ~20 maneras de contestar 2xx con algo sin hacer, y otras tantas de decir «omitido» habiendo cumplido. El
  // panel no las adivina: dice que llegó y pide ver si quedó completo. Sólo un `success: false` es un problema seguro.
  it.each([
    ['agrupar familias', '{"success":true,"data":{"applied":[],"skipped":[{"reason":"x"}]}}', true],
    ['pólizas sin el efectivo, como lo configuró', '{"posted":7,"skipped":1}', true],
    ['un gasto sin su cuenta contable', '{"marked":false,"missingMappings":["BANK"]}', true],
    ['un 207', '{"success":false,"results":[]}', false],
  ])('%s', async (_que, data, bien) => {
    await cortar('pierde-la-respuesta')
    for (const n of servidor.numeros.values()) n.data = data
    servidor.red = true
    await pasan(31)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien }])
  })

  it('no había llegado: dice que no se guardó y NO lo manda por su cuenta', async () => {
    await cortar('no-llega')
    servidor.red = true
    await pasan(31)
    expect(sabidos).toMatchObject([{ tipo: 'cerrado' }])
    expect(servidor.hechas).toHaveLength(0)
  })

  it('cualquier respuesta buena del panel lo despierta', async () => {
    await cortar('pierde-la-respuesta')
    await pasan(600)
    servidor.red = true
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(0.1)
    expect(sabidos).toMatchObject([{ tipo: 'hecho' }])
  })

  it('con corte y todavía haciéndose: también se suelta, y avisa cuando termina', async () => {
    servidor.guion = ['se-corta-y-sigue-haciendolo']
    const g = crear()
    await pasan(301)
    expect(g.error.response.data.code).toBe('GUARDADO_POR_CONFIRMAR')
    servidor.terminar[0]()
    await pasan(31)
    expect(sabidos).toMatchObject([{ tipo: 'hecho' }])
  })

  it('sin corte, sólo lento: espera a que termine, como hoy', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    const g = crear()
    await pasan(100)
    expect(g.lista).toBe(false)
    servidor.terminar[0]()
    await pasan(6)
    expect(g.valor).toMatchObject({ status: 201 })
  })

  // Codex código r1 #6: un cuerpo grande tiene más tiempo sólo si ni a 10 KB/s le alcanza para subir.
  it.each([
    [1, 300],
    [5000, 520],
  ])('nadie contesta nada (%i KB): se suelta a los %i s, y después sólo pregunta', async (kb, segundos) => {
    servidor.guion = Array<Paso>(40).fill('se-traga')
    const g = crear('x'.repeat(kb * 1024))
    await pasan(segundos - 10)
    expect(g.lista).toBe(false)
    await pasan(30)
    expect(g.error.response.data.code).toBe('GUARDADO_POR_CONFIRMAR')
    await pasan(60)
    expect(ultima().url).toBe(CERRAR)
    expect([servidor.hechas.length, sabidos]).toMatchObject([0, [{ tipo: 'cerrado' }]])
  })

  // Codex código r2 #4: el 401 se tiraba, y al tocar «Guardar» otra vez salía «todavía se está guardando».
  it('vuelve la red y la sesión ya venció: manda a iniciar sesión, y al entrar dice si llegó', async () => {
    await cortar('pierde-la-respuesta')
    servidor.vencida = true
    servidor.red = true
    await pasan(31)
    expect(sinSesion).toHaveBeenCalledWith(expect.objectContaining({ status: 401, data: '{"message":"Sesión vencida"}' }))
    expect(sabidos).toEqual([])
    abrirPanel()
    servidor.vencida = false
    void api.get('/api/v1/dashboard/venues/v1')
    await pasan(2)
    expect(sabidos).toMatchObject([{ tipo: 'hecho', bien: true }])
  })

  it('a las 23 h ya no pregunta: dice que no sabe', async () => {
    await cortar('pierde-la-respuesta')
    await pasan(23 * 3600)
    expect(sabidos).toMatchObject([{ tipo: 'sin-saber' }])
  })
})

describe('no manda otra vez lo que ya no corresponde', () => {
  it('salió otro guardado después: el primero se cierra y dice que no se guardó', async () => {
    servidor.guion = ['no-llega']
    const prender = crear('prender', '/api/v1/dashboard/venues/v1/x/prender')
    await pasan(0.5)
    const apagar = crear('apagar', '/api/v1/dashboard/venues/v1/x/apagar')
    await pasan(3)
    expect(apagar.valor).toMatchObject({ status: 201 })
    expect(prender.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_NO_LLEGO' } })
    expect(servidor.hechas).toHaveLength(1)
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
    await pasan(4)
    expect(g.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
    expect(servidor.hechas).toHaveLength(0)
  })
})

describe('guardar otra vez en el mismo lugar', () => {
  it('un intermediario caído no hace olvidar que hay uno por averiguar', async () => {
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.05)
    servidor.red = false
    await pasan(46)
    servidor.red = true
    servidor.sesion = null
    servidor.lecturas = 502
    void api.get('/api/v1/dashboard/venues/v1').catch(() => undefined)
    servidor.sesion = 'sesion-a'
    const dos = crear()
    await pasan(1)
    expect(dos.error.response.data.code).toBe('GUARDADO_ANTERIOR_LLEGO')
    expect(servidor.hechas).toHaveLength(1)
  })

  it('mientras el anterior se averigua y sí había llegado: el segundo no sale; el tercero, sí', async () => {
    servidor.guion = ['pierde-la-respuesta']
    const uno = crear('SKU-1')
    await pasan(0.5)
    const dos = crear('SKU-2')
    await pasan(3)
    expect(uno.valor).toMatchObject({ status: 201 })
    expect(dos.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_ANTERIOR_LLEGO' } })
    expect(servidor.hechas).toHaveLength(1)
    const tres = crear('SKU-3')
    await pasan(1)
    expect([tres.valor!.status, servidor.hechas.length]).toEqual([201, 2])
  })

  it('el anterior no había llegado: ya no sale; el segundo sí, y queda uno', async () => {
    servidor.guion = ['no-llega']
    const uno = crear('viejo')
    await pasan(0.05)
    servidor.red = false
    await pasan(46)
    servidor.red = true
    const dos = crear('nuevo')
    await pasan(1)
    expect(uno.error.response.data.code).toBe('GUARDADO_NO_LLEGO')
    expect(dos.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toEqual([`post ${DESCUENTOS} {"nombre":"nuevo"}`])
  })

  // Codex código r3 #1: se averiguaba sólo el primero, y con ése basta para dejar salir lo que el segundo ya había hecho.
  it('dos perdidos en el mismo lugar: el nuevo espera a saber de los dos', async () => {
    servidor.guion = ['no-llega', 'pierde-la-respuesta']
    crear('SKU-1')
    crear('SKU-2')
    await pasan(0.05)
    servidor.red = false
    await pasan(46)
    servidor.red = true
    const tres = crear('SKU-2')
    await pasan(2)
    expect(tres.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_ANTERIOR_LLEGO' } })
    expect(servidor.hechas).toHaveLength(1)
  })

  it('sigue sin haber red: no sale nada y lo dice', async () => {
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.05)
    servidor.red = false
    await pasan(46)
    const antes = servidor.recibidas.length
    const dos = crear()
    await pasan(9)
    expect(dos.error.response).toMatchObject({ status: 424, data: { code: 'GUARDADO_SIN_CONEXION' } })
    // «No se mandó» es un no; «no sabemos» no lo es. Las pantallas que lo distinguen lo ven igual que hoy (Codex código r2 #2).
    expect(guardadoSinConfirmar(dos.error)).toBe(false)
    expect(servidor.recibidas).toHaveLength(antes)
  })

  it('… y lo anterior se sigue guardando solo al volver', async () => {
    servidor.guion = ['no-llega']
    const uno = crear('uno')
    await pasan(0.05)
    servidor.red = false
    await pasan(20)
    crear('dos')
    await pasan(9)
    servidor.red = true
    await pasan(6)
    expect(uno.valor).toMatchObject({ status: 201 })
    expect(servidor.hechas).toEqual([`post ${DESCUENTOS} {"nombre":"uno"}`])
  })

  it('avisa dónde se está guardando, cuando de verdad sale', async () => {
    const lugares: string[] = []
    seguro.alIntentar(l => lugares.push(l))
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.5)
    crear() // no sale: el anterior sí llegó
    await pasan(3)
    expect(lugares).toEqual([`post ${DESCUENTOS}`])
  })

  it('en otro lugar no espera a nadie', async () => {
    servidor.guion = ['se-corta-y-sigue-haciendolo']
    crear()
    await pasan(46)
    const otro = crear('B', '/api/v1/dashboard/venues/v1/customer-groups')
    await pasan(0.1)
    expect(otro.valor).toMatchObject({ status: 201 })
  })
})

describe('recargar a medio guardado', () => {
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
    ['está apagado (los sigue respetando)', () => (servidor.sesion = null), 0, 'hecho'],
    ['regresó la versión anterior', () => (servidor.anterior = true), 0, 'sin-saber'],
    ['y ya pasó un día', () => (servidor.sesion = null), 24, 'sin-saber'],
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

// Codex código r1 #4 y visto en el navegador (caso 30): la persona veía «Guardando…» 45 s y luego «cuando vuelva la conexión», con la conexión bien.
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
  it('al soltar la pantalla ya no dice que «sigue en eso»', async () => {
    servidor.guion = ['pierde-la-respuesta']
    crear()
    await pasan(0.05)
    servidor.red = false
    await pasan(290)
    expect(seguro.estado()).toEqual({ tarda: 'sin-red', pendiente: true })
    await pasan(12)
    expect(seguro.estado()).toEqual({ tarda: undefined, pendiente: true })
  })

  it('a los 8 s avisa que tarda; al terminar se quita', async () => {
    servidor.guion = ['se-cuelga-y-lo-hace']
    crear()
    const vistos: unknown[] = []
    seguro.subscribe(() => vistos.push(seguro.estado().tarda))
    await pasan(7.9)
    expect(seguro.estado().tarda).toBeUndefined()
    await pasan(0.2)
    expect(seguro.estado().tarda).toBe('lento')
    servidor.terminar[0]()
    await pasan(40)
    expect(seguro.estado()).toEqual({ tarda: undefined, pendiente: false })
    expect(vistos).toContain('lento')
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
