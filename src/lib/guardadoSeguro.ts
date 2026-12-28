/**
 * Un toque de «Guardar» se hace una sola vez y la persona siempre sabe en qué quedó, aunque se corte la conexión (hz:dffff673:D9).
 *
 * Antes: el cambio se guardaba, la respuesta se perdía, la pantalla decía «Error, intenta de nuevo», la persona tocaba otra vez y quedaban dos.
 * Ahora cada toque sale con su número y, si no se sabe cómo acabó, se manda otra vez con el MISMO número: el SERVIDOR contesta lo de la primera vez
 * si ya se había hecho, y si no había llegado lo hace.
 *
 * - La pantalla espera la verdad: no se le contesta «no sabemos» (cada una lo diría a su modo). Al volver la conexión queda guardado, sin otro clic.
 * - Pasados 5 min se suelta y un aviso le dirá en qué quedó. Lo soltado ya NUNCA se manda otra vez: se pregunta en `/envios/cerrar`, que nunca hace
 *   nada («sí llegó» o «no llegó, y ya no va a entrar»). Igual si salió otro guardado después (lo viejo quedaría encima de lo nuevo) o ya es otra sesión.
 * - Si mientras tanto la persona escribió otra cosa, el «ya quedó» va en un aviso: el de la pantalla borraría lo nuevo o cerraría otra ventana.
 * - Va por `/dashboard/una-vez/…`: una versión anterior del SERVIDOR contesta 404 en vez de hacerlo sin mirar su número, y entonces sale como antes.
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
import { llaveNueva } from './llaveDeEnvio'

const PANEL = '/api/v1/dashboard/'
const CERRAR = `${PANEL}envios/cerrar`
/**
 * Ponen cookies, son del asistente, sólo leen o calculan, o salen sin que nadie los pida (el borrador de una respuesta). Si de una misma dirección
 * unos los pide la persona y otros no, ésos llevan `deFondo`. Censo de los 546 POST del panel, 28-dic. `envioUnicoGuard.test.ts` del SERVIDOR vigila que lo demás pase por el número.
 */
const FUERA = new RegExp(
  [
    '^/api/v1/dashboard/(auth|assistant)/',
    '/impersonation/',
    '/onboarding-state(/|$)', // qué recorridos vio y qué cerró: se marca solo y a mano, y sólo cambia lo que el panel le ofrece
    '/((proration-)?preview|preview-all|migrate-preflight|simulate|calculate-(points|discount)|generate-response)$',
    '/(commissions/batch|market-benchmark/bulk|shopify-file/proposals|setup-intent|tarjeta/preparar|compra/cotizar)$',
  ].join('|'),
)
const ESCRITURAS = ['post', 'put', 'patch', 'delete']

/** Lo que una pantalla espera y lo que un guardado se manda otra vez. Más tarde, lo viejo podría quedar encima de lo que alguien cambió después. */
const TOPE_MS = 5 * 60_000
const TARDA_MS = 8_000
/** Si el SERVIDOR sólo va lento, la repetición contesta «se está haciendo»: un plazo corto no estorba. */
const PLAZO_DEL_INTENTO_MS = 20_000
const PLAZO_DE_LA_PREGUNTA_MS = 8_000
/** El SERVIDOR olvida los números a las 24 h. */
const VIGENCIA_MS = 23 * 3_600_000
const ANOTADOS = 'guardados-pendientes'
/** Lo que se captura con un clic (interruptores, casillas, listas, el día en un calendario) y no avisa con `input`. */
const ELEGIR = '[role=switch],[role=checkbox],[role=radio],[role=option],[role=gridcell]'

type Mando = 'primero' | 'otra-vez' | 'pregunta'
type Veredicto = { tipo: 'hecho'; respuesta: AxiosResponse } | { tipo: 'cerrado' | 'sin-saber' | 'ajeno' | 'version-anterior' }
/**
 * Qué se sabe de un guardado cuya pantalla ya se soltó: primero `por-confirmar`, y luego en qué quedó (`olvidado`: era de otra persona, a ésta no
 * se le cuenta). `desde`: cuándo se tocó «Guardar»; `lugar`: método y dirección; `escribio`: la persona ya está capturando otra cosa.
 */
