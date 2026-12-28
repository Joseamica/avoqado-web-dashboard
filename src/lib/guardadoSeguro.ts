/**
 * Un toque de «Guardar» se hace una sola vez y la persona siempre sabe en qué quedó, aunque se corte la conexión (hz:dffff673:D9).
 *
 * Antes: el cambio se guardaba, la respuesta se perdía, la pantalla decía «Error, intenta de nuevo», la persona tocaba otra vez y quedaban dos.
 * Ahora cada toque sale con su número y, si no se sabe cómo acabó, se manda otra vez con el MISMO número: el SERVIDOR contesta lo de la primera vez
 * si ya se había hecho, y si no había llegado lo hace.
 *
 * - Mientras no se sabe, la pantalla espera la verdad, igual que cuando el SERVIDOR va lento: su botón sigue en «Guardando…», su ventana no se cierra
 *   (`no-cerrar-mientras.tsx`) y un aviso dice por qué tarda (`avisosDeGuardado.tsx`). No se le contesta «no sabemos»: cada una lo diría a su modo.
 * - Pasados 5 min, si se guardó algo más nuevo de lo mismo o si cambió la sesión, ya no se manda otra vez: se pregunta en `/envios/cerrar`, que nunca hace nada
 *   («sí llegó» o «no llegó, y ya no va a entrar»). Quien no quiere esperar recarga la página: al volver también se pregunta, y un aviso dice en qué quedó.
 * - Va por `/dashboard/una-vez/…`: una versión anterior del SERVIDOR contesta 404 en vez de hacerlo sin mirar su número, y entonces sale como antes.
 * - Nada espera a nadie: cada toque sale al momento. Si corrige algo que sigue sin confirmarse (`cosaDe`, `cubre`), lo viejo se cierra en el SERVIDOR
 *   para que no quede encima, y a su pantalla se le contesta lo que le pase a lo nuevo.
 * - Tocar otra vez lo mismo cuando ya se le dijo «seguimos guardando tu cambio» es el mismo toque: no sale dos veces.
 * - Lo que quedó de otra persona no se le cuenta a quien entró después, ni se pregunta a su nombre.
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

/** Hasta cuándo se manda otra vez. Más tarde, lo viejo podría quedar encima de lo que alguien cambió después. */
const TOPE_MS = 5 * 60_000
const TARDA_MS = 8_000
/** Si el SERVIDOR sólo va lento, la repetición contesta «se está haciendo»: un plazo corto no estorba. */
const PLAZO_DEL_INTENTO_MS = 20_000
const PLAZO_DE_LA_PREGUNTA_MS = 8_000
/** El SERVIDOR olvida los números a las 24 h. */
const VIGENCIA_MS = 23 * 3_600_000
const ANOTADOS = 'guardados-pendientes'
/** Con `ENVIO_UNICO=off` el SERVIDOR ya no ofrece números, pero sigue diciendo de quién es la sesión: lo que quedó a medias tiene dueño. */
const APAGADO = 'off_'
/** La sesión tras «Cerrar sesión»: de nadie, hasta que el SERVIDOR conteste con otra. */
const NADIE = '--------'
/** Dejan algo en un estado: sobre lo mismo, el último manda aunque vayan a direcciones distintas. */
const PONE_ESTADO =
  /\/(activate|deactivate|reactivate|enable|disable|approve|reject|accept|decline|withdraw|archive|unarchive|pause|resume|suspend|publish|unpublish|open|close|reopen|connect|disconnect|confirm|cancel|complete)$/

type Mando = 'primero' | 'otra-vez' | 'pregunta'
type Veredicto = { tipo: 'hecho'; respuesta: AxiosResponse } | { tipo: 'cerrado' | 'sin-saber' | 'ajeno' | 'version-anterior' }
/**
 * Qué se sabe de un guardado cuya pantalla ya se soltó: primero `por-confirmar`, y luego en qué quedó (`olvidado`: era de otra persona, a ésta no
 * se le cuenta). `desde`: cuándo se tocó «Guardar»; `lugar`: método y dirección.
 */
