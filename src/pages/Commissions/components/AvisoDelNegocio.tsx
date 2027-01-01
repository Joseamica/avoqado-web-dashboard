import { useTranslation } from 'react-i18next'
import { Building2 } from 'lucide-react'
import { PermissionGate } from '@/components/PermissionGate'

/** En la ficha y en el editor de una comisión de todo el negocio: a quién le toca un cambio hecho aquí (hz:db4e970e:D2). */
export default function AvisoDelNegocio() {
  const { t } = useTranslation('commissions')
  return (
    <div className="flex gap-3 rounded-xl border border-purple-500/30 bg-purple-500/5 p-4 text-sm">
      <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
      <p>
        {t('orgConfig.ficha.aviso')}{' '}
        <PermissionGate permission="commissions:org-manage" fallback={t('orgConfig.ficha.soloVer')}>
          {t('orgConfig.ficha.cambia')}
        </PermissionGate>
      </p>
    </div>
  )
}
