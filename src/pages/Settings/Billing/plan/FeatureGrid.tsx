// src/pages/Settings/Billing/plan/FeatureGrid.tsx
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react'
import { FUNCIONES_PROXIMAMENTE } from '@/config/plan-comparison'
import { sinIva, esPrecioDeLista } from '@/lib/sinIva'
import { cn } from '@/lib/utils'
import type { FeatureGridEntry, FeatureGridOffer } from '@/services/hybridBilling.service'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { featureIcon } from './featureIcons'
import { MAX_OFFERS, TIER_RANK, chosenOffer, type GridMode, type PlanTarget } from './planActions'
import { useNombresDelPlan } from '@/hooks/usePlanOffer'

const CATEGORY_ORDER = ['sell', 'customers', 'inventory', 'money', 'team', 'ai', 'custom'] as const

export interface FeatureGridProps {
  entries: FeatureGridEntry[]
  purchasesEnabled: boolean
  mode: GridMode
  marked: string[]
  isMarkable: (entry: FeatureGridEntry) => boolean
  onToggle: (featureCode: string) => void
  onPickTier: (tier: 'PRO' | 'PREMIUM') => void
  canManage: boolean
  /** The plan the row has selected: a function above it jumps to the plan that includes it. */
  target: PlanTarget
  /** Functions the owner chose at list price: the tile shows the offer the summary and the quote carry. */
  preferList?: string[]
  /**
   * Planes libres, en la ventana de compra: `entries` trae sólo lo que se puede agregar, así que no hay conteo ni etiqueta de plan (el
   * tier no vale con planes editables). `renglones` = todo lo que lleva el carrito (para el tope); `motivo` = por qué una no se marca.
   */
  soloAgregar?: { renglones: number; motivo: (entry: FeatureGridEntry) => string | null }
}

