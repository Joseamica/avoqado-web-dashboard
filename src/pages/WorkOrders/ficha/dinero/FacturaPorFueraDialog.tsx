import { useCallback, useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { toast } from '@/hooks/use-toast'
import { yaSeSupo } from '@/lib/avisosDeGuardado'
import { markInvoicedOutside } from '@/services/workOrder.service'
import type { FichaVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { conFacturaPorFuera } from '../../acciones'
import { AvisosDeDinero } from './AvisosDeDinero'
import { useEnvioDeDinero } from './useEnvioDeDinero'
import type { PropsDelEncargo } from './VentanasDeDinero'

interface Pedida {
  orderId: string
  folio: string
  outside: boolean
}
const quedoComo = ({ orderId, outside }: Pedida, f: Pick<FichaVista, 'money'>) =>
  !!f.money?.accounts.find(c => c.orderId === orderId)?.invoicedOutsideAt === outside

/**
 * La factura que hizo el contador por fuera: un interruptor por cuenta. Guarda al tocar y se queda abierta, para quitarla ahí mismo si fue sin querer. Sólo
 * dice que quedó lo que ya contestó el SERVIDOR. Se monta al abrirla.
 */
export function FacturaPorFueraDialog({ venueId, ficha, money, vieja, lectura, onCerrar }: PropsDelEncargo) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { can } = useAccess()
  const idDe = useId()
  // En un `ref`: al quedar, lo lee el toque que lo mandó.
  const pedida = useRef<Pedida | null>(null)
  const aviso = useRef<ReturnType<typeof toast> | null>(null)
  const decirlo = useCallback(() => {
    const { folio, outside } = pedida.current!
    aviso.current = toast({
      title: t(outside ? 'detail.money.invoicedOutside.done' : 'detail.money.invoicedOutside.undone'),
      description: folio,
    })
  }, [t])
  const envio = useEnvioDeDinero({ venueId, id: ficha.id, abierta: true, alQuedar: decirlo })
  const { enviar, enviando, congelado, error, estrenar } = envio
  const enDuda = error?.tipo === 'duda'

  // Se volvió a leer, y ya se ve como se pidió: no hay duda, y lo siguiente que toque es otra cosa.
  const yaQuedo = enDuda && !enviando && quedoComo(pedida.current!, ficha)
  const que = error?.que
  useEffect(() => {
    if (!yaQuedo) return
    yaSeSupo(que)
    estrenar()
    decirlo()
  }, [yaQuedo, que, estrenar, decirlo])

  const mandar = (p: Pedida) => {
    aviso.current?.dismiss() // «Quedó marcada» ya no es cierto si ahora la quita
    pedida.current = p
    void enviar(() => markInvoicedOutside(venueId, ficha.id, p.orderId, p.outside), { desde: null, quedo: f => quedoComo(p, f) })
  }

  // La anulada y la que quedó en $0 no tienen nada que facturar.
  const cuentas = money.accounts.filter(c => c.canMarkInvoiced || c.invoicedOutsideAt || (c.state !== 'VOID' && c.total > 0))
  // Si alguna se puede, hay facturación y permiso: a la que no, sólo le queda ya tener factura de Avoqado.
  const sePuede = cuentas.some(c => c.canMarkInvoiced)
  const hay = conFacturaPorFuera(money)
  return (
    <AlertDialog open onOpenChange={open => !open && onCerrar()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('detail.actions.invoicedOutside')}</AlertDialogTitle>
          <AlertDialogDescription>{t('detail.money.invoicedOutside.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          yaNo={!vieja && !hay}
          mandado={
            pedida.current
              ? [
                  pedida.current.folio,
                  t(pedida.current.outside ? 'detail.money.invoicedOutside.mark' : 'detail.money.invoicedOutside.unmark'),
                ]
              : undefined
          }
        />
        <ul className="flex flex-col gap-3">
          {cuentas.map(({ orderId, folio, total, invoicedOutsideAt, canMarkInvoiced }) => {
            const yendo = enviando && pedida.current?.orderId === orderId
            const marcada = yendo ? pedida.current!.outside : !!invoicedOutsideAt
            return (
              <li key={orderId} className="flex items-center justify-between gap-4 rounded-lg border border-input p-4 text-sm">
                <div className="min-w-0">
                  <p id={`${idDe}-${orderId}`} className="break-words font-medium">
                    {folio} · {Currency(total)}
                  </p>
                  <p id={`${idDe}-${orderId}-dice`} role="status" className="text-muted-foreground">
                    {yendo
                      ? t('detail.money.invoicedOutside.saving')
                      : invoicedOutsideAt
                        ? t('detail.money.invoicedOutside.marked')
                        : sePuede && !canMarkInvoiced && t('detail.money.invoicedOutside.avoqado')}
                  </p>
                </div>
                <Switch
                  // Se puede tocar hasta la orilla del recuadro: en un teléfono, el puro interruptor es muy chico. Y apagado casi no se veía.
                  className="relative after:absolute after:-inset-3 data-[state=unchecked]:bg-muted-foreground/30"
                  aria-labelledby={`${idDe}-${orderId}`}
                  aria-describedby={`${idDe}-${orderId}-dice`}
                  checked={marcada}
                  disabled={enviando || congelado || vieja || !canMarkInvoiced}
                  onCheckedChange={outside => mandar({ orderId, folio, outside })}
                  data-tour="work-order-invoiced-outside"
                />
              </li>
            )
          })}
        </ul>
        {/* Sólo si hay una marcada que se podría quitar: a la que quedó en $0 no le falta ni el permiso ni la facturación. */}
        {!sePuede && cuentas.some(c => c.invoicedOutsideAt && c.total > 0 && c.state !== 'VOID') && (
          <p className="text-sm text-muted-foreground">
            {t(can('cfdi:issue') ? 'detail.money.invoicedOutside.off' : 'detail.money.needsPermission.invoice')}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{tComun('close')}</AlertDialogCancel>
          {enDuda && (
            <Button disabled={enviando} onClick={() => mandar(pedida.current!)} data-tour="work-order-invoiced-outside-retry">
              {t('detail.money.tryAgain')}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
