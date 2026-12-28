/**
 * Si se pierde la respuesta de un guardado, el panel pregunta si llegó y dice la verdad (hz:dffff673:D9).
 *
 * Antes: el cambio se guardaba, la respuesta se perdía, la pantalla decía «Error, intenta de nuevo», la persona tocaba otra vez y quedaban dos.
 * Ahora cada guardado sale con su número y, si no se sabe cómo acabó, se le pregunta al SERVIDOR por ese número (`/envios/cerrar`, que nunca
 * ejecuta nada). Contesta «sí llegó, y esto contesté» o «no llegó, y ya no va a entrar»; con la segunda se manda de nuevo sin riesgo.
 *
 * - A los 45 s se suelta la pantalla y se sigue preguntando. Lo soltado ya NUNCA se manda otra vez: sólo se averigua y se avisa.
 * - Guardar otra vez en el mismo lugar espera a saber del anterior. No se comparan contenidos: nadie adivina si dos toques son el mismo.
 * - Lo que ya trae su propia protección (llave, plazo, señal, `repetible`, `deFondo`) no pasa por aquí. Tampoco los archivos.
 *
 * Es un adaptador de axios: va debajo de los interceptores de `api.ts`, que ven el resultado final y nada más.
 * SERVIDOR: `src/middlewares/envioUnico.middleware.ts`. Diseño: `docs/superpowers/specs/2026-12-27-guardado-seguro-panel-design.md` del workspace.
 */