/** All 40 functions at once, by area (the founder's choice, Odoo-style): nothing hidden, nothing paged. */
export function FeatureGrid({
  entries: todas,
  purchasesEnabled,
  mode,
  marked,
  isMarkable,
  onToggle,
  onPickTier,
  canManage,
  target,
  preferList,
  soloAgregar,
}: FeatureGridProps) {
  // Legacy: el plan lo sigue trayendo, pero ya no se enseña (founder, 29-sep-2026: docs/agentes/legacy.md).
  const entries = todas.filter(entry => entry.featureCode !== 'CHATBOT')
  const { t, i18n } = useTranslation('billing')
  const tierName = useNombresDelPlan()
  const { formatDate } = useVenueDateTime()
  const lang = (['es', 'en', 'fr'] as const).find(code => i18n.language.startsWith(code)) ?? 'es'
  const money = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(value)
  const name = (entry: FeatureGridEntry) =>
    entry.featureCode ? t(`hybrid.featureNames.${entry.featureCode}`, { defaultValue: entry.names[lang] }) : entry.names[lang]
  const full = (soloAgregar?.renglones ?? marked.length) >= MAX_OFFERS
  // How long a promotional price lasts (spec §5): «Por 3 meses; luego $599», «Mientras la conserves». A promotion with no
  // list under it says it too, as the summary does; the same price forever is a promotion only below a list.
  // Without its cycles (or the price it renews to) a term cannot be said (never a raw key): no line, as in the summary.
  const condition = (offer: FeatureGridOffer, listPrice: number | null) => {
    const renewsTo = offer.renewalPrice ?? listPrice
    if (offer.renewal === 'SAME_PRICE') return listPrice != null ? t('plan.grid.promoForever') : null
    if (!offer.promotionCycles) return null
    if (offer.renewal === 'END') return t('plan.selection.promoEnd', { count: offer.promotionCycles })
    return renewsTo != null ? t('plan.selection.promo', { count: offer.promotionCycles, price: money(renewsTo) }) : null
  }
  // En la ventana de compra la entrada ya está arriba: aquí sólo se dice si las compras están cerradas.
  const intro = soloAgregar
    ? purchasesEnabled
      ? null
      : 'plan.grid.closedAdd'
    : !purchasesEnabled
      ? 'plan.grid.introClosed'
      : mode === 'DROP'
        ? 'plan.grid.introDrop'
        : 'plan.grid.intro'

  const proximamente = (entry: FeatureGridEntry) => !!entry.featureCode && FUNCIONES_PROXIMAMENTE.includes(entry.featureCode)

  const status = (entry: FeatureGridEntry): { text: string | null; owned: boolean } => {
    // Todavía no existe: ni «En tu plan» ni el nombre del plan que la trae (founder, 1-nov).
    if (proximamente(entry)) return { text: t('common:comingSoon'), owned: false }
    const { source, paidThrough, cancelAt, soloPorLaGracia } = entry.access
    if (source === 'GRANDFATHERED') return { text: t('plan.grid.founder'), owned: true }
    if (source === 'FREE') return { text: t('plan.grid.included'), owned: true }
    if (source === 'PLAN') return { text: t('plan.grid.inPlan'), owned: !soloPorLaGracia }
    if (source === 'STANDALONE') return { text: t('plan.grid.owned'), owned: true }
    if (source === 'CONTRACT')
      return {
        text: cancelAt
          ? t('plan.grid.ownedEnds', { date: formatDate(cancelAt) })
          : // Con la fecha pasada no se sabe si se cobró: lo dice «Tus contratos».
            paidThrough && Date.parse(paidThrough) > Date.now()
            ? t('plan.grid.ownedUntil', { date: formatDate(paidThrough) })
            : t('plan.grid.owned'),
        owned: true,
      }
    if (!soloAgregar && entry.minimumTier && entry.minimumTier !== 'FREE') return { text: tierName(entry.minimumTier), owned: false }
    return { text: null, owned: false }
  }

  const tile = (entry: FeatureGridEntry) => {
    const Icon = featureIcon(entry.id)
    const code = entry.featureCode
    const checked = !!code && marked.includes(code)
    const markable =
      !!code && !proximamente(entry) && purchasesEnabled && mode !== 'VIEW' && canManage && isMarkable(entry) && (checked || !full)
    const upsellTier =
      !proximamente(entry) &&
      entry.access.source === 'NONE' &&
      !entry.offer &&
      (entry.minimumTier === 'PRO' || entry.minimumTier === 'PREMIUM')
        ? entry.minimumTier
        : null
    const { text, owned } = status(entry)
    // Owned already: no price to buy it again, unless going to Gratis and keeping it alone (DROP).
    const offer = chosenOffer(entry, preferList)
    const showPrice = !!offer && purchasesEnabled && (mode === 'DROP' || !owned)
    const listPrice = showPrice && offer?.listPrice != null && offer.listPrice > offer.price ? offer.listPrice : null
    const terms = showPrice && offer ? condition(offer, listPrice) : null
    const motivo = soloAgregar?.motivo(entry)
    const tour = `feature-tile-${entry.id.toLowerCase()}`
    const className = cn(
      'flex w-full items-center gap-3 rounded-xl border border-input bg-card p-3 text-left',
      checked && 'border-foreground ring-1 ring-foreground',
      owned && 'bg-muted/40',
    )
    const body = (
      <>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-input bg-background">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{name(entry)}</span>
          <span className="block text-sm font-semibold tabular-nums">
            {showPrice && offer
              ? `${money(esPrecioDeLista(offer) ? sinIva(offer.price) : offer.price)}${t('plan.perMonth')} ${t(esPrecioDeLista(offer) ? 'plan.plusIva' : 'plan.ivaIncluded')}`
              : entry.offering === 'CONTACT'
                ? t('plan.grid.quote')
                : ' '}
            {listPrice != null && (
              <s className="ml-1.5 font-normal text-muted-foreground">
                <span className="sr-only">{t('plan.grid.listPrice')} </span>
                {money(listPrice)}
              </s>
            )}
          </span>
          {terms && <span className="block text-xs text-muted-foreground">{terms}</span>}
          {motivo && <span className="block text-xs text-muted-foreground">{motivo}</span>}
        </span>
        <span className="flex flex-col items-end gap-1">
          {markable ? (
            <span
              aria-hidden
              className={cn(
                'grid h-4 w-4 place-items-center rounded border',
                checked ? 'border-foreground bg-foreground text-background' : 'border-input',
              )}
            >
              {checked && <Check className="h-3 w-3" />}
            </span>
          ) : owned ? (
            <Check className="h-4 w-4 text-emerald-600" aria-hidden />
          ) : null}
          {text && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{text}</span>}
        </span>
      </>
    )
    if (markable)
      return (
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={t('plan.grid.mark', { name: name(entry) })}
          onClick={() => onToggle(code!)}
          className={cn(className, 'cursor-pointer hover:bg-muted/50')}
          data-tour={tour}
        >
          {body}
        </button>
      )
    // Also while viewing another plan (VIEW): with Pro picked, a Premium function must still switch to Premium.
    if (upsellTier && canManage && mode !== 'DROP' && TIER_RANK[upsellTier] > TIER_RANK[target])
      return (
        <button
          type="button"
          onClick={() => onPickTier(upsellTier)}
          aria-label={t('plan.grid.pickTier', { name: name(entry), tier: tierName(upsellTier) })}
          className={cn(className, 'hover:bg-muted/50')}
          data-tour={tour}
        >
          {body}
        </button>
      )
    return (
      <div className={className} data-tour={tour}>
        {body}
      </div>
    )
  }

  return (
    <section className="space-y-5" data-tour="feature-grid" aria-labelledby="feature-grid-title">
      <header className="space-y-1">
        <h2 id="feature-grid-title" className="text-lg font-semibold">
          {soloAgregar ? t('plan.grid.titleAdd') : t('plan.grid.title', { count: entries.length })}
        </h2>
        {intro && <p className="text-sm text-muted-foreground">{t(intro)}</p>}
        {full && (
          <p className="text-xs text-muted-foreground" role="status">
            {t('plan.grid.maxOffers')}
          </p>
        )}
      </header>
      {CATEGORY_ORDER.map(category => {
        const rows = entries.filter(entry => entry.category === category)
        if (!rows.length) return null
        return (
          <div key={category} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t(`plan.grid.categories.${category}`)} · {rows.length}
            </h3>
            {/* Columns follow the grid's own width, not the screen's: on a laptop the settings menu and "Tu selección"
                leave it narrow, and viewport breakpoints squeezed three tiles into ~100 px each. 16rem is the narrowest
                tile where a price like "MX$249.00/mo" still clears the "Premium" badge (14rem ran it underneath). */}
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-2">
              {rows.map(entry => (
                <li key={entry.id}>{tile(entry)}</li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
