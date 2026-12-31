import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { useEsperaEnLaTerminal } from '@/hooks/use-work-orders'
import { yaSeSupo } from '@/lib/avisosDeGuardado'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { removeFromTerminal, sendToTerminal } from '@/services/workOrder.service'
import type { FichaVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { useDias } from '../../useDias'
import { AvisosDeDinero } from './AvisosDeDinero'
import { useEnvioDeDinero, useLoMandado } from './useEnvioDeDinero'
import type { PropsDelEncargo } from './VentanasDeDinero'

interface Props {
  venueId: string
  ficha: FichaVista
  /** Algo va en camino, o la ficha es de antes: quizá ya lo cobraron. */
  apagado: boolean
  onQuitar: () => void
}

/** Mientras espera ahí: desde cuándo, dónde sale y cómo quitarlo. Se queda montada siempre, para decir que quedó pagado cuando deja de esperar. */
export function EnLaTerminal({ venueId, ficha, apagado, onQuitar }: Props) {
  const { t } = useTranslation('workOrders')
  const { formatTime, formatDateTime, formatDateISO } = useVenueDateTime()
  const { hoy } = useDias()
  const desde = ficha.money?.atTerminal?.since
  useEsperaEnLaTerminal(venueId, ficha.id, !!desde)

  // Venga de donde venga la lectura, se dice una vez. Si dejó de deber porque se canceló o se lo perdonaron, nadie pagó.
  const antes = useRef(ficha)
  useEffect(() => {
    const era = antes.current.money
    antes.current = ficha
    const { money, status } = ficha
    if (!era?.atTerminal || !money || money.atTerminal || money.remaining > 0 || status === 'CANCELLED') return
    const entro = money.received - era.received
    if (entro > 0) toast({ title: t('detail.money.terminal.paid', { amount: Currency(entro) }) })
  }, [ficha, t])

  if (!desde) return null
  return (
    <section className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border border-input bg-card p-4 text-sm md:p-6">
      <div className="flex min-w-0 flex-col gap-1">
        <p role="status" className="text-base font-semibold">
          {formatDateISO(desde) === hoy
            ? t('detail.money.terminal.since', { time: formatTime(desde) })
            : t('detail.money.terminal.sinceDay', { date: formatDateTime(desde) })}
        </p>
        <p className="break-words text-muted-foreground">
          {t('detail.money.terminal.where', { folio: ficha.folio, name: ficha.customer.name })}
        </p>
        {!ficha.actions?.includes('TERMINAL_REMOVE') && (
          <p className="text-muted-foreground">{t('detail.money.needsPermission.terminal')}</p>
        )}
      </div>
      {ficha.actions?.includes('TERMINAL_REMOVE') && (
        <Button variant="outline" disabled={apagado} onClick={onQuitar} data-tour="work-order-terminal-remove">
          {t('detail.money.payment.remove')}
        </Button>
      )}
    </section>
  )
}

/** Lo cobró la terminal después de leer `antes`. */
const yaSePago = (antes: FichaVista, { money }: FichaVista) =>
  !!money &&
  money.remaining <= 0 &&
  money.movements.some(m => m.kind === 'PAYMENT' && !m.manual && !antes.money?.movements.some(v => v.id === m.id))

/** El envío de estas dos ventanas. Si mientras tanto lo pagaron en la terminal, ya no hay duda ni nada que mandar otra vez: sería cobrarlo dos veces. */
function useEnvio(venueId: string, ficha: FichaVista, alQuedar: (yaPagado: boolean) => void) {
  const [alAbrir] = useState(ficha)
  const envio = useEnvioDeDinero({ venueId, id: ficha.id, abierta: true, alQuedar: f => alQuedar(yaSePago(alAbrir, f)) })
  const pagado = yaSePago(alAbrir, ficha)
  const resuelta = pagado && envio.error?.tipo === 'duda' ? envio.error.que : undefined
  useEffect(() => yaSeSupo(resuelta), [resuelta])
  return pagado && envio.error?.tipo === 'duda' ? { ...envio, pagado, congelado: false, error: null } : { ...envio, pagado }
}

/** Lo que falta, completo, sale en la terminal de la sucursal. Se monta al abrirla. */
export function CobrarConTerminalDialog({ venueId, vieja, lectura, onCerrar, onQuitarDeLaTerminal, ...leido }: PropsDelEncargo) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const envio = useEnvio(venueId, leido.ficha, () => {
    toast({ title: t('detail.money.terminal.done', { folio: leido.ficha.folio }) })
    onCerrar()
  })
  const { enviar, enviando, congelado, error, pagado } = envio
  const { ficha, money } = useLoMandado(leido, envio)
  const { id, folio, version } = ficha
  const amount = Currency(money.remaining)
  const sePuede = !!ficha.actions?.includes('TERMINAL')
  const { any, needsUpdate } = money.terminal
  const ninguna = [t('detail.money.terminal.none'), needsUpdate > 0 && t('detail.money.terminal.needsUpdate', { count: needsUpdate })]
  const yaNo =
    !vieja &&
    !enviando &&
    !sePuede &&
    (pagado
      ? t('detail.money.terminal.alreadyPaid')
      : !any && ficha.actions?.includes('COLLECT')
        ? ninguna.filter(Boolean).join(' ')
        : true)
  return (
    <Ventana
      tour="work-order-terminal"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.terminal.title', { folio })}
      descripcion={
        sePuede ? `${ficha.customer.name} · ${t('detail.money.terminal.description', { amount })}` : `${folio} · ${ficha.customer.name}`
      }
      boton={t(error?.tipo === 'duda' ? 'detail.money.tryAgain' : 'detail.money.terminal.send')}
      esperando={t('detail.money.terminal.sending')}
      ocupado={enviando}
      falta={error?.tipo !== 'duda' && (congelado || vieja || !!yaNo)}
      onAceptar={() =>
        void enviar(() => sendToTerminal(venueId, id, { expectedVersion: version }), {
          desde: version,
          quedo: f => !!f.money?.atTerminal,
        })
      }
      salir={congelado ? tComun('close') : undefined}
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          yaNo={yaNo}
          cifra={money.remaining}
          ahora={t('detail.money.payment.nowLeft', { amount })}
          terminal={{ espera: !!money.atTerminal, texto: t('detail.money.terminal.already'), onQuitar: onQuitarDeLaTerminal }}
        />
      }
    />
  )
}

