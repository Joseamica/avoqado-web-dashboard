/**
 * Un toque de «Guardar» se hace una sola vez y la persona siempre sabe en qué quedó, aunque se corte la conexión (hz:dffff673:D9).
 *
 * Antes: el cambio se guardaba, la respuesta se perdía, la pantalla decía «Error, intenta de nuevo», la persona tocaba otra vez y quedaban dos.
 * Ahora cada toque sale con su número y, si no se sabe cómo acabó, se manda otra vez con el MISMO número: el SERVIDOR contesta lo de la primera vez
 * si ya se había hecho, y si no había llegado lo hace.
 *
 * - Mientras no se sabe, la pantalla espera la verdad, igual que cuando el SERVIDOR va lento: su botón sigue en «Guardando…», su ventana no se cierra
 *   (`no-cerrar-mientras.tsx`) y un aviso dice por qué tarda (`avisosDeGuardado.tsx`). No se le contesta «no sabemos»: cada una lo diría a su modo.
 * - Pasados 5 min, si otro guardado salió mientras iba en camino o si cambió la sesión, ya no se manda otra vez: se pregunta en `/envios/cerrar`, que nunca hace nada
 *   («sí llegó» o «no llegó, y ya no va a entrar»). Quien no quiere esperar recarga la página: al volver también se pregunta, y un aviso dice en qué quedó.
 * - Va por `/dashboard/una-vez/…`: una versión anterior del SERVIDOR contesta 404 en vez de hacerlo sin mirar su número, y entonces sale como antes.
 * - Lo que se pide mientras algo está en duda espera su turno (`turno`): al volver la red sale todo en el orden en que se pidió. Y dos cambios a lo
 *   mismo van siempre uno tras otro, también con la red bien: lo viejo nunca queda encima de lo nuevo. Si era CREAR en el mismo lugar y el anterior
 *   sí llegó, ya no sale: no se sabe si es otro o el mismo, y no se adivina.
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
/** Sin una sola respuesta del SERVIDOR en este rato, puede que la red se lo esté tragando: lo siguiente espera a saberlo. */
const SIN_NOTICIAS_MS = 3_000
/** Si el SERVIDOR sólo va lento, la repetición contesta «se está haciendo»: un plazo corto no estorba. */
const PLAZO_DEL_INTENTO_MS = 20_000
const PLAZO_DE_LA_PREGUNTA_MS = 8_000
/** El SERVIDOR olvida los números a las 24 h. */
const VIGENCIA_MS = 23 * 3_600_000
const ANOTADOS = 'guardados-pendientes'
/** Con `ENVIO_UNICO=off` el SERVIDOR ya no ofrece números, pero sigue diciendo de quién es la sesión: lo que quedó a medias tiene dueño. */
const APAGADO = 'off_'

type Mando = 'primero' | 'otra-vez' | 'pregunta'
type Veredicto =
  | { tipo: 'hecho'; respuesta: AxiosResponse }
  | { tipo: 'cerrado' | 'sin-saber' | 'ajeno' | 'version-anterior' }
  | { tipo: 'no-salio'; motivo: 'ANTERIOR_LLEGO' | 'ANTERIOR_SIN_SABER' }
/**
 * Qué se sabe de un guardado cuya pantalla ya se soltó: primero `por-confirmar`, y luego en qué quedó (`olvidado`: era de otra persona, a ésta no
 * se le cuenta). `desde`: cuándo se tocó «Guardar»; `lugar`: método y dirección.
 */
export type Desenlace = { numero: string; desde: number; lugar: string } &
  // `enPantalla`: un rechazo que llegó tarde y ya se le contestó a su pantalla, que quizá ya no está.
  ({ tipo: 'hecho'; bien: boolean; mensaje?: string; enPantalla?: true } | { tipo: 'cerrado' | 'sin-saber' | 'por-confirmar' | 'olvidado' })

type Motivo = 'POR_CONFIRMAR' | 'NO_LLEGO' | 'SIN_SABER' | 'ANTERIOR_LLEGO' | 'ANTERIOR_SIN_SABER'

interface Pendiente {
  numero: string
  /** Método y dirección: «el mismo lugar». */
  lugar: string
  desde: number
  /** La huella de la sesión que lo pidió. */
  de: string | null
  /** Se perdió una respuesta, o espera a uno que la perdió: hay que averiguar. */
  perdido: boolean
  /** Lo último no tuvo respuesta: ni siquiera se sabe si se está haciendo. */
  duda: boolean
  /** Todavía no sale: espera a lo que se pidió antes. */
  enFila: boolean
  espero: boolean
  /** Ninguna pantalla lo espera: es de antes de recargar, o la sesión venció. */
  soltado: boolean
  /** Ya se le dijo a la persona que falta confirmarlo. */
  dicho: boolean
  /** Cambió la sesión, salió otro después o un intermediario no lo deja pasar: sólo se pregunta. No tiene regreso. */
  negado: boolean
  /** Le contesta eso a la pantalla; lo demás se averigua sin ella. */
  soltar: (r: AxiosResponse) => void
  despertar: () => void
  fin: Promise<Veredicto>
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
  /** Cuándo contestó el SERVIDOR por última vez, lo que fuera. */
  let noticias = 0

