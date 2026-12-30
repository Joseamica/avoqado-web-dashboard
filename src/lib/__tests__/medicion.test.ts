import { existsSync, readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const MARKETING = 'G-F6JCDF9K3P'
const html = existsSync('public/medicion.html') ? readFileSync('public/medicion.html', 'utf8') : ''
const codigo = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''

/** Abre la página vacía como la abre el panel: dentro de un marco invisible. */
function abrir(hash: string, enMarco = true, hostname = 'demo.dashboard.avoqado.io') {
  const w: Record<string, unknown> & { dataLayer?: IArguments[]; oaiq?: { q: IArguments[] } } = { location: { hash, hostname } }
  w.parent = enMarco ? {} : w
  const appendChild = vi.fn()
  runInNewContext(codigo, { window: w, URLSearchParams, Date, document: { createElement: () => ({}), head: { appendChild } } })
  return {
    w,
    capa: (w.dataLayer ?? []).map(a => [...a]),
    scripts: appendChild.mock.calls.map(c => c[0].src),
    chatgpt: (w.oaiq?.q ?? []).map(a => [...a]),
  }
}
const evento = (capa: unknown[][]) => capa.find(a => a[0] === 'event') as [string, string, Record<string, unknown>]
const pagina = encodeURIComponent('https://dashboard.avoqado.io/setup?gclid=G1')

describe('medicion.html — la página vacía que le avisa a Google y a ChatGPT', () => {
  it('manda el cobro en pesos, sólo a marketing, con la dirección que le dio el panel', () => {
    const { capa, scripts } = abrir(`#evento=purchase&pagina=${pagina}&valor=22&oferta=pos-22-mx`)
    expect(scripts).toEqual([`https://www.googletagmanager.com/gtag/js?id=${MARKETING}`])
    expect(capa.find(a => a[0] === 'set')?.[1]).toEqual({ page_location: 'https://dashboard.avoqado.io/setup?gclid=G1', page_referrer: '' })
    expect(capa.filter(a => a[0] === 'config')).toEqual([['config', MARKETING, { send_page_view: false }]])
    expect(evento(capa)[1]).toBe('purchase')
    expect(evento(capa)[2]).toMatchObject({ send_to: MARKETING, value: 22, currency: 'MXN', items: [{ item_id: 'pos-22-mx' }] })
  })

  // Al activar el plan con la prueba gratis se cobran $0, y así es en casi todas las altas: se sigue mandando.
  it('una prueba gratis, de $0, también se manda', () => {
    expect(evento(abrir(`#evento=purchase&pagina=${pagina}&valor=0`).capa)[2]).toMatchObject({ value: 0, items: [{ item_id: 'plan' }] })
  })

  it('manda el alta con su método y, si hay, su oferta', () => {
    expect(evento(abrir(`#evento=sign_up&pagina=${pagina}&method=google`).capa)[2]).not.toHaveProperty('launch_offer_code')
    const [, nombre, datos] = evento(abrir(`#evento=sign_up&pagina=${pagina}&method=google&oferta=x`).capa)
    expect(nombre).toBe('sign_up')
    expect(datos).toMatchObject({ method: 'google', launch_offer_code: 'x' })
  })

  it('en cuanto sale la conversión, marketing se calla', () => {
    const { w, capa } = abrir(`#evento=sign_up&pagina=${pagina}&method=email`)
    ;(evento(capa)[2].event_callback as () => void)()
    expect(w[`ga-disable-${MARKETING}`]).toBe(true)
  })

  const PRODUCCION = 'dashboard.avoqado.io'
  const INIT = ['init', { pixelId: 'CKPpCFauLQSBNmoD6g1hBw' }]

  it('en producción el alta también se le avisa a ChatGPT; el cobro no', () => {
    const alta = abrir(`#evento=sign_up&pagina=${pagina}&method=email`, true, PRODUCCION)
    expect(alta.chatgpt).toEqual([INIT, ['measure', 'registration_completed', { type: 'customer_action' }]])
    expect(alta.scripts).toContain('https://bzrcdn.openai.com/sdk/oaiq.min.js')
    expect(abrir(`#evento=purchase&pagina=${pagina}&valor=22`, true, PRODUCCION).chatgpt).toEqual([])
    // En demo el equipo hace altas de prueba: mandarían un registro falso a la campaña.
    expect(abrir(`#evento=sign_up&pagina=${pagina}&method=email`).chatgpt).toEqual([])
  })

  it('al llegar de un anuncio de ChatGPT sólo le entrega el clic: ni alta ni Google', () => {
    const { w, scripts } = abrir('#pagina=x&oppref=CLIC', true, PRODUCCION)
    expect(w.oaiq!.q.map(a => [...a])).toEqual([['init', { pixelId: 'CKPpCFauLQSBNmoD6g1hBw', oppref: 'CLIC' }]])
    expect(scripts).toEqual(['https://bzrcdn.openai.com/sdk/oaiq.min.js'])
    expect(w.dataLayer).toBeUndefined()
  })

  it.each([
    ['#evento=otro', true],
    ['', true],
    ['#evento=purchase&valor=x', true],
    ['#evento=purchase', true],
    [`#evento=sign_up&pagina=${pagina}&method=email`, false],
  ])('con «%s» (en marco: %s) no carga nada', (hash, enMarco) =>
    expect(abrir(hash, enMarco)).toMatchObject({ capa: [], scripts: [], chatgpt: [] }),
  )

  // Cloudflare Pages sirve `medicion.html` en `/medicion`. Con el DENY de todo el panel el navegador no la abre y se pierde la cuenta.
  it('es la única página que el panel puede abrir dentro de sí', () => {
    const reglas = readFileSync('public/_headers', 'utf8')
    expect(reglas).toContain('/medicion\n  ! X-Frame-Options\n  X-Frame-Options: SAMEORIGIN\n')
    expect(reglas.indexOf('\n/medicion\n')).toBeGreaterThan(reglas.indexOf('X-Frame-Options: DENY'))
    expect(reglas.match(/X-Frame-Options: /g)).toHaveLength(2)
  })
})