/** Deja de salir en la terminal. Si la tarjeta ya iba pasando, ese cobro entra igual: aquí nunca se dice que no pasó. Se monta al abrirla. */
export function QuitarDeLaTerminalDialog({ venueId, ficha, money, vieja, lectura, onCerrar }: PropsDelEncargo) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { id, folio, version } = ficha
  const quien = `${folio} · ${ficha.customer.name}`
  const envio = useEnvio(venueId, ficha, yaPagado => {
    // Si contesta que ya se pagó, eso ya lo dice la banda al irse.
    if (!yaPagado) toast({ title: t('detail.money.terminal.remove.done', { folio }), description: t('detail.money.terminal.remove.maybe') })
    onCerrar()
  })
  const { enviar, enviando, congelado, error, pagado } = envio
  const yaNo =
    !vieja &&
    !enviando &&
    !ficha.actions?.includes('TERMINAL_REMOVE') &&
    t(
      pagado
        ? 'detail.money.terminal.alreadyPaid'
        : money.atTerminal
          ? 'detail.money.needsPermission.terminal'
          : 'detail.money.terminal.remove.gone',
    )
  return (
    <Ventana
      tour="work-order-terminal-remove"
      abierta
      onCerrar={onCerrar}
      titulo={t('detail.money.terminal.remove.title', { folio })}
      descripcion={yaNo ? quien : t('detail.money.terminal.remove.description')}
      boton={t(error?.tipo === 'duda' ? 'detail.money.tryAgain' : 'detail.money.payment.remove')}
      esperando={t('detail.money.terminal.remove.sending')}
      ocupado={enviando}
      falta={error?.tipo !== 'duda' && (congelado || vieja || !!yaNo)}
      onAceptar={() =>
        void enviar(() => removeFromTerminal(venueId, id, { expectedVersion: version }), {
          desde: version,
          quedo: f => !f.money?.atTerminal,
        })
      }
      salir={congelado ? tComun('close') : undefined}
      aviso={<AvisosDeDinero envio={envio} vieja={vieja} lectura={lectura} yaNo={yaNo} />}
    />
  )
}
