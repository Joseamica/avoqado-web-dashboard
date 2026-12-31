import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import type { CommissionConfig } from '@/types/commission'
import { fechaEnLaSede, useZonaDeLaSede, vigenciaDe } from '../fechasDeVigencia'

/** «Activa» sólo si hoy paga: una prendida pero fuera de sus fechas dice «Vencida» o «Empieza el …» (hz:523de63d:D2). */
export default function EstadoDeComision({ config }: { config: CommissionConfig }) {
  const { t, i18n } = useTranslation('commissions')
  const zona = useZonaDeLaSede()
  const vigencia = vigenciaDe(config)
  if (config.active && vigencia === 'vigente') return <Badge className="text-xs">{t('config.active')}</Badge>
  return (
    <Badge variant="secondary" className="text-xs">
      {!config.active
        ? t('config.inactive')
        : vigencia === 'vencida'
          ? t('config.expired')
          : t('config.startsOn', { fecha: fechaEnLaSede(config.effectiveFrom, zona, i18n.language) })}
    </Badge>
  )
}
