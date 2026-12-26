import { useCallback, useRef, useState } from 'react'

/**
 * Guardar UNA sola vez lo que crea algo en Comisiones (ft-graves, D-D1). Un doble clic creaba dos esquemas idénticos que,
 * con filtro de categorías, pagaban doble: el `isPending` de React llega tarde y los dos clics salían antes de apagar el botón.
 *
 * - Candado SÍNCRONO (`useRef`): un segundo clic mientras hay un envío en vuelo no hace nada.
 * - `Idempotency-Key` por paso. La clave es de la OPERACIÓN, no del clic: viaja igual en los reintentos de axios y, si el
 *   intento quedó SIN RESPUESTA (red, tiempo agotado, 5xx, o 409 «en curso», que además se reintenta solo) y el cuerpo no
 *   cambió, el siguiente intento manda la MISMA clave y el servidor devuelve lo que ya creó. Una clave nueva sólo va tras una
 *   respuesta definitiva (éxito o 4xx) o si el cuerpo cambió.
 * - En una operación de varios pasos (esquema + niveles + excepciones), lo que YA se creó conserva su clave hasta que la
 *   operación entera termina bien: reintentarla no duplica el esquema aunque haya fallado una excepción.
 */

export type Paso = <T>(nombre: string, enviar: (clave: string) => Promise<T>) => Promise<T>

const codigoDelError = (err: unknown) => {
  const data = (err as { response?: { data?: { error?: unknown; code?: unknown } } } | null)?.response?.data
  return data?.error ?? data?.code
}

/** 409 `IDEMPOTENCY_IN_FLIGHT`: el servidor sigue procesando el primer intento con esta clave. Se reintenta con la MISMA. */
export const sigueEnCurso = (err: unknown) => codigoDelError(err) === 'IDEMPOTENCY_IN_FLIGHT'

/** ¿El servidor pudo haberlo guardado sin que nos enteráramos? Sin respuesta, 5xx (un proxy puede cortar tras guardar) o en curso. */
export const quedoEnDuda = (err: unknown): boolean => {
  const status = (err as { response?: { status?: unknown } } | null)?.response?.status
  return typeof status !== 'number' || status >= 500 || sigueEnCurso(err)
}

/** `api.ts` repite solo UNA vez un error de red y marca la petición: si a ésa le contestaron, de la primera nunca se supo. */
const huboUnaSinRespuesta = (err: unknown) => (err as { config?: { _retry?: unknown } } | null)?.config?._retry === true

const REINTENTOS_EN_CURSO = 3
const ESPERA_EN_CURSO_MS = 1500
const esperar = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// Claves de las operaciones que no terminaron, por huella del cuerpo. Vive fuera del componente: cerrar y volver a abrir el
// diálogo con lo mismo no inventa otra operación.
const pendientes = new Map<string, Map<string, string>>()
const TOPE = 50

const clavesDe = (huella: string): Map<string, string> => {
  let claves = pendientes.get(huella)
  if (!claves) {
    claves = new Map()
    pendientes.set(huella, claves)
    if (pendientes.size > TOPE) pendientes.delete(pendientes.keys().next().value as string)
  }
  return claves
}

/** Sólo para las pruebas: olvida las operaciones pendientes. */
export const olvidarPendientes = () => pendientes.clear()

/**
 * Olvida la operación pendiente de UNA huella: el siguiente envío con esa huella es una operación NUEVA, con clave nueva.
 * Para quien sabe que el intento en duda se abandonó (se cerró su diálogo) o que otra acción ya lo dejó atrás.
 */
export const olvidar = (huella: string) => {
  pendientes.delete(huella)
}

/** ¿Esa operación conserva alguna clave? Tras un fallo con `laDudaManda` y un solo paso: pudo haberse guardado, y repetirla no la duplica. */
export const quedoPendiente = (huella: string) => (pendientes.get(huella)?.size ?? 0) > 0

/**
 * Devuelve a la memoria la clave del paso `nombre` de una operación que quedó en duda ANTES de recargar la página (quien la
 * guardó, p. ej. en sessionStorage, la trae de vuelta): el siguiente envío con esa huella la reusa y el servidor deduplica.
 */
export const recordarClave = (huella: string, nombre: string, clave: string) => {
  clavesDe(huella).set(nombre, clave)
}

/**
 * `laDudaManda`: si un intento quedó en duda, ni un 4xx posterior (un permiso quitado un rato) suelta su clave: el primero pudo haberse
 * guardado y con otra clave se guardaría dos veces (hz:5b427945:D1). Sólo para quien da una huella nueva a cada operación (la ventana
 * que se abrió). Quien reusa la huella no lo pide: bloquear, desbloquear y volver a bloquear una tarjeta con la clave vieja contestaría
 * «hecho» sin hacerlo.
 */
export function useEnvioUnico({ laDudaManda = false } = {}) {
  const enVuelo = useRef(false)
  const enDuda = useRef(new Set<string>())
  const [enviando, setEnviando] = useState(false)

  /** Corre `operacion` si no hay otra en vuelo (si la hay, devuelve `undefined` sin llamar a nada). */
  const enviar = useCallback(async <T,>(huella: string, operacion: (paso: Paso) => Promise<T>): Promise<T | undefined> => {
    if (enVuelo.current) return undefined
    enVuelo.current = true
    setEnviando(true)
    const claves = clavesDe(huella)
    const paso: Paso = async (nombre, enviarPaso) => {
      let clave = claves.get(nombre)
      if (!clave) {
        clave = crypto.randomUUID()
        claves.set(nombre, clave)
      }
      for (let intento = 0; ; intento++) {
        try {
          return await enviarPaso(clave)
        } catch (err) {
          if (quedoEnDuda(err) || huboUnaSinRespuesta(err)) enDuda.current.add(clave)
          if (sigueEnCurso(err) && intento < REINTENTOS_EN_CURSO) {
            await esperar(ESPERA_EN_CURSO_MS)
            continue
          }
          // Un 4xx es definitivo: ese paso no se guardó y el siguiente intento lleva clave nueva.
          if (!quedoEnDuda(err) && !(laDudaManda && enDuda.current.has(clave))) claves.delete(nombre)
          throw err
        }
      }
    }
    try {
      const resultado = await operacion(paso)
      pendientes.delete(huella)
      return resultado
    } finally {
      // Un rechazo definitivo no deja nada pendiente: vacía, sólo empujaría fuera del tope a una que sí quedó en duda.
      if (claves.size === 0) pendientes.delete(huella)
      enVuelo.current = false
      setEnviando(false)
    }
  }, [laDudaManda])

  return { enviar, enviando }
}