export type Desenlace = { numero: string; desde: number; lugar: string; escribio: boolean } & (
  { tipo: 'hecho'; bien: boolean; mensaje?: string } | { tipo: 'cerrado' | 'sin-saber' | 'por-confirmar' | 'olvidado' }
)

type Motivo =
  'POR_CONFIRMAR' | 'SI_LLEGO' | 'NO_LLEGO' | 'SIN_SABER' | 'ANTERIOR_LLEGO' | 'ANTERIOR_SIN_SABER' | 'ANTERIOR_EN_CURSO' | 'SIN_CONEXION'

interface Pendiente {
  numero: string
  /** Método y dirección: «el mismo lugar». */
  lugar: string
  desde: number
  /** Se perdió una respuesta: hay que averiguar. */
  perdido: boolean
  /** El tope, o lo que tarde en subir un cuerpo muy grande. */
  espera: number
  /** La última pregunta no tuvo respuesta. */
  sinRed: boolean
  soltado: boolean
  /** Ya se le dijo a la persona que falta confirmarlo. */
  dicho: boolean
  /** Es de otra sesión, o la persona ya mandó otra cosa ahí mismo: sólo se pregunta. */
  negado: boolean
  /** Le contesta a la pantalla; con una respuesta, ésa. Lo demás se averigua sin ella. */
  soltar: (r?: AxiosResponse) => void
  despertar: () => void
  fin: Promise<Veredicto>
}

interface Opciones {
  mandar: AxiosAdapter
  /** Lo que lleva la pregunta: dirección base y cookies. */
  base: AxiosRequestConfig
  traeProteccion: (config: InternalAxiosRequestConfig) => boolean
  alcanzable: (si: boolean) => void
  /** Un 401 al averiguar un guardado cuya pantalla ya no espera: nadie más se va a enterar. */
  sinSesion: (r: AxiosResponse) => void
}

/** Lo que recibe la pantalla cuando no se sabe, o no se mandó. */
const cuerpoDe = (motivo: Motivo) => ({ code: `GUARDADO_${motivo}`, message: i18n.t(`guardado.${motivo}`) })
const espera = (ms: number) => new Promise<void>(listo => setTimeout(listo, ms))
const direccion = (config: AxiosRequestConfig) => new URL(axios.getUri(config), window.location.origin)
const encabezado = (r: AxiosResponse, nombre: string) => AxiosHeaders.from(r.headers as AxiosHeaders).get(nombre) as string | undefined

