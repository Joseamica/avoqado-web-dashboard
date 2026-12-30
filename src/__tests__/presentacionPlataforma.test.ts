import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cargarPagina, espera, visible, type Respuesta } from './presentacionHelper'

const bruto = (n: number) => Math.round(n * 1.16)
const plan = (displayName: string, netM: number, netA: number, extra = {}) => ({
  displayName,
  onSale: true,
  requiresCard: true,
  trialDays: 30,
  monthly: { netCents: netM, grossCents: bruto(netM) },
  annual: { netCents: netA, grossCents: bruto(netA) },
  ...extra,
})
const v1 = { offerVersion: null, FREE: { displayName: 'FREE' }, PRO: plan('PRO', 99900, 999000), PREMIUM: plan('PREMIUM', 169900, 1699000) }
const v2 = {
  ...v1,
  offerVersion: 2,
  FREE: { displayName: 'Gratis' },
  PRO: {
    ...plan('Plus', 79900, 850000),
    annual: { netCents: 850000, grossCents: 986000 },
    monthly: { netCents: 79900, grossCents: 92684 },
  },
}
const v3 = { ...v2, offerVersion: 3, PREMIUM: plan('Premium', 169900, 1699000, { onSale: false }) }

const ok = (data: unknown): Respuesta => ({ status: 200, body: { success: true, data } })
const norm = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim()
const SECCION = '#seccion-26'
const cargar = (r: Respuesta | ((u: string) => Respuesta)) => cargarPagina('avoqado-plataforma.html', typeof r === 'function' ? r : () => r)
const tarjeta = (d: Document, p: string) => d.querySelector(`[data-plan-card="${p}"]`)

/** Lo que se lee en la lámina de planes y en su renglón del índice. */
const seLee = (d: Document) => ({
  titulo: norm(d.querySelector(SECCION + ' h2.title')!.textContent),
  indice: norm(d.querySelector('a[href="#seccion-26"]')!.textContent),
  tarjetas: [...d.querySelectorAll(SECCION + ' .plan')].filter(visible).map(t => norm(t.textContent)),
  nota: norm(d.querySelector('[data-plan-annual]')!.textContent),
})

/** Las columnas que salen a ese ancho. Un valor escrito en línea le gana a cualquier regla: por eso el celular salía con cuatro. */
const columnas = (d: Document, ancho: number) => {
  const { style } = d.querySelector(SECCION + ' .grid4') as HTMLElement
  const leer = (archivo: string) => readFileSync(`public/presentacion/${archivo}`, 'utf8')
  const regla = (css: string) => css.match(/\.grid4[^{}]*\{[^}]*grid-template-columns:\s*([^;]+);/)![1]
  const chica = [520, 800].find(tope => ancho <= tope)
  if (style.gridTemplateColumns) return style.gridTemplateColumns
  if (chica) return regla(leer('presentation-web.css').split(`(max-width: ${chica}px)`)[1])
  return regla(leer('avoqado-plataforma.html')).replace('var(--niveles,4)', style.getPropertyValue('--niveles'))
}

// Lo que contesta hoy el SERVIDOR (la versión 2 del editor), con menos funciones.
const DE_PRO = ['TABLE_SERVICE', 'RESERVATIONS', 'LOYALTY_PROGRAM']
const DE_PREMIUM = [...DE_PRO, 'CFDI', 'COMMISSIONS']
const hoy = {
  offerVersion: 2,
  FREE: { displayName: 'Gratis', features: [] },
  PRO: plan('Pro', 79900, 779000, { features: DE_PRO }),
  PREMIUM: plan('Premium', 126900, 1269000, { features: DE_PREMIUM }),
  featureNames: {
    TABLE_SERVICE: { es: 'Servicio de mesas' },
    RESERVATIONS: { es: 'Reservas y citas' },
    LOYALTY_PROGRAM: { es: 'Programa de lealtad' },
    CFDI: { es: 'Facturación CFDI' },
    COMMISSIONS: { es: 'Comisiones' },
  },
}

