import { useTranslation } from 'react-i18next'
import { useAccess } from '@/hooks/use-access'
import { ClienteDelEncargo } from '@/pages/WorkOrders/components/ClienteDelEncargo'
import type { PaymentLinkCustomer } from '@/services/paymentLink.service'

interface Props {
  venueId: string
  selected: PaymentLinkCustomer | null
  onChange: (customer: PaymentLinkCustomer | null) => void
  readOnly?: boolean
  /** Editar una liga sin cliente: se puede agregar uno, pero sólo cuenta de aquí en adelante. */
  addingLater?: boolean
  reusable: boolean
  onBusyChange: (busy: boolean) => void
}

export function PaymentLinkCustomerSection({ addingLater, reusable, ...cliente }: Props) {
  const { t } = useTranslation('paymentLinks')
  const { can } = useAccess()
  const canRead = can('customers:read')

  return (
    <section className="space-y-4 rounded-2xl border border-input bg-card p-6" data-tour="payment-link-customer">
      <h2 className="text-lg font-semibold">{t('customer.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('customer.hint')}</p>
      {addingLater && canRead && <p className="text-sm text-muted-foreground">{t('customer.addLater')}</p>}
      <ClienteDelEncargo
        {...cliente}
        texto={(llave, datos) => t(`customer.${llave}`, datos)}
        idPrefix="pl-customer"
        tour="payment-link-customer"
      />
      {canRead && cliente.selected && reusable && <p className="text-sm text-muted-foreground">{t('customer.reusableWarning')}</p>}
      <p className="text-xs text-muted-foreground">{t('customer.onlineOnly')}</p>
    </section>
  )
}
