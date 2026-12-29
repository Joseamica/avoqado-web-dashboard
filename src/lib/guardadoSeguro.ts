/**
 * Un toque de «Guardar» se hace una sola vez y la persona siempre sabe en qué quedó, aunque se corte la conexión (hz:dffff673:D9).
 *
 * Antes: el cambio se guardaba, la respuesta se perdía, la pantalla decía «Error, intenta de nuevo», la persona tocaba otra vez y quedaban dos.
 * Ahora cada toque sale con su número y, si no se sabe cómo acabó, se le pregunta al SERVIDOR en `/envios/cerrar`, que nunca hace nada:
 * «sí llegó, y esto contesté» o «no llegó, y ya no va a entrar».
 *
 * - 🔴 El panel nunca manda un cambio después por su cuenta. Si no había llegado, sería hacerlo por primera vez cuando la persona quizá ya lo corrigió
 *   o lo borró, y ningún parecido entre dos guardados dice cuál quiso (11 rondas de Codex). Sólo queda lo de siempre: un cambio que choca con un corte
 *   se repite UNA vez, al segundo (`api.ts`), ahora con su número. Un alta no se repite, como siempre. Por eso mandar (`mandarlo`) y preguntar
 *   (`averiguar`) van aparte: nada adelanta ni guarda para después esa repetición.
 * - Mientras no se sabe, la pantalla espera la verdad, igual que cuando el SERVIDOR va lento: su botón sigue en «Guardando…», su ventana no se cierra
 *   (`no-cerrar-mientras.tsx`) y un aviso dice por qué tarda (`avisosDeGuardado.tsx`). Quien no quiere esperar recarga la página: al volver también se
 *   pregunta, y un aviso dice en qué quedó.
 * - Va por `/dashboard/una-vez/…`: una versión anterior del SERVIDOR contesta 404 en vez de hacerlo sin mirar su número, y entonces sale como antes.
 * - El número lleva a la persona que tocó «Guardar» y el SERVIDOR no lo hace a nombre de otra. Mientras no se sabe quién es (el panel apenas abre), se
 *   guarda como antes, sin número. Lo que quedó de otra persona no se le cuenta a quien entró después: se guarda para cuando vuelva quien lo pidió.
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
/** Quién está. La pide el panel al abrir y al regresar a la pestaña. */
const ESTADO = `${PANEL}auth/status`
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

const TARDA_MS = 8_000
/** Preguntar cierra lo que todavía no entraba: antes se le da tiempo a un SERVIDOR atorado. Si ya entró y sólo va lento, contesta «se está haciendo». */
const PLAZO_DEL_INTENTO_MS = 45_000
/** Lo que se espera tras un corte, para repetirlo o para preguntar. Nada lo adelanta: lo que alcanzó a salir todavía puede ir llegando. */
const UN_SEGUNDO = 1_000
const PLAZO_DE_LA_PREGUNTA_MS = 8_000
/** El SERVIDOR olvida los números a las 24 h. */
const VIGENCIA_MS = 23 * 3_600_000
/** Desde aquí, lo que ninguna pantalla espera se pregunta más de vez en cuando. */
const VIEJO_MS = 5 * 60_000
const ANOTADOS = 'guardados-pendientes'
/** Con `ENVIO_UNICO=off` el SERVIDOR ya no ofrece números, pero sigue diciendo de quién es la sesión: lo que quedó a medias tiene dueño. */
const APAGADO = 'off_'
/** La sesión tras «Cerrar sesión»: de nadie, hasta que el SERVIDOR conteste con otra. */
const NADIE = '--------'
/**
 * Quién está. La sesión es del navegador (sus cookies las usan todas sus pestañas), así que este dato también: lo escribe la pestaña que se entera y las
 * demás lo leen antes de contar algo. Llevarlo por pestaña obligaba a cada una a adivinarlo (Codex código r13 a r16).
 */