export type Desenlace = { numero: string; desde: number; lugar: string } &
  // `enPantalla`: un rechazo que llegó tarde y ya se le contestó a su pantalla, que quizá ya no está.
  ({ tipo: 'hecho'; bien: boolean; mensaje?: string; enPantalla?: true } | { tipo: 'cerrado' | 'sin-saber' | 'por-confirmar' | 'olvidado' })

type Motivo = 'POR_CONFIRMAR' | 'NO_LLEGO' | 'SIN_SABER' | 'OTRA_SESION'

interface Pendiente {
  numero: string
  /** Método y dirección. */
  lugar: string
  /** Qué cambia y con qué, si es de lo que se puede corregir. */
  cosa?: string
  datos?: string
  desde: number
  /** La huella de la sesión que lo pidió. */
  de: string | null
  /** Se perdió una respuesta: hay que averiguar. */
  perdido: boolean
  /** Lo último no tuvo respuesta: ni siquiera se sabe si se está haciendo. */
  duda: boolean
  /** Ninguna pantalla lo espera: es de antes de recargar, o la sesión venció. */
  soltado: boolean
  /** Ya se le dijo a la persona que falta confirmarlo. */
  dicho: boolean
  /** Cambió la sesión, salió algo más nuevo de lo mismo o un intermediario no lo deja pasar: sólo se pregunta. No tiene regreso. */
  negado: boolean
  /** Lo más nuevo, que trae todo lo de éste. */
  nuevo?: Pendiente
  /** Le contesta eso a la pantalla; lo demás se averigua sin ella. */
  soltar: (r: AxiosResponse) => void
  despertar: () => void
  /** Deja de esperar el intento que va en camino. */
  dejar: () => void
  fin: Promise<Veredicto>
  /** Lo que recibe su pantalla. */
  entrega: Promise<AxiosResponse>
}

type Anotado = Pick<Pendiente, 'numero' | 'lugar' | 'desde' | 'de'>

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

/** De qué es el cambio: el último manda. Crear y borrar no corrigen nada, y sin contenido (un «toggle») tampoco se sabe. */
function cosaDe({ method, data }: InternalAxiosRequestConfig, ruta: string): string | undefined {
  if (PONE_ESTADO.test(ruta)) return ruta.replace(PONE_ESTADO, '/')
  return data && (/^(put|patch)$/i.test(method!) || ruta.endsWith('/reorder')) ? ruta : undefined
}

/** Los campos de un objeto; de una lista de cosas, cuáles son. Una lista de valores se cambia entera. */
const partes = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter(e => e && typeof e === 'object').map(e => String(e.id ?? JSON.stringify(e))) : Object.keys(x ?? {})

/** ¿Lo nuevo trae todo lo que traía lo viejo? */
function cubre(nuevo: unknown, viejo: unknown): boolean {
  if (!viejo || typeof viejo !== 'object') return true
  const tiene = partes(nuevo)
  return (
    Array.isArray(nuevo) === Array.isArray(viejo) &&
    partes(viejo).every(k => tiene.includes(k)) &&
    (Array.isArray(viejo) || Object.entries(viejo).every(([k, v]) => cubre((nuevo as Record<string, unknown>)[k], v)))
  )
}

function leer(datos?: string): unknown {
  try {
    return JSON.parse(datos ?? '{}')
  } catch {
    return datos
  }
}

