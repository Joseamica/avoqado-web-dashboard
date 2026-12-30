import { isAxiosError } from 'axios'
import i18n from 'i18next'

/**
 * El 403 de `checkPermission` del SERVIDOR (falta un permiso), dicho en palabras; `undefined` si el rechazo es otro (hz:446f6f48:D6).
 * Llega en inglés: con `required` (`checkPermission`), como «Permission 'tpv:read' required» a secas o por su puesto en marca blanca
 * (`verifyAccess`), o «No access to this venue» si le quitaron la sucursal con el panel abierto. Los de plan, «Ver como» y el modo demo
 * traen su motivo y pasan tal cual. Una función apagada también llega en inglés, pero no es su permiso: dice que está apagada.
 */
export function faltaPermiso(err: unknown): string | undefined {
  const r = (
    err as { response?: { status?: unknown; data?: { error?: unknown; message?: unknown; required?: unknown } } } | null | undefined
  )?.response
  if (r?.status !== 403 || !r.data) return undefined
  const { error, message, required } = r.data
  const texto = typeof message === 'string' ? message : ''
  if (/^Feature '.+' is not enabled$/.test(texto)) return i18n.t('common:module_not_available_desc')
  const enIngles = /^(Permission '.+' required|No access to this venue|Your role '.+' does not have access to this feature)$/.test(texto)
  if (!enIngles && !(error === 'Forbidden' && required)) return undefined
  return i18n.t('common:errors.missingPermission')
}

/**
 * Extrae el mensaje legible de un error de axios para mostrarlo en un toast.
 *
 * Los controladores del server responden el motivo en DOS llaves distintas según
 * el módulo — `{ message }` o `{ error }` (los de CFDI usan `error`). Leer sólo
 * una deja al usuario con el genérico de axios («Request failed with status
 * code 409») mientras el diagnóstico real se tira: pasó en producción el
 * 2026-09-01 con la subida del CSD.
 */
export function apiErrorDescription(err: any): string {
  return faltaPermiso(err) ?? err?.response?.data?.message ?? err?.response?.data?.error ?? err?.message ?? ''
}

/**
 * El texto que mandó NUESTRO servidor (`error` o `message` del cuerpo JSON, string no vacío), o `undefined`. A diferencia de
 * `apiErrorDescription`, NUNCA cae al `message` de axios («Request failed with status code 524»): eso es jerga en inglés y la pantalla
 * debe poner su propio texto (C1 · T13, ronda 1 I4 y ronda 2). Un cuerpo que no es objeto (HTML de un 502/524) da `undefined`.
 */
export function textoDelServidor(err: unknown): string | undefined {
  const data = (err as { response?: { data?: unknown } } | null | undefined)?.response?.data as
    { error?: unknown; message?: unknown } | undefined
  if (!data || typeof data !== 'object') return undefined
  const sinPermiso = faltaPermiso(err)
  if (sinPermiso) return sinPermiso
  // «Forbidden» no es un motivo: si el SERVIDOR mandó otro texto, va ése.
  const textos = data.error === 'Forbidden' ? [data.message, data.error] : [data.error, data.message]
  for (const v of textos) if (typeof v === 'string' && v.trim() !== '') return v
  return undefined
}

/** El `message` de axios va en inglés: aquí, el nuestro. Lo usa el `Toaster`, por donde pasan todos los avisos (hz:9934d7f6:D1). */
export function sinInglesDeAxios<T>(texto: T): T | string {
  if (typeof texto !== 'string') return texto
  return texto
    .replace(/Network Error|timeout of \d+ms exceeded/, i18n.t('common:errors.checkConnection'))
    .replace(/Request failed with status code \d+/, i18n.t('common:errorUnexpected'))
}

/**
 * La descripción de un aviso de error: el texto de NUESTRO servidor; sin respuesta, «revisa tu conexión»; si contestó sin decir por
 * qué, `respaldo`. El `message` de un `throw new Error` propio sí sale (hz:9934d7f6:D1).
 */
export function motivoParaAviso(err: unknown, respaldo: string = i18n.t('common:errorUnexpected')): string {
  if (isAxiosError(err)) return textoDelServidor(err) ?? (err.response ? respaldo : i18n.t('common:errors.checkConnection'))
  return textoDelServidor(err) ?? ((err instanceof Error && err.message) || respaldo)
}

/**
 * El `message` que mandó NUESTRO servidor con un 4xx, o `undefined`. Un 4xx explica algo que el usuario puede corregir
 * o a quién pedírselo («Sólo el dueño de la organización puede…»), y el toast lo dice tal cual. Sin respuesta (red), un
 * 5xx o un cuerpo sin `message` ⇒ `undefined`, y la pantalla pone su texto genérico. A diferencia de `textoDelServidor`,
 * no lee `error`: varias rutas ponen ahí un CÓDIGO (`'forbidden'`, `'owner_required'`), no un texto para personas.
 */
export function mensajeDelServidor4xx(err: unknown): string | undefined {
  const r = (err as { response?: { status?: unknown; data?: { message?: unknown } } } | null | undefined)?.response
  const m = faltaPermiso(err) ?? r?.data?.message
  const es4xx = typeof r?.status === 'number' && r.status >= 400 && r.status < 500
  return es4xx && typeof m === 'string' && m.trim() !== '' ? m : undefined
}