import axios, {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosRequestConfig,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import i18n from 'i18next'

const PANEL = '/api/v1/dashboard/'
const CERRAR = `${PANEL}envios/cerrar`
/** Ponen cookies, son del asistente o sólo calculan. `envioUnicoGuard.test.ts` del SERVIDOR vigila que lo demás pase por el número. */
const FUERA = /^\/api\/v1\/dashboard\/(auth|assistant)\/|\/impersonation\/|\/(preview|simulate|calculate-points|calculate-discount)$/
const ESCRITURAS = ['post', 'put', 'patch', 'delete']

const SOLTAR_MS = 45_000
/** Sin ningún corte, el SERVIDOR sólo va lento: hoy también se espera a que termine. */
const SOLTAR_SIN_CORTE_MS = 5 * 60_000
/** Menos que esto no alcanza para mandarlo otra vez antes de soltar la pantalla. */
const MINIMO_PARA_OTRO_INTENTO_MS = 15_000
const TARDA_MS = 8_000
const PLAZO_DEL_INTENTO_MS = 30_000
const PLAZO_DE_LA_PREGUNTA_MS = 8_000
/** El SERVIDOR olvida los números a las 24 h. */
const VIGENCIA_MS = 23 * 3_600_000
const ANOTADOS = 'guardados-pendientes'

type Veredicto = { tipo: 'hecho'; respuesta: AxiosResponse } | { tipo: 'cerrado' | 'sin-saber' | 'ajeno' }
/** En qué quedó un guardado cuya pantalla ya se había soltado. */
export type Desenlace = { tipo: 'hecho'; status: number; mensaje?: string } | { tipo: 'cerrado' | 'sin-saber' }

type Motivo = 'POR_CONFIRMAR' | 'NO_LLEGO' | 'SIN_SABER' | 'ANTERIOR_LLEGO' | 'ANTERIOR_EN_CURSO' | 'SIN_CONEXION'

interface Pendiente {
  numero: string
  /** Método y dirección: «el mismo lugar». */
  lugar: string
  desde: number
  /** Se perdió una respuesta: hay que averiguar. */
  perdido: boolean
  /** Hubo al menos un corte (no sólo lentitud). */
  corte: boolean
  /** La última pregunta no tuvo respuesta. */
  sinRed: boolean
  soltado: boolean
  soltar: () => void
  despertar: () => void
  fin: Promise<Veredicto>
}

interface Opciones {
  mandar: AxiosAdapter
  /** Lo que lleva la pregunta: dirección base y cookies. */
  base: AxiosRequestConfig
  traeProteccion: (config: InternalAxiosRequestConfig) => boolean
  alcanzable: (si: boolean) => void
}

const espera = (ms: number) => new Promise<void>(listo => setTimeout(listo, ms))
const direccion = (config: AxiosRequestConfig) => new URL(axios.getUri(config), window.location.origin)
const encabezado = (r: AxiosResponse, nombre: string) => AxiosHeaders.from(r.headers as AxiosHeaders).get(nombre) as string | undefined

export function crearGuardadoSeguro({ mandar, base, traeProteccion, alcanzable }: Opciones) {
  const pendientes = new Set<Pendiente>()
  const alCambiar = new Set<() => void>()
  const interesados = new Set<(d: Desenlace) => void>()
  const alFallar = new Set<(mensaje: string) => void>()
  /** ¿El SERVIDOR sabe de números? Lo dice en cada respuesta de `/dashboard`. */
  let avisa = false
  /** La huella de la sesión con que contestó la última vez: si cambia, lo anterior ya no se manda otra vez. */
  let sesion: string | null = null
  let conSesion: () => void = () => undefined
  const yaHaySesion = new Promise<void>(listo => (conSesion = listo))
  /** El número de orden del último guardado que salió. */
  let salidas = 0

  const notificar = () => alCambiar.forEach(fn => fn())
  const edad = (p: Pendiente) => Date.now() - p.desde

  function falla(motivo: Motivo, config: InternalAxiosRequestConfig): AxiosError {
    const message = i18n.t(`guardado.${motivo}`)
    alFallar.forEach(fn => fn(message))
    const data = { code: `GUARDADO_${motivo}`, message }
    const response = { status: 503, statusText: '', headers: {}, config, data } as AxiosResponse
    return new AxiosError(message, AxiosError.ERR_BAD_RESPONSE, config, undefined, response)
  }

  function anotar() {
    try {
      if (pendientes.size === 0) sessionStorage.removeItem(ANOTADOS)
      else sessionStorage.setItem(ANOTADOS, JSON.stringify([...pendientes].map(({ numero, lugar, desde }) => ({ numero, lugar, desde }))))
    } catch {
      // Sin almacén sólo se pierde lo de recargar.
    }
    notificar()
  }

  function mirar(config: AxiosRequestConfig, r: AxiosResponse) {
    const ruta = direccion(config).pathname
    if (!ruta.startsWith(PANEL)) return
    const aviso = encabezado(r, 'x-envio-unico')
    // Un HTML es de un intermediario: no dice nada del SERVIDOR.
    if (!aviso && esHtml(r)) return
    avisa = !!aviso
    if (aviso && aviso !== '1') {
      sesion = aviso
      conSesion()
    }
    if (ruta !== CERRAR) pendientes.forEach(p => p.sinRed && p.despertar())
  }

  /** Manda y devuelve la respuesta que sea, o por qué no la hubo. */
  async function pedir(config: InternalAxiosRequestConfig): Promise<AxiosResponse | 'corte' | 'plazo'> {
    try {
      const r = await mandar({ ...config, validateStatus: () => true })
      alcanzable(true)
      mirar(config, r)
      return r
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error
      if (error.code === AxiosError.ECONNABORTED || error.code === AxiosError.ETIMEDOUT) return 'plazo'
      alcanzable(false)
      return 'corte'
    }
  }

  /** Qué dice una respuesta sobre el guardado; `null`: nada todavía. */
  function veredicto(p: Pendiente, r: AxiosResponse | 'corte' | 'plazo', esPregunta: boolean): Veredicto | null {
    p.sinRed = typeof r === 'string'
    if (typeof r !== 'string') {
      const estado = encabezado(r, 'x-envio-estado')
      if (estado === 'nuevo' || estado === 'hecho') return { tipo: 'hecho', respuesta: r }
      if (estado === 'cerrado' || estado === 'sin-saber' || estado === 'ajeno') return { tipo: estado }
      if (estado === 'en-curso') return null
      if (!estado) {
        const nuestra = !!encabezado(r, 'x-envio-unico')
        // Una versión anterior del SERVIDOR no conoce la pregunta: no se sabe, y no se repite.
        if (esPregunta && !nuestra && r.status === 404 && !esHtml(r)) return { tipo: 'sin-saber' }
        if (!esPregunta && (nuestra || (r.status < 500 && r.status !== 408 && !esHtml(r)))) return { tipo: 'hecho', respuesta: r }
      }
    }
    if (r !== 'plazo' || esPregunta) p.corte = true
    return null
  }

  async function averiguar(p: Pendiente): Promise<Veredicto> {
    for (let vuelta = 0; ; vuelta++) {
      const pausa = [1, 2, 4][vuelta] ?? (edad(p) < SOLTAR_SIN_CORTE_MS ? 5 : 30)
      await Promise.race([espera(pausa * 1000), new Promise<void>(listo => (p.despertar = listo))])
      if (edad(p) >= VIGENCIA_MS) return { tipo: 'sin-saber' }
      const headers = new AxiosHeaders({ 'Idempotency-Key': p.numero })
      const v = veredicto(p, await pedir({ ...base, method: 'post', url: CERRAR, headers, timeout: PLAZO_DE_LA_PREGUNTA_MS }), true)
      if (v) return v
      soltarSiToca(p)
    }
  }

  async function seguir(p: Pendiente, config: InternalAxiosRequestConfig): Promise<Veredicto> {
    const orden = salidas
    const suya = sesion
    const pesa = typeof config.data === 'string' ? config.data.length : 0
    for (;;) {
      const headers = new AxiosHeaders(config.headers).set('Idempotency-Key', p.numero)
      const r = await pedir({ ...config, headers, timeout: PLAZO_DEL_INTENTO_MS + pesa / 10 }) // 10 bytes por ms: aguanta 10 KB/s
      let v = veredicto(p, r, false)
      if (!v) {
        p.perdido = true
        notificar()
        soltarSiToca(p)
        v = await averiguar(p)
      }
      const otraVez = v.tipo === 'cerrado' && !p.soltado && edad(p) <= SOLTAR_MS - MINIMO_PARA_OTRO_INTENTO_MS
      // Si salió otro guardado después, mandar éste ahora dejaría lo viejo encima de lo nuevo.
      if (!otraVez || orden !== salidas || suya !== sesion) return v
      p.numero = nuevoNumero()
      anotar()
    }
  }

  function soltarSiToca(p: Pendiente) {
    if (p.soltado || edad(p) < (p.corte ? SOLTAR_MS : SOLTAR_SIN_CORTE_MS)) return
    p.soltado = true
    p.soltar()
    notificar()
  }

  function pendiente(datos: Pick<Pendiente, 'numero' | 'lugar' | 'desde'>, soltado: boolean): Pendiente {
    const nada = () => undefined
    return { ...datos, soltado, perdido: soltado, corte: false, sinRed: false, soltar: nada, despertar: nada, fin: null! }
  }

  function quitar(p: Pendiente) {
    pendientes.delete(p)
    anotar()
  }

  function contar(v: Veredicto) {
    if (v.tipo === 'ajeno') return // de otra persona: no se le cuenta a ésta
    const d: Desenlace =
      v.tipo === 'hecho' ? { tipo: 'hecho', status: v.respuesta.status, mensaje: mensajeDe(v.respuesta) } : { tipo: v.tipo }
    interesados.forEach(fn => fn(d))
  }

  /** Guardar otra vez en el mismo lugar: primero, qué pasó con el anterior. */
  async function saberDelAnterior(lugar: string, config: InternalAxiosRequestConfig) {
    const anterior = [...pendientes].find(p => p.perdido && p.lugar === lugar)
    if (!anterior) return
    anterior.despertar()
    const v = await Promise.race([anterior.fin, espera(PLAZO_DE_LA_PREGUNTA_MS)])
    if (!v) throw falla(anterior.sinRed ? 'SIN_CONEXION' : 'ANTERIOR_EN_CURSO', config)
    if (v.tipo === 'hecho') throw falla('ANTERIOR_LLEGO', config)
    if (v.tipo === 'sin-saber') throw falla('SIN_SABER', config)
  }

  async function guardar(config: InternalAxiosRequestConfig, lugar: string): Promise<AxiosResponse> {
    await saberDelAnterior(lugar, config)
    const p = pendiente({ numero: nuevoNumero(), lugar, desde: Date.now() }, false)
    pendientes.add(p)
    salidas++
    anotar()
    const relojes = [
      setTimeout(notificar, TARDA_MS),
      setTimeout(() => soltarSiToca(p), SOLTAR_MS),
      setTimeout(() => soltarSiToca(p), SOLTAR_SIN_CORTE_MS),
    ]
    p.fin = seguir(p, config).finally(() => {
      relojes.forEach(clearTimeout)
      quitar(p)
    })
    return new Promise((ok, mal) => {
      p.soltar = () => mal(falla('POR_CONFIRMAR', config))
      p.fin.then(v => {
        if (p.soltado) return contar(v)
        if (v.tipo !== 'hecho') return mal(falla(v.tipo === 'cerrado' ? 'NO_LLEGO' : 'SIN_SABER', config))
        entregar(v.respuesta, config, ok, mal)
      }, mal)
    })
  }

  function entra(config: InternalAxiosRequestConfig, ruta: string) {
    if (!avisa || !navigator.onLine || !ESCRITURAS.includes((config.method ?? 'get').toLowerCase())) return false
    if (!ruta.startsWith(PANEL) || FUERA.test(ruta)) return false
    const deArchivo = (config.responseType && config.responseType !== 'json') || (config.data != null && typeof config.data !== 'string')
    const propio =
      config.timeout || config.signal || config.cancelToken || config.repetible !== undefined || config.deFondo || config.conCredencial
    return !deArchivo && !propio && !traeProteccion(config)
  }

  const adaptador: AxiosAdapter = async config => {
    const url = direccion(config)
    if (entra(config, url.pathname)) return guardar(config, `${config.method!.toLowerCase()} ${url.pathname}${url.search}`)
    try {
      const r = await mandar(config)
      mirar(config, r)
      return r
    } catch (error) {
      if (axios.isAxiosError(error) && error.response) mirar(config, error.response)
      throw error
    }
  }

  window.addEventListener('online', () => pendientes.forEach(p => p.despertar()))

  // Lo que quedó a medias al recargar: se averigua en cuanto se sabe quién es.
  for (const datos of leerAnotados()) {
    const p = pendiente(datos, true)
    pendientes.add(p)
    p.fin = yaHaySesion.then(() => averiguar(p)).finally(() => quitar(p))
    void p.fin.then(contar, () => undefined)
  }

  return {
    adaptador,
    /** `tarda`: algo lleva más de lo normal. `pendiente`: hay un guardado del que todavía no se sabe. */
    estado: () => {
      const todos = [...pendientes]
      return { tarda: todos.some(p => edad(p) >= TARDA_MS), pendiente: todos.some(p => p.perdido) }
    },
    subscribe: (fn: () => void) => {
      alCambiar.add(fn)
      return () => void alCambiar.delete(fn)
    },
    /** Lo que se le contestó a una pantalla cuyo guardado se perdió. */
    alFallar: (fn: (mensaje: string) => void) => {
      alFallar.add(fn)
      return () => void alFallar.delete(fn)
    },
    /** En qué quedó lo que la pantalla ya había soltado. */
    alSaberse: (fn: (d: Desenlace) => void) => {
      interesados.add(fn)
      return () => void interesados.delete(fn)
    },
  }
}

const nuevoNumero = () => `envio_${crypto.randomUUID()}`
const esHtml = (r: AxiosResponse) => /text\/html/i.test(encabezado(r, 'content-type') ?? '')

function mensajeDe(r: AxiosResponse): string | undefined {
  if (r.status < 400) return undefined
  try {
    const { message } = JSON.parse(String(r.data)) as { message?: unknown }
    return typeof message === 'string' ? message : undefined
  } catch {
    return undefined
  }
}

/** Entrega como lo haría axios: con la petición original y su `validateStatus`. */
function entregar(r: AxiosResponse, config: InternalAxiosRequestConfig, ok: (r: AxiosResponse) => void, mal: (e: AxiosError) => void) {
  const respuesta = { ...r, config }
  if (!config.validateStatus || config.validateStatus(r.status)) return ok(respuesta)
  const code = r.status < 500 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE
  mal(new AxiosError(`Request failed with status code ${r.status}`, code, config, r.request, respuesta))
}

function leerAnotados(): Array<Pick<Pendiente, 'numero' | 'lugar' | 'desde'>> {
  try {
    const anotados: unknown = JSON.parse(sessionStorage.getItem(ANOTADOS) ?? '[]')
    return Array.isArray(anotados)
      ? anotados.filter(a => typeof a?.numero === 'string' && typeof a?.lugar === 'string' && a?.desde > 0)
      : []
  } catch {
    return []
  }
}
