import { useRef, useState, type ReactNode } from 'react'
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
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { FichaVista } from '@/types/workOrder'

const MAX = 500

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

/** Cancelar, con su motivo. Si no se pudo, lo escrito sigue aquí. No usa `Ventana`: junto a «Cancelar encargo», la salida no puede decir «Cancelar». */
export function CancelarDialog(props: Props) {
  const { ficha, motivo, onMotivo, abierta, onCerrar, ocupado, esperando, apagada, aviso, onAceptar } = props
  const { t } = useTranslation('workOrders')
  const [revisado, setRevisado] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  const limpio = motivo.trim()
  const error = !limpio
    ? t('detail.cancel.required')
    : limpio.length > MAX
      ? t('detail.cancel.tooLong', { max: MAX, n: limpio.length })
      : null
  const visible = revisado && error
  return (
    <AlertDialog open={abierta} onOpenChange={abrir => !abrir && !ocupado && onCerrar()}>
      <AlertDialogContent
        onOpenAutoFocus={e => {
          e.preventDefault()
          campo.current?.focus()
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
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="work-order-reason">{t('detail.cancel.reason')}</Label>
          <Textarea
            id="work-order-reason"
            ref={campo}
            rows={3}
            value={motivo}
            onChange={e => onMotivo(e.target.value)}
            disabled={ocupado}
            aria-invalid={!!visible}
            aria-describedby={visible ? 'work-order-reason-error' : undefined}
            data-tour="work-order-reason"
          />
          {visible && (
            <p id="work-order-reason-error" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={ocupado}>{t('detail.cancel.back')}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={ocupado || apagada}
            onClick={e => {
              e.preventDefault()
              if (!error) return onAceptar(limpio)
              setRevisado(true)
              campo.current?.focus()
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
