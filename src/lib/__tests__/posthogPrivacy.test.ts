import i18next from 'i18next'
import { autocapturePropertiesForElement } from 'posthog-js/lib/src/autocapture'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { limpiarEventoDePostHog } from '../posthogPrivacy'
import { OCULTO } from '../paginaLimpia'

// El clic pasa por la función REAL de posthog-js: si una versión nueva manda el dato en otro campo, esto lo dice.
function clic(html: string, selector: string) {
  document.body.innerHTML = html
  const { props } = autocapturePropertiesForElement(document.querySelector(selector)!, {
    e: new MouseEvent('click'),
    maskAllElementAttributes: false,
    maskAllText: false,
    elementAttributeIgnoreList: undefined,
    // Antes de leer su configuración, posthog-js manda también `$elements`, con todo adentro.
    elementsChainAsString: false,
  } as never)
  const event = { event: '$autocapture', properties: { ...props } as Record<string, any> }
  limpiarEventoDePostHog(event as never)
  return { props: event.properties, todo: JSON.stringify(event) }
}

function pagina(props: Record<string, any>) {
  const event = { event: '$pageview', properties: props }
  limpiarEventoDePostHog(event as never)
  return event.properties
}

beforeAll(async () => {
  if (!i18next.isInitialized) await i18next.init({ lng: 'es', resources: {} })
  await i18next.changeLanguage('es')
  i18next.addResourceBundle('es', 'pruebaPrivacidad', {
    enviar: 'Mandar por WhatsApp',
    elegir: { cliente: 'Elegir  cliente' },
    saludo: 'Hola, {{name}}',
    contactNamePlaceholder: 'Juan Pérez',
    satKeys: { searchPlaceholder: 'Busca por clave o descripción…' },
    icono: 'Flor',
    comillas: 'Escribe "sí" para seguir',
  })
})
beforeEach(() => history.replaceState({}, '', '/venues/cafe/customers'))

describe('clics', () => {
  it('de un enlace externo sólo queda el dominio', () => {
    const wa = `https://wa.me/?text=${encodeURIComponent('Hola Ana López: https://api.example/wallet/secreto')}`
    const { props, todo } = clic(`<a href="${wa}" target="_blank"><span>Mandar por WhatsApp</span></a>`, 'a')
    expect(props.$external_click_url).toBe('https://wa.me')
    expect(props.$elements_chain).toContain('href="https://wa.me"')
    expect(props.$elements).toBeUndefined()
    expect(todo).not.toMatch(/Ana|secreto|wallet/)
  })

  it('también cuando el clic cae en el ícono de adentro del enlace', () => {
    const { props, todo } = clic('<a href="https://storage.example/kyc/rfc.pdf?token=secreto"><svg id="icono"></svg></a>', '#icono')
    expect(props.$external_click_url).toBe('https://storage.example')
    expect(todo).not.toMatch(/secreto|kyc/)
  })

  it('de correo, teléfono y archivos en memoria sólo queda el tipo', () => {
    expect(clic('<a href="mailto:ana@example.com">x</a>', 'a').todo).not.toContain('ana@')
    expect(clic('<a href="tel:+525512345678">x</a>', 'a').todo).not.toContain('5512345678')
    expect(clic('<a href="mailto:ana@example.com">x</a>', 'a').props.$elements_chain).toContain('href="mailto:"')
  })

  it('de un enlace del panel queda la ruta, sin búsqueda ni llave', () => {
    const { props, todo } = clic('<a href="/venues/cafe/customers?q=Ana#nota">x</a>', 'a')
    expect(props.$elements_chain).toContain('href="/venues/cafe/customers"')
    expect(todo).not.toMatch(/Ana|nota/)
    expect(clic('<a href="/receipts/public/secreto">x</a>', 'a').todo).not.toContain('secreto')
  })

  it('el texto de la app se queda; el de un cliente, no', () => {
    expect(clic('<button><span>Mandar por WhatsApp</span></button>', 'button').props.$el_text).toBe('Mandar por WhatsApp')
    expect(clic('<button>Elegir cliente</button>', 'button').props.$elements_chain).toContain('text="Elegir cliente"')
    const { props, todo } = clic(
      '<button aria-label="Quitar a Ana López" title="Ana" data-value="ana@example.com"><span>Ana López</span><span>55 1234 5678</span></button>',
      'button',
    )
    expect(props.$el_text).toBe(OCULTO)
    expect(todo).not.toMatch(/Ana|ana@|1234/)
    expect(clic('<button>Hola, Ana</button>', 'button').todo).not.toContain('Ana')
  })

  it('un cliente que se llama como el ejemplo de un campo también se tapa', () => {
    expect(clic('<button>Juan Pérez</button>', 'button').todo).not.toContain('Juan')
  })

  it('límite aceptado: de un cliente que se llama como una palabra de la app pasa esa palabra, y nada más de él', () => {
    const lista = '<button><span><span id="nombre">Flor</span><span>55 1234 5678 · flor@example.com</span></span></button>'
    const { props, todo } = clic(lista, '#nombre')
    expect(props.$el_text).toBe('Flor')
    expect(todo).not.toMatch(/1234|flor@/)
  })

  it('el título de un botón se queda aunque lleve su descripción debajo', () => {
    const { props } = clic('<button><p id="titulo">Elegir cliente</p><p>Una descripción</p></button>', '#titulo')
    expect(props.$el_text).toBe('Elegir cliente')
  })

  it('un botón cuyo texto es el de un buscador se queda', () => {
    expect(clic('<button>Busca por clave o descripción…</button>', 'button').props.$el_text).toBe('Busca por clave o descripción…')
  })

  it('tapa a los de arriba del botón y no se confunde con comillas', () => {
    const { props, todo } = clic(
      `<div title='Nota de "Ana"; href="x"' id="fila" class="fila activa"><button data-tour="cobrar">Escribe "sí" para seguir</button></div>`,
      'button',
    )
    expect(props.$el_text).toBe('Escribe "sí" para seguir')
    expect(props.$elements_chain).toContain('attr__data-tour="cobrar"')
    expect(props.$elements_chain).toMatch(/div\.activa\.fila:.*attr__id="fila"/)
    expect(todo).not.toMatch(/Ana|Nota/)
  })
})