// La oferta nueva: lo de hoy más la escalera (`planes`) y el aviso de que ya se vende.
const monto = (netCents?: number) => (netCents ? { netCents, grossCents: bruto(netCents) } : null)
const nivel = (id: string, displayName: string, usuarios: number | null, features: string[], netM?: number, netA?: number) => ({
  id,
  displayName,
  usuarios,
  features,
  monthly: monto(netM),
  annual: monto(netA),
  requiresCard: false,
  trialDays: netM ? 30 : null,
})
const GRATIS = nivel('FREE', 'Gratis', 2, [])
const BASICO = nivel('BASICO_2', 'Básico', 3, ['TABLE_SERVICE', 'RESERVATIONS'], 49900, 499000)
const PRO = nivel('PRO', 'Pro', null, DE_PRO, 79900, 799000)
const PREMIUM = nivel('PREMIUM', 'Premium', null, DE_PREMIUM, 126900, 1269000)
const conPlanes = (planes: unknown) => ({ ...hoy, offerVersion: 3, planes, planesLibresListos: true })

describe('presentación de la plataforma: lee la oferta vigente', () => {
  it('con la v1 el texto sale igual que el escrito de antes', async () => {
    const { document: d, llamadas } = cargar(ok(v1))
    await espera()
    expect(llamadas[0]).toBe('http://localhost:3000/api/v1/public/plan-offer')
    expect(norm(tarjeta(d, 'PRO')!.textContent)).toContain('PRO')
    expect(norm(tarjeta(d, 'PRO')!.textContent)).toContain('$999 +IVA/mes')
    expect(norm(tarjeta(d, 'PREMIUM')!.textContent)).toContain('PREMIUM')
    expect(norm(tarjeta(d, 'PREMIUM')!.textContent)).toContain('$1,699 +IVA/mes')
    expect(norm(d.querySelector('[data-plan-annual]')!.textContent)).toBe(
      'Precios + IVA, facturación mensual. Con pago anual: 2 meses gratis (Pro $9,990/año · Premium $16,990/año). Esquema de comisiones para socios disponible aparte.',
    )
    expect(visible(d.querySelector(SECCION + ' .grid4'))).toBe(true)
  })

  it('con la v2 «Plus» muestra nombre, mensual, anual y ahorro con IVA', async () => {
    const { document: d } = cargar(ok(v2))
    await espera()
    const t = norm(tarjeta(d, 'PRO')!.textContent)
    expect(t).toContain('Plus')
    expect(t).toContain('$799 + IVA/mes')
    const anual = norm(d.querySelector('[data-plan-annual]')!.textContent)
    expect(anual).toContain('Plus $8,500/año')
    expect(anual).toContain('ahorras $1,262.08 al año, IVA incluido')
    expect(norm(d.querySelector(SECCION)!.textContent)).toContain('Gratis')
  })

  it('D8: «Todo lo de PRO» usa el nombre del editor con la v2 y «PRO» con la v1', async () => {
    const a = cargar(ok(v2))
    await espera()
    expect(norm(tarjeta(a.document, 'PREMIUM')!.textContent)).toContain('Todo lo de Plus + facturación')
    const b = cargar(ok(v1))
    await espera()
    expect(norm(tarjeta(b.document, 'PREMIUM')!.textContent)).toContain('Todo lo de PRO + facturación')
  })

  it('con la v3 la tarjeta de Premium y su anual no se ven', async () => {
    const { document: d } = cargar(ok(v3))
    await espera()
    expect(visible(tarjeta(d, 'PREMIUM'))).toBe(false)
    expect(visible(tarjeta(d, 'PRO'))).toBe(true)
    const anual = norm(d.querySelector('[data-plan-annual]')!.textContent)
    expect(anual).not.toContain('Premium')
    expect(anual).not.toContain('16,990')
  })

  it('el título y la rejilla cuentan los niveles que se ven (banco, 27-nov: la v3 decía «Cuatro niveles» con tres)', async () => {
    const titulo = (d: Document) => norm(d.querySelector(SECCION + ' h2.title')!.textContent)
    const indice = (d: Document) => norm(d.querySelector('a[href="#seccion-26"]')!.textContent)
    const a = cargar(ok(v3))
    await espera()
    expect(titulo(a.document)).toBe('Tres niveles, una sola plataforma.')
    expect(indice(a.document)).toBe('Tres niveles, una sola plataforma.')
    expect(columnas(a.document, 1280)).toBe('repeat(3,1fr)')
    const b = cargar(ok(v1))
    await espera()
    expect(titulo(b.document)).toBe('Cuatro niveles, una sola plataforma.')
    expect(indice(b.document)).toBe('Cuatro niveles, una sola plataforma.')
  })

  it('mientras no contesta no hay montos ni tarjetas', async () => {
    const { document: d } = cargar('colgada')
    await espera()
    const sec = d.querySelector(SECCION)!
    expect(norm(d.querySelector('[data-plan-status]')!.textContent)).toBe('Cargando precios…')
    expect(visible(d.querySelector('[data-plan-status]'))).toBe(true)
    expect(visible(sec.querySelector('.grid4'))).toBe(false)
    expect(visible(d.querySelector('[data-plan-annual]'))).toBe(false)
    expect(visible(sec.querySelector('[data-plan-card="PRO"]'))).toBe(false)
    expect(visible(sec.querySelector('[data-plan-card="PREMIUM"]'))).toBe(false)
    expect(visible(sec.querySelector('[data-plan-callout]'))).toBe(false)
  })

  for (const status of [404, 500, 503]) {
    it(`con un ${status} avisa y deja reintentar`, async () => {
      let n = 0
      const { document: d, llamadas } = cargar(() => (n++ === 0 ? { status } : ok(v1)))
      await espera()
      const est = d.querySelector('[data-plan-status]')!
      expect(norm(est.textContent)).toContain('No pudimos cargar los precios')
      expect(norm(est.textContent)).not.toContain('Tu plan')
      expect(visible(d.querySelector(SECCION + ' .grid4'))).toBe(false)
      const boton = [...est.querySelectorAll('button')].find(b => b.textContent === 'Reintentar')!
      expect(boton).toBeTruthy()
      boton.click()
      await espera()
      expect(llamadas).toHaveLength(2)
      expect(visible(d.querySelector(SECCION + ' .grid4'))).toBe(true)
    })
  }

  describe('si el SERVIDOR nunca contesta', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('a los 15 s deja de decir «Cargando precios…» y ofrece «Reintentar», que los vuelve a leer', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let n = 0
      const { document: d } = cargar(() => (n++ === 0 ? 'colgada' : ok(v1)))
      const est = d.querySelector('[data-plan-status]')!
      await vi.advanceTimersByTimeAsync(14_999)
      expect(norm(est.textContent)).toBe('Cargando precios…')
      await vi.advanceTimersByTimeAsync(1)
      expect(norm(est.textContent)).toBe('No pudimos cargar los preciosReintentar')
      est.querySelector('button')!.click()
      await vi.advanceTimersByTimeAsync(0)
      expect(visible(est)).toBe(false)
      expect(visible(tarjeta(d, 'PRO'))).toBe(true)
    })
  })

  it('en un navegador de antes de 2022, que no sabe poner ese tope, enseña los precios igual', async () => {
    const { document: d } = cargarPagina('avoqado-plataforma.html', () => ok(v1), '', true)
    await espera()
    expect(visible(tarjeta(d, 'PRO'))).toBe(true)
  })

  const dañadas: Array<[string, unknown]> = [
    ['success:false', { success: false, data: {} }],
    ['sin PRO', { success: true, data: { ...v1, PRO: undefined } }],
    ['sin PREMIUM', { success: true, data: { ...v1, PREMIUM: undefined } }],
    ['montos como texto', { success: true, data: { ...v1, PRO: { ...v1.PRO, monthly: { netCents: '99900', grossCents: '115884' } } } }],
    ['onSale que no es booleano', { success: true, data: { ...v1, PRO: { ...v1.PRO, onSale: 'si' } } }],
    ['v2 sin displayName', { success: true, data: { ...v2, PRO: { ...v2.PRO, displayName: '' } } }],
    ['monto negativo', { success: true, data: { ...v1, PRO: { ...v1.PRO, annual: { netCents: -1, grossCents: 5 } } } }],
    ['monto en cero', { success: true, data: { ...v1, PREMIUM: { ...v1.PREMIUM, monthly: { netCents: 0, grossCents: 0 } } } }],
    ['v2 sin FREE.displayName', { success: true, data: { ...v2, FREE: {} } }],
  ]
  for (const [nombre, body] of dañadas) {
    it(`una oferta dañada (${nombre}) cae en «No pudimos cargar»`, async () => {
      const { document: d } = cargar({ status: 200, body })
      await espera()
      const est = d.querySelector('[data-plan-status]')!
      expect(visible(est)).toBe(true)
      expect(norm(est.textContent)).toContain('No pudimos cargar los precios')
      expect([...est.querySelectorAll('button')].some(b => b.textContent === 'Reintentar')).toBe(true)
      expect(visible(d.querySelector(SECCION + ' .grid4'))).toBe(false)
      expect(visible(d.querySelector('[data-plan-callout]'))).toBe(false)
    })
  }

  it('con error de red avisa igual', async () => {
    const { document: d } = cargar('red')
    await espera()
    expect(norm(d.querySelector('[data-plan-status]')!.textContent)).toContain('No pudimos cargar los precios')
    expect(visible(d.querySelector(SECCION + ' .grid4'))).toBe(false)
  })

  it('ya no quedan montos de planes escritos en el HTML', () => {
    const html = readFileSync('public/presentacion/avoqado-plataforma.html', 'utf8')
    expect(html).not.toMatch(/\$999\b|\$1,699|\$9,990|\$16,990/)
  })
})