const QUIEN = 'quien-esta'
/** `turno`: el de la petición que lo dijo. Las cookies van con ella: la que salió antes no sabe más que la que salió después. */
type Quien = { huella: string; turno: number }
/** El último turno que tomó una petición, de cualquier pestaña. No es una hora: la computadora corrige la suya. */
const TURNO = 'quien-esta-turno'
function leer<T>(llave: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(llave) ?? 'null')
  } catch {
    return null
  }
}
function escribir(llave: string, valor: unknown) {
  try {
    localStorage.setItem(llave, JSON.stringify(valor))
  } catch {
    // Sin almacén, cada pestaña lo sabe por sus propias respuestas.
  }
}
type Mando = 'primero' | 'otra-vez' | 'pregunta'
type Veredicto = { tipo: 'hecho'; respuesta: AxiosResponse } | { tipo: 'cerrado' | 'sin-saber' | 'ajeno' | 'version-anterior' }
/**
 * Qué se sabe de un guardado que estuvo en duda: `por-confirmar` si ninguna pantalla lo espera, y luego en qué quedó (`olvidado`: era de otra persona,
 * a ésta no se le cuenta). `desde`: cuándo se tocó «Guardar». `enPantalla`: también se le contestó a la pantalla que lo esperaba. `que`: lo que se
 * mandó, tal cual; no se sabe si es de antes de recargar.
 */
export type Desenlace = { numero: string; desde: number; enPantalla?: boolean; que?: string } & (
  { tipo: 'hecho'; bien: boolean; mensaje?: string } | { tipo: 'cerrado' | 'sin-saber' | 'por-confirmar' | 'olvidado' }
)

/** `OTRA_SESION_NO`: cambió la cuenta y se sabe que no se guardó. */
type Motivo = 'POR_CONFIRMAR' | 'NO_LLEGO' | 'SIN_SABER' | 'OTRA_SESION' | 'OTRA_SESION_NO'

interface Pendiente {
  numero: string
  desde: number
  /** Pasado esto, su pestaña ya no lo está mandando: ni el toque ni su repetición. */
  hasta: number
  que?: string
  /** La huella de la sesión que lo pidió. */
  de: string
  /** Se perdió una respuesta: hay que averiguar. */
  perdido: boolean
  /** Lo último no tuvo respuesta: ni siquiera se sabe si se está haciendo. */
  duda: boolean
  /** Ninguna pantalla lo espera: es de antes de recargar, o la sesión venció. */
  soltado: boolean
  /** Ya se le dijo a la persona que falta confirmarlo. */
  dicho: boolean
  /** Le contesta eso a la pantalla; lo demás se averigua sin ella. */
  soltar: (r: AxiosResponse) => void
  despertar: () => void
}

type Anotado = Pick<Pendiente, 'numero' | 'desde' | 'hasta' | 'de'>

interface Opciones {
  mandar: AxiosAdapter
  /** Lo que lleva la pregunta: dirección base y cookies. */
  base: AxiosRequestConfig
  traeProteccion: (config: InternalAxiosRequestConfig) => boolean
  alcanzable: (si: boolean) => void
  /** Un 401 al averiguar un guardado cuya pantalla ya no espera: nadie más se va a enterar. */
  sinSesion: (r: AxiosResponse) => void
}

/** Lo que recibe la pantalla cuando no se sabe, o no llegó. */
const cuerpoDe = (motivo: Motivo) => ({
  code: `GUARDADO_${motivo === 'OTRA_SESION_NO' ? 'OTRA_SESION' : motivo}`, // para las pantallas es lo mismo: ahí paran (`cambioLaCuenta`)
  message: i18n.t(`guardado.${motivo}`),
})
const espera = (ms: number) => new Promise<void>(listo => setTimeout(listo, ms))
const direccion = (config: AxiosRequestConfig) => new URL(axios.getUri(config), window.location.origin)
const encabezado = (r: AxiosResponse, nombre: string) => AxiosHeaders.from(r.headers as AxiosHeaders).get(nombre) as string | undefined

/**
 * Quien está mandando un guardado sostiene su número, y sólo mientras lo manda: preguntar entonces lo cerraría. Al recargar o cerrar, el navegador lo
 * suelta solo. Sin HTTPS no existe, y si el navegador lo niega se sigue sin él.
 */
function conCandado<T>(numero: string, mandar: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return mandar()
  let entro = false
  const adentro = () => {
    entro = true
    return mandar()
  }
  return (navigator.locks.request(numero, adentro) as Promise<T>).catch((error: unknown) => {
    if (entro) throw error
    return mandar()
  })
}

