import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import boutique from '@/assets/signup-ads/boutique.webp'
import cafe from '@/assets/signup-ads/cafe.webp'
import cycling from '@/assets/signup-ads/cycling.webp'
import equipment from '@/assets/signup-ads/equipment.webp'
import events from '@/assets/signup-ads/events.webp'
import pilates from '@/assets/signup-ads/pilates.webp'
import restaurant from '@/assets/signup-ads/restaurant.webp'
import salon from '@/assets/signup-ads/salon.webp'
import type { PrecioPublico } from '@/services/planOffer.service'
import { Button } from '@/components/ui/button'
import { Currency } from '@/utils/currency'

const images: Record<string, string> = { boutique, cafe, cycling, equipment, events, pilates, restaurant, salon }

/**
 * Qué es Avoqado y cuánto cuesta, debajo del registro de quien llega de un anuncio (founder, 29-dic, hz:8095744c:D12).
 * `price` sólo llega con la oferta confirmada por el servidor; sin ella no se enseña ningún monto.
 */
export function SignupAdExplainer({ adKey, price, onStart }: { adKey: string; price?: PrecioPublico; onStart: () => void }) {
  const { t } = useTranslation('setup')
  return (
    <section data-tour="signup-explainer" className="grid gap-4 border-t border-border pt-6">
      <img
        src={images[adKey]}
        alt={t('signupAds.explain.imageAlt')}
        width={840}
        height={adKey === 'equipment' ? 537 : 669}
        loading="lazy"
        decoding="async"
        className="h-auto w-full rounded-xl bg-muted"
      />
      <ul className="grid gap-3 text-[0.9375rem] leading-5 text-foreground">
        {[`${adKey}.what`, 'explain.equipment', 'explain.sales'].map(key => (
          <li key={key} className="flex gap-2.5">
            <Check className="mt-0.5 size-4 shrink-0 text-(--success-foreground)" aria-hidden="true" />
            <span>{t(`signupAds.${key}`)}</span>
          </li>
        ))}
      </ul>
      {price && (
        <div className="space-y-1 text-sm leading-5 text-muted-foreground">
          <p>{t('signupAds.explain.price', { net: Currency(price.netCents, true), gross: Currency(price.grossCents, true) })}</p>
          <p>{t('signupAds.explain.noCharge')}</p>
        </div>
      )}
      {/* Quien ya leyó hasta aquí tiene el formulario fuera de la pantalla. */}
      <Button type="button" variant="outline" className="h-12 w-full rounded-xl text-base" onClick={onStart}>
        {t(price ? 'signupAds.start' : 'step1.title')}
      </Button>
    </section>
  )
}
