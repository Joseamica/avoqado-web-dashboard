import { Input } from '@/components/ui/input'
import { useId, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * El correo al que se manda el ticket, desde un pago o desde una venta. Con `malo`, dice junto al campo que está incompleto. Con `aSuCorreo`
 * (el nombre del cliente cuyo correo está oculto), dice que vacío se manda al suyo (hz:e255fb63:D1).
 */
export function CorreoDelTicket({
  malo,
  aSuCorreo,
  ...campo
}: ComponentProps<typeof Input> & { malo: boolean; aSuCorreo?: string | null }) {
  const { t } = useTranslation('giftCards') // El mismo aviso que ya da el panel al mandar una tarjeta de regalo.
  const { t: tCommon } = useTranslation('common')
  const aviso = useId()
  return (
    <>
      <Input type="email" aria-invalid={malo} aria-describedby={malo || aSuCorreo ? aviso : undefined} {...campo} />
      {malo && (
        <p id={aviso} role="alert" className="text-sm text-destructive">
          {t('deliveryActions.errors.email')}
        </p>
      )}
      {!malo && aSuCorreo && (
        <p id={aviso} className="text-sm text-muted-foreground">
          {tCommon('contactoOculto.alCorreoDe', { nombre: aSuCorreo })}
        </p>
      )}
    </>
  )
}
