import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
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
import { AvisosDeDinero } from './AvisosDeDinero'
import { CampoDeImporte } from './CampoDeImporte'
import { enfocar } from './campos'
import { DiaDePago, ID_DEL_DIA } from './DiaDePago'
import { EnQueQuedo } from './EnQueQuedo'
import { Opcion } from './Opcion'
import { ID_DE_LA_CAJA, SelectorDeCaja, type Caja } from './SelectorDeCaja'
import { useDiaDePago } from './useDiaDePago'
import { useEnvioDeDinero, useLoMandado } from './useEnvioDeDinero'
import type { PropsDeMovimiento } from './VentanasDeDinero'

const IMPORTE = 'work-order-refund-amount'
const FORMA = 'work-order-refund-how'
const YA_DEVUELTA = 'work-order-refund-already-done'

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
  alCancelar,
}: PropsDeMovimiento & {
  /** Se abrió desde «Cancelar» y ahí vuelve. Esa ventana ya enseña que quedó, y en el teléfono el aviso le taparía el título. */
  alCancelar?: boolean
}) {
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { t: tPago } = useTranslation('payment')
  const { formatDateTime } = useVenueDateTime()
  const { dia: leerDia } = useDias()
  const { folio, customer } = ficha
  const { refundable, refundWays, tip } = movimiento
  // Una devolución nombra al abono original, también si sale de una corrección.
  const original = movimiento.of ?? movimiento.id
  const devoluciones = money.movements.filter(m => m.kind === 'REFUND' && !m.correction && m.of === original)

  const [importe, setImporte] = useState('')
  // Sólo al abrir viene puesta la única que hay. Si al releer cambian, no se pone otra, aunque quede una: por ahí no la pidió nadie.
  const [escogida, setEscogida] = useState(() => (refundWays.length === 1 ? refundWays[0] : undefined))
  const como = refundWays.find(cual => cual === escogida)
  // La terminal de Avoqado anota sola lo que devuelve: anotarlo aquí es la excepción y se confirma. Vale para lo que se veía al marcarla: si después
  // se regresó algo, quizá era ésta.
  const [marcadaCon, setMarcadaCon] = useState<number>()
  const conTarjeta = movimiento.method.endsWith('CARD')
  const pideMarcar = como === 'SAME' && conTarjeta && !movimiento.manual
  const faltaMarcar = pideMarcar && marcadaCon !== refundable
  const [caja, setCaja] = useState<Caja | null>()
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
  const envio = useEnvioDeDinero({
    venueId,
    id: ficha.id,
    abierta: true,
    alQuedar: () => {
      if (!alCancelar) toast({ title: t('detail.money.refund.done', { amount: Currency(cuanto), folio }) })
      onEnDuda(null)
      onCerrar()
    },
  })
  const { enviar, enviando, congelado, error } = envio
  const tipo = error?.tipo
  const pago = useDiaDePago(money, error)
  useEffect(() => {
    if (tipo === 'importe') enfocar(IMPORTE)
    if (tipo === 'caja') enfocar(ID_DE_LA_CAJA)
    if (tipo !== 'otraOperacion') return
    toast({ title: t('detail.money.refund.previousDone'), description: `${folio} · ${customer.name}` })
    onCerrar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por cada «no»
  }, [error])
  // El motivo llega antes que la ficha releída: si con ella se va la escogida, el foco no se queda en un botón que ya no está.
  const laForma = `${FORMA}-${como ?? refundWays[0]}`
  useEffect(() => {
    if (tipo === 'forma') enfocar(laForma)
  }, [tipo, error, laForma])

  // Mientras se manda, la ficha ya puede traer lo recién regresado: contra eso no se queja.
  const alDia = !vieja && !enviando
  const yaNo = alDia && refundWays.length === 0
  const vista = useLoMandado(refundable, envio)
  // Primero sale la venta, pero la terminal pudo repartir en proporción lo que ya regresó: se quita la propina que de verdad queda.
  // Sólo se adelanta: lo que vale lo contesta el SERVIDOR.
  const quedaDeVenta = aCentavos(refundable - (tip - devoluciones.reduce((suma, m) => suma + m.tip, 0)))
  const deVenta = Math.min(cuanto ?? 0, quedaDeVenta)
  const cuenta = money.accounts.find(a => a.orderId === movimiento.orderId)
  const vuelveADeberse = cuenta?.state === 'OPEN' && quedaDeVenta > 0
  const pideDia = vuelveADeberse && ficha.status === 'DELIVERED'
  // Al cancelar ya nadie lo va a cobrar.
  const diceQueSeDebe = vuelveADeberse && !alCancelar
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
    tipo === 'forma' && (!como || como === mandado?.como)
      ? error!.texto
      : revisado && !como
        ? t('detail.money.refund.howMissing')
        : undefined
  // Si ya escogió otra, de ésa no se ha quejado nadie.
  const errorDeLaCaja =
    tipo === 'caja' && (!caja || caja.register === mandado?.caja?.register)
      ? error!.texto
      : revisado && !caja
        ? t('detail.money.register.out.missing')
        : undefined

  const regresar = () => {
    if (!congelado) {
      if (faltaMarcar) return enfocar(YA_DEVUELTA)
      setRevisado(true)
      pago.revisar()
      if (!cuanto || (errorDelImporte && !delServidor)) return enfocar(IMPORTE)
      if (!como) return enfocar(laForma)
      if (como === 'CASH' && caja === undefined) return enfocar(ID_DE_LA_CAJA)
      if (pideDia && pago.falta) return enfocar(ID_DEL_DIA)
      pago.mandar()
      setMandado({
        importe,
        cuanto,
        como,
        caja: como === 'CASH' ? caja : undefined,
        dia: pideDia ? pago.dia : undefined,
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
        ...(pideDia && { dueOn: pago.dia }),
      }),
    )
  }
  const cerrar = () => {
    if (error?.desde && mandado)
      onEnDuda({ desde: error.desde, que: error.que, importe: mandado.cuanto, forma: metodoDe(mandado.como), vistos: mandado.vistos })
    onCerrar()
  }

  const bien = !!cuanto && !errorDelImporte
  const conLoMismo = !conTarjeta ? 'same' : movimiento.manual ? 'sameCard' : 'sameTerminal'
  const nota = como === 'BANK_TRANSFER' ? 'transfer' : como === 'SAME' && conLoMismo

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
      apagado={!congelado && faltaMarcar}
      onAceptar={regresar}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <AvisosDeDinero
          envio={envio}
          vieja={vieja}
          lectura={lectura}
          enSuCampo={
            tipo === 'importe' ||
            (tipo === 'forma' && refundWays.length > 0) ||
            (tipo === 'caja' && mandado?.como === 'CASH') ||
            (tipo === 'fecha' && pideDia)
          }
          yaNo={yaNo}
          cifra={vista}
          ahora={t('detail.money.refund.nowLeft', { amount: Currency(vista) })}
          terminal={{ espera: !!money.atTerminal, onQuitar: onQuitarDeLaTerminal }}
          recuerdo={
            enDuda && (
              <EnQueQuedo
                de="refund"
                duda={enDuda}
                nuevos={devoluciones.filter(m => !enDuda.vistos.includes(m.id))}
                esElMio={m => aCentavos(m.amount + m.tip) === enDuda.importe && m.method === enDuda.forma}
              />
            )
          }
          mandado={
            mandado && [
              Currency(mandado.cuanto),
              etiquetaDeMetodo(metodoDe(mandado.como), tPago),
              mandado.caja?.name,
              mandado.dia && t('detail.money.dueOn.summary', { date: leerDia(mandado.dia) }),
            ]
          }
        />
      }
    >
      {!congelado && (
        <>
          <p className="break-words text-sm font-medium">
            {/* Corregido hacia abajo, lo que quedó; hacia arriba, lo de este renglón: lo demás se regresa desde el suyo. */}
            {[
              [
                Currency(Math.min(movimiento.amount, movimiento.enteredAmount)),
                tip > 0 && t('detail.money.movement.tip', { sign: '+', amount: Currency(tip) }),
              ]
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
            {bien && !vieja && (tip > 0 || diceQueSeDebe) && (
              <div role="status" className="flex flex-col gap-1 text-sm font-medium">
                {tip > 0 && (
                  <p>
                    {t(`detail.money.refund.${deVenta > 0 ? 'split' : 'onlyTip'}`, {
                      sale: Currency(deVenta),
                      tip: Currency(aCentavos(cuanto - deVenta)),
                    })}
                  </p>
                )}
                {diceQueSeDebe && <p>{t('detail.money.owedAgain', { amount: Currency(deVenta) })}</p>}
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
                onValueChange={cual => {
                  setEscogida(cual as ComoSeRegresa)
                  setMarcadaCon(undefined)
                }}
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
              {pideMarcar && (
                <label htmlFor={YA_DEVUELTA} className="flex min-h-12 cursor-pointer items-center gap-3 text-sm">
                  {/* `focus:` y no `focus-visible:`: tras tocar el botón apagado con el dedo, el anillo es lo que dice qué falta. */}
                  <Checkbox
                    id={YA_DEVUELTA}
                    checked={!faltaMarcar}
                    onCheckedChange={si => setMarcadaCon(si ? refundable : undefined)}
                    className="focus:ring-2 focus:ring-ring focus:ring-offset-2"
                    data-tour={YA_DEVUELTA}
                  />
                  {t('detail.money.refund.alreadyDone')}
                </label>
              )}
            </div>
          )}

          {/* Montada desde que se abre: al escoger «Efectivo» ya se sabe qué cajas hay. */}
          {refundWays.includes('CASH') && (
            <div hidden={como !== 'CASH'}>
              <SelectorDeCaja venueId={venueId} valor={caja} onCambio={setCaja} error={errorDeLaCaja} sale />
            </div>
          )}
          {pideDia && <DiaDePago {...pago.campo} />}
        </>
      )}
    </Ventana>
  )
}
