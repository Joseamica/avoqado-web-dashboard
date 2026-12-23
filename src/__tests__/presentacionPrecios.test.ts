import { afterEach, describe, expect, it, vi } from 'vitest'
import { cargarPagina, espera } from './presentacionHelper'

const feature = {
  id: 'reservas', name: 'Reservas', kind: 'SUELTA', category: 'a', categoryLabel: 'Ventas', description: 'd', requirement: null,
  price: 199, requires: [], includedIn: ['PRO', 'PREMIUM'],
}
const lista = (plans: unknown[], extra = {}) => ({ success: true, data: { plans, features: [feature], ...extra } })
const v1 = [{ tier: 'PRO', name: 'Pro', price: 999 }, { tier: 'PREMIUM', name: 'Premium', price: 1699 }]
const v2 = [
  { tier: 'PRO', name: 'Pro', price: 799, displayName: 'Plus', onSale: true },
  { tier: 'PREMIUM', name: 'Premium', price: 1699, displayName: 'Premium', onSale: true },
]
const incluida = (d: Document) => [...d.querySelectorAll('.meta span')].map(s => s.textContent).find(t => t?.startsWith('Incluida en'))

describe('precios.html: etiquetas «Incluida en»', () => {
  it('sin versión del editor dice «Incluida en Pro y Premium», como hoy', async () => {
    const { document: d } = cargarPagina('precios.html', () => ({ status: 200, body: lista(v1) }))
    await espera()
    expect(incluida(d)).toBe('Incluida en Pro y Premium')
  })
  it('con la v2 usa el nombre vigente: «Incluida en Plus y Premium»', async () => {
    const { document: d } = cargarPagina('precios.html', () => ({ status: 200, body: lista(v2, { offerVersion: 2 }) }))
    await espera()
    expect(incluida(d)).toBe('Incluida en Plus y Premium')
  })
})

const textos = (d: Document, sel: string) => [...d.querySelectorAll(sel)].map(n => n.textContent)
const palomea = (d: Document, ...ids: string[]) => ids.forEach(id => (d.getElementById(`f-${id}`) as HTMLInputElement).click())
const consejo = (d: Document) => {
  const nodo = d.getElementById('consejo')!
  return nodo.hidden ? null : nodo.textContent
}
const pro = { tier: 'PRO', name: 'Pro', price: 926.84, displayName: 'Pro', onSale: true }
const premium = { tier: 'PREMIUM', name: 'Premium', price: 1472.04, displayName: 'Premium', onSale: true }

