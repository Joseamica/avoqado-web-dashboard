import { Input } from '@/components/ui/input'
import { useId, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'

/** El correo al que se manda el ticket, desde un pago o desde una venta. Con `malo`, dice junto al campo que está incompleto. */
export function CorreoDelTicket({ malo, ...campo }: ComponentProps<typeof Input> & { malo: boolean }) {
  const { t } = useTranslation('giftCards') // El mismo aviso que ya da el panel al mandar una tarjeta de regalo.
  const aviso = useId()
  return (
    <>
      <Input type="email" aria-invalid={malo} aria-describedby={malo ? aviso : undefined} {...campo} />
      {malo && (
        <p id={aviso} role="alert" className="text-sm text-destructive">
          {t('deliveryActions.errors.email')}
        </p>
      )}
    </>
  )
}
