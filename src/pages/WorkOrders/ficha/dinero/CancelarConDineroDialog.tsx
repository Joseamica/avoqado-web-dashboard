import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import { etiquetaDeMetodo } from '@/pages/Payment/etiquetaDeMetodo'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { cancelWorkOrder } from '@/services/workOrder.service'
import type { MovimientoVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { ventaAlCerrar } from '../../acciones'
import { CampoDeMotivo } from '../CampoDeMotivo'
import { useMotivo } from '../useMotivo'
import { AvisosDeDinero } from './AvisosDeDinero'
import { useEnvioDeDinero, useLoMandado } from './useEnvioDeDinero'
import type { PropsDelEncargo } from './VentanasDeDinero'

interface Props extends PropsDelEncargo {
  /** Vive fuera de la ventana: ir a devolver y volver no lo borra. */
  motivo: string
  onMotivo: (motivo: string) => void
  onDevolver: (abono: MovimientoVista) => void
}

/** Cancelar uno que ya tiene cuenta: primero se decide qué se devuelve, y lo demás se lo queda el negocio. Se monta al abrirla. */
export function CancelarConDineroDialog(props: Props) {
  const { venueId, vieja, lectura, onCerrar, onQuitarDeLaTerminal, motivo: escrito, onMotivo, onDevolver, ...leido } = props
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { t: tPago } = useTranslation('payment')
  const { formatDateTime } = useVenueDateTime()
  const { motivo, vale, error: errorDelMotivo } = useMotivo(escrito, t('detail.cancel.required'))
  const envio = useEnvioDeDinero({
    venueId,
    id: leido.ficha.id,
    abierta: true,
    alQuedar: ({ folio }) => {
      toast({ title: t('detail.done.cancel', { folio }) })
      onCerrar()
    },
  })
  const { enviar, enviando, congelado, error } = envio
  const tipo = error?.tipo
  const { ficha, money } = useLoMandado(leido, envio)
  const { version } = ficha
  const { received, receivedBefore } = money
  const yaNo = !vieja && !enviando && !ficha.actions?.includes('CANCEL_WITH_MONEY')
  const devolvibles = money.movements.filter(m => m.refundWays.length > 0)
  const venta = received > 0 && ventaAlCerrar(money)
  const seQueda = t('detail.money.cancel.keeps', { amount: Currency(received) })

  // Al volver de devolver, el toque de más cae donde queda este botón, con el motivo ya escrito. Y esto no se deshace.
  const [reciente, setReciente] = useState(true)
  useEffect(() => {
    const rato = setTimeout(() => setReciente(false), RATO_DEL_DOBLE_CLIC_MS)
    return () => clearTimeout(rato)
  }, [])

  const cancelar = () => {
    if (!congelado && !vale()) return
    void enviar(() => cancelWorkOrder(venueId, ficha.id, { expectedVersion: version, reason: motivo, keep: received }), {
      desde: version,
      quedo: f => f.status === 'CANCELLED' && f.cancelReason === motivo,
      cancela: true,
    })
  }
  return (
    <Ventana
      tour="work-order-cancel"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.cancel.title', { folio: ficha.folio })}
      descripcion={[t('detail.cancel.description'), ficha.link && t('detail.cancel.customerSees')].filter(Boolean).join(' ')}
      boton={
        tipo === 'duda'
          ? t('detail.money.tryAgain')
          : received > 0
            ? t('detail.money.cancel.save', { amount: Currency(received) })
            : t('detail.actions.cancel')
      }
      esperando={t('detail.doing.cancel')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo || reciente)}
      onAceptar={cancelar}
      destructivo
      salir={congelado ? tComun('close') : t('detail.cancel.back')}
      conCampos
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          yaNo={yaNo}
          cifra={received}
          ahora={t('detail.money.cancel.now', { amount: Currency(received) })}
          terminal={{ espera: !!money.atTerminal, onQuitar: onQuitarDeLaTerminal }}
          mandado={[seQueda, motivo]}
        />
      }
    >
      {!congelado && (
        <>
          {!yaNo && (
            <div className="flex flex-col gap-3 text-sm">
              {received > 0 && <p>{t('detail.money.cancel.received', { amount: Currency(received) })}</p>}
              {receivedBefore > 0 && (
                <p className="text-muted-foreground">{t('detail.money.cancel.before', { amount: Currency(receivedBefore) })}</p>
              )}
              {devolvibles.length > 0 && (
                <ul className="divide-y divide-border border-y border-border">
                  {devolvibles.map(m => {
                    const que = [m.correction && t('detail.money.movement.correction'), etiquetaDeMetodo(m.method, tPago)]
                      .filter(Boolean)
                      .join(' · ')
                    const amount = Currency(m.refundable)
                    const date = formatDateTime(m.at)
                    return (
                      <li key={m.id} className="flex items-center gap-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-medium">{que}</p>
                          <p className="text-xs text-muted-foreground">
                            {[date, m.tip > 0 && t('detail.money.cancel.withTip')].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <p className="shrink-0 font-medium tabular-nums">{amount}</p>
                        <Button
                          type="button"
                          variant="outline"
                          className="shrink-0"
                          disabled={vieja || enviando}
                          onClick={() => onDevolver(m)}
                          aria-label={t('detail.money.cancel.giveBackLabel', { what: que, amount, date })}
                          data-tour="work-order-cancel-refund"
                        >
                          {t('detail.money.cancel.giveBack')}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
              <div>
                <p className="font-medium">{seQueda}</p>
                {venta && <p className="text-muted-foreground">{t(`detail.money.sale.${venta}`)}</p>}
              </div>
            </div>
          )}
          <CampoDeMotivo
            etiqueta={t('detail.cancel.reason')}
            className="md:text-base"
            value={escrito}
            onChange={e => onMotivo(e.target.value)}
            error={errorDelMotivo}
          />
        </>
      )}
    </Ventana>
  )
}