describe('páginas', () => {
  it('conserva el anuncio y quita lo demás', () => {
    const p = pagina({
      $current_url: 'https://dashboard.example/signup?email=ana%40example.com&utm_content=caf%C3%A9&gclid=abc&oferta=pro#code=1',
      $referrer: '$direct',
      $set_once: { $initial_current_url: 'https://dashboard.example/venues/cafe/terminals?q=Ana&utm_source=meta' },
    })
    expect(p.$current_url).toBe('https://dashboard.example/signup?utm_content=caf%C3%A9&gclid=abc&oferta=pro')
    expect(p.$referrer).toBe('$direct')
    expect(p.$set_once.$initial_current_url).toBe('https://dashboard.example/venues/cafe/terminals?utm_source=meta')
  })

  it.each([
    ['/auth/reset-password/secreto', '/auth/reset-password/'],
    ['/invite/secreto', '/invite/'],
    ['/receipts/public/secreto', '/receipts/public/'],
    ['/reports/settlement/secreto', '/reports/settlement/'],
    ['/book/cafe/manage/secreto', '/book/cafe/manage/'],
  ])('quita la llave que va en la ruta %s', (ruta, limpia) => {
    const p = pagina({ $current_url: `https://dashboard.example${ruta}?x=1`, $pathname: ruta, $prev_pageview_pathname: ruta })
    expect(p.$current_url).toBe(`https://dashboard.example${limpia}${OCULTO}`)
    expect(p.$pathname).toBe(limpia + OCULTO)
    expect(p.$prev_pageview_pathname).toBe(limpia + OCULTO)
  })

  it.each(['/Auth/Reset-Password/secreto', '/invite/a%2Fsecreto', '/auth/reset%2Dpassword/secreto'])(
    'también si la escriben como %s',
    ruta => {
      expect(pagina({ $pathname: ruta }).$pathname).not.toContain('secreto')
    },
  )

  it('no pierde el anuncio con gad_source ni con un segundo «?» en la dirección', () => {
    const url = 'https://dashboard.example/signup?utm_content=promo?A&gad_source=1&gclid=abc'
    expect(pagina({ $current_url: url }).$current_url).toBe(url)
  })

  it('no pierde el primer parámetro si la liga del anuncio trae «??»', () => {
    const p = pagina({ $current_url: 'https://dashboard.example/signup??utm_source=meta&oferta=pro' })
    expect(p.$current_url).toBe('https://dashboard.example/signup?utm_source=meta&oferta=pro')
  })

  it('un negocio que se llama como una ruta con llave conserva sus páginas', () => {
    expect(pagina({ $pathname: '/venues/invite/sales-summary' }).$pathname).toBe('/venues/invite/sales-summary')
  })

  it('no toca una ruta normal', () => {
    expect(pagina({ $pathname: '/presentacion/precios.html' }).$pathname).toBe('/presentacion/precios.html')
    expect(pagina({ $pathname: '/venues/caf%C3%A9/100%' }).$pathname).toBe('/venues/caf%C3%A9/100%')
    expect(pagina({ $pathname: '/venues/cafe/receipts/abc' }).$pathname).toBe('/venues/cafe/receipts/abc')
  })
})
