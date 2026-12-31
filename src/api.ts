import axios, { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { crearGuardadoSeguro } from './lib/guardadoSeguro'
import { PAGINAS_PUBLICAS } from './lib/paginasPublicas'
import { emitImpersonationError, extractImpersonationErrorCode, IMPERSONATION_ERROR_CODES } from './lib/impersonation-errors'
import { faltaPermiso } from './utils/apiError'
import { avisarSinPanel, PANEL_SIN_ACCESO } from './lib/sinPanel'

// Connection status tracking
let isOnline = navigator.onLine
let isServerReachable = true
const listeners: Set<() => void> = new Set()

const notifyListeners = () => listeners.forEach(fn => fn())
// Guardados que el servidor ya aceptó (cualquier POST/PUT/PATCH/DELETE con respuesta 2xx). Para lo que se calcula de otros datos y
// tiene que contarse otra vez cuando termina un guardado, venga de donde venga (hz:0f68e878:D1, Codex r8 #1 y r9 #1).
const alGuardar: Set<() => void> = new Set()
export const subscribeToGuardados = (listener: () => void) => {
  alGuardar.add(listener)
  return () => {
    alGuardar.delete(listener)
  }
}

window.addEventListener('online', () => {
  isOnline = true
  notifyListeners()
})
window.addEventListener('offline', () => {
  isOnline = false
  notifyListeners()
})

const resolveApiBaseUrl = (): string => {
  const configuredApiUrl = import.meta.env.VITE_API_URL?.trim()

  if (configuredApiUrl) {
    // If app is opened from a public tunnel on another device, localhost API is unreachable.
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      const usesLocalApi = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredApiUrl)
      const isRemoteHost = !['localhost', '127.0.0.1'].includes(window.location.hostname)

      if (usesLocalApi && isRemoteHost) {
        console.warn(
          `[API] VITE_API_URL=${configuredApiUrl} is not reachable from ${window.location.hostname}. Falling back to same-origin.`,
        )
        return window.location.origin
      }
    }

    return configuredApiUrl
  }

  if (import.meta.env.DEV && typeof window !== 'undefined') {
    // Default dev behavior: use same-origin and let Vite proxy /api to backend.
    return window.location.origin
  }

  return 'https://api.avoqado.io'
}

const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  withCredentials: true,
})

export const publicApi = axios.create({
  baseURL: resolveApiBaseUrl(),
  withCredentials: false,
})

export const getUnauthorizedLoginRedirectUrl = (location: Pick<Location, 'pathname' | 'search' | 'hash'>): string | null => {
  const isLoginRoute = location.pathname.startsWith('/login')
  const isGoogleCallbackRoute = location.pathname.startsWith('/auth/google/callback')

  if (isLoginRoute || isGoogleCallbackRoute) {
    return null
  }

  const returnTo = encodeURIComponent(`${location.pathname}${location.search}${location.hash}`)
  return `/login?returnTo=${returnTo}`
}

declare module 'axios' {
  interface AxiosRequestConfig {
    /**
     * D6: `true` = este POST SIN llave se puede repetir solo tras un corte de red porque el servidor lo aguanta repetido
     * (p. ej. liberar algo que ya está libre contesta «ya estaba» sin hacer nada). Úsalo sólo si lo comprobaste en el
     * servidor: sin él, un POST sin llave falla una vez y la pantalla dice que no se sabe si se guardó.
     * `false` = NO se repite aunque sea PUT/PATCH/DELETE (una escritura que no aguanta repetirse, p. ej. un «alternar»).
     */
    repetible?: boolean
    /**
     * Sólo se repite con número (`lib/guardadoSeguro.ts`); si no lo lleva, falla una vez. Para un PUT con cantidades absolutas: repetir «30
     * piezas» regresaría la que se vendió en ese segundo (hz:2cf27d4c:D3).
     */
    soloConNumero?: boolean
    /**
     * D54: `true` = lectura OPCIONAL (un aviso que acompaña a un formulario). Si falla, la pantalla sigue como si no
     * existiera: un 401 no manda a iniciar sesión (se perdería lo que la persona tiene capturado; su siguiente clic sí la
     * manda), un corte de red no prende «Servidor no disponible» y la petición no se repite sola. Quien la llama trata el
     * error como «sin dato». También una escritura que nadie pidió (el toque a una función cerrada): en «Ver como», su rechazo
     * por «sólo lectura» no se avisa.
     */
    deFondo?: boolean
    /**
     * hz:99e19f75:D7: `true` = la petición lleva su propia contraseña y el servidor la atiende sin sesión (aceptar una invitación,
     * entrar). Su 401 dice que ESA contraseña no pasó, no que la sesión venció: no manda a iniciar sesión, porque la recarga borraba
     * el motivo y lo escrito. Quien la llama enseña `data.message`. No la uses en una ruta que exija sesión: ahí un 401 sí es la sesión.
     */
    conCredencial?: boolean
  }
}