// DiDi, SMS y las demás funciones anunciadas que todavía no existen se quedan en la presentación: se construyen después, no se
// quitan (founder, 30-dic-2026): hz:957077e6:D1. Marca blanca sí existe, pero sólo en Enterprise.
describe('presentación de la plataforma: con la oferta de hoy', () => {
  // Escrito con la página de antes de los planes nuevos: con lo que el SERVIDOR contesta hoy no cambia ni una letra.
  const DE_HOY = {
    titulo: 'Cuatro niveles, una sola plataforma.',
    indice: 'Cuatro niveles, una sola plataforma.',
    tarjetas: [
      'GratisLo esencial para empezar: POS, cobro y básicos.$0',
      'ProServicio de mesas, Reservas y citas, Programa de lealtad$799 + IVA/mes',
      'Más completoPremiumTodo lo de Pro + Facturación CFDI, Comisiones$1,269 + IVA/mes',
      'ENTERPRISEPaquetes a la medida, marca blanca, SLA y soporte prioritario.Cotización',
    ],
    nota: 'Precios + IVA, facturación mensual. Con pago anual: Pro $7,790/año (ahorras $2,085.68 al año, IVA incluido) · Premium $12,690/año (2 meses gratis). Esquema de comisiones para socios disponible aparte.',
  }

  it('dice lo mismo que antes, texto por texto', async () => {
    const { document: d } = cargar(ok(hoy))
    await espera()
    expect(seLee(d)).toEqual(DE_HOY)
  })

  // La misma regla que la LANDING: la escalera sólo cuando el SERVIDOR dice que los planes nuevos ya se venden.
  for (const [nombre, extra] of [
    ['trae la escalera pero todavía no se vende', { planes: [GRATIS, BASICO, PRO, PREMIUM], planesLibresListos: false }],
    ['trae la escalera sin decir si se vende', { planes: [GRATIS, BASICO, PRO, PREMIUM] }],
    ['dice que se vende pero no trae escalera', { planesLibresListos: true }],
  ] as const) {
    it(`sigue igual si la oferta ${nombre}`, async () => {
      const { document: d } = cargar(ok({ ...hoy, ...extra }))
      await espera()
      expect(seLee(d)).toEqual(DE_HOY)
    })
  }

  it('cuatro columnas en la computadora, dos en la tableta y una en el celular', async () => {
    const { document: d } = cargar(ok(hoy))
    await espera()
    expect([1280, 768, 375].map(ancho => columnas(d, ancho))).toEqual(['repeat(4,1fr)', 'repeat(2, minmax(0, 1fr))', 'minmax(0, 1fr)'])
  })
})

