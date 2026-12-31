// src/components/billing/FeatureGate.tsx
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useFeaturePrice } from '@/hooks/use-feature-price'
import { Button } from '@/components/ui/button'
import { getTierDef, type TierId } from '@/config/plan-catalog'
import { usePlanOffer, useNombreDelPlan } from '@/hooks/usePlanOffer'
import { sinIva } from '@/lib/sinIva'
import { fmtPesos } from '@/lib/fmtPesos'
import { cn } from '@/lib/utils'
import { planesLibres } from '@/services/planesLibres.service'
import { Lock } from 'lucide-react'

interface FeatureGateProps {
  /** Feature code that gates this content (e.g. 'CFDI'). */
  feature: string
  /** Override the advertised/required tier; defaults to the plan the SERVER lists (`usePlanQueAbre`). */
  requiredTier?: TierId
  /**
   * Este candado es un pedazo de una pantalla que se abrió por otra cosa: el cartel sale igual, pero verlo no cuenta como «quiso usarla».
   * No lo lleva la página o la pestaña que la persona eligió abrir, ni el candado que sale al prender algo.
   */
  sinToque?: boolean
  /** La pantalla ya sabe por el SERVIDOR si está cerrada (`useReportesAvanzados`): manda sobre lo que el panel sabe del plan. */
  cerrado?: boolean
  children: React.ReactNode
}

/**
 * Los PLANES se muestran «$999/mes + IVA» (`plan.plusIva`) porque su precio de catálogo es base.
 * Las funciones sueltas también se anuncian sin IVA («+ IVA»), aunque `syncFeaturesToStripe` cobra
 * `monthlyPrice` tal cual, con el IVA adentro. Una oferta que no es de lista sigue «IVA incluido».
 */
const fmtMxn = fmtPesos
// Dos decimales siempre en el suelto: $79 → «$68.10», nunca «$68.1».
const fmtMxn2 = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const ACCENT: Record<string, string> = {
  free: 'text-muted-foreground',
  pro: 'text-emerald-400',
  premium: 'text-amber-400',
  enterprise: 'text-slate-300',
}

/**
 * El contenido borroso y su cartel encima. 🔴 El cartel va EN el flujo, en la misma celda (E6a-fix F7, QA H2): el contenedor mide lo que el
 * más alto de los dos. Con el cartel `absolute`, un contenido bajo (una tarjeta de 78 px) cortaba el precio y el botón. `minmax(0,1fr)`:
 * una tabla ancha adentro no ensancha la columna (el cartel se saldría de la pantalla en el celular).
 * Arriba y pegado al bajar, no centrado: con un contenido largo quedaba a media página, fuera de la vista (hz:15ec4b14:D23). Por eso
 * `overflow-clip` y no `hidden`, que lo pegaría a este contenedor en vez de a la pantalla.
 */
function BorrosoConCartel({ cartel, children }: { cartel: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative grid grid-cols-[minmax(0,1fr)] overflow-clip rounded-2xl border border-input">
      {/* 🔴 `inert`: sin él, Tab y Enter abrían los botones borrosos (hz:1931f580:D1). React 18 no conoce la propiedad y va como texto
          vacío; en React 19 es `inert={true}` (con texto vacío la apaga). */}
      <div {...{ inert: '' }} aria-hidden className="pointer-events-none col-start-1 row-start-1 select-none opacity-50 blur-[5px]">
        {children}
      </div>
      {/* 🔴 `relative z-10` (E6a-fix2 C1): el borroso lleva `opacity-50`, que lo pinta en la capa de los posicionados; sin z propio, el texto
          borroso tapaba el cartel y su botón. */}
      <div className="relative z-10 col-start-1 row-start-1 grid items-start justify-items-center p-4">
        <div className="sticky top-4 w-full max-w-sm rounded-2xl border border-input bg-popover p-7 text-center shadow-2xl">{cartel}</div>
      </div>
    </div>
  )
}

/**
 * El SERVIDOR quitó la función de todos los planes: no se manda a contratar un plan que no la trae (Codex r7). Quien la pagó
 * suelta ya entró por la concesión; a los demás, escribirnos (o pedírsela al dueño).
 */
