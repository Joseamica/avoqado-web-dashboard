import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let { anotarPagina, trackPurchase, trackSignup } = await import('../gtag')

type Ventana = { gtag?: unknown }
const w = window as unknown as Ventana

/** Las conversiones para la propiedad de marketing: cada una abre su propia página vacía (`public/medicion.html`). */
const marcos = () => [...document.querySelectorAll('iframe')]
const conversiones = () => marcos().map(m => Object.fromEntries(new URLSearchParams(new URL(m.src).hash.slice(1))))

// Cada caso empieza en una página recién abierta: el módulo recuerda qué ya cargó.
beforeEach(async () => {
  document.querySelectorAll('script[src], iframe').forEach(e => e.remove())
  vi.resetModules()
  ;({ anotarPagina, trackPurchase, trackSignup } = await import('../gtag'))
})

afterEach(() => {
  delete w.gtag
})

describe('trackSignup', () => {
  it('abre la página vacía con el método y la oferta: de ahí le avisa a Google y a ChatGPT', () => {
    w.gtag = vi.fn()
    trackSignup('email', 'pos-22-mx')
    expect(conversiones()).toEqual([expect.objectContaining({ evento: 'sign_up', method: 'email', oferta: 'pos-22-mx' })])
  })

  it('sin etiquetas (local) no abre nada y no revienta', () => {
    expect(() => trackSignup('email')).not.toThrow()
    expect(marcos()).toHaveLength(0)
  })
})