describe('presentación de la plataforma: con la escalera de la oferta nueva', () => {
  const leer = async (planes: unknown[]) => {
    const { document: d } = cargar(ok(conPlanes(planes)))
    await espera()
    return seLee(d)
  }

  it('una tarjeta por plan en su orden, y el título, el índice y el pago anual los cuentan a todos', async () => {
    expect(await leer([GRATIS, BASICO, PRO, PREMIUM])).toEqual({
      titulo: 'Cinco niveles, una sola plataforma.',
      indice: 'Cinco niveles, una sola plataforma.',
      tarjetas: [
        'GratisLo esencial para empezar: POS, cobro y básicos.$0',
        'BásicoTodo lo de Gratis + Servicio de mesas, Reservas y citas$499 + IVA/mes',
        'ProTodo lo de Básico + Programa de lealtad$799 + IVA/mes',
        'Más completoPremiumTodo lo de Pro + Facturación CFDI, Comisiones$1,269 + IVA/mes',
        'ENTERPRISEPaquetes a la medida, marca blanca, SLA y soporte prioritario.Cotización',
      ],
      nota: 'Precios + IVA, facturación mensual. Con pago anual: 2 meses gratis (Básico $4,990/año · Pro $7,990/año · Premium $12,690/año). Esquema de comisiones para socios disponible aparte.',
    })
  })

  it('cinco columnas en la computadora; la tableta y el celular siguen con dos y una', async () => {
    const { document: d } = cargar(ok(conPlanes([GRATIS, BASICO, PRO, PREMIUM])))
    await espera()
    expect([1280, 768, 375].map(ancho => columnas(d, ancho))).toEqual(['repeat(5,1fr)', 'repeat(2, minmax(0, 1fr))', 'minmax(0, 1fr)'])
  })

  it('con seis dice «Seis», con más dice «Varios», y «Más completo» va sólo en el de más arriba', async () => {
    const grande = nivel('CADENAS', 'Cadenas', null, PREMIUM.features, 199900, 1999000)
    const mayor = nivel('FRANQUICIAS', 'Franquicias', null, PREMIUM.features, 299900, 2999000)
    const seis = await leer([GRATIS, BASICO, PRO, PREMIUM, grande])
    expect([seis.titulo, seis.indice]).toEqual(Array(2).fill('Seis niveles, una sola plataforma.'))
    expect(seis.tarjetas.filter(t => t.includes('Más completo'))).toEqual(['Más completoCadenasTodo lo de Premium$1,999 + IVA/mes'])
    const siete = await leer([GRATIS, BASICO, PRO, PREMIUM, grande, mayor])
    expect([siete.titulo, siete.indice]).toEqual(Array(2).fill('Varios niveles, una sola plataforma.'))
  })

  // «Todo lo de X» promete: las mismas funciones y no menos usuarios que el plan de abajo (`null` = sin límite).
  for (const [nombre, planes, texto] of [
    [
      'no trae todas las funciones del anterior',
      [GRATIS, BASICO, { ...PRO, features: ['TABLE_SERVICE', 'LOYALTY_PROGRAM'] }],
      'Servicio de mesas, Programa de lealtad',
    ],
    [
      'deja menos usuarios que el anterior',
      [GRATIS, { ...BASICO, usuarios: 5 }, { ...PRO, usuarios: 4 }],
      'Servicio de mesas, Reservas y citas, Programa de lealtad',
    ],
    [
      'tiene tope y el anterior no',
      [GRATIS, { ...BASICO, usuarios: null }, { ...PRO, usuarios: 50 }],
      'Servicio de mesas, Reservas y citas, Programa de lealtad',
    ],
  ] as const) {
    it(`si el plan ${nombre}, dice su lista completa`, async () => {
      const { tarjetas } = await leer([...planes])
      expect(tarjetas[2]).toBe(`Más completoPro${texto}$799 + IVA/mes`)
    })
  }

  it('si sólo cambian los usuarios, «Todo lo de Básico» va solo, sin un «+» colgando', async () => {
    const { tarjetas } = await leer([GRATIS, BASICO, { ...PRO, features: BASICO.features }])
    expect(tarjetas[2]).toBe('Más completoProTodo lo de Básico$799 + IVA/mes')
  })

  it('una función sin nombre no se escribe, y la tarjeta nunca se queda con el texto fijo de otro plan', async () => {
    const { tarjetas } = await leer([GRATIS, { ...BASICO, features: ['TABLE_SERVICE', 'SIN_NOMBRE'] }])
    expect(tarjetas[1]).toBe('Más completoBásicoTodo lo de Gratis + Servicio de mesas$499 + IVA/mes')
  })

  it('las funciones de Gratis salen en su tarjeta si la oferta le da alguna', async () => {
    const { tarjetas } = await leer([{ ...GRATIS, features: ['TABLE_SERVICE'] }, BASICO])
    expect(tarjetas.slice(0, 2)).toEqual([
      'GratisServicio de mesas$0',
      'Más completoBásicoTodo lo de Gratis + Reservas y citas$499 + IVA/mes',
    ])
  })

  for (const [nombre, planes] of [
    ['sin Gratis', [BASICO, PRO, PREMIUM]],
    ['sin ningún plan de pago', [GRATIS]],
    ['con un id repetido', [GRATIS, BASICO, { ...PRO, id: 'BASICO_2' }]],
    ['con un nombre vacío', [GRATIS, { ...BASICO, displayName: ' ' }, PRO]],
    ['con un mensual en cero', [GRATIS, { ...BASICO, monthly: { netCents: 0, grossCents: 0 } }, PRO]],
    ['con un anual como texto', [GRATIS, BASICO, { ...PRO, annual: { netCents: '799000', grossCents: '926840' } }]],
    ['con un plan de pago sin precio', [GRATIS, BASICO, { ...PRO, monthly: null, annual: null }]],
    ['que no es una lista', { FREE: GRATIS }],
  ] as const) {
    it(`una escalera dañada (${nombre}) cae en «No pudimos cargar» y «Reintentar» la vuelve a leer`, async () => {
      let n = 0
      const { document: d } = cargar(() => ok(conPlanes(n++ === 0 ? planes : [GRATIS, BASICO, PRO, PREMIUM])))
      await espera()
      const est = d.querySelector('[data-plan-status]')!
      expect(visible(est)).toBe(true)
      expect(norm(est.textContent)).toBe('No pudimos cargar los preciosReintentar')
      expect(seLee(d).tarjetas).toEqual([])
      expect(visible(d.querySelector('[data-plan-callout]'))).toBe(false)
      est.querySelector('button')!.click()
      await espera()
      expect(seLee(d).tarjetas).toHaveLength(5)
      expect(visible(est)).toBe(false)
    })
  }
})
