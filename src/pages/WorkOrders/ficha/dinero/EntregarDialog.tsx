import { useTranslation } from 'react-i18next'
import { useAccess } from '@/hooks/use-access'
import { toast } from '@/hooks/use-toast'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { deliverWorkOrder, undoDelivery } from '@/services/workOrder.service'
import { Currency } from '@/utils/currency'
import { faltaPermisoDeFiar } from '../../acciones'
import { useDias } from '../../useDias'
import { AvisosDeDinero } from './AvisosDeDinero'
import { enfocar } from './campos'
import { DiaDePago, ID_DEL_DIA } from './DiaDePago'
import { useDiaDePago } from './useDiaDePago'
import { useEnvioDeDinero, useLoMandado, useReciente } from './useEnvioDeDinero'
import type { PropsDelEncargo } from './VentanasDeDinero'

/** Entregarlo: de un toque si ya está pagado, o con el día en que paga si todavía debe. Cuál de las dos, lo dice el SERVIDOR. Se monta al abrirla. */
export function EntregarDialog({ venueId, vieja, lectura, onCerrar, onQuitarDeLaTerminal, ...leido }: PropsDelEncargo) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { dia: leerDia } = useDias()
  const { can } = useAccess()
  const envio = useEnvioDeDinero({
    venueId,
    id: leido.ficha.id,
    abierta: true,
    // Como quedó: si al llegar ya no debía nada, el SERVIDOR lo entregó pagado.
    alQuedar: ({ folio, money }) => {
      toast({
        title: t('detail.money.deliver.done', { folio }),
        description: money?.remaining ? t('detail.money.owes', { amount: Currency(money.remaining) }) : undefined,
      })
      onCerrar()
    },
  })
  const { enviar, enviando, congelado, error } = envio
  const tipo = error?.tipo
  const { ficha, money } = useLoMandado(leido, envio)
  const pago = useDiaDePago(money, error)
  const reciente = useReciente(money.remaining)

  const debe = !!ficha.actions?.includes('DELIVER_OWING')
  const yaNo = !vieja && !enviando && !debe && !ficha.actions?.includes('DELIVER')
  // Estaba pagado, ya debe y esta persona no puede fiar: eso sí tiene quien lo resuelva.
  const pidePermiso = yaNo && ficha.status === 'ACCEPTED' && faltaPermisoDeFiar(ficha, can)
  const amount = Currency(money.remaining)
  const porTerminar = ficha.items.filter(p => !p.ready).map(p => p.title)

  const entregar = () => {
    if (!congelado && debe) {
      pago.revisar()
      if (pago.falta) return enfocar(ID_DEL_DIA)
      pago.mandar()
    }
    void enviar(
      () =>
        deliverWorkOrder(venueId, ficha.id, {
          expectedVersion: ficha.version,
          expectedRemaining: money.remaining,
          ...(debe && { dueOn: pago.dia }),
        }),
      {
        desde: ficha.version,
        // Sin día: ya lo habían pagado cuando llegó, y el SERVIDOR lo entregó pagado.
        quedo: f => f.status === 'DELIVERED' && (!debe || !f.money?.dueOn || f.money.dueOn === pago.dia),
      },
    )
  }
  return (
    <Ventana
      tour="work-order-deliver"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.deliver.title', { folio: ficha.folio })}
      descripcion={
        // Con el nombre: lo peor que puede pasar aquí es dárselo a quien no es.
        yaNo
          ? `${ficha.folio} · ${ficha.customer.name}`
          : `${ficha.customer.name} · ${debe ? t('detail.money.deliver.owing', { amount }) : t('detail.money.deliver.paid')}`
      }
      boton={
        tipo === 'duda' ? t('detail.money.tryAgain') : debe ? t('detail.money.deliver.saveOwing', { amount }) : t('detail.actions.deliver')
      }
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      // Ya pagado no lleva cifra: no espera.
      falta={tipo !== 'duda' && (congelado || vieja || yaNo || (debe && reciente))}
      onAceptar={entregar}
      salir={congelado ? tComun('close') : undefined}
      conCampos={debe}
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          enSuCampo={tipo === 'fecha' && debe}
          yaNo={pidePermiso ? t('detail.money.needsPermission.deliver', { amount }) : yaNo}
          cifra={money.remaining}
          ahora={debe ? t('detail.money.payment.nowLeft', { amount }) : t('detail.money.deliver.nowPaid')}
          terminal={{ espera: !!money.atTerminal, onQuitar: onQuitarDeLaTerminal }}
          mandado={debe ? [t('detail.money.owes', { amount }), t('detail.money.dueOn.summary', { date: leerDia(pago.dia) })] : undefined}
        />
      }
    >
      {!congelado && !yaNo && (
        <>
          {porTerminar.length > 0 && (
            <p className="break-words text-sm">{t('detail.money.deliver.notReady', { pieces: porTerminar.join(', ') })}</p>
          )}
          {debe && <DiaDePago {...pago.campo} />}
        </>
      )}
    </Ventana>
  )
}

/** Se entregó por error, o regresó: vuelve a su etapa. Con el dinero no pasa nada. Se monta al abrirla. */
export function DeshacerEntregaDialog({ venueId, vieja, lectura, onCerrar, onQuitarDeLaTerminal, ficha, money }: PropsDelEncargo) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { id, folio, version } = ficha
  const envio = useEnvioDeDinero({
    venueId,
    id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.undoDelivery.done', { folio }) })
      onCerrar()
    },
  })
  const { enviar, enviando, congelado, error } = envio
  const yaNo = !vieja && !enviando && !ficha.actions?.includes('UNDO_DELIVERY')
  return (
    <Ventana
      tour="work-order-undo-delivery"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.undoDelivery.title', { folio })}
      descripcion={t('detail.money.undoDelivery.description')}
      boton={t(error?.tipo === 'duda' ? 'detail.money.tryAgain' : 'detail.actions.undoDelivery')}
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      falta={error?.tipo !== 'duda' && (congelado || vieja || yaNo)}
      onAceptar={() =>
        void enviar(() => undoDelivery(venueId, id, { expectedVersion: version }), { desde: version, quedo: f => f.status !== 'DELIVERED' })
      }
      salir={congelado ? tComun('close') : undefined}
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          yaNo={yaNo}
          terminal={{ espera: !!money.atTerminal, onQuitar: onQuitarDeLaTerminal }}
        />
      }
    />
  )
}