/**
 * Meta (Facebook e Instagram Ads). A diferencia de ChatGPT, su script no se baja al abrir: lo carga `trackSignup` la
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
describe('anotarPagina — sin datos privados', () => {
  type ConCapa = { dataLayer?: IArguments[]; gtag?: unknown } & Record<string, unknown>
  const v = window as unknown as ConCapa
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
    for (const llave of ['dataLayer', 'gtag', 'fbq', '_fbq']) delete v[llave]
    document.querySelectorAll('script[src], iframe').forEach(s => s.remove())
    vi.unstubAllGlobals()
  }
  beforeEach(limpiar)
  afterEach(limpiar)

  it('manda la dirección sin lo buscado y con el anuncio, antes de configurar Google', () => {
    enPagina('/venues/cafe/customers?search=Mariana%20Villanueva&gclid=G1&gad_campaignid=12&utm_source=meta')
    anotarPagina()
    expect(paginaMandada()).toEqual({
      page_location: 'https://dashboard.avoqado.io/venues/cafe/customers?gclid=G1&gad_campaignid=12&utm_source=meta',
      page_referrer: '',
    })
    const orden = capa().map(a => (a[0] === 'config' ? a[1] : a[0]))
    expect(orden).toEqual(['consent', 'set', 'js', 'G-RHVHM6V578', 'AW-18201754401'])
    expect(scripts()).toEqual(['www.googletagmanager.com'])
  })

  it('la página de la que viene también sale limpia', () => {
    enPagina('/login')
    vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://dashboard.avoqado.io/venues/cafe/customers?search=Ana')
    anotarPagina()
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
    anotarPagina()
    expect(scripts()).toEqual([])
    expect(capa()).toEqual([])
  })

  // Medido con el script lento: si la persona pasa a su invitación mientras bajan, Google Ads y ChatGPT recogen la llave.
  it.each(['/auth/google/callback?code=c&state=s', '/login?returnTo=%2Finvite%2Fsecreto'])(
    'no carga en %s, y sí en la página normal que sigue',
    ruta => {
      enPagina(ruta)
      anotarPagina()
      enPagina('/invite/secreto')
      anotarPagina()
      expect(scripts()).toEqual([])
      enPagina('/venues/cafe/home')
      anotarPagina()
      anotarPagina()
      expect(scripts()).toEqual(['www.googletagmanager.com'])
      expect(paginaMandada().page_location).toBe('https://dashboard.avoqado.io/venues/cafe/home')
    },
  )

  const leads = () => ((window as unknown as { fbq?: { queue: unknown[][] } }).fbq?.queue ?? []).filter(a => a[1] === 'Lead').length

  // Desde la vuelta de Google puede caer en una invitación, y Google y Meta leen la ruta de esta página al mandar.
  it.each(['/auth/google/callback?code=c&state=s', '/invite/secreto', '/auth/reset-password/secreto'])(
    'un alta que termina en %s se cuenta una vez, al llegar a la siguiente página normal',
    ruta => {
      enPagina('/signup')
      anotarPagina()
      enPagina(ruta)
      anotarPagina()
      trackSignup('google')
      enPagina('/invite/secreto')
      anotarPagina()
      expect([conversiones().length, leads()]).toEqual([0, 0])
      enPagina('/setup')
      anotarPagina()
      anotarPagina()
      expect([conversiones().length, leads()]).toEqual([1, 1])
      expect(JSON.stringify([conversiones(), capa()])).not.toContain('secreto')
    },
  )

  it('un alta con las etiquetas todavía sin cargar tampoco se pierde', () => {
    enPagina('/invite/secreto')
    anotarPagina()
    trackSignup('email')
    expect(scripts()).toEqual([])
    enPagina('/setup')
    anotarPagina()
    expect(conversiones()).toHaveLength(1)
  })

  // ChatGPT recuerda lo escrito en los formularios de la página donde corre y manda su huella con el alta: ahí van los de un cliente.
  describe('el anuncio de ChatGPT', () => {
    const direcciones = () => marcos().map(m => m.src.replace('https://dashboard.avoqado.io', ''))
    const llegaDe = (referrer: string) => vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer)
    beforeEach(() => sessionStorage.clear())
    afterEach(() => vi.restoreAllMocks())

    it('su programa nunca corre en el panel; la página vacía le entrega el clic y él lo guarda', () => {
      const galleta = vi.spyOn(document, 'cookie', 'set')
      enPagina('/signup?oppref=CLIC%2F1&utm_source=chatgpt')
      anotarPagina()
      expect(marcos()).toHaveLength(1)
      expect(new URLSearchParams(new URL(marcos()[0].src).hash.slice(1)).get('oppref')).toBe('CLIC/1')
      // En la dirección, su programa lo tomaría como un clic nuevo; y Google también la lee.
      expect(new URL(marcos()[0].src).search).toBe('?utm_source=chatgpt')
      expect(galleta).not.toHaveBeenCalled()
      expect(JSON.stringify(capa())).not.toContain('CLIC')
      expect(document.documentElement.innerHTML).not.toContain('bzrcdn')
    })

    it('el alta lleva el clic de SU pestaña, aunque haya salido a Google y regresado', () => {
      enPagina('/signup?oppref=B')
      anotarPagina()
      limpiar() // otra carga de la página: sólo queda lo de la pestaña
      llegaDe('https://accounts.google.com/')
      enPagina('/setup')
      anotarPagina()
      expect(direcciones()).toEqual([])
      trackSignup('google')
      expect(direcciones()[0]).toContain('oppref=B')
    })

    it('si regresa desde la LANDING, manda el clic que ella guardó, no el viejo de la pestaña', () => {
      enPagina('/signup?oppref=VIEJO')
      anotarPagina()
      limpiar()
      llegaDe('https://avoqado.io/pricing')
      enPagina('/signup')
      anotarPagina()
      trackSignup('email')
      expect(direcciones()).toHaveLength(1)
      expect(direcciones()[0]).not.toContain('oppref')
    })
  })

  it('en local no carga nada; en demo, Google', () => {
    enPagina('/login', 'localhost')
    anotarPagina()
    expect(scripts()).toEqual([])
    enPagina('/login', 'demo.dashboard.avoqado.io')
    anotarPagina()
    expect(scripts()).toEqual(['www.googletagmanager.com'])
  })

  it('al cambiar de página manda la nueva, limpia y una sola vez', () => {
    enPagina('/login')
    anotarPagina()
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
    anotarPagina()
    trackSignup('email')
    enPagina('/venues/cafe/customers?search=Mariana')
    anotarPagina()
    trackPurchase(22, 'pos-22-mx')
    // El anuncio va también en la dirección de la página vacía: Google sólo guarda el clic si lo lee ahí.
    expect(marcos().map(m => [m.src.split('#')[0], m.hidden, m.referrerPolicy])).toEqual([
      ['https://dashboard.avoqado.io/medicion?gclid=G1', true, 'no-referrer'],
      ['https://dashboard.avoqado.io/medicion', true, 'no-referrer'],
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
    anotarPagina()
    anotarPagina()
    expect(marcos()).toHaveLength(0)
    limpiar()
    enPagina('/setup', 'localhost')
    trackPurchase(22)
    expect(marcos()).toHaveLength(0)
  })

  it('si no se puede abrir la página vacía, el cobro sigue: medir nunca rompe la app', () => {
    enPagina('/setup')
    anotarPagina()
    const crear = vi.spyOn(document, 'createElement').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(() => trackPurchase(22)).not.toThrow()
    crear.mockRestore()
  })
})
