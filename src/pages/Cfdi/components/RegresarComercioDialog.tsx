import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useQuitarMerchantConfig } from '@/hooks/use-cfdi'
import type { Emisor, MerchantConfig } from '@/services/cfdi.service'

/** Lo que cambia al regresar el comercio, sólo lo que de verdad cambia: sin su configuración propia usa la del RFC del negocio. */
function loQueCambia(config: MerchantConfig, emisor: Emisor): string[] {
  const qrDelNegocio = !!emisor.autofacturaSinComercio
  // Con el sello sin activar o vencido el ticket no lo ofrece, aunque el interruptor esté prendido.
  const selloSirve = emisor.csdStatus === 'ACTIVE' && !(emisor.csdExpiresAt && new Date(emisor.csdExpiresAt) <= new Date())
  const teniaQr = config.facturacionEnabled && config.autofacturaEnabled
  return [
    !config.facturacionEnabled && 'facturacion',
    teniaQr !== qrDelNegocio && (qrDelNegocio ? selloSirve && 'qrOn' : 'qrOff'),
    config.facturacionEnabled && config.includeInGlobal && 'global',
    !config.includeInAccounting && 'accounting',
  ].filter((k): k is string => !!k)
}

/**
 * hz:9d7aece9:D2: un comercio agregado es una excepción; con esto vuelve a «Igual que tu negocio». Sólo con UN RFC: con varios necesita el suyo.
 */
export function RegresarComercioDialog({
  config,
  nombre,
  emisor,
  onClose,
}: {
  config: MerchantConfig
  nombre: string
  emisor?: Emisor
  onClose: () => void
}) {
  const { t } = useTranslation('cfdi')
  const quitar = useQuitarMerchantConfig()
  const cambios = emisor ? loQueCambia(config, emisor) : []

  return (
    <AlertDialog open onOpenChange={abierto => !abierto && !quitar.isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('merchants.own.title', { nombre })}</AlertDialogTitle>
          <AlertDialogDescription>{t('merchants.own.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        {cambios.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {cambios.map(k => (
              <li key={k}>{t(`merchants.own.${k}`)}</li>
            ))}
          </ul>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={quitar.isPending}>{t('merchants.own.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            disabled={quitar.isPending}
            onClick={e => {
              e.preventDefault() // se cierra al terminar, con la lista ya al día
              quitar.mutate(config, { onSettled: onClose })
            }}
          >
            {quitar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('merchants.own.confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
