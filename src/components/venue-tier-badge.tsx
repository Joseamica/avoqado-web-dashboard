import { useTranslation } from 'react-i18next'
import { getTierDef, type TierId } from '@/config/plan-catalog'
import { useVenuePlanTier } from '@/hooks/use-tier-feature-access'
import { cn } from '@/lib/utils'
import { usePlanOffer } from '@/hooks/usePlanOffer'

// Accent styles per tier. FREE stays on neutral semantic tokens so paid tiers pop;
// PRO/PREMIUM/ENTERPRISE use intentional brand accents (same family as the plan cards & sidebar TierBadge).
const TIER_STYLES: Record<TierId, string> = {
  FREE: 'border-input text-muted-foreground bg-muted/50',
  PRO: 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
  PREMIUM: 'border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-500/10',
  ENTERPRISE: 'border-indigo-500/30 text-indigo-600 dark:text-indigo-400 bg-indigo-500/10',
}
// Plan Básico: a paid offer on top of FREE (not a tier), so it gets its own accent.
const BASIC_STYLE = 'border-sky-500/30 text-sky-600 dark:text-sky-400 bg-sky-500/10'

interface VenueTierBadgeProps {
  tier: TierId | null | undefined
  /** Plan Básico vigente: on a FREE tier the pill says «Básico», never «Free». */
  basic?: boolean
  /** Hide the leading tier icon (e.g. very tight rows). Defaults to showing it. */
  showIcon?: boolean
  /** Planes libres: el nombre del plan (del negocio, o el que abre una función); gana sobre el del tier, nunca sobre el Básico clásico. */
  nombre?: string | null
  className?: string
}

/**
 * Compact pill showing a venue's subscription tier (Free / Pro / Premium / Enterprise).
 * Renders nothing until a tier is known. Pair with {@link useVenuePlanTier} to resolve the tier
 * for any venue id.
 */
export function VenueTierBadge({ tier, basic = false, showIcon = true, nombre, className }: VenueTierBadgeProps) {
  const { t } = useTranslation()
  const oferta = usePlanOffer()
  if (!tier && !nombre) return null
  const isBasic = basic && tier === 'FREE'

  const Icon = getTierDef(tier ?? 'PRO').icon

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none',
        isBasic || !tier ? BASIC_STYLE : TIER_STYLES[tier],
        className,
      )}
    >
      {showIcon && <Icon className="size-2.5 shrink-0" />}
      {isBasic
        ? t('venuesSwitcher.tier.basic')
        : nombre
          ? nombre
          : !tier
            ? null
            : tier !== 'ENTERPRISE' && oferta.estado === 'servidor' && oferta.offerVersion !== null && oferta.offerVersion >= 2
              ? oferta[tier].displayName
              : t(`venuesSwitcher.tier.${tier.toLowerCase()}`)}
    </span>
  )
}

interface VenueTierBadgeByIdProps {
  venueId: string | undefined
  /** Gate the network fetch (e.g. only while the switcher popover is open). Defaults to true. */
  enabled?: boolean
  showIcon?: boolean
  className?: string
}

/** Self-fetching {@link VenueTierBadge} for a venue id — resolves the tier via {@link useVenuePlanTier}. */
export function VenueTierBadgeById({ venueId, enabled = true, showIcon = true, className }: VenueTierBadgeByIdProps) {
  const { tier, basic, nombre } = useVenuePlanTier(venueId, enabled)
  return <VenueTierBadge tier={tier} basic={basic} nombre={nombre} showIcon={showIcon} className={className} />
}