/** Los métodos que sólo leen: repetirlos no cambia nada en el servidor. */
/** Sólo el POST (crea algo: un reembolso, un pago, un registro) deja de repetirse solo; los demás métodos, como antes de D6. */
const METODO_QUE_CREA = 'post'
/**
 * Campos del cuerpo con los que el servidor reconoce una repetición: la llave de la operación devuelve lo ya hecho, y el
 * token de edición (`expectedEditToken`) contesta 409 si el primer intento ya guardó. Las llaves con otro nombre son las
 * del panel que el servidor deduplica (12-nov, pasada completa de D6 sobre cada llave que genera el panel):
 * - `clientKey`: ajuste del pago de una clase, ajuste manual de pago al personal, compra de plan híbrida;
 * - `solicitudId`: liquidar una diferencia de pago al personal;
 * - `saveId`: guardar el plano de mesas.
 * 🔴 Sólo cuentan si el endpoint los respeta: mandar una llave que el servidor ignora (o que su esquema tira) hace
 * insegura la repetición. Una llave nueva con otro nombre se agrega aquí, o la petición se marca `repetible`.
 */
const CAMPOS_QUE_RECONOCEN_LA_REPETICION = [
  'idempotencyKey',
  'operationKey',
  'expectedEditToken',
  'clientKey',
  'solicitudId',
  'saveId',
] as const

const esTextoConAlgo = (valor: unknown) => typeof valor === 'string' && valor.trim().length > 0

