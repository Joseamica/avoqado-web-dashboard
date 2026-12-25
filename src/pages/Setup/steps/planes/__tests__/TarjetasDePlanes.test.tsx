/**
 * Las 3 tarjetas del paso de planes del alta (D3): Pro, Premium y Enterprise.
 *
 * Se prueban con las cadenas REALES de `setup.json` (una llave que falta pintaría «plans.x» en
 * pantalla) y con montos que llegan ya hechos del servidor: la tarjeta sólo los formatea.
 */
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import enSetup from '@/locales/en/setup.json'
import esSetup from '@/locales/es/setup.json'
import esBilling from '@/locales/es/billing.json'

import { OFERTA_CARGANDO, OFERTA_CON_LISTAS, OFERTA_V1, OFERTA_V1_CON_LISTAS, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'
import type { OfertaDePlanes } from '@/hooks/usePlanOffer'

import type { LaunchOfferView, PlanQuote } from '../../../launchOffer.types'
import { TarjetasDePlanes } from '../TarjetasDePlanes'

const celular = vi.hoisted(() => ({ valor: false }))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => celular.valor }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

const i18n = i18next.createInstance()
beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'es',
    fallbackLng: false,
    ns: ['setup', 'billing'],
    defaultNS: 'setup',
    resources: { es: { setup: esSetup, billing: esBilling }, en: { setup: enSetup } },
    interpolation: { escapeValue: false },
  })
})

const cotizacion: PlanQuote = {
  currency: 'MXN',
  ivaIncluded: true,
  trialDays: 30,
  tiers: {
    PRO: { monthlyCents: 115884, annualCents: 1158840, monthlyNetCents: 99900, annualNetCents: 999000, intro: null },
    PREMIUM: { monthlyCents: 197084, annualCents: 1970840, monthlyNetCents: 169900, annualNetCents: 1699000, intro: null },
  },
}

function ofertaDe(planTier: 'PRO' | 'PREMIUM'): LaunchOfferView {
  return {
    code: 'ANUNCIO',
    slug: 'anuncio',
    offerVersion: 1,
    vertical: 'ALL',
    planTier,
    planName: planTier === 'PRO' ? 'Pro' : 'Premium',
    available: true,
    currency: 'MXN',
    ivaIncluded: true,
    requiresCard: true,
    promo: { monthlyCents: 1000, months: 3, subtotalCents: 862, ivaCents: 138, periodTotalCents: 3000 },
    renewal: { monthlyCents: 115884, subtotalCents: 99900, ivaCents: 15984 },
    firstChargeCents: 1000,
    validUntil: '2026-12-31T00:00:00.000Z',
    limited: true,
    copy: { headline: null, subheadline: null, bullets: ['Viñeta A', 'Viñeta B'] },
  }
}

function pinta(props: Partial<React.ComponentProps<typeof TarjetasDePlanes>> = {}) {
  const onElegir = vi.fn()
  const vista = render(
    <I18nextProvider i18n={i18n}>
      <TarjetasDePlanes oferta={null} planQuote={cotizacion} bloqueado={false} onElegir={onElegir} beneficios="restaurante" {...props} />
    </I18nextProvider>,
  )
  return { onElegir, ...vista }
}

const tarjeta = (plan: 'PRO' | 'PREMIUM' | 'ENTERPRISE') => document.querySelector<HTMLElement>(`[data-plan="${plan}"]`)!

beforeEach(() => {
  celular.valor = false
  ofertaActual.valor = OFERTA_V1
})

