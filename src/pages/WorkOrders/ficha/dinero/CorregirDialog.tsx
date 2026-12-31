import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { toast } from '@/hooks/use-toast'
import { etiquetaDeMetodo } from '@/pages/Payment/etiquetaDeMetodo'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { correctWorkOrderPayment } from '@/services/workOrder.service'
import { aCentavos, Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { importeIlegible, leerImporte } from '@/utils/leerNumero'
import { useDias } from '../../useDias'
import { CampoDeImporte } from './CampoDeImporte'
import { comoSeEscribe, enfocar } from './campos'
import { DiaDePago, ID_DEL_DIA } from './DiaDePago'
import { EnLaTerminal } from './EnLaTerminal'
import { EnQueQuedo } from './EnQueQuedo'
import { useEnvioDeDinero } from './useEnvioDeDinero'
import type { PropsDeMovimiento } from './VentanasDeDinero'

const IMPORTE = 'work-order-correct-amount'

/** Se anotó otra cifra: aquí se escribe cuánto entró DE VERDAD, no la diferencia. Se monta al abrirla. */
export function CorregirDialog({
  venueId,
  ficha,
  money,
  movimiento,
  vieja,
  lectura,
  enDuda,
  onEnDuda,
  onCerrar,
  onQuitarDeLaTerminal,
}: PropsDeMovimiento) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { t: tPago } = useTranslation('payment')
  const { formatDateTime } = useVenueDateTime()
  const { hoy, dia: leerDia } = useDias()
  const { folio, customer } = ficha
  const { id, enteredAmount: dice } = movimiento
  const forma = etiquetaDeMetodo(movimiento.method, tPago)

  // Mientras no los toque, siguen lo recién leído.
  const [importeEscrito, setImporte] = useState<string>()
  const [diaEscrito, setDia] = useState<string>()
  const importe = importeEscrito ?? comoSeEscribe(dice)
  const dia = diaEscrito ?? (money.dueOn && money.dueOn >= hoy ? money.dueOn : '')
  const [revisado, setRevisado] = useState(false)
  const [mandado, setMandado] = useState<{ importe: string; de: number; a: number; dia?: string; vistos: string[] }>()

  const cuanto = leerImporte(importe)
  const { enviar, enviando, congelado, error } = useEnvioDeDinero({
    venueId,
    id: ficha.id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.correct.done', { amount: Currency(cuanto), folio }) })
      onEnDuda(null)
      onCerrar()
    },
  })
  const tipo = error?.tipo
  useEffect(() => {
    if (tipo === 'importe') enfocar(IMPORTE)
    if (tipo === 'fecha') enfocar(ID_DEL_DIA)
    if (tipo !== 'otraOperacion') return
    toast({ title: t('detail.money.correct.previousDone'), description: `${folio} · ${customer.name}` })
    onCerrar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por cada «no»
  }, [error])

  // Mientras se manda, la ficha ya puede traer lo recién corregido: contra eso no se queja.
  const alDia = !vieja && !enviando
  const yaNo = alDia && !movimiento.correctable
  const diferencia = cuanto === null ? 0 : cuanto - dice
  const tope = aCentavos(dice + money.remaining)
  const pideDia = diferencia < 0 && ficha.status === 'DELIVERED'

  const esElMandado = importe === mandado?.importe
  const delServidor = tipo === 'importe' && esElMandado ? error : null
  const errorDelImporte =
    delServidor?.texto ??
    (importeIlegible(importe)
      ? t('quote.errors.amount')
      : alDia && cuanto !== null && cuanto > tope
        ? t('detail.money.correct.amountTooMuch', { amount: Currency(tope) })
        : revisado && cuanto === null
          ? t('detail.money.correct.amountMissing')
          : undefined)
  const errorDelDia =
    tipo === 'fecha' && dia === (mandado?.dia ?? '') ? error!.texto : revisado && !dia ? t('detail.money.dueOn.missing') : undefined

  const corregir = () => {
    if (!congelado) {
      setRevisado(true)
      if (cuanto === null || (errorDelImporte && !delServidor)) return enfocar(IMPORTE)
      if (pideDia && dia < hoy) return enfocar(ID_DEL_DIA)
      setMandado({ importe, de: dice, a: cuanto, dia: pideDia ? dia : undefined, vistos: money.movements.map(m => m.id) })
    }
    // En duda, `enviar` repite lo que ya se mandó y no mira esto.
    void enviar(moneyKey =>
      correctWorkOrderPayment(venueId, ficha.id, id, { moneyKey, seenAmount: dice, actualAmount: cuanto!, ...(pideDia && { dueOn: dia }) }),
    )
  }
  const cerrar = () => {
    if (error?.desde && mandado)
      onEnDuda({ desde: error.desde, que: error.que, importe: aCentavos(mandado.a - mandado.de), vistos: mandado.vistos })
    onCerrar()
  }

  const enTerminal = !congelado && (vieja ? tipo === 'terminal' : !!money.atTerminal)
  const conLugar = tipo === 'importe' || tipo === 'cambio' || tipo === 'terminal' || (tipo === 'fecha' && (pideDia || !esElMandado))
  const arriba =
    tipo && !conLugar
      ? error!.texto
      : yaNo
        ? t('detail.money.notNow')
        : tipo === 'cambio' &&
          [t('detail.changed'), !vieja && t('detail.money.before.now', { amount: Currency(dice) })].filter(Boolean).join(' ')

  return (
    <Ventana
      tour="work-order-correct"
      abierta
      onCerrar={cerrar}
      titulo={t('detail.money.movement.correct')}
      descripcion={t('detail.money.correct.description')}
      boton={t(tipo === 'duda' ? 'detail.money.tryAgain' : 'detail.money.correct.save')}
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo || cuanto === dice)}
      onAceptar={corregir}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <>
          <NoCerrarMientras guarda={enviando} />
          {!congelado && lectura}
          {!congelado && !vieja && enDuda && (
            <EnQueQuedo
              de="correct"
              duda={enDuda}
              nuevos={money.movements.filter(m => m.correction && m.of === id && !enDuda.vistos.includes(m.id))}
              esElMio={m => (m.kind === 'REFUND' ? -m.amount : m.amount) === enDuda.importe}
            />
          )}
          {enTerminal ? (
            <EnLaTerminal
              texto={tipo === 'terminal' ? error!.texto : t('detail.money.atTerminal')}
              apagado={vieja}
              onQuitar={onQuitarDeLaTerminal}
            />
          ) : (
            arriba && (
              <Alert variant="destructive">
                <AlertDescription>{arriba}</AlertDescription>
              </Alert>
            )
          )}
          {congelado && mandado && (
            <p className="break-words text-sm font-medium">
              {[
                t('detail.money.correct.summary', { from: Currency(mandado.de), to: Currency(mandado.a) }),
                forma,
                mandado.dia && t('detail.money.dueOn.summary', { date: leerDia(mandado.dia) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </>
      }
    >
      {!congelado && (
        <>
          <p className="break-words text-sm font-medium">{[Currency(dice), forma, formatDateTime(movimiento.at)].join(' · ')}</p>
          <CampoDeImporte
            campo={IMPORTE}
            etiqueta={t('detail.money.correct.amount')}
            valor={importe}
            onCambio={setImporte}
            error={errorDelImporte}
            toque={
              delServidor?.sugerido !== undefined
                ? { texto: t('detail.money.fill', { amount: Currency(delServidor.sugerido) }), importe: delServidor.sugerido }
                : undefined
            }
          >
            {diferencia !== 0 && !vieja && !errorDelImporte && (
              <p role="status" className="text-sm font-medium">
                {t(diferencia < 0 ? 'detail.money.owedAgain' : 'detail.money.correct.more', { amount: Currency(Math.abs(diferencia)) })}
              </p>
            )}
            {movimiento.register && <p className="text-sm text-muted-foreground">{t('detail.money.correct.register')}</p>}
          </CampoDeImporte>
          {pideDia && <DiaDePago valor={dia} onCambio={setDia} error={errorDelDia} minimo={hoy} />}
        </>
      )}
    </Ventana>
  )
}