/** El cuerpo ya viene serializado (JSON en texto) cuando el error llega aquí; FormData y demás no llevan llave. */
function cuerpoComoObjeto(data: unknown): Record<string, unknown> | null {
  if (typeof data === 'string') {
    try {
      const parsed: unknown = JSON.parse(data)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  if (data && typeof data === 'object' && Object.getPrototypeOf(data) === Object.prototype) return data as Record<string, unknown>
  return null
}

/**
 * D6 (12-nov): ¿esta petición se puede repetir sola tras un error de red? Un error de red no dice si la petición llegó: a veces
 * se pierde sólo la RESPUESTA y el servidor ya registró el reembolso o el pago. Repetir un POST sin llave lo registraría dos
 * veces, así que un POST sólo se repite si el servidor lo reconoce (llave en el cuerpo o en `Idempotency-Key`, o marcado
 * `repetible`). Falla una vez y la pantalla dice que no se sabe si se guardó.
 *
 * Rediseño tras Codex r2-r5 (13-nov): GET/PUT/PATCH/DELETE se repiten como antes de D6 (como `axios-retry`, que no repite el
 * POST). Quitarles el reenvío cambiaba 337 pantallas que contaban con él y decían «error» cuando sí se había guardado. Una
 * escritura que no aguante repetirse se marca `repetible: false`.
 *
 * Desde hz:dffff673:D9 lo que se guarda en `/dashboard` sin protección propia ya no llega aquí: `guardados` (abajo) pregunta si llegó en vez de
 * repetirlo a ciegas. Esto queda para las lecturas, lo que trae su llave y un SERVIDOR anterior.
 */
export function sePuedeRepetirSola(config: InternalAxiosRequestConfig | undefined): boolean {
  if (!config) return false
  if (config.repetible === false || config.soloConNumero) return false
  if ((config.method ?? 'get').toLowerCase() !== METODO_QUE_CREA) return true
  if (config.repetible === true) return true
  return traeProteccion(config)
}

/** Trae con qué reconocer una repetición: su llave en el encabezado o en el cuerpo. */
function traeProteccion(config: InternalAxiosRequestConfig): boolean {
  if (esTextoConAlgo(AxiosHeaders.from(config.headers).get('Idempotency-Key'))) return true
  const cuerpo = cuerpoComoObjeto(config.data)
  return !!cuerpo && CAMPOS_QUE_RECONOCEN_LA_REPETICION.some(campo => esTextoConAlgo(cuerpo[campo]))
}

function irAIniciarSesion() {
  const loginRedirectUrl = getUnauthorizedLoginRedirectUrl(window.location)
  if (loginRedirectUrl) window.location.href = loginRedirectUrl
}

const alcanzable = (si: boolean) => {
  if (isServerReachable === si) return
  isServerReachable = si
  notifyListeners()
}

const deFabrica = api.defaults.adapter
/** Lo que se guarda en `/dashboard` no se pierde ni se duplica si se corta la conexión (ver `lib/guardadoSeguro.ts`). */
export const guardados = crearGuardadoSeguro({
  mandar: config => axios.getAdapter(deFabrica)(config),
  base: { baseURL: api.defaults.baseURL, withCredentials: true },
  traeProteccion,
  alcanzable,
  // La sesión de «Ver como» la limpia su propia pantalla.
  sinSesion: r => String(r.data).includes('IMPERSONATION') || PAGINAS_PUBLICAS.test(window.location.pathname) || irAIniciarSesion(),
})
api.defaults.adapter = guardados.adaptador
guardados.subscribe(notifyListeners)
guardados.alSaberse(d => {
  if (d.tipo === 'hecho' && !d.enPantalla) alGuardar.forEach(fn => fn()) // con pantalla ya se avisó, abajo
})

// Track API call success/failure to detect server availability
api.interceptors.response.use(
  response => {
    // Server responded - mark as reachable
    alcanzable(true)
    if (!['get', 'head', 'options'].includes((response.config?.method ?? 'get').toLowerCase())) alGuardar.forEach(fn => fn())
    return response
  },
  async error => {
    const config = error.config

    // D54: una lectura de fondo que falla no prende «Servidor no disponible», no se repite ni manda a iniciar sesión (ver
    // `deFondo`). Un rechazo de suplantación sí se avisa: lo dice el servidor y la pantalla tiene que limpiarse (Codex r3 #9).
    const deFondo = config?.deFondo === true

    // Network error = server unreachable (not 4xx/5xx which means server IS reachable)
    const isNetworkError = !error.response && (
      error.message === 'Network Error' ||
      error.code === 'ERR_NETWORK' ||
      error.code === 'ECONNREFUSED'
    )

    if (isNetworkError && !deFondo) {
      // Mark server as unreachable
      alcanzable(false)

      // Retry once for network errors — sólo lo que se puede repetir sin duplicar (D6, ver `sePuedeRepetirSola`)
      if (config && !config._retry && sePuedeRepetirSola(config)) {
        config._retry = true
        await new Promise(resolve => setTimeout(resolve, 1000))
        return api.request(config)
      }
    }

    // Handle impersonation-specific errors BEFORE the 401-login redirect.
    // When the server rejects a request because of impersonation rules
    // (read-only, blocked route, target invalid, or expired session), we
    // stay on the current page, let React components show a toast / clean up
    // state, and — crucially for EXPIRED — we do NOT redirect to /login
    // because the user is still authenticated as SUPERADMIN.
    const status = error.response?.status
    if (status === 401 || status === 403) {
      const impersonationCode = extractImpersonationErrorCode(error)
      if (impersonationCode) {
        if (deFondo && impersonationCode === IMPERSONATION_ERROR_CODES.READ_ONLY) return Promise.reject(error)
        emitImpersonationError({
          code: impersonationCode,
          message: error.response?.data?.message,
          url: error.config?.url,
        })
        return Promise.reject(error)
      }
    }

    // Handle 401 - redirect to login preserving deep-link context
    if (status === 401 && !deFondo && !config?.conCredencial) irAIniciarSesion()

    // Le quitaron el panel (o abrió una sucursal donde no lo tiene): la sesión sigue viva; se vuelve a leer y ella dice qué enseñar.
    if (status === 403 && error.response.data?.code === PANEL_SIN_ACCESO) avisarSinPanel()

    // Cientos de pantallas enseñan `data.message` o `data.error` tal cual, y los de falta de permiso llegan en inglés («Permission
    // 'inventory:update' required», «Forbidden»). Sólo cambian esos textos: `required`, `code` y el status se quedan (hz:10fba840:D1).
    const sinPermiso = faltaPermiso(error)
    if (sinPermiso) {
      const data = error.response.data
      data.message = sinPermiso
      if (data.error) data.error = sinPermiso
    }

    return Promise.reject(error)
  },
)

export default api

// Connection status exports for OfflineBanner
export const getConnectionStatus = () => ({
  isOnline,
  isServerReachable,
  isConnected: isOnline && isServerReachable,
  ...guardados.estado(),
})

export const subscribeToConnection = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
