import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let { anotarPagina, cargarEtiquetas, trackPurchase, trackSignup } = await import('../gtag')

/**
 * El alta se mide para Google Y para ChatGPT Ads. El píxel de OpenAI (`window.oaiq`) lo carga
 * index.html; `trackSignup` es el embudo ÚNICO de las dos puertas del alta (correo y Google),
 * así que es el único sitio que lo llama.
 */
type Ventana = { oaiq?: unknown; gtag?: unknown }
const w = window as unknown as Ventana

/** El navegador terminó de bajar el script de la propiedad de marketing, y luego de correrlo (jsdom no baja nada). */
const deMarketing = (etiqueta: 'link' | 'script') =>
  [...document.head.querySelectorAll<HTMLElement>(etiqueta)].filter(e =>
    (e.getAttribute('href') ?? e.getAttribute('src'))?.includes('id=G-F6JCDF9K3P'),
  )
const termina = (etiqueta: 'link' | 'script') => deMarketing(etiqueta).forEach(e => e.dispatchEvent(new Event('load')))

// Cada caso empieza en una página recién abierta: el módulo recuerda qué ya cargó.
beforeEach(async () => {
  document.head.querySelectorAll('script[src], link[rel=preload]').forEach(e => e.remove())
  vi.resetModules()
  ;({ anotarPagina, cargarEtiquetas, trackPurchase, trackSignup } = await import('../gtag'))
})

afterEach(() => {
  delete w.oaiq
  delete w.gtag
})

describe('trackSignup — ChatGPT Ads', () => {
  it('manda registration_completed al píxel de ChatGPT Ads', () => {
    const oaiq = vi.fn()
    w.oaiq = oaiq
    trackSignup('google', 'pos-22-mx')
    expect(oaiq).toHaveBeenCalledTimes(1)
    expect(oaiq).toHaveBeenCalledWith('measure', 'registration_completed', { type: 'customer_action' })
  })

  it('sin el píxel (bloqueador de anuncios, local) no revienta', () => {
    expect(() => trackSignup('email')).not.toThrow()
  })

  it('si el píxel lanza, el alta sigue: medir nunca rompe la app', () => {
    w.oaiq = () => {
      throw new Error('sdk roto')
    }
    expect(() => trackSignup('email')).not.toThrow()
  })

  it('Google sigue recibiendo su sign_up (regresión)', () => {
    const gtag = vi.fn()
    w.gtag = gtag
    w.oaiq = vi.fn()
    trackSignup('email', 'pos-22-mx')
    termina('link')
    termina('script')
    expect(gtag).toHaveBeenCalledWith('event', 'sign_up', expect.objectContaining({ method: 'email', launch_offer_code: 'pos-22-mx' }))
  })

  it('el primer cobro NO se manda a ChatGPT (la «pieza B» es otra decisión)', () => {
    const oaiq = vi.fn()
    w.oaiq = oaiq
    trackPurchase(22, 'pos-22-mx')
    expect(oaiq).not.toHaveBeenCalled()
  })
})

/**
 * Meta (Facebook e Instagram Ads). A diferencia de ChatGPT, su script NO va en index.html: lo carga `trackSignup` la
 * primera vez que nace una cuenta, y sólo en producción. Manda `Lead`, el mismo evento que el formulario de la LANDING.
 */
describe('trackSignup — Meta', () => {
  type ConMeta = { fbq?: { queue?: unknown[][] }; _fbq?: unknown }
  const m = window as unknown as ConMeta
  const scriptsDeMeta = () => document.querySelectorAll('script[src*="connect.facebook.net"]')
  const enProduccion = () => vi.stubGlobal('location', { ...window.location, hostname: 'dashboard.avoqado.io', pathname: '/signup' })

  afterEach(() => {
    delete m.fbq
    delete m._fbq
    scriptsDeMeta().forEach(s => s.remove())
    vi.unstubAllGlobals()
  })

  it('en dashboard.avoqado.io manda Lead y carga el script de Meta una sola vez', () => {
    enProduccion()
    trackSignup('email')
    trackSignup('google')
    expect(scriptsDeMeta()).toHaveLength(1)
    expect(m.fbq?.queue).toEqual([
      ['set', 'autoConfig', false, '986897617411127'],
      ['init', '986897617411127'],
      ['track', 'Lead'],
      ['track', 'Lead'],
    ])
  })

  it('fuera de producción (local, pruebas) no carga nada de Meta', () => {
    trackSignup('email')
    expect(m.fbq).toBeUndefined()
    expect(scriptsDeMeta()).toHaveLength(0)
  })

  it('si Meta lanza, el alta sigue: medir nunca rompe la app', () => {
    enProduccion()
    m.fbq = Object.assign(() => {
      throw new Error('fbevents roto')
    })
    expect(() => trackSignup('email')).not.toThrow()
  })
})