describe('precios.html: con la oferta de hoy', () => {
  // Escrito con la página de antes de los planes nuevos: con lo que el SERVIDOR contesta hoy no cambia ni una letra.
  it('dice lo mismo que antes, texto por texto', async () => {
    const funcion = (id: string, name: string, kind: string, price: number | null, includedIn: string[], extra = {}) => ({
      ...feature, id, name, kind, price, includedIn, description: `Descripción de ${name}.`, ...extra,
    })
    const hoy = {
      success: true,
      data: {
        offerVersion: 2,
        plans: [pro, premium],
        features: [
          funcion('RESERVATIONS', 'Reservas y citas', 'SUELTA', 449, ['PRO', 'PREMIUM']),
          funcion('AGGREGATOR_PASSES', 'Pases de TotalPass y Wellhub', 'SUELTA', 199, ['PRO', 'PREMIUM'], {
            requires: ['RESERVATIONS'], requirement: 'Requiere Reservas con clases.',
          }),
          funcion('BASE_POS', 'Cobra con tarjeta (TPV)', 'INCLUIDO', null, []),
          funcion('LOYALTY_PROGRAM', 'Programa de lealtad', 'SUELTA', 349, ['PRO', 'PREMIUM'], { category: 'b', categoryLabel: 'Clientes' }),
          funcion('CFDI', 'Facturación CFDI', 'SUELTA', 229, ['PREMIUM'], { category: 'c', categoryLabel: 'Dinero y reportes' }),
          funcion('ENTERPRISE_API', 'API e integraciones', 'SE_COTIZA', null, [], { category: 'd', categoryLabel: 'A la medida' }),
        ],
      },
    }
    const { document: d } = cargarPagina('precios.html', () => ({ status: 200, body: hoy }))
    await espera()
    expect(textos(d, '#planes .card')).toEqual([
      'Plan Pro$799.00 + IVA/mesTrae 3 de las funciones de abajo',
      'Plan Premium$1,269.00 + IVA/mesTrae 4 de las funciones de abajo',
    ])
    expect(textos(d, '#lista h2, #lista .row')).toEqual([
      'Ventas',
      'Reservas y citas$387.07 + IVADescripción de Reservas y citas.Incluida en Pro y Premium',
      'Pases de TotalPass y Wellhub$171.55 + IVADescripción de Pases de TotalPass y Wellhub.Requiere Reservas con clases.Incluida en Pro y Premium',
      'Cobra con tarjeta (TPV)IncluidoDescripción de Cobra con tarjeta (TPV).Viene en todos los planes, también en el gratis.',
      'Clientes',
      'Programa de lealtad$300.86 + IVADescripción de Programa de lealtad.Incluida en Pro y Premium',
      'Dinero y reportes',
      'Facturación CFDI$197.41 + IVADescripción de Facturación CFDI.Incluida en Premium',
      'A la medida',
      'API e integracionesSe cotizaDescripción de API e integraciones.',
    ])
    expect(textos(d, '#total, #cuenta')).toEqual(['$0.00', 'Ningún módulo'])
    expect(consejo(d)).toBeNull()
    palomea(d, 'AGGREGATOR_PASSES', 'LOYALTY_PROGRAM')
    expect(textos(d, '#total, #cuenta')).toEqual(['$859.48 + IVA', '3 módulos'])
    expect(consejo(d)).toBe('💡 Te conviene el plan Pro: $799.00 + IVA/mes, ahorras $60.48 + IVA al mes.')
    palomea(d, 'CFDI', 'ENTERPRISE_API')
    expect(textos(d, '#total, #cuenta')).toEqual(['$1,056.90 + IVA', '5 módulos · 1 se cotiza aparte'])
    expect(consejo(d)).toBe('💡 Te conviene el plan Pro + Facturación CFDI: $996.41 + IVA/mes, ahorras $60.48 + IVA al mes.')
  })
})