  const notificar = () => alCambiar.forEach(fn => fn())
  const edad = (p: Pendiente) => Date.now() - p.desde
  const otraPersona = (a: string | null, b: string | null) => !!a && !!b && a.slice(0, 8) !== b.slice(0, 8)
  const deOtra = (p: Pendiente) => otraPersona(p.de, sesion)
  const puedeOtraVez = (p: Pendiente) => !!p.de && !p.soltado && !p.negado && edad(p) < TOPE_MS
  const sinNoticias = (p: Pendiente) => !p.perdido && noticias < p.desde && edad(p) >= SIN_NOTICIAS_MS

  function falla(motivo: Motivo, config: InternalAxiosRequestConfig): AxiosError {
    const data = cuerpoDe(motivo)
    const { message } = data
    // «No se guardó» o «esto no se mandó» es un no; con la otra no se sabe, y muchas pantallas lo distinguen por el 5xx.
    const duda = motivo === 'SIN_SABER'
    if (!duda && motivo !== 'NO_LLEGO') alFallar.forEach(fn => fn(message)) // de esos dos ya va su aviso, por `alSaberse`
    const response = { status: duda ? 503 : 424, statusText: '', headers: {}, config, data } as AxiosResponse
    return new AxiosError(message, duda ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, undefined, response)
  }