function FueraDeLosPlanes({ feature, texto, children }: { feature: string; texto: string; children: React.ReactNode }) {
  const { t } = useTranslation('billing')
  const { canPurchase } = useFeaturePrice(feature, { enabled: false })
  return (
    <BorrosoConCartel
      cartel={
        <>
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-muted text-muted-foreground">
            <Lock className="h-6 w-6" />
          </div>
          <p className="mx-auto mb-3 max-w-[30ch] text-sm text-muted-foreground">{texto}</p>
          {canPurchase ? (
            <a
              className="text-xs underline underline-offset-2 hover:text-foreground"
              href={`mailto:hola@avoqado.io?subject=${encodeURIComponent(t('featureGate.aloneContactSubject', { feature }))}`}
            >
              {t('featureGate.aloneContact')}
            </a>
          ) : (
            <p className="mb-1 text-xs text-muted-foreground">{t('featureGate.askOwner')}</p>
          )}
        </>
      }
    >
      {children}
    </BorrosoConCartel>
  )
}

export function FeatureGate({ feature, requiredTier, sinToque, cerrado, children }: FeatureGateProps) {
  const { t } = useTranslation('billing')
  const { fullBasePath, venueId } = useCurrentVenue()
  const navigate = useNavigate()
  // Tier-aware access (gates normal venues by plan tier — unlike canFeature which is white-label-only).
  const { hasAccess: loTraeElPlan, requiredTier: tierDelCatalogo, requiredPlan } = useTierFeatureAccess(feature, requiredTier)
  const hasAccess = cerrado === undefined ? loTraeElPlan : !cerrado
  // Planes libres: el plan que abre la función (Básico, por ejemplo) manda sobre el tier, que sólo pone el ícono y el color.
  const tierId: TierId | null = !requiredPlan
    ? tierDelCatalogo
    : requiredPlan.id === 'FREE'
      ? 'FREE'
      : tierDelCatalogo && tierDelCatalogo !== 'FREE'
        ? tierDelCatalogo
        : 'PRO'
  // Sólo se pide el precio cuando el cartel se va a dibujar (`!hasAccess`).
  const { price: precioSuelto, ivaAparte, canSeePrices, canPurchase } = useFeaturePrice(feature, { enabled: !hasAccess })
  // B4: el nombre y el precio del plan salen de la oferta vigente del SERVIDOR; sin ella (cargando / sin dato) no hay línea de precio.
  const oferta = usePlanOffer({ enabled: !hasAccess })
  // Sin plan que la traiga (`null`), el nombre no se pinta: el hook sólo necesita un nivel válido.
  const nombreDelTier = useNombreDelPlan(tierId ?? 'PRO', { enabled: !hasAccess })
  // Planes libres: el precio sale de la lista `planes` de la oferta pública. Sólo una lista válida que ya no lo trae dice «fuera de
  // venta»; cargando, sin dato o sin la lista (SERVIDOR anterior), ni precio ni «fuera de venta» (Codex D1 plan r1 #5).
  const listaDePlanes = requiredPlan && oferta.estado === 'servidor' ? oferta.planes : undefined
  const planEnLaLista = listaDePlanes?.find(p => p.id === requiredPlan?.id)
  // Codex D1 código r1 #3: el nombre sale de la MISMA lista que el precio; `/plan-tier` sólo si la lista no lo trae.
  const tierName = planEnLaLista?.displayName ?? requiredPlan?.nombre ?? nombreDelTier

  // Planes libres D5: el SERVIDOR sugiere «Sube a <plan>» a quien quiso usar algo cerrado; se entera aquí. Si falla, nadie lo nota.
  const avisarElToque = !sinToque && !hasAccess && canSeePrices && !!requiredPlan && requiredPlan.id !== 'FREE'
  useEffect(() => {
    if (avisarElToque && venueId) planesLibres.toqueCerrado(venueId, feature).catch(() => undefined)
  }, [avisarElToque, venueId, feature])

  if (hasAccess) return <>{children}</>
  // Sin plan que la traiga, o con Gratis (no hay a qué «mejorar»: la foto del acceso aún no la trae), sin invitar a un plan.
  if (tierId === null || tierId === 'FREE')
    return (
      <FueraDeLosPlanes
        feature={feature}
        texto={tierId === null ? t('featureGate.notInPlans') : t('featureGate.bodyNotOnSale', { tier: tierName })}
      >
        {children}
      </FueraDeLosPlanes>
    )

  const def = getTierDef(tierId)
  const Icon = def.icon
  const planDePago = tierId === 'PRO' || tierId === 'PREMIUM' ? tierId : null
  const ofertaDelPlan = planDePago && oferta.estado === 'servidor' ? oferta[planDePago] : null
  // Sólo un 200 puede decir que el plan no se vende hoy: ni precio ni botón para contratarlo (r2 #8).
  const planFueraDeVenta = requiredPlan
    ? listaDePlanes !== undefined && (planEnLaLista === undefined || planEnLaLista.monthly === null)
    : ofertaDelPlan?.onSale === false
  const precioDelPlan = requiredPlan
    ? planEnLaLista?.monthly
      ? planEnLaLista.monthly.netCents / 100
      : null
    : ofertaDelPlan && ofertaDelPlan.onSale
      ? ofertaDelPlan.monthly.netCents / 100
      : null

  return (
    <BorrosoConCartel
      cartel={
        <>
          <div className={cn('mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-amber-400/15', ACCENT[def.accent])}>
            <Icon className="h-6 w-6" />
          </div>
          <p className={cn('text-[11px] font-bold uppercase tracking-wide', ACCENT[def.accent])}>
            {t('featureGate.tierTag', { tier: tierName })}
          </p>
          {/* Con el plan fuera de venta no se invita a «mejorar»: se contrata con nosotros (hz:83dff21c:D1). Sin permiso de contratar,
              la frase de siempre y abajo «pídesela al dueño». */}
          <p className="mx-auto mb-3 mt-3 max-w-[30ch] text-sm text-muted-foreground">
            {t(planFueraDeVenta && canPurchase ? 'featureGate.bodyNotOnSale' : 'featureGate.body', { tier: tierName })}
          </p>
          {/* 🔴 Los precios y el botón sólo para quien puede contratar. A los demás se les dice a
              quién pedírselo — nunca se esconde la pantalla ni se les manda a un 403. */}
          {canSeePrices ? (
            <>
              <div className="mb-5 space-y-1">
                {precioDelPlan != null && (
                  <p className="text-sm font-medium">{t('featureGate.planPrice', { tier: tierName, price: fmtMxn(precioDelPlan) })}</p>
                )}
                {planFueraDeVenta && <p className="text-sm font-medium">{t('featureGate.includedIn', { tier: tierName })}</p>}
                {precioSuelto != null && (
                  <p className="text-xs text-muted-foreground">
                    <span>
                      {ivaAparte
                        ? t('featureGate.alonePrice', { price: fmtMxn2(sinIva(precioSuelto)) })
                        : t('featureGate.alonePriceIvaIncluido', { price: fmtMxn2(precioSuelto) })}
                    </span>
                    {/* 🔴 La compra suelta está CERRADA por ahora (founder, 21-sep, opción A): se contrata con
                        nuestro equipo. Sólo quien puede contratar ve el enlace; a los demás, «pídesela al dueño». */}
                    {canPurchase && (
                      <>
                        {' · '}
                        <a
                          className="underline underline-offset-2 hover:text-foreground"
                          href={`mailto:hola@avoqado.io?subject=${encodeURIComponent(t('featureGate.aloneContactSubject', { feature }))}`}
                        >
                          {t('featureGate.aloneContact')}
                        </a>
                      </>
                    )}
                  </p>
                )}
              </div>
              {/* Ver precios (`read`) no es poder comprar (`manage`): sin el segundo, a quién pedírselo. */}
              {planFueraDeVenta ? (
                // El contacto con ventas que ya existe (la función suelta); sin botón para contratar un plan que no se vende.
                canPurchase && precioSuelto == null ? (
                  <a
                    className="text-xs underline underline-offset-2 hover:text-foreground"
                    href={`mailto:hola@avoqado.io?subject=${encodeURIComponent(t('featureGate.aloneContactSubject', { feature }))}`}
                  >
                    {t('featureGate.aloneContact')}
                  </a>
                ) : !canPurchase ? (
                  <p className="mb-1 text-xs text-muted-foreground">{t('featureGate.askOwner')}</p>
                ) : null
              ) : canPurchase ? (
                <Button className="cursor-pointer gap-2" onClick={() => navigate(`${fullBasePath}/settings/billing/subscriptions`)}>
                  <Icon className="h-4 w-4" />
                  {t('featureGate.upgrade', { tier: tierName })}
                </Button>
              ) : (
                <p className="mb-1 text-xs text-muted-foreground">{t('featureGate.askOwner')}</p>
              )}
            </>
          ) : (
            <p className="mb-1 mt-4 text-xs text-muted-foreground">{t('featureGate.askOwner')}</p>
          )}
        </>
      }
    >
      {children}
    </BorrosoConCartel>
  )
}
