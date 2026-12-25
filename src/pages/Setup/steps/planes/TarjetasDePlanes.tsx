import { Check } from 'lucide-react'
import { Fragment, useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { BasicPlanCard } from '@/components/billing/BasicPlanCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { salesWhatsAppLink, TIER_ORDER } from '@/config/plan-catalog'
import { useIsMobile } from '@/hooks/use-mobile'
import { listasDelEditor, usePlanDeFuncion, usePlanOffer } from '@/hooks/usePlanOffer'
import { cn } from '@/lib/utils'
import type { PublicBasicPlan } from '@/services/hybridBilling.service'

import type { LaunchOfferView, PlanQuote } from '../../launchOffer.types'
import { formatMXN } from '../../offer/formatMXN'
import { textoDePrecio } from '../../offer/textoDePrecio'
import type { PlanNuevo } from './planesDelAlta'

type Plan = 'PRO' | 'PREMIUM' | 'ENTERPRISE'

/** Qué viñetas llevan Pro y Premium según el giro. 'restaurante' = las de siempre (`plans.benefits.pro.*`). */
export type JuegoDeBeneficios = 'restaurante' | 'comercio' | 'servicios' | 'generico'

// Nombres de marca: son iguales en español e inglés (como `billing.plan.tiers.*.name`).
const NOMBRE: Record<Plan, string> = { PRO: 'Pro', PREMIUM: 'Premium', ENTERPRISE: 'Enterprise' }
const ORDEN: Plan[] = ['PRO', 'PREMIUM', 'ENTERPRISE']

/** Una parte de una viñeta: la función que nombra (`null`: no depende del plan) y su palabra en `plans.benefitParts`. */
type Parte = { code: string | null; palabra?: string }
const LEALTAD: Parte = { code: 'LOYALTY_PROGRAM', palabra: 'loyalty' }
const PROMOCIONES: Parte = { code: 'PROMOTIONS', palabra: 'promotions' }
const RESERVAS: Parte = { code: 'RESERVATIONS', palabra: 'reservations' }
// El corte de caja lo traen todos los planes; sólo el arqueo (contado contra esperado) depende del plan (Codex r1).
const CAJA: Parte[] = [
  { code: null, palabra: 'cashCut' },
  { code: 'CASH_RECONCILIATION', palabra: 'cashCount' },
]
const solo = (code: string): Parte[] => [{ code }]
/**
 * Qué funciones nombra cada viñeta, por giro, plan y número. Con una versión del editor, una viñeta sólo promete lo que su plan
 * trae en la vigente: si le falta una parte dice lo que queda («Lealtad y reservas»), y si no le queda nada no sale (recorrido
 * real de la fase 2, 3-dic: con Promociones en Premium, Pro seguía diciendo «promociones»). Una viñeta sin entrada no nombra
 * funciones del editor.
 */
const PARTES: Record<JuegoDeBeneficios, Record<'pro' | 'premium', Partial<Record<number, Parte[]>>>> = {
  restaurante: {
    pro: {
      2: [{ code: 'TABLE_SERVICE' }, { code: null, palabra: 'unlimitedUsers' }],
      3: CAJA,
      4: [LEALTAD, PROMOCIONES, RESERVAS],
    },
    premium: { 2: solo('CFDI'), 3: solo('INVENTORY_TRACKING'), 4: solo('DELIVERY_CHANNELS') },
  },
  comercio: {
    pro: { 3: CAJA, 4: [LEALTAD, PROMOCIONES] },
    premium: { 2: solo('CFDI'), 3: solo('INVENTORY_TRACKING'), 4: solo('AUTO_REORDER') },
  },
  servicios: {
    pro: { 2: solo('RESERVATIONS'), 4: [LEALTAD, PROMOCIONES] },
    premium: { 2: solo('CFDI'), 3: solo('COMMISSIONS'), 4: solo('ATTENDANCE_TRACKING') },
  },
  generico: {
    pro: { 3: CAJA, 4: [LEALTAD, PROMOCIONES, RESERVAS] },
    premium: { 2: solo('CFDI'), 3: solo('INVENTORY_TRACKING'), 4: solo('COMMISSIONS') },
  },
}

// Mismo texto que usaba `PlanStep` al tocar Enterprise: la conversación de ventas es en español.
const TEXTO_ENTERPRISE = 'Hola, me interesa el plan Enterprise de Avoqado para mi negocio.'

interface TarjetaProps {
  /** Pro, Premium, Enterprise o el id de un plan nuevo (planes libres D2). */
  plan: string
  /** El renglón de abajo del nombre; sin él, el de siempre (`plans.<plan>Tagline`). */
  lema?: string
  /** El nombre que lleva el título: el de la versión del editor, o el de marca de siempre. */
  nombre: string
  etiqueta?: string
  destacada: boolean
  precio: ReactNode
  puntos: string[]
  boton: string
  bloqueado: boolean
  onClick: () => void
}

function Tarjeta({ plan, lema, nombre, etiqueta, destacada, precio, puntos, boton, bloqueado, onClick }: TarjetaProps) {
  const { t } = useTranslation('setup')
  const idTitulo = useId()
  const clave = plan.toLowerCase()

  return (
    <article
      data-plan={plan}
      aria-labelledby={idTitulo}
      className={cn(
        'flex flex-col gap-4 rounded-xl bg-card p-6 text-card-foreground',
        destacada ? 'border-2 border-primary shadow-md' : 'border border-border',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={idTitulo} className="text-xl font-semibold">
          {nombre}
        </h2>
        {etiqueta && <Badge>{etiqueta}</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">{lema ?? t(`plans.${clave}Tagline`)}</p>
      <div className="flex flex-col gap-1">{precio}</div>
      <ul className="flex flex-1 flex-col gap-2 text-sm">
        {puntos.map((texto, i) => (
          <li key={i} className="flex items-start gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{texto}</span>
          </li>
        ))}
      </ul>
      <Button variant={destacada ? 'default' : 'outline'} disabled={bloqueado} onClick={onClick} data-tour={`setup-plan-elegir-${clave}`}>
        {boton}
      </Button>
    </article>
  )
}

interface TarjetasDePlanesProps {
  /** Campaña disponible del anuncio; sin ella, las tarjetas van en modo estándar (prueba de 30 días). */
  oferta: LaunchOfferView | null
  planQuote: PlanQuote | null | undefined
  /** Hay un cobro sin cerrar: ningún botón elige plan ni abre ventas. */
  bloqueado: boolean
  onElegir: (tier: 'PRO' | 'PREMIUM') => void
  /** Viñetas de Pro y Premium según el giro; las de la campaña (`oferta.copy.bullets`) siguen ganando. */
  beneficios: JuegoDeBeneficios
  /** El Plan Básico a la venta: su tarjeta va justo a la izquierda de Pro. Sin él, las 3 tarjetas de siempre. */
  planBasico?: PublicBasicPlan | null
  /** El Básico llega recomendado (`hybridOffer=plan-basico`): queda marcado y Pro pierde su «Recomendado». */
  basicoRecomendado?: boolean
  onElegirBasico?: () => void
  /** El plazo de la prueba SIN tarjeta. Con `onPlazo` se pinta el interruptor Mensual/Anual. */
  plazo?: 'monthly' | 'annual'
  onPlazo?: (plazo: 'monthly' | 'annual') => void
  /**
   * Planes libres D2: los planes nuevos de la v2 que cobra (`planesDelAlta`), en `orden` (junto a Pro y Premium), y el que abrió la
   * liga («Para ti»). Sin ellos, las tarjetas de hoy.
   */
  planesNuevos?: PlanNuevo[]
  orden?: string[]
  deLaLiga?: string | null
  onElegirNuevo?: (plan: PlanNuevo) => void
  /** Nombres de las funciones (`featureNames` de la oferta pública) y las destacadas del giro, para las viñetas de un plan nuevo. */
  nombresDeFunciones?: Record<string, { es?: string; en?: string; fr?: string }>
  destacadas?: string[]
}

/** Cuántas funciones nombra la tarjeta de un plan nuevo; el resto va en «y N más» (la tabla completa está en «Comparar planes»). */
const VINETAS_DE_UN_PLAN_NUEVO = 4

/**
 * Las 3 tarjetas del paso de planes del alta: Pro, Premium y Enterprise, o Básico, Pro y Premium con
 * Enterprise como enlace debajo.
 *
 * 🔴 Sólo formatea centavos que ya vienen del servidor (`formatMXN` / `textoDePrecio`): no suma ni
 * deriva ningún monto. Si falta la cotización, la línea «Luego …» no se pinta en vez de inventarse.
 * Con la versión del editor (`planQuote.oferta`) los días, la tarjeta y el precio son los de esa versión.
 */
export function TarjetasDePlanes({
  oferta,
  planQuote,
  bloqueado,
  onElegir,
  beneficios,
  planBasico,
  basicoRecomendado = false,
  onElegirBasico,
  plazo = 'monthly',
  onPlazo,
  planesNuevos = [],
  orden: ordenDeLosPlanes,
  deLaLiga = null,
  onElegirNuevo,
  nombresDeFunciones,
  destacadas = [],
}: TarjetasDePlanesProps) {
  const { t, i18n } = useTranslation('setup')
  const esCelular = useIsMobile()
  const prefijoDeBeneficios = beneficios === 'restaurante' ? 'plans.benefits' : `plans.benefits.${beneficios}`

  // Planes editables (B2): con una versión del editor, cada plan dice SU prueba y SU precio, y uno fuera de venta no tiene
  // tarjeta. Sin ella (`planQuote.oferta` ausente), las tarjetas de hoy.
  const ofertaDelAlta = planQuote?.oferta ?? null
  // Las viñetas se recortan con las listas de la vigente sólo si es la MISMA versión que la cotización (como `PlanStep`);
  // con otra versión o sin la oferta cargada, las de siempre.
  const vigente = usePlanOffer()
  const tierDeVigente = usePlanDeFuncion()
  const tierDe =
    ofertaDelAlta && vigente.estado === 'servidor' && vigente.offerVersion === ofertaDelAlta.versionNumber && listasDelEditor(vigente)
      ? tierDeVigente
      : null
  const loTrae = (code: string, plan: Plan) => {
    const desde = tierDe?.(code)
    return desde != null && TIER_ORDER.indexOf(plan) >= TIER_ORDER.indexOf(desde)
  }
  const nombreDelPlan = (plan: Plan) => (plan === 'ENTERPRISE' ? undefined : ofertaDelAlta?.planes[plan]?.displayName) ?? NOMBRE[plan]
  const puntosDelPlan = (plan: Plan) => {
    const anterior = plan === 'ENTERPRISE' ? 'PREMIUM' : plan === 'PREMIUM' ? 'PRO' : undefined
    const prefijo = plan === 'ENTERPRISE' ? 'plans.benefits' : prefijoDeBeneficios
    const puntos = anterior && ofertaDelAlta?.planes[anterior]?.onSale === false ? [2, 3, 4] : [1, 2, 3, 4]
    return puntos.flatMap(n => {
      const texto = t(`${prefijo}.${plan.toLowerCase()}.${n}`, { plan: anterior && nombreDelPlan(anterior) })
      const partes = tierDe && plan !== 'ENTERPRISE' ? PARTES[beneficios][plan === 'PRO' ? 'pro' : 'premium'][n] : undefined
      const quedan = partes?.filter(p => p.code === null || loTrae(p.code, plan))
      if (!partes || !quedan || quedan.length === partes.length) return [texto]
      if (quedan.length === 0) return []
      const lista = new Intl.ListFormat(i18n.resolvedLanguage ?? i18n.language, { type: 'conjunction' }).format(
        quedan.map(p => t(`plans.benefitParts.${p.palabra}`)),
      )
      return [lista.charAt(0).toLocaleUpperCase() + lista.slice(1)]
    })
  }
  // La tarjeta de la campaña (Pro o Premium) lleva la oferta y el botón fuerte; sin campaña es Pro. La de la liga gana a las dos.
  const planDestacado: string = deLaLiga ?? oferta?.planTier ?? 'PRO'
  const hayNuevos = planesNuevos.length > 0
  // Con el Básico (o con planes nuevos), Enterprise deja su lugar y baja a un enlace (founder, 18-nov, «A»).
  const enterpriseEnEnlace = !!planBasico || hayNuevos
  const planes = (enterpriseEnEnlace ? ORDEN.filter(p => p !== 'ENTERPRISE') : ORDEN).filter(
    p => p === 'ENTERPRISE' || !ofertaDelAlta || ofertaDelAlta.planes[p]?.onSale === true,
  )
  const nuevoDe = (id: string) => planesNuevos.find(p => p.id === id)
  // Planes libres D2: con planes nuevos, el orden de `planesDelAlta`; Pro y Premium sólo si esta pantalla los vende.
  const todos: string[] =
    hayNuevos && ordenDeLosPlanes?.length ? ordenDeLosPlanes.filter(id => !!nuevoDe(id) || planes.includes(id as Plan)) : planes
  // La de la liga, primero. Sin ella, en celular (van apiladas) la de la campaña; en computadora el orden no cambia.
  const primera = deLaLiga ?? (esCelular ? oferta?.planTier : undefined)
  const orden = primera && todos.includes(primera) ? [primera, ...todos.filter(p => p !== primera)] : todos
  const idioma = (i18n.resolvedLanguage ?? i18n.language ?? 'es').slice(0, 2) as 'es' | 'en'
  const nombreDeFuncion = (code: string) =>
    nombresDeFunciones?.[code]?.[idioma] ??
    nombresDeFunciones?.[code]?.es ??
    t(`billing:hybrid.featureNames.${code}`, { defaultValue: code })
  const puntosDeUnPlanNuevo = (p: PlanNuevo) => {
    const enOrden = [...destacadas.filter(c => p.features.includes(c)), ...p.features.filter(c => !destacadas.includes(c))]
    const puntos = enOrden.slice(0, VINETAS_DE_UN_PLAN_NUEVO).map(nombreDeFuncion)
    const resto = enOrden.length - puntos.length
    return resto > 0 ? [...puntos, t('plans.moreFeatures', { count: resto })] : puntos
  }
  const abrirVentas = () => window.open(salesWhatsAppLink(TEXTO_ENTERPRISE), '_blank', 'noopener,noreferrer')

  return (
    <div className="flex flex-col items-center gap-3">
      {onPlazo && (
        // El mismo control segmentado del selector de planes (`PlanPicker`).
        <div
          role="group"
          aria-label={t('plans.intervalLabel')}
          data-tour="setup-plan-interval"
          className="mb-3 inline-flex rounded-full border border-input bg-muted/60 p-1"
        >
          {(['monthly', 'annual'] as const).map(valor => (
            <button
              key={valor}
              type="button"
              aria-pressed={plazo === valor}
              disabled={bloqueado}
              onClick={() => onPlazo(valor)}
              className={cn(
                'cursor-pointer rounded-full px-4 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                plazo === valor ? 'bg-foreground text-background' : 'text-muted-foreground',
              )}
            >
              {t(valor === 'monthly' ? 'plans.intervalMonthly' : 'plans.intervalAnnual')}
            </button>
          ))}
        </div>
      )}
      <div className="grid w-full grid-cols-1 gap-4 lg:grid-cols-3">
        {orden.map(id => {
          const nuevo = nuevoDe(id)
          if (nuevo) {
            const mensual = nuevo.monthly!
            const precioMensual = textoDePrecio(t, mensual.grossCents, mensual.netCents)
            return (
              <Tarjeta
                key={id}
                plan={id}
                nombre={nuevo.displayName}
                lema={nuevo.usuarios == null ? t('plans.newPlanUnlimitedUsers') : t('plans.newPlanUsers', { count: nuevo.usuarios })}
                etiqueta={id === deLaLiga ? t('plans.forYou') : undefined}
                destacada={id === planDestacado}
                precio={
                  nuevo.camino === 'PRUEBA_LOCAL' ? (
                    <>
                      <p className="text-2xl font-semibold">{t('plans.trialNoCardPrice', { count: nuevo.trialDays ?? 0 })}</p>
                      <p className="text-sm text-muted-foreground">{t('plans.thenPerMonth', { price: precioMensual })}</p>
                      {/* Un plan nuevo siempre empieza por mes (L8): con «Anual» puesto sólo se dice su año y dónde se elige. */}
                      {plazo === 'annual' && nuevo.annual && nuevo.annual.grossCents < mensual.grossCents * 12 && (
                        <p className="text-sm text-muted-foreground">
                          {t('plans.yearFromYourPlan', { price: textoDePrecio(t, nuevo.annual.grossCents, nuevo.annual.netCents) })}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-2xl font-semibold">{t('offer.pricePerMonth', { price: precioMensual })}</p>
                  )
                }
                puntos={puntosDeUnPlanNuevo(nuevo)}
                boton={t('plans.choosePlan', { plan: nuevo.displayName })}
                bloqueado={bloqueado || !onElegirNuevo}
                onClick={() => onElegirNuevo?.(nuevo)}
              />
            )
          }
          const plan = id as Plan
          const destacada = plan === planDestacado && !basicoRecomendado
          const basico =
            plan === 'PRO' && planBasico ? (
              <BasicPlanCard
                key="BASICO"
                plan={planBasico}
                selected={basicoRecomendado}
                disabled={bloqueado}
                onSelect={() => onElegirBasico?.()}
                // Como las demás tarjetas del alta corta: se elige con su botón «Elegir».
                actionLabel={t('plans.chooseBasic', { plan: planBasico.name })}
              />
            ) : null

          if (plan === 'ENTERPRISE') {
            return (
              <Tarjeta
                key={plan}
                plan={plan}
                nombre={nombreDelPlan(plan)}
                destacada={false}
                precio={
                  <>
                    <p className="text-2xl font-semibold">{t('plans.enterprisePrice')}</p>
                    <p className="text-sm text-muted-foreground">{t('plans.enterpriseSub')}</p>
                  </>
                }
                puntos={puntosDelPlan(plan)}
                boton={t('plans.talkToSales')}
                bloqueado={bloqueado}
                onClick={abrirVentas}
              />
            )
          }

          const esLaOferta = oferta?.planTier === plan
          const tier = planQuote?.tiers?.[plan]
          const cotizado = ofertaDelAlta?.planes[plan]
          const mensual = cotizado?.monthly
          // B4: con una versión del editor el nombre sale de ELLA (el mismo que el precio); sin ella, el de marca de siempre.
          const nombre = nombreDelPlan(plan)

          const tarjetaDelPlan = (
            <Tarjeta
              key={plan}
              plan={plan}
              nombre={nombre}
              etiqueta={
                plan === deLaLiga
                  ? t('plans.forYou')
                  : esLaOferta
                    ? t('plans.yourOffer')
                    : !oferta && plan === 'PRO' && !basicoRecomendado && !deLaLiga
                      ? t('plans.recommended')
                      : undefined
              }
              destacada={destacada}
              precio={
                esLaOferta ? (
                  <>
                    <p className="text-2xl font-semibold">
                      {t('plans.offerPrice', { price: formatMXN(oferta.promo.monthlyCents), count: oferta.promo.months })}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t('plans.offerRenewal', { price: textoDePrecio(t, oferta.renewal.monthlyCents, oferta.renewal.subtotalCents) })}
                    </p>
                  </>
                ) : cotizado ? (
                  // La versión del editor: sin tarjeta, con tarjeta y días, o se paga hoy (0 días). Todo sale de su opción mensual.
                  <>
                    <p className="text-2xl font-semibold">
                      {!cotizado.requiresCard
                        ? t('plans.trialNoCardPrice', { count: cotizado.trialDays })
                        : cotizado.trialDays > 0
                          ? t('plans.trialPriceDays', { count: cotizado.trialDays })
                          : mensual
                            ? t('offer.pricePerMonth', { price: textoDePrecio(t, mensual.precioCents, mensual.netCents) })
                            : null}
                      {oferta && <span className="text-sm font-normal text-muted-foreground"> · {t('plans.withoutOffer')}</span>}
                    </p>
                    {mensual &&
                      (plazo === 'annual' && !cotizado.requiresCard && cotizado.annual ? (
                        // La prueba nacerá anual: el total del año y, debajo, el mensual para comparar. Con tarjeta este alta
                        // cobra por mes, así que ahí no se ofrece.
                        <>
                          <p className="text-sm text-muted-foreground">
                            {t('plans.thenPerYear', { price: textoDePrecio(t, cotizado.annual.precioCents, cotizado.annual.netCents) })}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {t('plans.orPerMonth', { price: textoDePrecio(t, mensual.precioCents, mensual.netCents) })}
                          </p>
                        </>
                      ) : (
                        (!cotizado.requiresCard || cotizado.trialDays > 0) && (
                          <p className="text-sm text-muted-foreground">
                            {t('plans.thenPerMonth', { price: textoDePrecio(t, mensual.precioCents, mensual.netCents) })}
                          </p>
                        )
                      ))}
                  </>
                ) : (
                  <>
                    <p className="text-2xl font-semibold">
                      {t('plans.trialPrice')}
                      {oferta && <span className="text-sm font-normal text-muted-foreground"> · {t('plans.withoutOffer')}</span>}
                    </p>
                    {tier && (
                      <p className="text-sm text-muted-foreground">
                        {t('plans.thenPerMonth', { price: textoDePrecio(t, tier.monthlyCents, tier.monthlyNetCents) })}
                      </p>
                    )}
                  </>
                )
              }
              puntos={esLaOferta && oferta.copy.bullets.length > 0 ? oferta.copy.bullets : puntosDelPlan(plan)}
              boton={
                esLaOferta
                  ? t('plans.chooseOffer', { plan: oferta.planName, price: formatMXN(oferta.promo.monthlyCents) })
                  : cotizado
                    ? t('plans.choosePlan', { plan: nombre })
                    : t(plan === 'PRO' ? 'plans.choosePro' : 'plans.choosePremium')
              }
              bloqueado={bloqueado}
              onClick={() => onElegir(plan)}
            />
          )
          // Fragment con llave: la tarjeta de Pro no se remonta cuando el Básico llega (un clic en vuelo se perdería).
          return (
            <Fragment key={plan}>
              {basico}
              {tarjetaDelPlan}
            </Fragment>
          )
        })}
      </div>
      {enterpriseEnEnlace && (
        <Button variant="link" size="sm" disabled={bloqueado} onClick={abrirVentas} data-tour="offer-enterprise-link">
          {t('plans.enterpriseLink')}
        </Button>
      )}
    </div>
  )
}
