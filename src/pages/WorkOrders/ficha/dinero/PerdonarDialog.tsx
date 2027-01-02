import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/hooks/use-toast'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { forgiveWorkOrder } from '@/services/workOrder.service'
import { aCentavos, Currency } from '@/utils/currency'
import { ventaAlCerrar } from '../../acciones'
import { CampoDeMotivo } from '../CampoDeMotivo'
import { useMotivo } from '../useMotivo'
import { AvisosDeDinero } from './AvisosDeDinero'
import { useEnvioDeDinero, useLoMandado, useReciente } from './useEnvioDeDinero'
import type { PropsDelEncargo } from './VentanasDeDinero'

/** Ya no se le cobra lo que falta, todo. Se monta al abrirla. */
export function PerdonarDialog({ venueId, vieja, lectura, onCerrar, onQuitarDeLaTerminal, ...leido }: PropsDelEncargo) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const [escrito, setEscrito] = useState('')
  const { motivo, vale, error: errorDelMotivo } = useMotivo(escrito, t('detail.money.forgive.reasonMissing'))
  const envio = useEnvioDeDinero({
    venueId,
    id: leido.ficha.id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.forgive.done', { amount, folio }) })
      onCerrar()
    },
  })
  const { enviar, enviando, congelado, error } = envio
  const tipo = error?.tipo
  const { ficha, money } = useLoMandado(leido, envio)
  const { folio, version } = ficha
  const amount = Currency(money.remaining)
  const yaNo = !vieja && !enviando && !ficha.actions?.includes('FORGIVE')
  const venta = ventaAlCerrar(money)
  const reciente = useReciente(money.remaining)

  const perdonar = () => {
    if (!congelado && !vale()) return
    void enviar(
      () => forgiveWorkOrder(venueId, ficha.id, { expectedVersion: version, amount: money.remaining, reason: motivo }),
      // Que ya no falte nada no basta: también queda así si pagó.
      { desde: version, quedo: f => !!f.money && aCentavos(f.money.forgiven) === aCentavos(money.forgiven + money.remaining) },
    )
  }
  return (
    <Ventana
      tour="work-order-forgive"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.forgive.title', { folio })}
      descripcion={
        yaNo
          ? `${folio} · ${ficha.customer.name}`
          : venta === 'today'
            ? t('detail.money.forgive.description', { amount })
            : [t('detail.money.forgive.noSale', { amount }), venta === 'rest' && t('detail.money.sale.rest')].filter(Boolean).join(' ')
      }
      boton={
        tipo === 'duda' ? t('detail.money.tryAgain') : t(`detail.money.forgive.${money.remaining ? 'save' : 'saveNoAmount'}`, { amount })
      }
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo || reciente)}
      onAceptar={perdonar}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          yaNo={yaNo}
          cifra={money.remaining}
          ahora={t('detail.money.payment.nowLeft', { amount })}
          terminal={{ espera: !!money.atTerminal, onQuitar: onQuitarDeLaTerminal }}
          mandado={[amount, motivo]}
        />
      }
    >
      {!congelado && (
        <CampoDeMotivo
          etiqueta={t('detail.money.forgive.reason')}
          className="md:text-base"
          value={escrito}
          onChange={e => setEscrito(e.target.value)}
          error={errorDelMotivo}
        />
      )}
    </Ventana>
  )
}