describe('TarjetasDePlanes sin campaña', () => {
  it('muestra Pro, Premium y Enterprise, «Recomendado», los precios del servidor y los 4 beneficios de Pro', () => {
    pinta()
    expect(screen.getByRole('heading', { name: 'Pro' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Premium' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Enterprise' })).toBeInTheDocument()
    expect(screen.getByText('Recomendado')).toBeInTheDocument()
    expect(screen.getAllByText('30 días gratis')).toHaveLength(2)
    expect(screen.getByText(/Luego \$999\.00 \+ IVA = \$1,158\.84 al mes/)).toBeInTheDocument()
    expect(screen.getByText(/Luego \$1,699\.00 \+ IVA = \$1,970\.84 al mes/)).toBeInTheDocument()
    for (const beneficio of [
      'Cobra con tarjeta y efectivo',
      'Mesas y usuarios ilimitados',
      'Corte de caja y conteo de efectivo',
      'Lealtad, promociones y reservas',
    ]) {
      expect(within(tarjeta('PRO')).getByText(beneficio)).toBeInTheDocument()
    }
    expect(within(tarjeta('PRO')).getByText('Para vender y cuadrar tu caja')).toBeInTheDocument()
    expect(within(tarjeta('PREMIUM')).getByText('Para facturar y controlar tu inventario')).toBeInTheDocument()
    expect(within(tarjeta('ENTERPRISE')).getByText('Para cadenas y franquicias')).toBeInTheDocument()
    expect(within(tarjeta('ENTERPRISE')).getByText('A la medida')).toBeInTheDocument()
    expect(within(tarjeta('ENTERPRISE')).getByText('Precio por volumen')).toBeInTheDocument()
  })

  it('Gratis no aparece en ningún lado', () => {
    pinta()
    expect(screen.queryByText(/Gratis/)).not.toBeInTheDocument()
  })

  it('«Recomendado», el borde fuerte y el botón negro son de Pro; los demás botones van de contorno', () => {
    pinta()
    expect(within(tarjeta('PRO')).getByText('Recomendado')).toBeInTheDocument()
    expect(tarjeta('PRO').className).toContain('border-primary')
    expect(tarjeta('PREMIUM').className).not.toContain('border-primary')
    expect(screen.getByRole('button', { name: 'Elegir Pro' }).className).toContain('bg-primary')
    expect(screen.getByRole('button', { name: 'Elegir Premium' }).className).toContain('border-input')
    expect(screen.getByRole('button', { name: 'Hablar con ventas' }).className).toContain('border-input')
  })

  it('«Elegir Premium» avisa PREMIUM; «Elegir Pro», PRO', async () => {
    const { onElegir } = pinta()
    await userEvent.click(screen.getByRole('button', { name: 'Elegir Premium' }))
    expect(onElegir).toHaveBeenLastCalledWith('PREMIUM')
    await userEvent.click(screen.getByRole('button', { name: 'Elegir Pro' }))
    expect(onElegir).toHaveBeenLastCalledWith('PRO')
  })

  it('«Hablar con ventas» abre WhatsApp de ventas y no elige plan', async () => {
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { onElegir } = pinta()
    await userEvent.click(screen.getByRole('button', { name: 'Hablar con ventas' }))
    expect(abrir).toHaveBeenCalledTimes(1)
    const [url, destino, rasgos] = abrir.mock.calls[0]
    expect(String(url)).toContain('https://wa.me/')
    expect(decodeURIComponent(String(url))).toContain('Hola, me interesa el plan Enterprise de Avoqado para mi negocio.')
    expect(destino).toBe('_blank')
    expect(rasgos).toBe('noopener,noreferrer')
    expect(onElegir).not.toHaveBeenCalled()
    abrir.mockRestore()
  })

  it('🔴 sin precio neto del servidor dice «con IVA» y no lo deriva', () => {
    const sinNeto: PlanQuote = {
      ...cotizacion,
      tiers: {
        PRO: { monthlyCents: 115884, annualCents: 1158840, intro: null },
        PREMIUM: { monthlyCents: 197084, annualCents: 1970840, intro: null },
      },
    }
    pinta({ planQuote: sinNeto })
    expect(screen.getByText(/Luego \$1,158\.84 con IVA al mes/)).toBeInTheDocument()
    expect(screen.queryByText(/\+ IVA =/)).not.toBeInTheDocument()
  })

  it('sin cotización no inventa un precio: deja «30 días gratis» y los botones siguen funcionando', async () => {
    const { onElegir } = pinta({ planQuote: null })
    expect(screen.queryByText(/Luego/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Elegir Pro' }))
    expect(onElegir).toHaveBeenCalledWith('PRO')
  })

  it('con el cobro bloqueado los 3 botones quedan apagados', async () => {
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { onElegir } = pinta({ bloqueado: true })
    const botones = screen.getAllByRole('button')
    expect(botones).toHaveLength(3)
    for (const b of botones) expect(b).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Hablar con ventas' }))
    expect(abrir).not.toHaveBeenCalled()
    expect(onElegir).not.toHaveBeenCalled()
    abrir.mockRestore()
  })
})

describe('TarjetasDePlanes con campaña', () => {
  it('la oferta PRO va en la tarjeta Pro con sus viñetas, sin «Recomendado», y Premium dice «sin la oferta»', () => {
    pinta({ oferta: ofertaDe('PRO') })
    const pro = tarjeta('PRO')
    expect(within(pro).getByText('Oferta de tu anuncio')).toBeInTheDocument()
    expect(within(pro).getByText('$10.00 al mes por 3 meses')).toBeInTheDocument()
    expect(within(pro).getByText(/Después \$999\.00 \+ IVA = \$1,158\.84 al mes/)).toBeInTheDocument()
    expect(within(pro).getByText('Viñeta A')).toBeInTheDocument()
    expect(within(pro).getByText('Viñeta B')).toBeInTheDocument()
    expect(within(pro).queryByText('Cobra con tarjeta y efectivo')).not.toBeInTheDocument()
    expect(screen.queryByText('Recomendado')).not.toBeInTheDocument()
    expect(within(pro).getByRole('button', { name: 'Elegir Pro por $10.00' }).className).toContain('bg-primary')
    expect(within(tarjeta('PREMIUM')).getByText(/sin la oferta/)).toBeInTheDocument()
    expect(within(tarjeta('PREMIUM')).queryByText('Oferta de tu anuncio')).not.toBeInTheDocument()
  })

  it('🔴 la oferta PREMIUM va en la tarjeta Premium, y en celular Premium es la primera del DOM', () => {
    celular.valor = true
    pinta({ oferta: ofertaDe('PREMIUM') })
    expect(within(tarjeta('PREMIUM')).getByText('Oferta de tu anuncio')).toBeInTheDocument()
    expect(within(tarjeta('PREMIUM')).getByRole('button', { name: 'Elegir Premium por $10.00' }).className).toContain('bg-primary')
    expect(within(tarjeta('PRO')).getByText(/sin la oferta/)).toBeInTheDocument()
    expect(within(tarjeta('PRO')).queryByText('Oferta de tu anuncio')).not.toBeInTheDocument()
    const orden = Array.from(document.querySelectorAll('[data-plan]')).map(n => n.getAttribute('data-plan'))
    expect(orden).toEqual(['PREMIUM', 'PRO', 'ENTERPRISE'])
  })

  it('en computadora el orden no cambia aunque la oferta sea de Premium', () => {
    pinta({ oferta: ofertaDe('PREMIUM') })
    const orden = Array.from(document.querySelectorAll('[data-plan]')).map(n => n.getAttribute('data-plan'))
    expect(orden).toEqual(['PRO', 'PREMIUM', 'ENTERPRISE'])
  })

  it('en celular sin campaña Pro sigue primero', () => {
    celular.valor = true
    pinta()
    const orden = Array.from(document.querySelectorAll('[data-plan]')).map(n => n.getAttribute('data-plan'))
    expect(orden).toEqual(['PRO', 'PREMIUM', 'ENTERPRISE'])
  })

  it('«Elegir Pro por $10.00» avisa PRO', async () => {
    const { onElegir } = pinta({ oferta: ofertaDe('PRO') })
    await userEvent.click(screen.getByRole('button', { name: 'Elegir Pro por $10.00' }))
    expect(onElegir).toHaveBeenCalledWith('PRO')
  })

  it('una campaña sin viñetas propias no deja la tarjeta vacía: usa los beneficios del plan', () => {
    const oferta = ofertaDe('PRO')
    oferta.copy.bullets = []
    pinta({ oferta })
    expect(within(tarjeta('PRO')).getByText('Cobra con tarjeta y efectivo')).toBeInTheDocument()
  })
})

describe('TarjetasDePlanes — viñetas según el giro (D13)', () => {
  const textos = (plan: 'PRO' | 'PREMIUM' | 'ENTERPRISE') => Array.from(tarjeta(plan).querySelectorAll('li')).map(li => li.textContent)

  it('comercio: viñetas de tienda, sin «Mesas» ni recetas ni delivery', () => {
    pinta({ beneficios: 'comercio' })
    expect(textos('PRO')).toEqual([
      'Cobra con tarjeta y efectivo',
      'Usuarios y cajas ilimitados',
      'Corte de caja y conteo de efectivo',
      'Lealtad y promociones',
    ])
    expect(textos('PREMIUM')).toEqual([
      'Todo lo de Pro',
      'Facturación CFDI',
      'Inventario y existencias por tienda',
      'Reorden automático de mercancía',
    ])
    expect(screen.queryByText(/Mesas|recetas|Uber Eats/)).not.toBeInTheDocument()
  })

  it('servicios: citas, comisiones y asistencia', () => {
    pinta({ beneficios: 'servicios' })
    expect(textos('PRO')).toEqual(['Cobra con tarjeta y efectivo', 'Citas y reservas', 'Usuarios ilimitados', 'Lealtad y promociones'])
    expect(textos('PREMIUM')).toEqual(['Todo lo de Pro', 'Facturación CFDI', 'Comisiones del personal', 'Control de asistencia del equipo'])
  })

  it('genérico: nada de restaurante', () => {
    pinta({ beneficios: 'generico' })
    expect(textos('PRO')).toEqual([
      'Cobra con tarjeta y efectivo',
      'Usuarios ilimitados',
      'Corte de caja y conteo de efectivo',
      'Lealtad, promociones y reservas',
    ])
    expect(textos('PREMIUM')).toEqual(['Todo lo de Pro', 'Facturación CFDI', 'Control de inventario', 'Comisiones del personal'])
    expect(screen.queryByText(/Mesas/)).not.toBeInTheDocument()
  })

  it('Enterprise dice lo mismo en todos los giros', () => {
    pinta({ beneficios: 'comercio' })
    expect(textos('ENTERPRISE')).toEqual(['Todo lo de Premium', 'Marca propia', 'API e integraciones', 'Soporte dedicado'])
  })

  it('🔴 las viñetas de la campaña siguen ganando en su tarjeta; la otra usa las del giro', () => {
    pinta({ beneficios: 'comercio', oferta: ofertaDe('PRO') })
    expect(textos('PRO')).toEqual(['Viñeta A', 'Viñeta B'])
    expect(textos('PREMIUM')).toContain('Reorden automático de mercancía')
  })

  it('en inglés cada juego tiene su texto (ninguna llave cruda en pantalla)', async () => {
    await i18n.changeLanguage('en')
    try {
      for (const beneficios of ['comercio', 'servicios', 'generico'] as const) {
        const { unmount } = pinta({ beneficios })
        for (const plan of ['PRO', 'PREMIUM'] as const) {
          for (const texto of textos(plan)) expect(texto).not.toMatch(/^plans\./)
        }
        unmount()
      }
      pinta({ beneficios: 'comercio' })
      expect(textos('PRO')).toContain('Unlimited users and registers')
    } finally {
      await i18n.changeLanguage('es')
    }
  })
})

describe('TarjetasDePlanes con el Plan Básico', () => {
  const BASICO = {
    slug: 'plan-basico',
    name: 'Plan Básico',
    priceWithTax: '578.84',
    priceWithoutTax: '499.00',
    featureCodes: ['KITCHEN_DISPLAY'],
    seatCap: null,
    trialDays: 30,
    publicationId: 'pub_1',
  }
  const orden = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-plan], [data-tour="plan-card-basic"]')).map(e => e.dataset.plan ?? 'BASICO')

  it('el Básico va justo a la izquierda de Pro, con su precio sin IVA y 3 tarjetas en una fila (founder 18-nov, «A»)', () => {
    pinta({ planBasico: BASICO })
    expect(orden()).toEqual(['BASICO', 'PRO', 'PREMIUM'])
    expect(screen.getByText('$499')).toBeInTheDocument()
    expect(document.querySelector('[data-plan="PRO"]')!.parentElement!.className).toContain('lg:grid-cols-3')
  })

  it('con el Básico, Enterprise baja a un enlace chico que abre WhatsApp de ventas y no elige plan', async () => {
    const abrir = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { onElegir } = pinta({ planBasico: BASICO })
    expect(screen.queryByRole('heading', { name: 'Enterprise' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '¿Cadena o varias sucursales? Habla con ventas' }))
    expect(abrir).toHaveBeenCalledTimes(1)
    expect(decodeURIComponent(String(abrir.mock.calls[0][0]))).toContain('Hola, me interesa el plan Enterprise de Avoqado para mi negocio.')
    expect(onElegir).not.toHaveBeenCalled()
  })

  it('«Elegir Plan Básico» (su botón, como las demás tarjetas) avisa onElegirBasico y no elige Pro', async () => {
    const onElegirBasico = vi.fn()
    const { onElegir } = pinta({ planBasico: BASICO, onElegirBasico })
    // Full-testing 17-nov: la tarjeta Básico del alta corta no tenía botón «Elegir».
    expect(screen.queryByRole('radio', { name: /Plan Básico/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Elegir Plan Básico' }))
    expect(onElegirBasico).toHaveBeenCalledTimes(1)
    expect(onElegir).not.toHaveBeenCalled()
  })

  it('con basicoRecomendado la tarjeta queda marcada y Pro pierde «Recomendado» y su borde fuerte', () => {
    pinta({ planBasico: BASICO, basicoRecomendado: true })
    expect(document.querySelector('[data-tour="plan-card-basic"]')!.className).toContain('border-primary')
    expect(screen.queryByText('Recomendado')).not.toBeInTheDocument()
    expect(tarjeta('PRO').className).not.toContain('border-primary')
  })

  it('con el cobro bloqueado el botón del Básico también queda apagado', () => {
    pinta({ planBasico: BASICO, bloqueado: true })
    expect(screen.getByRole('button', { name: 'Elegir Plan Básico' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '¿Cadena o varias sucursales? Habla con ventas' })).toBeDisabled()
  })

  it('sin Básico siguen las 3 tarjetas en 3 columnas, Enterprise incluida, y sin enlace (regresión)', () => {
    pinta()
    expect(orden()).toEqual(['PRO', 'PREMIUM', 'ENTERPRISE'])
    expect(tarjeta('PRO').parentElement!.className).toContain('lg:grid-cols-3')
    expect(screen.queryByRole('button', { name: /Cadena o varias sucursales/ })).not.toBeInTheDocument()
  })
})

describe('TarjetasDePlanes con la versión del editor (planes editables, B2)', () => {
  const orden = () => Array.from(document.querySelectorAll('[data-plan]')).map(n => n.getAttribute('data-plan'))
  const opcion = (precioCents: number, netCents: number, trialEndsAt: string | null) => ({
    quoteToken: `tok-${precioCents}`,
    precioCents,
    netCents,
    firstChargeCents: trialEndsAt ? 0 : precioCents,
    trialEndsAt,
  })
  const conOferta = (planes: Partial<NonNullable<PlanQuote['oferta']>['planes']>): PlanQuote => ({
    ...cotizacion,
    oferta: {
      versionNumber: 2,
      free: { displayName: 'Gratis' },
      planes: {
        PRO: {
          displayName: 'Pro',
          onSale: true,
          requiresCard: false,
          trialDays: 14,
          monthly: opcion(92684, 79900, '2026-12-15T18:00:00.000Z'),
          annual: null,
        },
        PREMIUM: { displayName: 'Premium', onSale: false, requiresCard: true, trialDays: 0, monthly: null, annual: null },
        ...planes,
      },
    },
  })

  it('sin tarjeta enseña primero el precio anual (el que la LANDING trae elegido) y luego el mensual', () => {
    const base = conOferta({}).oferta!
    pinta({
      plazo: 'annual',
      planQuote: conOferta({ PRO: { ...base.planes.PRO, annual: opcion(903640, 779000, '2026-12-15T18:00:00.000Z') } }),
    })
    const textos = within(tarjeta('PRO'))
      .getAllByText(/al año|mes a mes/)
      .map(n => n.textContent)
    expect(textos).toEqual(['Luego $7,790.00 + IVA = $9,036.40 al año', 'o $799.00 + IVA = $926.84 mes a mes'])
  })

  it('con tarjeta no ofrece el anual: ese camino cobra por mes', () => {
    const base = conOferta({}).oferta!
    pinta({
      plazo: 'annual',
      planQuote: conOferta({
        PRO: { ...base.planes.PRO, requiresCard: true, annual: opcion(903640, 779000, '2026-12-15T18:00:00.000Z') },
      }),
    })
    expect(within(tarjeta('PRO')).queryByText(/al año/)).not.toBeInTheDocument()
    expect(within(tarjeta('PRO')).getByText('Luego $799.00 + IVA = $926.84 al mes')).toBeInTheDocument()
  })

  it('B4: con la versión, el título y el botón llevan el nombre de ESA versión («Plus»); sin versión, el de marca', () => {
    const base = conOferta({})
    pinta({
      planQuote: conOferta({ PRO: { ...base.oferta!.planes.PRO, displayName: 'Plus' } }),
    })
    expect(within(tarjeta('PRO')).getByRole('heading', { name: 'Plus' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Elegir Plus' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Elegir Pro' })).not.toBeInTheDocument()
  })

  it.each(['restaurante', 'comercio', 'servicios', 'generico'] as const)(
    'los beneficios de %s usan el nombre cotizado del plan anterior',
    beneficios => {
      const base = conOferta({}).oferta!
      pinta({
        beneficios,
        planQuote: conOferta({
          PRO: { ...base.planes.PRO, displayName: 'Plus' },
          PREMIUM: { ...base.planes.PREMIUM, displayName: 'Avanzado', onSale: true },
        }),
      })
      expect(within(tarjeta('PREMIUM')).getByText('Todo lo de Plus')).toBeInTheDocument()
      expect(within(tarjeta('ENTERPRISE')).getByText('Todo lo de Avanzado')).toBeInTheDocument()
    },
  )

  it('omite la referencia al plan anterior cuando la cotización indica que está fuera de venta', () => {
    const base = conOferta({}).oferta!
    pinta({
      planQuote: conOferta({
        PRO: { ...base.planes.PRO, displayName: 'Plus', onSale: false },
        PREMIUM: { ...base.planes.PREMIUM, onSale: true },
      }),
    })
    expect(within(tarjeta('PREMIUM')).queryByText(/^Todo lo de /)).not.toBeInTheDocument()
    expect(within(tarjeta('PREMIUM')).getByText('Facturación CFDI')).toBeInTheDocument()
  })

  it('con oferta: un plan fuera de venta no tiene tarjeta; Pro sin tarjeta dice «14 días gratis, sin tarjeta» y «Luego $926.84 al mes»', () => {
    pinta({ planQuote: conOferta({}) })
    expect(orden()).toEqual(['PRO', 'ENTERPRISE'])
    expect(screen.queryByRole('button', { name: 'Elegir Premium' })).not.toBeInTheDocument()
    expect(within(tarjeta('PRO')).getByText('14 días gratis, sin tarjeta')).toBeInTheDocument()
    // «Luego …» sale de la opción mensual de la versión (no de `tiers`, que dice $1,158.84).
    expect(within(tarjeta('PRO')).getByText(/Luego \$799\.00 \+ IVA = \$926\.84 al mes/)).toBeInTheDocument()
    expect(within(tarjeta('PRO')).queryByText(/1,158\.84/)).not.toBeInTheDocument()
    expect(within(tarjeta('PRO')).queryByText('30 días gratis')).not.toBeInTheDocument()

    // Con tarjeta y días: «30 días gratis»; con 0 días, el precio de la versión, sin «Luego».
    pinta({
      planQuote: conOferta({
        PRO: {
          displayName: 'Pro',
          onSale: true,
          requiresCard: true,
          trialDays: 30,
          monthly: opcion(92684, 79900, '2026-12-26T18:00:00.000Z'),
          annual: null,
        },
        PREMIUM: {
          displayName: 'Premium',
          onSale: true,
          requiresCard: true,
          trialDays: 0,
          monthly: opcion(197084, 169900, null),
          annual: null,
        },
      }),
    })
    const pro = document.querySelectorAll<HTMLElement>('[data-plan="PRO"]')[1]
    const premium = document.querySelector<HTMLElement>('[data-plan="PREMIUM"]')!
    expect(within(pro).getByText('30 días gratis')).toBeInTheDocument()
    expect(within(premium).getByText('$1,699.00 + IVA = $1,970.84 al mes')).toBeInTheDocument()
    expect(within(premium).queryByText(/Luego/)).not.toBeInTheDocument()
  })

  it('sin oferta: las tarjetas de hoy', () => {
    pinta()
    expect(orden()).toEqual(['PRO', 'PREMIUM', 'ENTERPRISE'])
    expect(screen.getAllByText('30 días gratis')).toHaveLength(2)
    expect(screen.queryByText(/sin tarjeta/)).not.toBeInTheDocument()
    expect(within(tarjeta('PREMIUM')).getByText('Todo lo de Pro')).toBeInTheDocument()
    expect(screen.getByText(/Luego \$999\.00 \+ IVA = \$1,158\.84 al mes/)).toBeInTheDocument()
  })
})

/**
 * Recorrido real de la fase 2 (3-dic, hallazgo A): con la versión 3 publicada (Promociones sólo en Premium), el alta seguía
 * diciendo en Pro «Lealtad, promociones y reservas» y, ya contratado, Promociones salía con candado «Premium».
 */
describe('🔴 con la versión del editor, cada viñeta sólo promete lo que su plan trae (planes editables, fase 2)', () => {
  type Servidor = Extract<OfertaDePlanes, { estado: 'servidor' }>
  const textos = (plan: 'PRO' | 'PREMIUM') => Array.from(tarjeta(plan).querySelectorAll('li')).map(li => li.textContent)
  const enVenta = { onSale: true, requiresCard: true, trialDays: 30, monthly: null, annual: null }
  const cotizacionDeLaVersion = (versionNumber: number): PlanQuote => ({
    ...cotizacion,
    oferta: {
      versionNumber,
      free: { displayName: 'Gratis' },
      planes: { PRO: { displayName: 'Pro', ...enVenta }, PREMIUM: { displayName: 'Premium', ...enVenta } },
    },
  })
  /** La v4 de los simulacros (Reservas en Gratis, Promociones en Premium) sin los códigos que se piden por plan. */
  const v4Sin = (pro: string[], premium: string[]): OfertaDePlanes => {
    const o = OFERTA_CON_LISTAS as Servidor
    return {
      ...o,
      PRO: { ...o.PRO!, features: o.PRO!.features!.filter(c => !pro.includes(c)) },
      PREMIUM: { ...o.PREMIUM!, features: o.PREMIUM!.features!.filter(c => !premium.includes(c)) },
    }
  }

  it('Promociones sube a Premium: Pro ya no la promete en ningún giro y dice lo que sí trae', () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    const esperado = {
      restaurante: [
        'Cobra con tarjeta y efectivo',
        'Mesas y usuarios ilimitados',
        'Corte de caja y conteo de efectivo',
        'Lealtad y reservas',
      ],
      comercio: ['Cobra con tarjeta y efectivo', 'Usuarios y cajas ilimitados', 'Corte de caja y conteo de efectivo', 'Lealtad'],
      servicios: ['Cobra con tarjeta y efectivo', 'Citas y reservas', 'Usuarios ilimitados', 'Lealtad'],
      generico: ['Cobra con tarjeta y efectivo', 'Usuarios ilimitados', 'Corte de caja y conteo de efectivo', 'Lealtad y reservas'],
    }
    for (const [beneficios, pro] of Object.entries(esperado)) {
      const { unmount } = pinta({ beneficios: beneficios as keyof typeof esperado, planQuote: cotizacionDeLaVersion(4) })
      expect(textos('PRO')).toEqual(pro)
      unmount()
    }
    pinta({ planQuote: cotizacionDeLaVersion(4) })
    expect(textos('PREMIUM')).toEqual([
      'Todo lo de Pro',
      'Facturación CFDI',
      'Inventario con recetas y costeo',
      'Delivery: Uber Eats, Rappi y DiDi',
    ])
  })

  it('una función que el plan deja de traer no se promete: «Mesas» sale de Pro y Delivery de todos los planes', () => {
    ofertaActual.valor = v4Sin(['TABLE_SERVICE'], ['DELIVERY_CHANNELS'])
    pinta({ planQuote: cotizacionDeLaVersion(4) })
    expect(textos('PRO')).toEqual([
      'Cobra con tarjeta y efectivo',
      'Usuarios ilimitados',
      'Corte de caja y conteo de efectivo',
      'Lealtad y reservas',
    ])
    expect(textos('PREMIUM')).toEqual(['Todo lo de Pro', 'Facturación CFDI', 'Inventario con recetas y costeo'])
  })

  it('el arqueo sale de Pro: la viñeta sigue prometiendo el corte de caja, que traen todos los planes (Codex r1)', () => {
    ofertaActual.valor = v4Sin(['CASH_RECONCILIATION'], [])
    for (const beneficios of ['restaurante', 'comercio', 'generico'] as const) {
      const { unmount } = pinta({ beneficios, planQuote: cotizacionDeLaVersion(4) })
      expect(textos('PRO')[2]).toBe('Corte de caja')
      unmount()
    }
  })

  it('con las listas de hoy publicadas como versión del editor, las viñetas quedan idénticas en los 4 giros', () => {
    for (const beneficios of ['restaurante', 'comercio', 'servicios', 'generico'] as const) {
      ofertaActual.valor = OFERTA_V1
      const hoy = pinta({ beneficios })
      const deHoy = { PRO: textos('PRO'), PREMIUM: textos('PREMIUM') }
      hoy.unmount()
      ofertaActual.valor = { ...(OFERTA_V1_CON_LISTAS as Servidor), offerVersion: 2 }
      const conVersion = pinta({ beneficios, planQuote: cotizacionDeLaVersion(2) })
      expect({ PRO: textos('PRO'), PREMIUM: textos('PREMIUM') }).toEqual(deHoy)
      conVersion.unmount()
    }
  })

  it('sin versión del editor, con otra versión vigente o sin la oferta cargada: las viñetas de siempre', () => {
    const deSiempre = [
      'Cobra con tarjeta y efectivo',
      'Mesas y usuarios ilimitados',
      'Corte de caja y conteo de efectivo',
      'Lealtad, promociones y reservas',
    ]
    const casos: [OfertaDePlanes, PlanQuote][] = [
      [OFERTA_CON_LISTAS, cotizacion],
      [OFERTA_CON_LISTAS, cotizacionDeLaVersion(3)],
      [OFERTA_CARGANDO, cotizacionDeLaVersion(4)],
    ]
    for (const [vigente, planQuote] of casos) {
      ofertaActual.valor = vigente
      const { unmount } = pinta({ planQuote })
      expect(textos('PRO')).toEqual(deSiempre)
      unmount()
    }
  })

  it('en inglés también dice sólo lo que queda', async () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    await i18n.changeLanguage('en')
    try {
      pinta({ planQuote: cotizacionDeLaVersion(4) })
      expect(textos('PRO')).toContain('Loyalty and reservations')
      expect(textos('PRO').join(' ')).not.toMatch(/promotions|plans\./)
    } finally {
      await i18n.changeLanguage('es')
    }
  })
})

describe('planes libres D2-3: los planes nuevos en el alta', () => {
  const precioBasico = { netCents: 49900, grossCents: 57884 }
  const basico = {
    id: 'BASICO_2',
    displayName: 'Básico',
    rango: 1,
    features: ['RESERVATIONS', 'LOYALTY_PROGRAM', 'CASH_RECONCILIATION', 'PROMOTIONS', 'CFDI', 'COMMISSIONS'],
    usuarios: 3,
    monthly: precioBasico,
    annual: precioBasico,
    requiresCard: false,
    trialDays: 30,
    camino: 'PRUEBA_LOCAL' as const,
  }
  const diario = {
    ...basico,
    id: 'DIARIO',
    displayName: 'Diario',
    rango: 4,
    features: ['CFDI'],
    usuarios: null,
    requiresCard: true,
    trialDays: 0,
    camino: 'COMPRA' as const,
  }
  const nombres = {
    RESERVATIONS: { es: 'Reservaciones' },
    LOYALTY_PROGRAM: { es: 'Lealtad' },
    CASH_RECONCILIATION: { es: 'Arqueo' },
    PROMOTIONS: { es: 'Promociones' },
    CFDI: { es: 'Facturas' },
    COMMISSIONS: { es: 'Comisiones' },
  }
  const orden = () => [...document.querySelectorAll<HTMLElement>('article[data-plan]')].map(a => a.dataset.plan)

  it('Básico va antes que Pro con su prueba, su precio del servidor y su tope; Enterprise baja a enlace', async () => {
    const onElegirNuevo = vi.fn()
    pinta({ planesNuevos: [basico, diario], orden: ['BASICO_2', 'PRO', 'PREMIUM', 'DIARIO'], onElegirNuevo, nombresDeFunciones: nombres })
    expect(orden()).toEqual(['BASICO_2', 'PRO', 'PREMIUM', 'DIARIO'])
    const b = document.querySelector<HTMLElement>('[data-plan="BASICO_2"]')!
    expect(within(b).getByRole('heading', { name: 'Básico' })).toBeInTheDocument()
    expect(within(b).getByText('30 días gratis, sin tarjeta')).toBeInTheDocument()
    expect(within(b).getByText(/Luego \$499\.00 \+ IVA = \$578\.84 al mes/)).toBeInTheDocument()
    expect(within(b).getByText('Hasta 3 usuarios')).toBeInTheDocument()
    expect(within(document.querySelector<HTMLElement>('[data-plan="DIARIO"]')!).getByText('Usuarios ilimitados')).toBeInTheDocument()
    expect(
      within(document.querySelector<HTMLElement>('[data-plan="DIARIO"]')!).getByText(/\$499\.00 \+ IVA = \$578\.84 al mes/),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-plan="ENTERPRISE"]')).toBeNull()
    expect(screen.getByRole('button', { name: /Habla con ventas/ })).toBeInTheDocument()
    await userEvent.click(within(b).getByRole('button', { name: 'Elegir Básico' }))
    expect(onElegirNuevo).toHaveBeenCalledWith(basico)
  })

  it('con «Anual» puesto, un plan nuevo dice cuánto cuesta su año y dónde se elige; el alta lo empieza por mes', () => {
    const conAnio = { ...basico, annual: { netCents: 499000, grossCents: 578840 } }
    const linea = /o \$4,990\.00 \+ IVA = \$5,788\.40 al año, desde «Tu plan»/
    const props = { orden: ['BASICO_2', 'PRO'], onElegirNuevo: vi.fn(), onPlazo: vi.fn() }
    const tarjetaBasico = () => within(document.querySelector<HTMLElement>('[data-plan="BASICO_2"]')!)
    const anual = pinta({ ...props, planesNuevos: [conAnio], plazo: 'annual' })
    expect(tarjetaBasico().getByText(/Luego \$499\.00 \+ IVA = \$578\.84 al mes/)).toBeInTheDocument()
    expect(tarjetaBasico().getByText(linea)).toBeInTheDocument()
    anual.unmount()
    // En «Mensual», y si el año no sale más barato que doce meses, la tarjeta de siempre.
    const mensual = pinta({ ...props, planesNuevos: [conAnio], plazo: 'monthly' })
    expect(tarjetaBasico().queryByText(/al año/)).toBeNull()
    mensual.unmount()
    pinta({ ...props, planesNuevos: [{ ...conAnio, annual: { netCents: 598800, grossCents: 694608 } }], plazo: 'annual' })
    expect(tarjetaBasico().queryByText(/al año/)).toBeNull()
  })

  it('sus viñetas: hasta 4 funciones, primero las destacadas del giro, y «y N funciones más»', () => {
    pinta({
      planesNuevos: [basico],
      orden: ['BASICO_2', 'PRO'],
      onElegirNuevo: vi.fn(),
      nombresDeFunciones: nombres,
      destacadas: ['CFDI', 'PROMOTIONS'],
    })
    const b = document.querySelector<HTMLElement>('[data-plan="BASICO_2"]')!
    const vinetas = within(b)
      .getAllByRole('listitem')
      .map(li => li.textContent)
    expect(vinetas).toEqual(['Facturas', 'Promociones', 'Reservaciones', 'Lealtad', 'y 2 funciones más'])
  })

  it('el plan de la liga lleva «Para ti» y va destacado; Pro pierde «Recomendado»', () => {
    pinta({ planesNuevos: [basico], orden: ['BASICO_2', 'PRO', 'PREMIUM'], deLaLiga: 'BASICO_2', onElegirNuevo: vi.fn() })
    expect(within(document.querySelector<HTMLElement>('[data-plan="BASICO_2"]')!).getByText('Para ti')).toBeInTheDocument()
    expect(screen.queryByText('Recomendado')).toBeNull()
    expect(document.querySelector('[data-plan="BASICO_2"]')!.className).toMatch(/border-2/)
    expect(tarjeta('PRO').className).not.toMatch(/border-2/)
  })

  it('un Pro oculto abierto por la liga lleva «Para ti»', () => {
    pinta({ planesNuevos: [basico], orden: ['BASICO_2', 'PRO'], deLaLiga: 'PRO', onElegirNuevo: vi.fn() })
    expect(within(tarjeta('PRO')).getByText('Para ti')).toBeInTheDocument()
  })

  it('el plan de la liga es la primera tarjeta también en celular con campaña, y sin planes nuevos', () => {
    celular.valor = true
    const conCampana = pinta({
      oferta: ofertaDe('PRO'),
      planesNuevos: [basico],
      orden: ['BASICO_2', 'PRO', 'PREMIUM'],
      deLaLiga: 'BASICO_2',
      onElegirNuevo: vi.fn(),
    })
    expect(orden()).toEqual(['BASICO_2', 'PRO', 'PREMIUM'])
    conCampana.unmount()
    pinta({ deLaLiga: 'PREMIUM' })
    expect(orden()).toEqual(['PREMIUM', 'PRO', 'ENTERPRISE'])
  })

  it('con un cobro en vuelo, también los planes nuevos quedan apagados', () => {
    pinta({ planesNuevos: [basico], orden: ['BASICO_2', 'PRO'], bloqueado: true, onElegirNuevo: vi.fn() })
    expect(
      within(document.querySelector<HTMLElement>('[data-plan="BASICO_2"]')!).getByRole('button', { name: 'Elegir Básico' }),
    ).toBeDisabled()
  })

  it('sin planes nuevos, las tarjetas de hoy (Pro, Premium y Enterprise)', () => {
    pinta({ planesNuevos: [], orden: [] })
    expect(orden()).toEqual(['PRO', 'PREMIUM', 'ENTERPRISE'])
  })
})