export function crearGuardadoSeguro({ mandar, base, traeProteccion, alcanzable, sinSesion }: Opciones) {
  const pendientes = new Set<Pendiente>()
  const alCambiar = new Set<() => void>()
  const interesados = new Set<(d: Desenlace) => void>()
  const alFallar = new Set<(mensaje: string) => void>()
  const alIntentar = new Set<(lugar: string) => void>()
  /** ¿El SERVIDOR sabe de números? Lo dice en cada respuesta de `/dashboard`. */
  let avisa = false
  /** La huella de la sesión con que contestó la última vez: si cambia, lo anterior ya no se manda otra vez. */
  let sesion: string | null = null
  let conSesion: () => void = () => undefined
  const yaHaySesion = new Promise<void>(listo => (conSesion = listo))
  /** Cuándo capturó algo la persona por última vez. */
  let ultimaCaptura = 0
  /** El número de orden del último guardado que salió. */
  let salidas = 0

  const notificar = () => alCambiar.forEach(fn => fn())
  const edad = (p: Pendiente) => Date.now() - p.desde

  function falla(motivo: Motivo, config: InternalAxiosRequestConfig): AxiosError {
    const data = cuerpoDe(motivo)
    const { message } = data
    // «No se guardó» o «esto no se mandó» es un no; con las otras tres no se sabe o sí llegó, y muchas pantallas lo distinguen por el 5xx.
    const duda = motivo === 'POR_CONFIRMAR' || motivo === 'SIN_SABER' || motivo === 'SI_LLEGO'
    if (!duda) alFallar.forEach(fn => fn(message)) // de las otras ya va su aviso, por `alSaberse`
    const status = duda ? 503 : 424
    const response = { status, statusText: '', headers: {}, config, data } as AxiosResponse
    return new AxiosError(message, duda ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, undefined, response)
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
    // Un HTML o un 5xx sin aviso es de un intermediario: no dice nada del SERVIDOR.
    if (!aviso && (esHtml(r) || r.status >= 500)) return
    avisa = !!aviso
    if (aviso && aviso !== '1') sesion = aviso
    // Sin huella (apagado, o una versión anterior) basta con que conteste bien: si no, lo de antes de recargar nunca se averiguaría.
    if (aviso ? aviso !== '1' : r.status < 300 && !FUERA.test(ruta)) conSesion()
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
  function veredicto(p: Pendiente, r: AxiosResponse | 'corte' | 'plazo', mando: Mando): Veredicto | null {
    p.sinRed = typeof r === 'string'
    if (typeof r !== 'string') {
      const estado = encabezado(r, 'x-envio-estado')
      if (estado === 'nuevo' || estado === 'hecho') return { tipo: 'hecho', respuesta: r }
      if (estado === 'ajeno' && mando === 'otra-vez') {
        p.negado = true
        return null
      }
      if (estado === 'cerrado' || estado === 'sin-saber' || estado === 'ajeno') return { tipo: estado }
      if (estado === 'en-curso') return null
      const nuestra = !!encabezado(r, 'x-envio-unico')
      // Nadie conoce esa dirección: nada se hizo ahora. Si es el primer intento, nada se hizo nunca.
      if (r.status === 404 && !nuestra && !estado) return { tipo: mando === 'primero' ? 'version-anterior' : 'sin-saber' }
      // Sin estado y al primer intento, lo rechazaron antes de empezar (la sesión, un tope). En una repetición eso no dice nada del primero.
      const clara = nuestra || (r.status < 500 && r.status !== 408 && !esHtml(r))
      if (mando === 'primero' && !estado && clara) return { tipo: 'hecho', respuesta: r }
    }
    return null
  }

  /** Lo sigue hasta saber en qué quedó. Sin `config` (lo que quedó de antes de recargar) sólo pregunta. */
  async function seguir(p: Pendiente, config?: InternalAxiosRequestConfig): Promise<Veredicto> {
    const orden = salidas
    const suya = sesion
    for (let vuelta = config ? 0 : 1; ; vuelta++) {
      if (vuelta > 0) {
        const pausa = [1, 2, 4][vuelta - 1] ?? (edad(p) < TOPE_MS ? 5 : 30)
        await Promise.race([espera(pausa * 1000), new Promise<void>(listo => (p.despertar = listo))])
      }
      if (edad(p) >= VIGENCIA_MS) return { tipo: 'sin-saber' }
      const otraVez = !p.soltado && !p.negado && edad(p) < p.espera && orden === salidas && suya === sesion
      const mando: Mando = vuelta === 0 ? 'primero' : config && otraVez ? 'otra-vez' : 'pregunta'
      const llave = mando === 'otra-vez' && suya ? `${p.numero}_${suya}` : p.numero
      const r = await pedir(mando === 'pregunta' ? pregunta(p) : conNumero(config!, llave))
      const v = veredicto(p, r, mando)
      if (v) return v
      p.perdido = true
      notificar()
      // La sesión venció: no dice nada del guardado, pero la pantalla tiene que recibirlo para mandar a iniciar sesión.
      if (typeof r !== 'string' && r.status === 401) {
        if (p.soltado) sinSesion(r)
        // Ese «no» es de la sesión, no del guardado. En «Ver como» el cuerpo dice qué pasó con ella y se queda.
        soltar(p, String(r.data).includes('IMPERSONATION') ? r : { ...r, data: JSON.stringify(cuerpoDe('POR_CONFIRMAR')) })
      } else if (p.soltado) dudar(p)
    }
  }

  const pregunta = (p: Pendiente): InternalAxiosRequestConfig => ({
    ...base,
    method: 'post',
    url: CERRAR,
    headers: new AxiosHeaders({ 'Idempotency-Key': p.numero }),
    timeout: PLAZO_DE_LA_PREGUNTA_MS,
  })

  function soltar(p: Pendiente, r?: AxiosResponse) {
    if (p.soltado) return
    p.soltado = true
    p.soltar(r)
    notificar()
  }

  function pendiente(datos: Pick<Pendiente, 'numero' | 'lugar' | 'desde'>, soltado: boolean): Pendiente {
    const nada = () => undefined
    return {
      ...datos,
      soltado,
      perdido: soltado,
      negado: false,
      dicho: false,
      espera: TOPE_MS,
      sinRed: false,
      soltar: nada,
      despertar: nada,
      fin: null!,
    }
  }

  function quitar(p: Pendiente) {
    pendientes.delete(p)
    anotar()
  }

  const escribio = (p: Pendiente) => ultimaCaptura > p.desde

  function contar(p: Pendiente, v: Veredicto | { tipo: 'por-confirmar' }) {
    const tipo = v.tipo === 'ajeno' || v.tipo === 'version-anterior' ? 'olvidado' : v.tipo
    const comun = { numero: p.numero, desde: p.desde, lugar: p.lugar, escribio: escribio(p) }
    const d = (v.tipo === 'hecho' ? { ...comun, tipo, ...comoSalio(v.respuesta) } : { ...comun, tipo }) as Desenlace
    interesados.forEach(fn => fn(d))
  }

  /** Nadie lo está esperando y todavía no se sabe: se dice una vez, y ese aviso se cambia al saberse. */
  function dudar(p: Pendiente) {
    if (p.dicho) return
    p.dicho = true
    contar(p, { tipo: 'por-confirmar' })
  }

  /** Guardar otra vez en el mismo lugar: primero, qué pasó con lo anterior, que ya no se manda (la persona quiere esto, no aquello). */
  async function saberDeLoAnterior(lugar: string, config: InternalAxiosRequestConfig) {
    const anteriores = [...pendientes].filter(p => p.perdido && p.lugar === lugar)
    if (anteriores.length === 0) return
    const seMandaban = anteriores.filter(p => !p.negado)
    seMandaban.forEach(p => (p.negado = true))
    anteriores.forEach(p => p.despertar())
    const vs = await Promise.race([Promise.all(anteriores.map(p => p.fin)), espera(PLAZO_DE_LA_PREGUNTA_MS)])
    if (!vs) {
      seMandaban.forEach(p => (p.negado = false)) // esto no va a salir: que siga aquello
      throw falla(anteriores.some(p => p.sinRed) ? 'SIN_CONEXION' : 'ANTERIOR_EN_CURSO', config)
    }
    if (vs.some(v => v.tipo === 'hecho')) throw falla('ANTERIOR_LLEGO', config)
    if (vs.some(v => v.tipo === 'sin-saber')) throw falla('ANTERIOR_SIN_SABER', config)
  }

  async function guardar(config: InternalAxiosRequestConfig, lugar: string): Promise<AxiosResponse> {
    const p = pendiente({ numero: `envio_${llaveNueva()}`, lugar, desde: Date.now() }, false)
    p.espera = Math.max(TOPE_MS, plazo(config))
    pendientes.add(p)
    salidas++
    anotar()
    alIntentar.forEach(fn => fn(lugar))
    const relojes = [setTimeout(notificar, TARDA_MS), setTimeout(() => soltar(p), p.espera)]
    p.fin = seguir(p, config).finally(() => {
      relojes.forEach(clearTimeout)
      quitar(p)
    })
    return new Promise((ok, mal) => {
      p.soltar = r => {
        if (r) return entregar(r, config, ok, mal)
        dudar(p)
        mal(falla('POR_CONFIRMAR', config))
      }
      p.fin.then(v => {
        if (p.soltado) return contar(p, v)
        if (v.tipo === 'version-anterior') {
          avisa = false
          return ok(mandar(config))
        }
        if (v.tipo === 'sin-saber') contar(p, v) // lo que dice la pantalla dura 5 s, y repetirlo sin revisar lo puede dejar dos veces
        if (v.tipo !== 'hecho') return mal(falla(v.tipo === 'cerrado' ? 'NO_LLEGO' : 'SIN_SABER', config))
        if (p.perdido && v.respuesta.status < 400 && escribio(p)) {
          contar(p, v)
          return mal(falla('SI_LLEGO', config))
        }
        entregar(v.respuesta, config, ok, mal)
      }, mal)
    })
  }

  /** ¿Es un guardado sin protección propia? */
  function esDeAqui(config: InternalAxiosRequestConfig, ruta: string) {
    if (!ESCRITURAS.includes((config.method ?? 'get').toLowerCase()) || !ruta.startsWith(PANEL) || FUERA.test(ruta)) return false
    const deArchivo = (config.responseType && config.responseType !== 'json') || (config.data != null && typeof config.data !== 'string')
    const { timeout, signal, cancelToken, repetible, deFondo, conCredencial } = config
    const propio = timeout || signal || cancelToken || repetible !== undefined || deFondo || conCredencial || '_retry' in config
    return !deArchivo && !propio && !traeProteccion(config)
  }

  const adaptador: AxiosAdapter = async config => {
    const url = direccion(config)
    if (esDeAqui(config, url.pathname)) {
      const lugar = `${config.method!.toLowerCase()} ${url.pathname}${url.search}`
      await saberDeLoAnterior(lugar, config)
      if (avisa && navigator.onLine) return guardar(config, lugar)
    }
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
  const captura = (e: Event) => {
    if (!(e.target instanceof Element) || e.target.closest('[aria-hidden=true]')) return // lo oculto es de Radix: repite lo que la pantalla cambia sola
    if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return
    if (e.type === 'input' || e.target.closest(ELEGIR)) ultimaCaptura = Date.now()
  }
  // Una lista de Radix se quita al soltar el ratón o con Enter: ahí nunca llega el `click`.
  for (const que of ['input', 'click', 'pointerup', 'keydown']) document.addEventListener(que, captura, true)

  // Lo que quedó a medias al recargar: se averigua en cuanto se sabe quién es.
  for (const datos of leerAnotados()) {
    const p = pendiente(datos, true)
    pendientes.add(p)
    p.fin = yaHaySesion.then(() => seguir(p)).finally(() => quitar(p))
    void p.fin.then(
      v => contar(p, v),
      () => undefined,
    )
  }

  return {
    adaptador,
    /** `tarda`: una pantalla lleva esperando más de lo normal, y por qué. `pendiente`: hay un guardado del que todavía no se sabe. */
    estado: () => {
      const lentos = [...pendientes].filter(p => !p.soltado && edad(p) >= TARDA_MS)
      const tarda = lentos.length === 0 ? undefined : lentos.some(p => p.sinRed) ? ('sin-red' as const) : ('lento' as const)
      return { tarda, pendiente: [...pendientes].some(p => p.perdido) }
    },
    subscribe: (fn: () => void) => {
      alCambiar.add(fn)
      return () => void alCambiar.delete(fn)
    },
    /** Por qué no se mandó o no llegó, dicho a la pantalla que espera. */
    alFallar: (fn: (mensaje: string) => void) => {
      alFallar.add(fn)
      return () => void alFallar.delete(fn)
    },
    /** Sale un guardado de ese lugar. */
    alIntentar: (fn: (lugar: string) => void) => {
      alIntentar.add(fn)
      return () => void alIntentar.delete(fn)
    },
    /** Qué se sabe de lo que la pantalla ya soltó, o que no se va a saber. */
    alSaberse: (fn: (d: Desenlace) => void) => {
      interesados.add(fn)
      return () => void interesados.delete(fn)
    },
  }
}

/** El mismo guardado, con su número y por la dirección que sólo conoce quien lo respeta. */
function conNumero(config: InternalAxiosRequestConfig, llave: string): InternalAxiosRequestConfig {
  return {
    ...config,
    url: config.url!.replace(PANEL, `${PANEL}una-vez/`),
    headers: new AxiosHeaders(config.headers).set('Idempotency-Key', llave),
    timeout: plazo(config),
  }
}

/** 10 bytes por ms: aguanta una subida de 10 KB/s. */
const plazo = ({ data }: InternalAxiosRequestConfig) => PLAZO_DEL_INTENTO_MS + (typeof data === 'string' ? data.length : 0) / 10

const esHtml = (r: AxiosResponse) => /text\/html/i.test(encabezado(r, 'content-type') ?? '')

/** Llegó, ¿pero salió? Un 207 contesta 2xx con `success: false`. Lo que quedó a medias lo ve la persona: el aviso le pide revisar si quedó completo. */
function comoSalio(r: AxiosResponse): { bien: boolean; mensaje?: string } {
  let cuerpo: { message?: unknown; success?: unknown } | null = null
  try {
    cuerpo = JSON.parse(String(r.data)) as typeof cuerpo
  } catch {
    // Sin cuerpo, o no es JSON: manda el status.
  }
  const bien = r.status < 400 && cuerpo?.success !== false
  return { bien, mensaje: !bien && typeof cuerpo?.message === 'string' ? cuerpo.message : undefined }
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