describe('precios.html: la oferta nueva suma los planes que llegan en `planesLibres`', () => {
  // Precios con IVA, como los manda el SERVIDOR: Básico $499 + IVA, Pro $799 + IVA y Premium $1,269 + IVA. Básico sólo trae «Citas».
  // Por JSON, como llega de la red: cada función con su propia lista de planes.
  const nueva = (): { success: true; data: unknown } => JSON.parse(JSON.stringify({
    success: true,
    data: {
      offerVersion: 3,
      plans: [pro, premium],
      features: [
        { ...feature, id: 'citas', name: 'Citas', price: 699 },
        { ...feature, id: 'mesas', name: 'Mesas', price: 99 },
        { ...feature, id: 'promos', name: 'Promociones', price: 348 },
        { ...feature, id: 'lealtad', name: 'Lealtad', price: 349 },
        { ...feature, id: 'cfdi', name: 'Facturación', price: 229, includedIn: ['PREMIUM'] },
      ],
      planesLibres: [{ id: 'BASICO_2', name: 'Básico', price: 578.84, includes: ['citas'] }],
    },
  }))
  const abrir = async () => {
    const { document: d } = cargarPagina('precios.html', () => ({ status: 200, body: nueva() }))
    await espera()
    return d
  }

  it('una tarjeta por plan, de menor a mayor precio, con cuántas funciones trae', async () => {
    expect(textos(await abrir(), '#planes .card')).toEqual([
      'Plan Básico$499.00 + IVA/mesTrae 1 de las funciones de abajo',
      'Plan Pro$799.00 + IVA/mesTrae 4 de las funciones de abajo',
      'Plan Premium$1,269.00 + IVA/mesTrae 5 de las funciones de abajo',
    ])
  })

  it('«Incluida en» nombra a los tres en orden de precio; con dos o uno queda como siempre', async () => {
    const d = await abrir()
    expect(textos(d, '.meta span').filter(t => t?.startsWith('Incluida en'))).toEqual([
      'Incluida en Básico, Pro y Premium',
      'Incluida en Pro y Premium',
      'Incluida en Pro y Premium',
      'Incluida en Pro y Premium',
      'Incluida en Premium',
    ])
  })

  // Lo esperado está hecho a mano con `priceSelection` del SERVIDOR (publicPriceList.service.ts), en centavos con IVA: gana el menor
  // total; en un empate, el primero de SUELTO, PRO, PREMIUM y luego los demás. El correo que llega a ventas lo calcula él.
  it('recomienda lo mismo que el SERVIDOR: Básico con la función que no trae como extra', async () => {
    const d = await abrir()
    palomea(d, 'citas', 'mesas')
    // Sueltas 69,900 + 9,900 = 79,800 · Básico 57,884 + Mesas 9,900 = 67,784 · Pro 92,684 · Premium 147,204. Ahorro 79,800 − 67,784 = 12,016.
    // En pantalla, sin IVA: 677.84 / 1.16 = 584.34 y 120.16 / 1.16 = 103.59.
    expect(textos(d, '#total')).toEqual(['$687.93 + IVA'])
    expect(consejo(d)).toBe('💡 Te conviene el plan Básico + Mesas: $584.34 + IVA/mes, ahorras $103.59 + IVA al mes.')
  })

  it('un empate entre Básico con extras y Pro lo gana Pro, como en el SERVIDOR', async () => {
    const d = await abrir()
    palomea(d, 'citas', 'promos')
    // Sueltas 69,900 + 34,800 = 104,700 · Básico 57,884 + Promociones 34,800 = 92,684 · Pro 92,684: empatan. Ahorro 104,700 − 92,684 = 12,016.
    expect(consejo(d)).toBe('💡 Te conviene el plan Pro: $799.00 + IVA/mes, ahorras $103.59 + IVA al mes y trae 2 funciones más.')
  })

  it('si al plan sólo le queda una función de más, lo dice en singular', async () => {
    const d = await abrir()
    palomea(d, 'citas', 'promos', 'mesas')
    // Sueltas 114,600 · Básico 57,884 + 44,700 = 102,584 · Pro 92,684. Ahorro 21,916; sin IVA, 188.93. De Pro sólo falta Lealtad.
    expect(consejo(d)).toBe('💡 Te conviene el plan Pro: $799.00 + IVA/mes, ahorras $188.93 + IVA al mes y trae 1 función más.')
  })

  it.each([
    ['sin precio', { price: null }],
    ['en $0', { price: 0 }],
    ['sin nombre', { name: undefined }],
  ])('un plan nuevo %s nunca se enseña ni se recomienda: la página dice que no pudo cargar', async (_, mal) => {
    const body = nueva() as { success: true; data: { planesLibres: object[] } }
    Object.assign(body.data.planesLibres[0], mal)
    const { document: d } = cargarPagina('precios.html', () => ({ status: 200, body }))
    await espera()
    expect(textos(d, '#planes .card')).toEqual([])
    expect(d.body.textContent).toContain('No pudimos cargar')
  })
})

describe('precios.html: si el SERVIDOR nunca contesta', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('a los 15 s deja de decir «Cargando precios…» y ofrece «Reintentar», que los vuelve a leer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let n = 0
    const { document: d } = cargarPagina('precios.html', () => (n++ === 0 ? 'colgada' : { status: 200, body: lista(v1) }))
    const estado = d.getElementById('estado')!
    await vi.advanceTimersByTimeAsync(14_999)
    expect(estado.textContent).toBe('Cargando precios…')
    await vi.advanceTimersByTimeAsync(1)
    expect(estado.textContent).toBe('No pudimos cargar los precios. Revisa tu conexión y vuelve a intentar.Reintentar')
    estado.querySelector('button')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(estado.hidden).toBe(true)
    expect(textos(d, '#planes .card')).toHaveLength(2)
  })

  it('en un navegador de antes de 2022, que no sabe poner ese tope, enseña los precios igual', async () => {
    const { document: d } = cargarPagina('precios.html', () => ({ status: 200, body: lista(v1) }), '', true)
    await espera()
    expect(textos(d, '#planes .card')).toHaveLength(2)
  })
})