export function crearGuardadoSeguro({ mandar, base, traeProteccion, alcanzable, sinSesion }: Opciones) {
  const pendientes = new Set<Pendiente>()
  const alCambiar = new Set<() => void>()
  const interesados = new Set<(d: Desenlace) => void>()
  const alFallar = new Set<(mensaje: string) => void>()
  const alIntentar = new Set<(lugar: string, desde: number) => void>()
  const alEntrarOtra = new Set<() => void>()
  /** ¿El SERVIDOR sabe de números? Lo dice en cada respuesta de `/dashboard`. */
  let avisa = false
  /** La huella de la sesión con que contestó la última vez. Sus primeros 8 son la persona; los demás, la sucursal, el puesto y «Ver como». */
  let sesion: string | null = null
  let conSesion: () => void = () => undefined
  const yaHaySesion = new Promise<void>(listo => (conSesion = listo))
  /** Cada petición lleva su número de salida: la que salió antes de la que dijo quién está no lo cambia, aunque conteste después. */
  let salidas = 0
  let sesionDesde = 0

  const notificar = () => alCambiar.forEach(fn => fn())
  const edad = (p: Pendiente) => Date.now() - p.desde
  const otraPersona = (a: string | null, b: string | null) => !!a && !!b && a.slice(0, 8) !== b.slice(0, 8)
  const deOtra = (p: Pendiente) => otraPersona(p.de, sesion)
  const puedeOtraVez = (p: Pendiente) => !!p.de && !p.soltado && !p.negado && edad(p) < TOPE_MS

  function falla(motivo: Motivo, config: InternalAxiosRequestConfig): AxiosError {
    const data = cuerpoDe(motivo)
    const { message } = data
    // «No se guardó» o «esto no se mandó» es un no; con la otra no se sabe, y muchas pantallas lo distinguen por el 5xx.
    const duda = motivo !== 'NO_LLEGO'
    if (motivo === 'OTRA_SESION' && sesion !== NADIE) alFallar.forEach(fn => fn(message)) // de los demás ya va su aviso, por `alSaberse`
    const response = { status: duda ? 503 : 424, statusText: '', headers: {}, config, data } as AxiosResponse
    return new AxiosError(message, duda ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, undefined, response)
  }

  function anotar() {
    try {
      const quedan = [...pendientes].filter(p => !p.nuevo).map(({ numero, lugar, desde, de }) => ({ numero, lugar, desde, de }))
      if (quedan.length === 0) sessionStorage.removeItem(ANOTADOS)
      else sessionStorage.setItem(ANOTADOS, JSON.stringify(quedan))
    } catch {
      // Sin almacén sólo se pierde lo de recargar.
    }
    notificar()
  }

  function cambiarSesion(huella: string, salida: number) {
    if (salida < sesionDesde) return
    sesionDesde = salida
    if (sesion && sesion !== huella) pendientes.forEach(p => (p.negado = true))
    const entroOtra = otraPersona(sesion, huella)
    sesion = huella
    if (!entroOtra) return
    alEntrarOtra.forEach(fn => fn())
    notificar()
  }

  function mirar(config: AxiosRequestConfig, r: AxiosResponse, salida: number) {
    const ruta = direccion(config).pathname
    if (!ruta.startsWith(PANEL)) return
    const aviso = encabezado(r, 'x-envio-unico')
    // Un HTML o un 5xx sin aviso es de un intermediario: no dice nada del SERVIDOR.
    if (!aviso && (esHtml(r) || r.status >= 500)) return
    avisa = !!aviso && !aviso.startsWith(APAGADO)
    const huella = aviso?.replace(APAGADO, '')
    if (huella && huella !== '1') cambiarSesion(huella, salida)
    // Sin huella (una versión anterior) basta con que conteste bien: si no, lo de antes de recargar nunca se averiguaría.
    if (huella ? huella !== '1' : r.status < 300 && !FUERA.test(ruta)) conSesion()
    // Un rechazo no despierta a nadie: dos en duda con «demasiadas peticiones» se despertarían uno al otro sin parar.
    if (ruta !== CERRAR && r.status < 400) pendientes.forEach(p => p.duda && p.despertar())
  }

  /** Manda y devuelve la respuesta que sea, o por qué no la hubo. */
  async function pedir(config: InternalAxiosRequestConfig): Promise<AxiosResponse | 'corte' | 'plazo'> {
    const salida = ++salidas
    try {
      const r = await mandar({ ...config, validateStatus: () => true })
      alcanzable(true)
      mirar(config, r, salida)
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
    p.duda = true
    if (typeof r !== 'string') {
      const estado = encabezado(r, 'x-envio-estado')
      if (estado === 'nuevo' || estado === 'hecho') return { tipo: 'hecho', respuesta: r }
      if (estado === 'ajeno' && mando === 'otra-vez') {
        p.negado = true
        return null
      }
      if (estado === 'cerrado' || estado === 'sin-saber' || estado === 'ajeno') return { tipo: estado }
      if (estado === 'en-curso') {
        p.duda = false
        return null
      }
      const nuestra = !!encabezado(r, 'x-envio-unico')
      // Nadie conoce esa dirección: nada se hizo ahora. Si es el primer intento, nada se hizo nunca.
      if (r.status === 404 && !nuestra && !estado) return { tipo: mando === 'primero' ? 'version-anterior' : 'sin-saber' }
      // Sin estado y al primer intento, lo rechazaron antes de empezar (la sesión, un tope). En una repetición eso no dice nada del primero.
      const clara = nuestra || (r.status < 500 && r.status !== 408 && !esHtml(r))
      if (mando === 'primero' && !estado && clara) return { tipo: 'hecho', respuesta: r }
      // Un intermediario, o el SERVIDOR en «Ver como», no lo deja pasar y va a contestar lo mismo. Si tampoco deja preguntar, no se va a saber.
      if (r.status >= 400 && r.status < 500 && ![401, 408, 429].includes(r.status)) {
        if (mando === 'pregunta') return { tipo: 'sin-saber' }
        p.negado = true
      }
    }
    return null
  }

  /** Sale algo más nuevo: lo de antes sobre la misma cosa ya no se manda otra vez, y se cierra por si sigue atorado en la red. */
  function adelantar(cosa?: string, datos?: string, p?: Pendiente) {
    if (!cosa) return
    for (const q of pendientes) {
      if (q === p || q.cosa !== cosa || deOtra(q)) continue
      const mismo = q.lugar === p?.lugar
      const [nuevo, viejo] = [leer(datos), leer(q.datos)]
      if (mismo && !cubre(nuevo, viejo) && !partes(nuevo).some(k => partes(viejo).includes(k))) continue // otro campo
      q.negado = true
      if (mismo && cubre(nuevo, viejo)) q.nuevo = p
      q.dejar()
      q.despertar()
    }
  }

  /** Lo sigue hasta saber en qué quedó. Sin `config` (lo que quedó de antes de recargar) sólo pregunta. */
  async function seguir(p: Pendiente, config?: InternalAxiosRequestConfig): Promise<Veredicto> {
    let yaPregunta = false
    for (let vuelta = config ? 0 : 1; ; vuelta++) {
      if (vuelta > 0) {
        const pausa = yaPregunta ? 0 : ([1, 2, 4][vuelta - 1] ?? (p.soltado && edad(p) >= TOPE_MS ? 30 : 5))
        await Promise.race([espera(pausa * 1000), new Promise<void>(listo => (p.despertar = listo))])
      }
      if (edad(p) >= VIGENCIA_MS) return { tipo: 'sin-saber' }
      // Entró otra persona: a su pantalla se le contesta, y lo demás espera a que vuelva quien lo pidió.
      if (deOtra(p)) {
        if (!p.soltado) soltar(p, falla('OTRA_SESION', config ?? pregunta(p)).response!)
        yaPregunta = false
        continue
      }
      const mando: Mando = vuelta === 0 ? 'primero' : config && puedeOtraVez(p) ? 'otra-vez' : 'pregunta'
      // La repetición lleva la huella de quien lo pidió: en ese rato pudo entrar otra persona en otra pestaña.
      const llave = mando === 'otra-vez' ? `${p.numero}_${p.de}` : p.numero
      const intento = pedir(mando === 'pregunta' ? pregunta(p) : conNumero(config!, llave))
      const dejado = new Promise<'dejado'>(listo => (p.dejar = () => mando !== 'pregunta' && listo('dejado')))
      const r = await Promise.race([intento, dejado])
      if (r === 'dejado') {
        yaPregunta = true
        continue
      }
      const v = veredicto(p, r, mando)
      if (v) return v
      p.perdido ||= p.duda
      yaPregunta = vuelta === 0 && r === 'plazo' // si sólo va lento, contesta «se está haciendo»
      notificar()
      // La sesión venció: no dice nada del guardado, pero la pantalla tiene que recibirlo para mandar a iniciar sesión.
      if (typeof r !== 'string' && r.status === 401) {
        if (p.soltado) sinSesion(r)
        // Ese «no» es de la sesión, no del guardado. En «Ver como» el cuerpo dice qué pasó con ella y se queda.
        soltar(p, String(r.data).includes('IMPERSONATION') ? r : { ...r, data: JSON.stringify(cuerpoDe('POR_CONFIRMAR')) })
      } else if (p.soltado && !deOtra(p)) dudar(p)
    }
  }

  const pregunta = (p: Pendiente): InternalAxiosRequestConfig => ({
    ...base,
    method: 'post',
    url: CERRAR,
    headers: new AxiosHeaders({ 'Idempotency-Key': p.numero }),
    timeout: PLAZO_DE_LA_PREGUNTA_MS,
  })

  function soltar(p: Pendiente, r: AxiosResponse) {
    if (p.soltado) return
    p.soltado = true
    p.soltar(r)
    notificar()
  }

  function pendiente(datos: Anotado & Pick<Pendiente, 'cosa' | 'datos'>, soltado: boolean): Pendiente {
    const nada = () => undefined
    return {
      ...datos,
      soltado,
      perdido: soltado,
      negado: false,
      dicho: false,
      duda: soltado,
      soltar: nada,
      despertar: nada,
      dejar: nada,
      fin: null!,
      entrega: null!,
    }
  }

  function quitar(p: Pendiente) {
    pendientes.delete(p)
    anotar()
  }

  function contar(p: Pendiente, v: Veredicto | { tipo: 'por-confirmar' }) {
    if (deOtra(p)) return
    // De lo que ya se corrigió no se dice que no llegó: lo que cuenta es lo nuevo.
    const olvidado = v.tipo === 'ajeno' || v.tipo === 'version-anterior' || (p.nuevo && v.tipo !== 'hecho')
    const tipo = olvidado ? 'olvidado' : v.tipo
    const comun = { numero: p.numero, desde: p.desde, lugar: p.lugar }
    const enPantalla = p.soltado ? undefined : true
    const d = (v.tipo === 'hecho' ? { ...comun, tipo, ...comoSalio(v.respuesta), enPantalla } : { ...comun, tipo }) as Desenlace
    interesados.forEach(fn => fn(d))
  }

  /** Ninguna pantalla lo espera y todavía no se sabe: se dice una vez, y ese aviso se cambia al saberse. */
  function dudar(p: Pendiente) {
    if (p.dicho) return
    p.dicho = true
    contar(p, { tipo: 'por-confirmar' })
  }

  function guardar(config: InternalAxiosRequestConfig, lugar: string, cosa?: string): Promise<AxiosResponse> {
    // Ya se le dijo «seguimos guardando tu cambio» y tocó otra vez: es el mismo toque.
    for (const q of pendientes) {
      const mismo = q.lugar === lugar && q.datos === config.data && !q.soltado && !q.negado
      if (mismo && (q.perdido || edad(q) >= TARDA_MS)) return q.entrega
    }
    const de = sesion === NADIE ? null : sesion
    const p = pendiente({ numero: `envio_${llaveNueva()}`, lugar, cosa, datos: config.data, desde: Date.now(), de }, false)
    pendientes.add(p)
    adelantar(cosa, config.data, p)
    anotar()
    alIntentar.forEach(fn => fn(lugar, p.desde))
    const reloj = setTimeout(notificar, TARDA_MS)
    p.fin = seguir(p, config).finally(() => {
      clearTimeout(reloj)
      quitar(p)
    })
    p.entrega = new Promise((ok, mal) => {
      p.soltar = r => entregar(r, config, ok, mal)
      p.fin.then(v => {
        if (p.soltado) return contar(p, v)
        if (v.tipo === 'hecho') {
          if (p.perdido && !comoSalio(v.respuesta).bien) contar(p, v)
          return entregar(v.respuesta, config, ok, mal)
        }
        if (p.nuevo) return p.nuevo.entrega.then(ok, mal)
        if (v.tipo === 'version-anterior') {
          avisa = false
          return ok(mandar(config))
        }
        contar(p, v) // lo que dice la pantalla dura 5 s, y quien esperó quizá ya no está mirando
        mal(falla(v.tipo === 'ajeno' || deOtra(p) ? 'OTRA_SESION' : v.tipo === 'cerrado' ? 'NO_LLEGO' : 'SIN_SABER', config))
      }, mal)
    })
    return p.entrega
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
      const cosa = cosaDe(config, url.pathname)
      // Sin internet desde antes no sale nada y la pantalla lo dice al momento. Si ya hay algo esperando a que vuelva, esto también.
      if (avisa && (navigator.onLine || [...pendientes].some(p => !p.soltado && !deOtra(p)))) return guardar(config, lugar, cosa)
      adelantar(cosa, config.data) // lo que sale como antes también es más nuevo que lo que se está averiguando
    }
    const cierraSesion = url.pathname === `${PANEL}auth/logout`
    const salida = ++salidas
    // Lo que se le dijo a quien se va no se queda en la pantalla de entrar, conteste o no.
    if (cierraSesion) cambiarSesion(NADIE, ++salidas)
    try {
      const r = await mandar(config)
      mirar(config, r, salida)
      return r
    } catch (error) {
      if (axios.isAxiosError(error) && error.response) mirar(config, error.response, salida)
      throw error
    } finally {
      if (cierraSesion) cambiarSesion(NADIE, ++salidas) // y lo que salió antes de cerrarla no la regresa
    }
  }

  window.addEventListener('online', () => pendientes.forEach(p => p.despertar()))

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
    /** `tarda`: una pantalla lleva esperando más de lo normal. `pendiente`: hay un guardado por averiguar. */
    estado: () => {
      const todos = [...pendientes].filter(p => !deOtra(p))
      return { tarda: todos.some(p => !p.soltado && edad(p) >= TARDA_MS), pendiente: todos.some(p => p.perdido) }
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
    /** Sale un guardado de ese lugar, que se pidió en `desde`. */
    alIntentar: (fn: (lugar: string, desde: number) => void) => {
      alIntentar.add(fn)
      return () => void alIntentar.delete(fn)
    },
    /** Contestó la sesión de otra persona: lo que se le dijo a la anterior ya no va. */
    alEntrarOtra: (fn: () => void) => {
      alEntrarOtra.add(fn)
      return () => void alEntrarOtra.delete(fn)
    },
    /** Qué se sabe de lo que la pantalla ya soltó, lo que no se va a saber y lo que se rechazó tarde. */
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

function leerAnotados(): Anotado[] {
  try {
    const anotados: unknown = JSON.parse(sessionStorage.getItem(ANOTADOS) ?? '[]')
    return Array.isArray(anotados)
      ? anotados.filter(a => typeof a?.numero === 'string' && typeof a?.lugar === 'string' && a?.desde > 0)
      : []
  } catch {
    return []
  }
}