/** Lo que quedó de antes de recargar puede ser de una pestaña duplicada que todavía lo manda: se espera a que lo suelte o, si no se sabe, su tiempo. */
function yaNadieLoManda({ numero, hasta }: Anotado): Promise<unknown> {
  const suTiempo = espera(hasta - Date.now())
  if (!navigator.locks) return suTiempo
  return Promise.race([suTiempo, navigator.locks.request(numero, () => Promise.resolve()).catch(() => suTiempo)])
}

export function crearGuardadoSeguro({ mandar, base, traeProteccion, alcanzable, sinSesion }: Opciones) {
  const pendientes = new Set<Pendiente>()
  const alCambiar = new Set<() => void>()
  const interesados = new Set<(d: Desenlace) => void>()
  const alFallar = new Set<(mensaje: string) => void>()
  const alEntrarOtra = new Set<(enOtraPestana: boolean) => void>()
  const alGuardarse = new Set<(que: string, desde: number, numero: string) => void>()
  /** ¿El SERVIDOR sabe de números? Lo dice en cada respuesta de `/dashboard`. */
  let avisa = false
  /**
   * Quién está, según lo último que supo esta pestaña; `null`: el SERVIDOR todavía no se lo dice. Los primeros 8 de la huella son la persona; los demás,
   * la sucursal, el puesto y «Ver como».
   */
  let visto: Quien | null = null
  let turno = 0
  const siguiente = () => {
    turno = Math.max(turno, Number(leer(TURNO)) || 0) + 1
    escribir(TURNO, turno)
    return turno
  }
  let conSesion: () => void = () => undefined
  const yaHaySesion = new Promise<void>(listo => (conSesion = listo))

  const notificar = () => alCambiar.forEach(fn => fn())
  const edad = (p: Pendiente) => Date.now() - p.desde
  const otraPersona = (a: string | null, b: string | null) => !!a && !!b && a.slice(0, 8) !== b.slice(0, 8)
  const deOtra = (p: Pendiente) => otraPersona(p.de, sesion())

  function falla(motivo: Motivo, config: InternalAxiosRequestConfig): AxiosError {
    const data = cuerpoDe(motivo)
    const { message } = data
    // «No se guardó» o «esto no se mandó» es un no; con la otra no se sabe, y muchas pantallas lo distinguen por el 5xx.
    const duda = motivo !== 'NO_LLEGO'
    if (motivo.startsWith('OTRA_SESION') && sesion() !== NADIE) alFallar.forEach(fn => fn(message)) // los demás los dice su pantalla o `alSaberse`
    const response = { status: duda ? 503 : 424, statusText: '', headers: {}, config, data } as AxiosResponse
    return new AxiosError(message, duda ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST, config, undefined, response)
  }

  function anotar() {
    try {
      const quedan = [...pendientes].map(({ numero, desde, hasta, de }) => ({ numero, desde, hasta, de }))
      if (quedan.length === 0) sessionStorage.removeItem(ANOTADOS)
      else sessionStorage.setItem(ANOTADOS, JSON.stringify(quedan))
    } catch {
      // Sin almacén sólo se pierde lo de recargar.
    }
    notificar()
  }

  /** Se lee cada vez: pudo cambiar en otra pestaña. */
  function sesion(): string | null {
    const ahora = visto && leer<Quien>(QUIEN)
    if (ahora && ahora.turno > visto!.turno) enterarse(ahora, true)
    return visto && visto.huella
  }

  /** Lo dijo el SERVIDOR al contestar lo que salió en ese turno. */
  function cambiarSesion(huella: string, turno: number) {
    visto ??= leer<Quien>(QUIEN)
    sesion()
    if (visto && visto.turno > turno) return
    escribir(QUIEN, { huella, turno }) // aunque sea la misma: lo que diga una respuesta más vieja ya no cuenta
    enterarse({ huella, turno }, false)
  }

  function enterarse(quien: Quien, enOtraPestana: boolean) {
    const antes = visto && visto.huella
    visto = quien
    // Este panel ya está en la pantalla de entrar: nadie espera nada, y lo que conteste podría verlo quien entre después. Se guarda para cuando vuelva
    // quien lo pidió. Si se cerró en otra pestaña, aquí todavía hay una pantalla esperando: no se le da nada hasta que este panel pregunte.
    if (quien.huella === NADIE && !enOtraPestana) pendientes.forEach(p => (p.soltado = true))
    if (!otraPersona(antes, quien.huella)) return
    pendientes.forEach(p => (p.dicho = false)) // ese aviso se quita: si vuelve quien lo pidió, se le dice otra vez
    alEntrarOtra.forEach(fn => fn(enOtraPestana))
    notificar()
    pendientes.forEach(p => p.despertar())
  }

  function mirar(config: AxiosRequestConfig, r: AxiosResponse, turno: number) {
    const ruta = direccion(config).pathname
    if (!ruta.startsWith(PANEL)) return
    const aviso = encabezado(r, 'x-envio-unico')
    // Un HTML o un 5xx sin aviso es de un intermediario: no dice nada del SERVIDOR.
    if (!aviso && (esHtml(r) || r.status >= 500)) return
    avisa = !!aviso && !aviso.startsWith(APAGADO)
    const huella = aviso?.replace(APAGADO, '')
    if (huella && huella !== '1') cambiarSesion(huella, turno)
    // Cerró su sesión en otra pestaña, o venció.
    else if (ruta === ESTADO && leido(r)?.authenticated === false) cambiarSesion(NADIE, turno)
    // Sin huella (una versión anterior) basta con que conteste bien: si no, lo de antes de recargar nunca se averiguaría.
    if (huella ? huella !== '1' : r.status < 300 && !FUERA.test(ruta)) conSesion()
    // Un rechazo no despierta a nadie: dos en duda con «demasiadas peticiones» se despertarían uno al otro sin parar.
    if (ruta !== CERRAR && r.status < 400) pendientes.forEach(p => p.duda && p.despertar())
  }

  /** Manda y devuelve la respuesta que sea, o por qué no la hubo. */
  async function pedir(config: InternalAxiosRequestConfig): Promise<AxiosResponse | 'corte' | 'plazo'> {
    const turno = siguiente()
    try {
      const r = await mandar({ ...config, validateStatus: () => true })
      alcanzable(true)
      mirar(config, r, turno)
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
      // Ya había entrado otra persona: esta vez no se hizo. Del primer intento no dice nada, si no era éste.
      if (estado === 'ajeno' && mando === 'primero') return { tipo: 'cerrado' }
      if (estado === 'ajeno' && (mando === 'otra-vez' || deOtra(p))) return null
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
      // Un intermediario, o el SERVIDOR en «Ver como», no deja preguntar y va a contestar lo mismo siempre: no se va a saber.
      if (mando === 'pregunta' && r.status >= 400 && r.status < 500 && ![401, 408, 429].includes(r.status)) return { tipo: 'sin-saber' }
    }
    return null
  }

  /** Qué se sabe con esta respuesta. Si nada, queda en duda. */
  function entender(p: Pendiente, r: AxiosResponse | 'corte' | 'plazo', mando: Mando): Veredicto | null {
    const v = veredicto(p, r, mando)
    if (v) return v
    p.perdido ||= p.duda
    notificar()
    // La sesión venció: no dice nada del guardado, pero la pantalla tiene que recibirlo para mandar a iniciar sesión.
    if (typeof r !== 'string' && r.status === 401) {
      if (p.soltado) sinSesion(r)
      // Ese «no» es de la sesión, no del guardado. En «Ver como» el cuerpo dice qué pasó con ella y se queda.
      soltar(p, String(r.data).includes('IMPERSONATION') ? r : { ...r, data: JSON.stringify(cuerpoDe('POR_CONFIRMAR')) })
    } else if (p.soltado) dudar(p)
    return null
  }

  /** Lo único que guarda algo: el toque y, si un cambio choca con un corte, UNA repetición al segundo. */
  async function mandarlo(p: Pendiente, config: InternalAxiosRequestConfig): Promise<Veredicto | null> {
    const r = await pedir(conNumero(config, p.numero))
    const v = entender(p, r, 'primero')
    if (v || r !== 'corte' || /^post$/i.test(config.method!)) return v
    const corte = Date.now()
    await espera(UN_SEGUNDO)
    // Cerró su sesión, entró otra persona o la computadora se durmió: ya no es ese segundo. Mandarlo sería hacerlo por primera vez cuando quizá ya lo
    // corrigió o lo borró desde otro lado.
    if (p.soltado || sesion() !== p.de || Date.now() - corte > 5 * UN_SEGUNDO) return null
    return entender(p, await pedir(conNumero(config, p.numero)), 'otra-vez')
  }

  /** Pregunta hasta saber en qué quedó. Nunca guarda nada. */
  async function averiguar(p: Pendiente, sabido: Veredicto | null, config = pregunta(p)): Promise<Veredicto> {
    for (let vuelta = 0; ; vuelta++) {
      const ajeno = deOtra(p)
      // A la pantalla que lo esperaba se le dice que cambió la cuenta, y ahí para. En qué quedó se guarda para cuando vuelva quien lo pidió.
      if (ajeno && !p.soltado && sesion() !== NADIE)
        soltar(p, falla(sabido?.tipo === 'cerrado' ? 'OTRA_SESION_NO' : 'OTRA_SESION', config).response!)
      if (edad(p) >= VIGENCIA_MS) return sabido ?? { tipo: 'sin-saber' }
      if (!ajeno && sabido) return sabido
      if (!ajeno && vuelta > 0) {
        sabido = entender(p, await pedir(pregunta(p)), 'pregunta')
        if (sabido) continue
      }
      if (vuelta === 0) await espera(UN_SEGUNDO)
      else {
        const pausa = [2, 4][vuelta - 1] ?? (p.soltado && edad(p) >= VIEJO_MS ? 30 : 5)
        await Promise.race([espera(pausa * 1000), new Promise<void>(listo => (p.despertar = listo))])
      }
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
    return { ...datos, soltado, perdido: soltado, dicho: false, duda: soltado, soltar: nada, despertar: nada }
  }

  function quitar(p: Pendiente) {
    pendientes.delete(p)
    anotar()
  }

  function contar(p: Pendiente, v: Veredicto | { tipo: 'por-confirmar' }, enPantalla?: boolean) {
    if (deOtra(p)) return
    // Una versión anterior contestó que no conoce esa dirección: no se guardó.
    const tipo = v.tipo === 'ajeno' ? 'olvidado' : v.tipo === 'version-anterior' ? 'cerrado' : v.tipo
    const comun = { numero: p.numero, desde: p.desde, enPantalla, que: p.que }
    const d = (v.tipo === 'hecho' ? { ...comun, tipo, ...comoSalio(v.respuesta) } : { ...comun, tipo }) as Desenlace
    interesados.forEach(fn => fn(d))
  }

  /** Ninguna pantalla lo espera y todavía no se sabe: se dice una vez, y ese aviso se cambia al saberse. */
  function dudar(p: Pendiente) {
    if (p.dicho || deOtra(p)) return
    p.dicho = true
    contar(p, { tipo: 'por-confirmar' })
  }

  function guardar(config: InternalAxiosRequestConfig, de: string): Promise<AxiosResponse> {
    const que = `${config.method!.toLowerCase()} ${direccion(config).href} ${config.data ?? ''}`.trim()
    const desde = Date.now()
    const hasta = desde + 2 * plazo(config) + 5 * UN_SEGUNDO
    const p = Object.assign(pendiente({ numero: `envio_${llaveNueva()}_${de.slice(0, 8)}`, desde, hasta, de }, false), { que })
    const reloj = setTimeout(notificar, TARDA_MS)
    // Se anota ya con el candado puesto: una copia de la pestaña nunca ve un número que nadie sostiene.
    const averiguado = conCandado(p.numero, () => {
      pendientes.add(p)
      anotar()
      return mandarlo(p, config)
    })
      .then(v => averiguar(p, v, config))
      .finally(() => {
        clearTimeout(reloj)
        quitar(p)
      })
    return new Promise((ok, mal) => {
      p.soltar = r => entregar(r, config, ok, mal)
      averiguado.then(v => {
        if (p.soltado) return contar(p, v)
        if (v.tipo === 'hecho') {
          // Se le había dicho que se cortó o que tardaba, y quizá ya se fue a otra página.
          if (p.perdido || edad(p) >= TARDA_MS) contar(p, v, true)
          else if (comoSalio(v.respuesta).bien) alGuardarse.forEach(fn => fn(que, p.desde, p.numero))
          return entregar(v.respuesta, config, ok, mal)
        }
        if (v.tipo === 'version-anterior') {
          avisa = false
          return ok(mandar(config))
        }
        if (v.tipo === 'ajeno') return mal(falla('OTRA_SESION', config))
        contar(p, v, true)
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
    // Sin internet desde antes no sale nada y la pantalla lo dice al momento.
    const de = avisa && navigator.onLine && esDeAqui(config, url.pathname) ? sesion() : null
    if (de && de !== NADIE) return guardar(config, de)
    const cierraSesion = url.pathname === `${PANEL}auth/logout`
    const turno = siguiente()
    // Conteste o no, este panel se va a la pantalla de entrar. A las demás pestañas se les dice hasta que de verdad se cerró.
    if (cierraSesion) enterarse({ huella: NADIE, turno }, false)
    try {
      const r = await mandar(config)
      mirar(config, r, turno)
      if (cierraSesion) cambiarSesion(NADIE, siguiente()) // y lo que salió antes de cerrarla no la regresa
      return r
    } catch (error) {
      if (axios.isAxiosError(error) && error.response) mirar(config, error.response, turno)
      throw error
    }
  }

  window.addEventListener('online', () => pendientes.forEach(p => p.despertar()))
  window.addEventListener('storage', e => void (e.key === QUIEN && sesion())) // cambió en otra pestaña: se quita ya lo que se le dijo a la anterior

  // Lo que quedó a medias al recargar: se averigua en cuanto se sabe quién es.
  for (const datos of leerAnotados()) {
    const p = pendiente(datos, true)
    pendientes.add(p)
    let reloj: ReturnType<typeof setInterval> | undefined
    void yaHaySesion
      .then(() => {
        reloj = setInterval(() => dudar(p), TARDA_MS) // se dice una vez, y sólo a quien lo pidió: puede volver después
        return yaNadieLoManda(p)
      })
      .then(() => averiguar(p, null))
      .finally(() => {
        clearInterval(reloj)
        quitar(p)
      })
      .then(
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
    /** Cambió la persona con esa pantalla a la vista: se le dice. */
    alFallar: (fn: (mensaje: string) => void) => {
      alFallar.add(fn)
      return () => void alFallar.delete(fn)
    },
    /** Cerró su sesión o entró otra persona, aquí o en otra pestaña: lo que se le dijo a la anterior ya no va. */
    alEntrarOtra: (fn: (enOtraPestana: boolean) => void) => {
      alEntrarOtra.add(fn)
      return () => void alEntrarOtra.delete(fn)
    },
    /** Se guardó sin que nada se perdiera ni tardara: qué, tal cual se mandó, cuándo se tocó «Guardar» y con qué número. */
    alGuardarse: (fn: (que: string, desde: number, numero: string) => void) => {
      alGuardarse.add(fn)
      return () => void alGuardarse.delete(fn)
    },
    /** En qué quedó todo lo que se cortó o tardó. */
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

/** El cuerpo, si es JSON. */
function leido(r: AxiosResponse): { message?: unknown; success?: unknown; authenticated?: unknown } | null {
  try {
    return JSON.parse(String(r.data)) as ReturnType<typeof leido>
  } catch {
    return null
  }
}

/** Llegó, ¿pero salió? Un 207 contesta 2xx con `success: false`. Lo que quedó a medias lo ve la persona: el aviso le pide revisar si quedó completo. */
function comoSalio(r: AxiosResponse): { bien: boolean; mensaje?: string } {
  const cuerpo = leido(r)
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
    return Array.isArray(anotados) ? anotados.filter(a => typeof a?.numero === 'string' && a?.desde > 0 && a?.hasta > 0 && a?.de) : []
  } catch {
    return []
  }
}
