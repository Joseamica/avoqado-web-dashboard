import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

interface Props {
  texto: string
  /** Con la ficha de antes no se toca: quizá ya lo cobraron. */
  apagado: boolean
  onQuitar: () => void
}

/** Está esperando en la terminal: hasta quitarlo de ahí, su dinero no se mueve desde el panel. */
export function EnLaTerminal({ texto, apagado, onQuitar }: Props) {
  const { t } = useTranslation('workOrders')
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {texto}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          disabled={apagado}
          onClick={onQuitar}
          data-tour="work-order-terminal-remove"
        >
          {t('detail.money.payment.remove')}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
