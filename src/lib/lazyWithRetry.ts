import React, { ComponentType } from 'react'

/**
 * Wrapper for React.lazy that handles chunk loading failures after deployments.
 *
 * When a new version is deployed, old chunk files are replaced with new ones
 * that have different hashes. Users with the app open will have references
 * to the old chunks, causing "Failed to fetch dynamically imported module" errors.
 *
 * This wrapper:
 * 1. Attempts to load the chunk
 * 2. If it fails, forces a page reload — at most RELOADS_PER_VERSION towards the same published version;
 *    after that the error page offers «Reintentar»
 * 3. The reload fetches the new HTML with updated chunk references
 *
 * Used by: Stripe, Vercel, and most production SPAs
 */

const RELOAD_KEY = 'chunk-reload-attempted'
// 🔴 El límite es por VERSIÓN publicada, no por tiempo ni por una bandera que se borra al cargar bien cualquier pieza:
// - con la bandera, el menú cargaba bien, la borraba y Pagos volvía a fallar: recarga sin fin (dashboardv2, 8-oct-2026);
// - con cualquier ventana de tiempo, una descarga que tarda más que la ventana en fallar también recarga sin fin, y una
//   versión nueva publicada dentro de la ventana se queda sin recargar (hz:18da2479:D1).
const RELOADS_PER_VERSION = 2
const VERSION_WAIT_MS = 5_000

/** Error de «falta una pieza del build». Acepta un Error o el error de ruta de React Router. */
export function isChunkLoadError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const asRecord = err as { message?: unknown; statusText?: unknown; name?: unknown }
  const raw = [asRecord.message, asRecord.statusText]
    .filter(v => typeof v === 'string')
    .join(' ')
    .toLowerCase()
  const name = typeof asRecord.name === 'string' ? asRecord.name : ''
  return (
    raw.includes('failed to fetch dynamically imported module') ||
    raw.includes('loading chunk') ||
    raw.includes('loading css chunk') ||
    raw.includes('dynamically imported module') ||
    // When the server returns HTML (index.html) instead of JS,
    // the browser tries to parse HTML as JS and throws this error
    (name === 'SyntaxError' && raw.includes("unexpected token '<'"))
  )
}

/** El archivo de entrada del build: su nombre cambia en cada versión publicada. */
const ENTRY = 'script[type="module"][src]'
const entryOf = (doc: Document) => doc.querySelector(ENTRY)?.getAttribute('src') || 'sin-version'

/** La versión a la que llevaría una recarga. Si no se puede preguntar, la de esta página. */
async function publishedVersion(): Promise<string> {
  try {
    const response = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(VERSION_WAIT_MS) })
    // Una página que no es la nuestra (el WiFi que pide aceptar condiciones) no trae `#root`.
    const html = new DOMParser().parseFromString(await response.text(), 'text/html')
    if (response.ok && html.getElementById('root')) return entryOf(html)
  } catch {
    // sin respuesta: cuenta como la misma versión
  }
  return entryOf(document)
}

async function tryReload(reload: () => void): Promise<boolean> {
  if (!navigator.onLine) return false
  const version = await publishedVersion()
  try {
    const previous = (sessionStorage.getItem(RELOAD_KEY) ?? '').split(',').filter(Boolean)
    if (previous.filter(at => at === version).length >= RELOADS_PER_VERSION) return false
    sessionStorage.setItem(RELOAD_KEY, [...previous, version].join(','))
  } catch {
    return false
  }
  reload()
  return true
}

let current: Promise<boolean> | undefined

/**
 * Recarga la página, dos veces como mucho hacia la misma versión publicada. Contesta `true` si recargó.
 * Una misma falla avisa por varios lados (`vite:preloadError`, `lazyWithRetry`, la pantalla de error): todos esperan la misma respuesta.
 * Sin sessionStorage no recarga: no habría con qué frenar un bucle. Sin red tampoco: recargar cambiaría la página abierta, con lo que
 * la persona llevaba escrito, por la de «sin internet» del navegador.
 */
export function reloadForChunkError(reload: () => void = () => window.location.reload()): Promise<boolean> {
  current ??= tryReload(reload).then(reloaded => {
    // Si la persona contesta «Quedarme» al aviso del navegador, la página sigue viva: la siguiente falla se vuelve a atender.
    setTimeout(() => (current = undefined), reloaded ? 10_000 : 0)
    return reloaded
  })
  return current
}

/** El botón «Reintentar» lo pide el usuario: borra la cuenta para que las recargas vuelvan a empezar. */
export function clearChunkReloadGuard(): void {
  try {
    sessionStorage.removeItem(RELOAD_KEY)
  } catch {
    // sin storage no hay nada que limpiar
  }
}

export function lazyWithRetry<T extends ComponentType<unknown>>(
  componentImport: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      return await componentImport()
    } catch (error) {
      if (isChunkLoadError(error) && (await reloadForChunkError())) {
        // Return a promise that never resolves (page will reload)
        return new Promise(() => {})
      }
      // Not a chunk error, or we already reloaded enough: let the error page show it
      throw error
    }
  })
}