/**
 * Google y ChatGPT leen la dirección de la página por su cuenta. Medido el 29-dic con sus scripts reales: salían la llave de
 * «cambiar contraseña», lo buscado (`?search=<cliente>`) y, tras un alta, el enlace completo de WhatsApp.
 */
describe('cargarEtiquetas — sin datos privados', () => {
  type ConCapa = { dataLayer?: IArguments[]; gtag?: unknown; oaiq?: { q?: IArguments[] } } & Record<string, unknown>
  const v = window as unknown as ConCapa
  const MARKETING = 'ga-disable-G-F6JCDF9K3P'
  const scripts = () => [...document.head.querySelectorAll<HTMLScriptElement>('script[src]')].map(s => new URL(s.src).hostname)
  const enPagina = (ruta: string, hostname = 'dashboard.avoqado.io') => {
    const url = new URL(ruta, `https://${hostname}`)
    vi.stubGlobal('location', { hostname, pathname: url.pathname, search: url.search, href: url.href })
  }
  const capa = () => (v.dataLayer ?? []).map(a => [...a])
  const paginaMandada = () =>
    capa()
      .filter(a => a[0] === 'set')
      .slice(-1)[0]?.[1] as { page_location: string; page_referrer: string }

  const limpiar = () => {
    for (const llave of ['dataLayer', 'gtag', 'oaiq', MARKETING]) delete v[llave]
    document.head.querySelectorAll('script[src]').forEach(s => s.remove())
    vi.unstubAllGlobals()
  }
  beforeEach(limpiar)
  afterEach(limpiar)

  it('manda la dirección sin lo buscado y con el anuncio, antes de configurar Google', () => {
    enPagina('/venues/cafe/customers?search=Mariana%20Villanueva&gclid=G1&gad_campaignid=12&utm_source=meta')
    cargarEtiquetas()
    expect(paginaMandada()).toEqual({
      page_location: 'https://dashboard.avoqado.io/venues/cafe/customers?gclid=G1&gad_campaignid=12&utm_source=meta',
      page_referrer: '',
    })
    const orden = capa().map(a => (a[0] === 'config' ? a[1] : a[0]))
    expect(orden).toEqual(['consent', 'set', 'js', 'G-RHVHM6V578', 'AW-18201754401'])
    expect(scripts()).toEqual(['www.googletagmanager.com', 'bzrcdn.openai.com'])
  })

  it('la página de la que viene también sale limpia', () => {
    enPagina('/login')
    vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://dashboard.avoqado.io/venues/cafe/customers?search=Ana')
    cargarEtiquetas()
    expect(paginaMandada().page_referrer).toBe('https://dashboard.avoqado.io/venues/cafe/customers')
    vi.restoreAllMocks()
  })

  // Google Ads y ChatGPT mandan la ruta real aunque se les dé otra: en estas páginas no se cargan.
  it.each([
    '/auth/reset-password/secreto?utm_source=meta',
    '/Auth/Reset%2DPassword/secreto',
    '/invite/secreto',
    '/receipts/public/secreto',
    '/reports/settlement/secreto',
    '/book/cafe/manage/secreto',
    '/documentos/solicitud',
  ])('no carga ninguna etiqueta en %s', ruta => {
    enPagina(ruta)
    cargarEtiquetas()
    expect(scripts()).toEqual([])
    expect(capa()).toEqual([])
  })

  // Medido con el script lento: si la persona pasa a su invitación mientras bajan, Google Ads y ChatGPT recogen la llave.
  it.each(['/auth/google/callback?code=c&state=s', '/login?returnTo=%2Finvite%2Fsecreto'])(
    'no carga en %s, y sí en la página normal que sigue',
    ruta => {
      enPagina(ruta)
      cargarEtiquetas()
      enPagina('/invite/secreto')
      anotarPagina()
      expect(scripts()).toEqual([])
      enPagina('/venues/cafe/home')
      anotarPagina()
      anotarPagina()
      expect(scripts()).toEqual(['www.googletagmanager.com', 'bzrcdn.openai.com'])
      expect(paginaMandada().page_location).toBe('https://dashboard.avoqado.io/venues/cafe/home')
    },
  )

  it('el alta con Google, que se cuenta en esa vuelta, sí las carga', () => {
    enPagina('/auth/google/callback?code=c&state=s')
    cargarEtiquetas()
    trackSignup('google')
    expect(scripts()).toEqual(['www.googletagmanager.com', 'bzrcdn.openai.com', 'connect.facebook.net'])
    termina('link')
    termina('script')
    expect(capa().filter(a => a[1] === 'sign_up')).toHaveLength(1)
    expect([...(v.oaiq?.q ?? [])].map(a => a[1])).toContain('registration_completed')
  })

  it('en local no carga nada, y ChatGPT sólo en producción', () => {
    enPagina('/login', 'localhost')
    cargarEtiquetas()
    expect(scripts()).toEqual([])
    enPagina('/login', 'demo.dashboard.avoqado.io')
    cargarEtiquetas()
    expect(scripts()).toEqual(['www.googletagmanager.com'])
  })

  it('al cambiar de página manda la nueva, limpia y una sola vez', () => {
    enPagina('/login')
    cargarEtiquetas()
    enPagina('/venues/cafe/customers?search=Ana')
    anotarPagina()
    anotarPagina()
    expect(capa().filter(a => a[0] === 'set')).toHaveLength(2)
    expect(paginaMandada().page_location).toBe('https://dashboard.avoqado.io/venues/cafe/customers')
  })

  it('cambiar de página sin etiquetas (local, bloqueador) no revienta', () => {
    expect(() => anotarPagina()).not.toThrow()
  })

  const eventos = () =>
    capa().filter(a => a[0] === 'event') as [string, string, { send_to: string; event_callback: (etiqueta: string) => void }][]
  const configurada = () => capa().filter(a => a[0] === 'config' && a[1] === 'G-F6JCDF9K3P').length

  // Al configurarse, marketing manda sola lo que se esté buscando, y no obedece a `anotarPagina`.
  it('en el alta y la configuración baja el script de marketing, pero sin conversión no la configura', () => {
    enPagina('/venues/cafe/home')
    cargarEtiquetas()
    expect(deMarketing('link')).toHaveLength(0)
    enPagina('/setup')
    anotarPagina()
    anotarPagina()
    expect(deMarketing('link')).toHaveLength(1)
    termina('link')
    termina('script')
    enPagina('/venues/cafe/home')
    anotarPagina()
    expect(deMarketing('script')).toHaveLength(1)
    expect(configurada()).toBe(0)
  })

  // Google lee la dirección en el instante en que su script corre.
  it.each(['?q=', '?page=2&search=', '?keyword='])(
    'no corre el script de marketing sobre una búsqueda (%s): espera y no pierde el cobro',
    busqueda => {
      enPagina('/setup')
      cargarEtiquetas()
      trackPurchase(22)
      enPagina('/venues/cafe/customers' + busqueda + 'Ana')
      anotarPagina()
      termina('link')
      expect(deMarketing('script')).toHaveLength(0)
      enPagina('/venues/cafe/home')
      anotarPagina()
      termina('script')
      expect(eventos().map(e => e[1])).toEqual(['purchase'])
    },
  )

  it('marketing sólo escucha mientras manda, y no se calla con otra conversión pendiente', () => {
    enPagina('/signup')
    cargarEtiquetas()
    trackSignup('email')
    trackPurchase(22, 'pos-22-mx')
    termina('link')
    expect(eventos()).toEqual([])
    termina('script')
    const [alta, cobro] = eventos()
    expect([alta[1], cobro[1]]).toEqual(['sign_up', 'purchase'])
    expect(alta[2].send_to).toBe('G-F6JCDF9K3P')
    expect(v[MARKETING]).toBe(false)
    // Google avisa una vez por etiqueta, y las otras dos avisan ANTES de que salga la conversión: apagar ahí la perdía.
    alta[2].event_callback('G-RHVHM6V578')
    alta[2].event_callback('AW-18201754401')
    alta[2].event_callback('G-F6JCDF9K3P')
    expect(v[MARKETING]).toBe(false)
    cobro[2].event_callback('G-F6JCDF9K3P')
    expect(v[MARKETING]).toBe(true)

    trackPurchase(22)
    expect(eventos()).toHaveLength(3)
    expect(v[MARKETING]).toBe(false)
    expect(configurada()).toBe(1)
  })
})
