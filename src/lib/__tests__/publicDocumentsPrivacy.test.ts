import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const html = readFileSync('index.html', 'utf8')
const privacyScript = readFileSync('public/document-privacy.js', 'utf8')
function browser(pathname = '/documentos/request', hash = '#token=' + 'a'.repeat(64)) {
  const location = {
    pathname,
    hostname: 'dashboard.avoqado.io',
    search: '',
    hash,
    href: `https://dashboard.avoqado.io${pathname}${hash}`,
    assign: vi.fn(),
    replace: vi.fn(),
    reload: vi.fn(),
  }
  const pushState = vi.fn()
  const replaceState = vi.fn()
  const w = {
    location,
    history: { pushState, replaceState, state: {} },
    addEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    sessionStorage: { setItem: vi.fn(), removeItem: vi.fn() },
  }
  const document = { createElement: vi.fn((tagName: string) => ({ tagName })), head: { appendChild: vi.fn() } }
  const context = { window: w, document, URL, URLSearchParams, Event }
  return { ...context, pushState, replaceState }
}
describe('document privacy before any analytics SDK', () => {
  // Con «-when-cross-origin», una pestaña abierta desde una invitación trae su llave como página anterior, y Google Ads la recoge.
  it('una página del panel nunca le pasa su dirección completa a la siguiente', () => {
    expect(readFileSync('public/_headers', 'utf8')).toMatch(/^\/\*\n(?: {2}.*\n)*? {2}Referrer-Policy: strict-origin\n/)
  })
  it('statically declares noindex/no-referrer before scripts', () => {
    expect(readFileSync('public/_headers', 'utf8')).toContain(
      '/documentos/*\n  ! Referrer-Policy\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex, nofollow',
    )
    expect(html).not.toContain('name="robots"')
    expect(html.indexOf('/document-privacy.js')).toBeLessThan(html.indexOf('/src/main.tsx'))
    // Las etiquetas de anuncios las carga `cargarEtiquetas` (src/lib/gtag.ts), que limpia la dirección. Nunca sueltas aquí.
    expect(html).not.toMatch(/googletagmanager|bzrcdn/)
  })
  it('marks the page private before anything else on a private initial route', () => {
    const env = browser()
    runInNewContext(privacyScript, env)
    expect(env.document.head.appendChild.mock.calls.map(call => call[0])).toEqual([
      { tagName: 'meta', name: 'referrer', content: 'no-referrer' },
      { tagName: 'meta', name: 'robots', content: 'noindex, nofollow' },
    ])
    expect(env.document.createElement.mock.calls.some(call => call[0] === 'script')).toBe(false)
  })
  it('turns an SPA push into a fresh private navigation before history/SDK observers receive the secret', () => {
    const env = browser('/login', '')
    runInNewContext(privacyScript, env)
    env.window.history.pushState({}, '', '/documentos/request#token=' + 'a'.repeat(64))
    expect(env.pushState).not.toHaveBeenCalled()
    expect(env.window.location.assign).toHaveBeenCalledWith('https://dashboard.avoqado.io/documentos/request#token=' + 'a'.repeat(64))
  })
  it('does not import dashboard/auth/analytics on the public entry', () => {
    const entry = readFileSync('src/main.tsx', 'utf8')
    expect(entry).toContain("import('./pages/PublicDocuments/main')")
    // Los documentos privados van por la otra rama: ahí no se cargan etiquetas.
    expect(entry.indexOf('PublicDocuments')).toBeLessThan(entry.indexOf('cargarEtiquetas'))
    expect(entry).not.toMatch(/^import .*App|^import .*posthog|^import .*ErrorBoundary/m)
  })
})
