import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let { anotarPagina, cargarEtiquetas, trackPurchase, trackSignup } = await import('../gtag')

/**
 * El alta se mide para Google Y para ChatGPT Ads. El píxel de OpenAI (`window.oaiq`) lo carga
 * index.html; `trackSignup` es el embudo ÚNICO de las dos puertas del alta (correo y Google),
 * así que es el único sitio que lo llama.
 */
type Ventana = { oaiq?: unknown; gtag?: unknown }
const w = window as unknown as Ventana

/** Las conversiones para la propiedad de marketing: cada una abre su propia página vacía (`public/medicion.html`). */
const marcos = () => [...document.querySelectorAll('iframe')]
const conversiones = () => marcos().map(m => Object.fromEntries(new URLSearchParams(new URL(m.src).hash.slice(1))))

// Cada caso empieza en una página recién abierta: el módulo recuerda qué ya cargó.
beforeEach(async () => {
  document.querySelectorAll('script[src], iframe').forEach(e => e.remove())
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
    expect(conversiones()).toEqual([expect.objectContaining({ evento: 'sign_up', method: 'email', oferta: 'pos-22-mx' })])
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
    vi.stubGlobal('location', { hostname, origin: url.origin, pathname: url.pathname, search: url.search, href: url.href })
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
    expect(conversiones().map(c => c.evento)).toEqual(['sign_up'])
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

  // La etiqueta de marketing manda sola búsquedas y enlaces de salida, con su dirección: nunca corre en una página del panel.
  it('el alta y el cobro salen desde la página vacía, aunque la persona esté buscando a un cliente', () => {
    enPagina('/setup?gclid=G1')
    cargarEtiquetas()
    trackSignup('email')
    enPagina('/venues/cafe/customers?search=Mariana')
    anotarPagina()
    trackPurchase(22, 'pos-22-mx')
    expect(marcos().map(m => [new URL(m.src).pathname, m.hidden, m.referrerPolicy])).toEqual([
      ['/medicion', true, 'no-referrer'],
      ['/medicion', true, 'no-referrer'],
    ])
    expect(conversiones()).toEqual([
      { evento: 'sign_up', pagina: 'https://dashboard.avoqado.io/setup?gclid=G1', method: 'email' },
      { evento: 'purchase', pagina: 'https://dashboard.avoqado.io/venues/cafe/customers', valor: '22', oferta: 'pos-22-mx' },
    ])
    expect(JSON.stringify(capa())).not.toMatch(/F6JCDF9K3P|Mariana/)
    expect(document.head.innerHTML).not.toContain('F6JCDF9K3P')
  })

  it('sin conversión no abre la página vacía, y en local tampoco', () => {
    enPagina('/setup')
    cargarEtiquetas()
    anotarPagina()
    expect(marcos()).toHaveLength(0)
    limpiar()
    enPagina('/setup', 'localhost')
    trackPurchase(22)
    expect(marcos()).toHaveLength(0)
  })

  it('si no se puede abrir la página vacía, el cobro sigue: medir nunca rompe la app', () => {
    enPagina('/setup')
    cargarEtiquetas()
    const crear = vi.spyOn(document, 'createElement').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(() => trackPurchase(22)).not.toThrow()
    crear.mockRestore()
  })
})
