import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { RadioGroup } from '@/components/ui/radio-group'
import { toast } from '@/hooks/use-toast'
import { etiquetaDeMetodo } from '@/pages/Payment/etiquetaDeMetodo'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { refundWorkOrderPayment } from '@/services/workOrder.service'
import type { ComoSeRegresa } from '@/types/workOrder'
import { aCentavos, Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { importeIlegible, leerImporte } from '@/utils/leerNumero'
import { useDias } from '../../useDias'
import { CampoDeImporte } from './CampoDeImporte'
import { enfocar } from './campos'
import { DiaDePago, ID_DEL_DIA } from './DiaDePago'
import { EnLaTerminal } from './EnLaTerminal'
import { EnQueQuedo } from './EnQueQuedo'
import { Opcion } from './Opcion'
import { ID_DE_LA_CAJA, SelectorDeCaja, type Caja } from './SelectorDeCaja'
import { useEnvioDeDinero } from './useEnvioDeDinero'
import type { PropsDeMovimiento } from './VentanasDeDinero'

const IMPORTE = 'work-order-refund-amount'
const FORMA = 'work-order-refund-how'

/** El cliente recibe dinero de un abono. Lo que se puede regresar, y cómo, lo dice el SERVIDOR. Se monta al abrirla. */
export function RegresarDialog({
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
  const { refundable, refundWays, tip } = movimiento

  const [importe, setImporte] = useState('')
  const [escogida, setEscogida] = useState<ComoSeRegresa>()
  const como = refundWays.length === 1 ? refundWays[0] : refundWays.find(cual => cual === escogida)
  const [caja, setCaja] = useState<Caja | null>()
  // Mientras no lo toque, sigue el recién leído.
  const [diaEscrito, setDia] = useState<string>()
  const dia = diaEscrito ?? (money.dueOn && money.dueOn >= hoy ? money.dueOn : '')
  const [revisado, setRevisado] = useState(false)
  const [mandado, setMandado] = useState<{
    importe: string
    cuanto: number
    como: ComoSeRegresa
    caja?: Caja | null
    dia?: string
    vistos: string[]
  }>()

  const cuanto = leerImporte(importe)
  const { enviar, enviando, congelado, error } = useEnvioDeDinero({
    venueId,
    id: ficha.id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.refund.done', { amount: Currency(cuanto), folio }) })
      onEnDuda(null)
      onCerrar()
    },
  })
  const tipo = error?.tipo
  useEffect(() => {
    if (tipo === 'importe') enfocar(IMPORTE)
    if (tipo === 'forma') enfocar(`${FORMA}-${como}`)
    if (tipo === 'caja') enfocar(ID_DE_LA_CAJA)
    if (tipo === 'fecha') enfocar(ID_DEL_DIA)
    if (tipo !== 'otraOperacion') return
    toast({ title: t('detail.money.refund.previousDone'), description: `${folio} · ${customer.name}` })
    onCerrar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por cada «no»
  }, [error])

  // Mientras se manda, la ficha ya puede traer lo recién regresado: contra eso no se queja.
  const alDia = !vieja && !enviando
  const yaNo = alDia && refundWays.length === 0
  const cuenta = money.accounts.find(a => a.orderId === movimiento.orderId)
  const vuelveADeberse = cuenta?.state === 'OPEN'
  const pideDia = vuelveADeberse && ficha.status === 'DELIVERED'
  // Primero sale la venta. Sólo se adelanta: lo que vale lo contesta el SERVIDOR.
  const deVenta = Math.min(cuanto ?? 0, aCentavos(refundable - Math.min(tip, refundable)))
  const metodoDe = (cual: ComoSeRegresa) => (cual === 'SAME' ? movimiento.method : cual)

  const delServidor = tipo === 'importe' && importe === mandado?.importe ? error : null
  const errorDelImporte =
    delServidor?.texto ??
    (importeIlegible(importe)
      ? t('quote.errors.amount')
      : alDia && cuanto !== null && cuanto > refundable
        ? t('detail.money.refund.amountTooMuch', { amount: Currency(refundable) })
        : revisado && !cuanto
          ? t('detail.money.refund.amountMissing')
          : undefined)
  const errorDeLaForma =
    tipo === 'forma' && como === mandado?.como ? error!.texto : revisado && !como ? t('detail.money.refund.howMissing') : undefined
  // Si ya escogió otra, de ésa no se ha quejado nadie.
  const errorDeLaCaja =
    tipo === 'caja' && (!caja || caja.register === mandado?.caja?.register)
      ? error!.texto
      : revisado && !caja
        ? t('detail.money.register.out.missing')
        : undefined
  const errorDelDia =
    tipo === 'fecha' && dia === (mandado?.dia ?? '') ? error!.texto : revisado && !dia ? t('detail.money.dueOn.missing') : undefined

  const regresar = () => {
    if (!congelado) {
      setRevisado(true)
      if (!cuanto || (errorDelImporte && !delServidor)) return enfocar(IMPORTE)
      if (!como) return enfocar(`${FORMA}-${refundWays[0]}`)
      if (como === 'CASH' && caja === undefined) return enfocar(ID_DE_LA_CAJA)
      if (pideDia && dia < hoy) return enfocar(ID_DEL_DIA)
      setMandado({
        importe,
        cuanto,
        como,
        caja: como === 'CASH' ? caja : undefined,
        dia: pideDia ? dia : undefined,
        vistos: money.movements.map(m => m.id),
      })
    }
    // En duda, `enviar` repite lo que ya se mandó y no mira esto.
    void enviar(moneyKey =>
      refundWorkOrderPayment(venueId, ficha.id, movimiento.id, {
        moneyKey,
        seenRefundable: refundable,
        amount: cuanto!,
        how: como!,
        ...(como === 'CASH' && caja && { cashRegister: caja.register }),
        ...(pideDia && { dueOn: dia }),
      }),
    )
  }
  const cerrar = () => {
    if (error?.desde && mandado)
      onEnDuda({ desde: error.desde, que: error.que, importe: mandado.cuanto, forma: metodoDe(mandado.como), vistos: mandado.vistos })
    onCerrar()
  }

  const enTerminal = !congelado && (vieja ? tipo === 'terminal' : !!money.atTerminal)
  const conLugar =
    tipo === 'importe' ||
    tipo === 'cambio' ||
    tipo === 'terminal' ||
    tipo === 'forma' ||
    (tipo === 'caja' && mandado?.como === 'CASH') ||
    (tipo === 'fecha' && pideDia)
  const arriba =
    tipo && !conLugar
      ? error!.texto
      : yaNo
        ? t('detail.money.notNow')
        : tipo === 'cambio' &&
          [t('detail.changed'), !vieja && t('detail.money.refund.nowLeft', { amount: Currency(refundable) })].filter(Boolean).join(' ')
  const bien = !!cuanto && !errorDelImporte
  const nota = como === 'BANK_TRANSFER' ? 'transfer' : como === 'SAME' && (movimiento.method.endsWith('CARD') ? 'sameCard' : 'same')

  return (
    <Ventana
      tour="work-order-refund"
      abierta
      onCerrar={cerrar}
      titulo={t('detail.money.movement.refund')}
      descripcion={t('detail.money.refund.description')}
      boton={
        tipo === 'duda'
          ? t('detail.money.tryAgain')
          : bien
            ? t('detail.money.refund.save', { amount: Currency(cuanto) })
            : t('detail.money.movement.refund')
      }
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo)}
      onAceptar={regresar}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <>
          <NoCerrarMientras guarda={enviando} />
          {!congelado && lectura}
          {!congelado && !vieja && enDuda && (
            <EnQueQuedo
              de="refund"
              duda={enDuda}
              nuevos={money.movements.filter(
                m => m.kind === 'REFUND' && !m.correction && m.of === movimiento.id && !enDuda.vistos.includes(m.id),
              )}
              esElMio={m => aCentavos(m.amount + m.tip) === enDuda.importe && m.method === enDuda.forma}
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
                Currency(mandado.cuanto),
                etiquetaDeMetodo(metodoDe(mandado.como), tPago),
                mandado.caja?.name,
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
          <p className="break-words text-sm font-medium">
            {[
              [Currency(movimiento.amount), tip > 0 && t('detail.money.movement.tip', { sign: '+', amount: Currency(tip) })]
                .filter(Boolean)
                .join(' '),
              etiquetaDeMetodo(movimiento.method, tPago),
              formatDateTime(movimiento.at),
            ].join(' · ')}
          </p>
          <CampoDeImporte
            campo={IMPORTE}
            etiqueta={t('detail.money.refund.amount')}
            valor={importe}
            onCambio={setImporte}
            error={errorDelImporte}
            toque={
              delServidor?.sugerido
                ? { texto: t('detail.money.fill', { amount: Currency(delServidor.sugerido) }), importe: delServidor.sugerido }
                : { texto: t('detail.money.refund.all', { amount: Currency(refundable) }), importe: refundable, apagado: vieja }
            }
          >
            {bien && !vieja && (tip > 0 || vuelveADeberse) && (
              <div role="status" className="flex flex-col gap-1 text-sm font-medium">
                {tip > 0 && (
                  <p>{t('detail.money.refund.split', { sale: Currency(deVenta), tip: Currency(aCentavos(cuanto - deVenta)) })}</p>
                )}
                {vuelveADeberse && <p>{t('detail.money.owedAgain', { amount: Currency(deVenta) })}</p>}
              </div>
            )}
            {!vieja && cuenta?.state === 'PAID' && ficha.status !== 'CANCELLED' && (
              <p className="text-sm text-muted-foreground">{t('detail.money.refund.notOwed')}</p>
            )}
          </CampoDeImporte>

          {refundWays.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label id={FORMA}>{t('detail.money.refund.how')}</Label>
              <RadioGroup
                aria-labelledby={FORMA}
                aria-invalid={!!errorDeLaForma || undefined}
                aria-describedby={errorDeLaForma ? `${FORMA}-error` : undefined}
                className="grid-cols-2"
                value={como ?? ''}
                onValueChange={cual => setEscogida(cual as ComoSeRegresa)}
                data-tour={FORMA}
              >
                {refundWays.map(cual => (
                  <Opcion key={cual} id={`${FORMA}-${cual}`} valor={cual}>
                    {etiquetaDeMetodo(metodoDe(cual), tPago)}
                  </Opcion>
                ))}
              </RadioGroup>
              {errorDeLaForma && (
                <p id={`${FORMA}-error`} role="alert" className="text-sm text-destructive">
                  {errorDeLaForma}
                </p>
              )}
              {nota && <p className="text-sm text-muted-foreground">{t(`detail.money.refund.${nota}`)}</p>}
            </div>
          )}

          {/* Montada desde que se abre: al escoger «Efectivo» ya se sabe qué cajas hay. */}
          {refundWays.includes('CASH') && (
            <div hidden={como !== 'CASH'}>
              <SelectorDeCaja venueId={venueId} valor={caja} onCambio={setCaja} error={errorDeLaCaja} sale />
            </div>
          )}
          {pideDia && <DiaDePago valor={dia} onCambio={setDia} error={errorDelDia} minimo={hoy} />}
        </>
      )}
    </Ventana>
  )
}
