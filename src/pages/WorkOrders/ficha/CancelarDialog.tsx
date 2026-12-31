import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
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
import type { FichaVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { CampoDeMotivo, ID_DEL_MOTIVO } from './CampoDeMotivo'
import { useMotivo } from './useMotivo'
import { enfocar } from './dinero/campos'

interface Props {
  ficha: FichaVista
  motivo: string
  onMotivo: (motivo: string) => void
  abierta: boolean
  onCerrar: () => void
  ocupado: boolean
  esperando: string
  /** La ficha se está releyendo, o ya no se puede cancelar. */
  apagada: boolean
  aviso: ReactNode
  onAceptar: (motivo: string) => void
}

/** Cancelar uno sin dinero, con su motivo. Si no se pudo, lo escrito sigue aquí. No usa `Ventana`: junto a «Cancelar encargo», la salida no puede decir «Cancelar». */
export function CancelarDialog(props: Props) {
  const { ficha, motivo, onMotivo, abierta, onCerrar, ocupado, esperando, apagada, aviso, onAceptar } = props
  const { t } = useTranslation('workOrders')
  const { motivo: limpio, error, vale } = useMotivo(motivo, t('detail.cancel.required'))
  return (
    <AlertDialog open={abierta} onOpenChange={abrir => !abrir && !ocupado && onCerrar()}>
      <AlertDialogContent
        onOpenAutoFocus={e => {
          e.preventDefault()
          enfocar(ID_DEL_MOTIVO)
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t('detail.cancel.title', { folio: ficha.folio })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('detail.cancel.description')}
            {ficha.link && ` ${t('detail.cancel.customerSees')}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {aviso}
        {!!ficha.receivedBefore && (
          <p className="text-sm text-muted-foreground">{t('detail.money.cancel.before', { amount: Currency(ficha.receivedBefore) })}</p>
        )}
        <CampoDeMotivo
          etiqueta={t('detail.cancel.reason')}
          value={motivo}
          onChange={e => onMotivo(e.target.value)}
          disabled={ocupado}
          error={error}
        />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={ocupado}>{t('detail.cancel.back')}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={ocupado || apagada}
            onClick={e => {
              e.preventDefault()
              if (vale()) onAceptar(limpio)
            }}
            data-tour="work-order-cancel-confirm"
          >
            {ocupado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {ocupado ? esperando : t('detail.actions.cancel')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