  function anotar() {
    try {
      if (pendientes.size === 0) sessionStorage.removeItem(ANOTADOS)
      else
        sessionStorage.setItem(
          ANOTADOS,
          JSON.stringify([...pendientes].map(({ numero, lugar, desde, de }) => ({ numero, lugar, desde, de }))),
        )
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
    avisa = !!aviso && !aviso.startsWith(APAGADO)
    noticias = Date.now()
    const huella = aviso?.replace(APAGADO, '')
    if (huella && huella !== '1') {
      if (sesion && sesion !== huella) pendientes.forEach(p => (p.negado = true))
      const entroOtra = otraPersona(sesion, huella)
      sesion = huella
      if (entroOtra) {
        alEntrarOtra.forEach(fn => fn())
        notificar()
      }
    }
    // Sin huella (una versión anterior) basta con que conteste bien: si no, lo de antes de recargar nunca se averiguaría.
    if (huella ? huella !== '1' : r.status < 300 && !FUERA.test(ruta)) conSesion()
    if (ruta !== CERRAR) pendientes.forEach(p => p.duda && p.despertar())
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
    p.duda = true
    if (typeof r !== 'string') {
      const estado = encabezado(r, 'x-envio-estado')
      if (estado === 'nuevo' || estado === 'hecho') return { tipo: 'hecho', respuesta: r }
      if (estado === 'ajeno' && mando === 'otra-vez') {
        p.negado = true
        return null
      }
      if (estado === 'ajeno' && mando === 'primero') return { tipo: 'cerrado' } // esperó su turno y ya entró otra: nunca se hizo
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

  /** Espera su turno. Contesta por qué ya no debe salir; `null`: que salga. */
  async function turno(p: Pendiente): Promise<Veredicto | null> {
    const delMismoLugar = new Set<Pendiente>()
    const crea = /^(post|delete) /.test(p.lugar)
    for (;;) {
      const antes: Pendiente[] = []
      for (const q of pendientes) {
        if (q === p) break
        const mismo = q.lugar === p.lugar && (q.perdido || !crea) // crear dos cosas a la vez sí se vale
        if (!deOtra(q) && (mismo || q.enFila || ((q.duda || sinNoticias(q)) && puedeOtraVez(q)))) antes.push(q)
        if (mismo && !deOtra(q)) delMismoLugar.add(q)
      }
      if (antes.length === 0) break
      if (!p.enFila) antes.forEach(q => q.despertar()) // que se sepa ya, sin esperar su siguiente vuelta
      p.enFila = p.espero = true
      if (antes.some(q => q.perdido || q.duda || sinNoticias(q))) p.perdido = true
      await Promise.race([Promise.all(antes.map(q => q.fin)), espera(1000)])
    }
    p.enFila = false
    if (p.negado || edad(p) >= TOPE_MS) return { tipo: 'cerrado' } // nunca salió
    if (crea) {
      const vs = await Promise.all([...delMismoLugar].map(q => q.fin))
      if (vs.some(v => v.tipo === 'hecho')) return { tipo: 'no-salio', motivo: 'ANTERIOR_LLEGO' }
      if (vs.some(v => v.tipo === 'sin-saber')) return { tipo: 'no-salio', motivo: 'ANTERIOR_SIN_SABER' }
    }
    return null
  }

  /** Sale uno: lo pedido antes que siga en camino ya no se manda otra vez, o quedaría encima. */
  function sale(p?: Pendiente) {
    for (const q of pendientes) {
      if (q === p) break
      q.negado = true
    }
  }

  /** Lo sigue hasta saber en qué quedó. Sin `config` (lo que quedó de antes de recargar) sólo pregunta. */
  async function seguir(p: Pendiente, config?: InternalAxiosRequestConfig): Promise<Veredicto> {
    if (config) {
      const no = await turno(p)
      if (no) return no
      sale(p)
      alIntentar.forEach(fn => fn(p.lugar, p.desde))
    }
    let yaPregunta = false
    for (let vuelta = config ? 0 : 1; ; vuelta++) {
      if (vuelta > 0) {
        const pausa = yaPregunta ? 0 : ([1, 2, 4][vuelta - 1] ?? (p.soltado && edad(p) >= TOPE_MS ? 30 : 5))
        await Promise.race([espera(pausa * 1000), new Promise<void>(listo => (p.despertar = listo))])
      }
      if (edad(p) >= VIGENCIA_MS) return { tipo: 'sin-saber' }
      // Entró otra persona: a su pantalla se le contesta, y lo demás espera a que vuelva quien lo pidió.
      if (deOtra(p)) {
        soltar(p, falla('SIN_SABER', config ?? pregunta(p)).response!)
        yaPregunta = false
        continue
      }
      const mando: Mando = vuelta === 0 ? 'primero' : config && puedeOtraVez(p) ? 'otra-vez' : 'pregunta'
      // La repetición y lo que esperó su turno llevan la huella de quien lo pidió: en ese rato pudo entrar otra persona en otra pestaña.
      const llave = p.de && (mando === 'otra-vez' || p.espero) ? `${p.numero}_${p.de}` : p.numero
      const r = await pedir(mando === 'pregunta' ? pregunta(p) : conNumero(config!, llave))
      const v = veredicto(p, r, mando)
      if (v) return v
      p.perdido = true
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

  function pendiente(datos: Anotado, soltado: boolean): Pendiente {
    const nada = () => undefined
    return {
      ...datos,
      soltado,
      perdido: soltado,
      enFila: false,
      espero: false,
      negado: false,
      dicho: false,
      duda: soltado,
      soltar: nada,
      despertar: nada,
      fin: null!,
    }
  }

  function quitar(p: Pendiente) {
    pendientes.delete(p)
    anotar()
  }

  function contar(p: Pendiente, v: Veredicto | { tipo: 'por-confirmar' }) {
    if (deOtra(p)) return
    const tipo = v.tipo === 'hecho' || v.tipo === 'cerrado' || v.tipo === 'sin-saber' || v.tipo === 'por-confirmar' ? v.tipo : 'olvidado'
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

  async function guardar(config: InternalAxiosRequestConfig, lugar: string): Promise<AxiosResponse> {
    const p = pendiente({ numero: `envio_${llaveNueva()}`, lugar, desde: Date.now(), de: sesion }, false)
    pendientes.add(p)
    anotar()
    const reloj = setTimeout(notificar, TARDA_MS)
    p.fin = seguir(p, config).finally(() => {
      clearTimeout(reloj)
      quitar(p)
    })
    return new Promise((ok, mal) => {
      p.soltar = r => entregar(r, config, ok, mal)
      p.fin.then(v => {
        if (p.soltado) return contar(p, v)
        if (v.tipo === 'version-anterior') {
          avisa = false
          return ok(mandar(config))
        }
        if (v.tipo === 'no-salio') return mal(falla(v.motivo, config))
        if (v.tipo === 'hecho') {
          if (p.perdido && !comoSalio(v.respuesta).bien) contar(p, v)
          return entregar(v.respuesta, config, ok, mal)
        }
        contar(p, v) // lo que dice la pantalla dura 5 s, y quien esperó quizá ya no está mirando
        mal(falla(v.tipo === 'cerrado' ? 'NO_LLEGO' : 'SIN_SABER', config))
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
      const suyos = [...pendientes].filter(p => !deOtra(p))
      // Sin internet desde antes no sale nada y la pantalla lo dice al momento. Si ya hay algo esperando a que vuelva, esto también.
      const conTurno = avisa && (navigator.onLine || suyos.some(p => !p.soltado))
      if (conTurno || suyos.some(p => p.perdido && p.lugar === lugar)) return guardar(config, lugar)
      sale() // lo que sale como antes también es más nuevo que lo que se está averiguando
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
