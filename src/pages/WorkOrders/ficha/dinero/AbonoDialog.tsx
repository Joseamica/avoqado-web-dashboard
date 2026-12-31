import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { RadioGroup } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/hooks/use-toast'
import { yaSeSupo } from '@/lib/avisosDeGuardado'
import { etiquetaDeMetodo } from '@/pages/Payment/etiquetaDeMetodo'
import { Ventana } from '@/pages/Reservations/components/Ventana'
import { addWorkOrderPayment } from '@/services/workOrder.service'
import type { AbonoInput, DineroVista, FichaVista, MovimientoVista } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { importeIlegible, leerImporte } from '@/utils/leerNumero'
import { CampoDeImporte } from './CampoDeImporte'
import { Opcion } from './Opcion'
import { ID_DE_LA_CAJA, SelectorDeCaja, type Caja } from './SelectorDeCaja'
import { useEnvioDeDinero } from './useEnvioDeDinero'

const FORMAS = ['CASH', 'BANK_TRANSFER', 'CREDIT_CARD', 'DEBIT_CARD'] as const satisfies readonly AbonoInput['method'][]
const IMPORTE = 'work-order-payment-amount'
const FORMA = 'work-order-payment-method'
/** El del SERVIDOR. */
const TOPE_DE_LA_NOTA = 200

/** Un abono del que no se supo si quedó: cuál, cuándo se intentó y qué movimientos había entonces. Lo que haya de más es de después. */
export interface AbonoEnDuda {
  desde: Date
  /** Para `yaSeSupo`. */
  que?: string
  importe: number
  forma: AbonoInput['method']
  vistos: string[]
}

interface Props {
  venueId: string
  ficha: FichaVista
  money: DineroVista
  /** Se está releyendo, o no se pudo: con lo de antes no se manda nada. `lectura` dice por qué. */
  vieja: boolean
  lectura: ReactNode
  /** Vive fuera de la ventana: cerrarla no lo borra; que quede un abono, sí. */
  enDuda: AbonoEnDuda | null
  onEnDuda: (duda: AbonoEnDuda | null) => void
  onCerrar: () => void
  onTerminal: () => void
  onQuitarDeLaTerminal: () => void
}

/** Anotar lo que el cliente pagó en efectivo, por transferencia o con una tarjeta cobrada fuera de Avoqado. Se monta al abrirla. */
export function AbonoDialog(props: Props) {
  const { venueId, ficha, money, vieja, lectura, enDuda, onEnDuda, onCerrar, onTerminal, onQuitarDeLaTerminal } = props
  const { t } = useTranslation('workOrders')
  const { t: tComun } = useTranslation()
  const { t: tPago } = useTranslation('payment')
  const { formatTime } = useVenueDateTime()
  const { folio, customer } = ficha

  const [importe, setImporte] = useState('')
  const [forma, setForma] = useState<AbonoInput['method']>()
  const [caja, setCaja] = useState<Caja | null>()
  const [nota, setNota] = useState<string>()
  const [revisado, setRevisado] = useState(false)
  const [mandado, setMandado] = useState<{ importe: string; caja?: string; vistos: string[] }>()

  const cuanto = leerImporte(importe)
  const { enviar, enviando, congelado, error } = useEnvioDeDinero({
    venueId,
    id: ficha.id,
    abierta: true,
    alQuedar: () => {
      toast({ title: t('detail.money.payment.done', { amount: Currency(cuanto), folio }) })
      onEnDuda(null)
      onCerrar()
    },
  })
  const tipo = error?.tipo

  useEffect(() => {
    if (tipo === 'importe') enfocar(IMPORTE)
    if (tipo === 'caja') enfocar(ID_DE_LA_CAJA)
    if (tipo !== 'otraOperacion') return
    toast({ title: t('detail.money.payment.previousDone'), description: `${folio} · ${customer.name}` })
    onCerrar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez por cada «no»
  }, [error])

  // Mientras se manda, la ficha ya puede traer lo recién anotado: contra eso no se queja.
  const alDia = !vieja && !enviando
  const falta = money.remaining
  const liquida = !vieja && !!cuanto && cuanto === falta
  const total = money.accounts.find(a => a.state === 'OPEN')?.total ?? falta
  const deLaCaja = forma === 'CASH'
  const conTarjeta = forma === 'CREDIT_CARD' || forma === 'DEBIT_CARD'
  const enTerminal = vieja ? tipo === 'terminal' : !!money.atTerminal
  const yaNo = alDia && !ficha.actions?.includes('COLLECT')

  const delServidor = tipo === 'importe' && importe === mandado?.importe ? error : null
  const errorDelImporte =
    delServidor?.texto ??
    (importeIlegible(importe)
      ? t('quote.errors.amount')
      : alDia && cuanto !== null && cuanto > falta
        ? t('detail.money.payment.amountTooMuch', { amount: Currency(falta) })
        : revisado && !cuanto
          ? t('detail.money.payment.amountMissing')
          : undefined)

  const sinForma = revisado && !forma
  // Si ya escogió otra, de ésa no se ha quejado nadie.
  const errorDeLaCaja =
    tipo === 'caja' && (!caja || caja.register === mandado?.caja)
      ? error!.texto
      : revisado && !caja
        ? t('detail.money.register.missing')
        : undefined

  const anotar = () => {
    if (!congelado) {
      setRevisado(true)
      if (!cuanto || (errorDelImporte && !delServidor)) return enfocar(IMPORTE)
      if (!forma) return enfocar(`${FORMA}-CASH`)
      if (deLaCaja && caja === undefined) return enfocar(ID_DE_LA_CAJA)
      setMandado({ importe, caja: caja?.register, vistos: money.movements.map(m => m.id) })
    }
    // En duda, `enviar` repite lo que ya se mandó y no mira esto.
    void enviar(moneyKey =>
      addWorkOrderPayment(venueId, ficha.id, {
        moneyKey,
        amount: cuanto!,
        method: forma!,
        ...(deLaCaja && caja && { cashRegister: caja.register }),
        expectedRemaining: falta,
        ...(nota?.trim() && { note: nota.trim() }),
      }),
    )
  }
  const cerrar = () => {
    // En duda no se puede cambiar nada: lo escrito es lo que se mandó.
    if (error?.desde) onEnDuda({ desde: error.desde, que: error.que, importe: cuanto!, forma: forma!, vistos: mandado?.vistos ?? [] })
    onCerrar()
  }

  const quedanEnLaNota = TOPE_DE_LA_NOTA - (nota?.length ?? 0)
  const nuevos = enDuda ? money.movements.filter(m => m.kind === 'PAYMENT' && !m.correction && !enDuda.vistos.includes(m.id)) : []
  const esElMio = (m: MovimientoVista) => m.amount === enDuda?.importe && m.method === enDuda.forma
  const yaLoDice = !vieja && !!enDuda
  useEffect(() => {
    if (yaLoDice) yaSeSupo(enDuda?.que)
  }, [yaLoDice, enDuda])
  // «5:12 p.m.» ya trae su punto.
  const sinDosPuntos = (texto: string) => texto.replace(/\.\.$/, '.')
  const mal = (texto: string, boton?: ReactNode) => (
    <Alert variant="destructive">
      <AlertDescription>
        {texto}
        {boton}
      </AlertDescription>
    </Alert>
  )
  const aviso = congelado ? (
    <>
      {mal(error!.texto)}
      <p className="break-words text-sm font-medium">
        {[Currency(cuanto), etiquetaDeMetodo(forma, tPago), deLaCaja && caja?.name, nota?.trim()].filter(Boolean).join(' · ')}
      </p>
    </>
  ) : (
    <>
      {lectura}
      {yaLoDice && (
        <div role="status" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">
          {nuevos.length === 0 && <p>{t('detail.money.payment.notFound', { time: formatTime(enDuda.desde) })}</p>}
          {nuevos.map(({ id, amount, at, by }) => (
            <p key={id}>
              {sinDosPuntos(
                t(by ? 'detail.money.payment.found' : 'detail.money.payment.foundNobody', {
                  amount: Currency(amount),
                  time: formatTime(at),
                  by,
                }),
              )}
            </p>
          ))}
          {nuevos.length > 0 && !nuevos.some(esElMio) && (
            <p>{t('detail.money.payment.yoursNotFound', { amount: Currency(enDuda.importe), time: formatTime(enDuda.desde) })}</p>
          )}
        </div>
      )}
      {enTerminal
        ? mal(
            tipo === 'terminal' ? error!.texto : t('detail.money.payment.atTerminal'),
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              disabled={vieja}
              onClick={onQuitarDeLaTerminal}
              data-tour="work-order-payment-terminal-remove"
            >
              {t('detail.money.payment.remove')}
            </Button>,
          )
        : tipo === 'otro' || tipo === 'fecha'
          ? mal(error!.texto)
          : yaNo
            ? mal(t('detail.money.notNow'))
            : tipo === 'cambio' &&
              mal(
                [t('detail.changed'), !vieja && t('detail.money.payment.nowLeft', { amount: Currency(falta) })].filter(Boolean).join(' '),
              )}
    </>
  )

  return (
    <Ventana
      tour="work-order-payment"
      abierta
      onCerrar={cerrar}
      titulo={t('detail.actions.collect')}
      descripcion={`${folio} · ${customer.name}`}
      boton={t(tipo === 'duda' ? 'detail.money.tryAgain' : liquida ? 'detail.money.payment.saveComplete' : 'detail.actions.collect')}
      esperando={t('detail.money.sending')}
      ocupado={enviando}
      falta={tipo !== 'duda' && (congelado || vieja || yaNo)}
      onAceptar={anotar}
      salir={congelado ? tComun('close') : undefined}
      conCampos
      aviso={
        <>
          <NoCerrarMientras guarda={enviando} />
          {aviso}
        </>
      }
    >
      {!congelado && (
        <>
          <CampoDeImporte
            campo={IMPORTE}
            etiqueta={t('detail.money.payment.amount')}
            valor={importe}
            onCambio={setImporte}
            error={errorDelImporte}
            toque={
              delServidor?.sugerido
                ? { texto: t('detail.money.fill', { amount: Currency(delServidor.sugerido) }), importe: delServidor.sugerido }
                : { texto: t('detail.money.payment.left', { amount: Currency(falta) }), importe: falta, apagado: vieja }
            }
          >
            {liquida && (
              <p role="status" className="text-sm font-medium">
                {t('detail.money.payment.completes', { amount: Currency(total) })}
              </p>
            )}
          </CampoDeImporte>

          <div className="flex flex-col gap-2">
            <Label id={FORMA}>{t('detail.money.payment.method')}</Label>
            <RadioGroup
              aria-labelledby={FORMA}
              aria-invalid={sinForma || undefined}
              aria-describedby={sinForma ? `${FORMA}-error` : undefined}
              className="grid-cols-2"
              value={forma ?? ''}
              onValueChange={cual => setForma(cual as AbonoInput['method'])}
              data-tour={FORMA}
            >
              {FORMAS.map(cual => (
                <Opcion key={cual} id={`${FORMA}-${cual}`} valor={cual}>
                  {etiquetaDeMetodo(cual, tPago)}
                </Opcion>
              ))}
            </RadioGroup>
            {sinForma && (
              <p id={`${FORMA}-error`} role="alert" className="text-sm text-destructive">
                {t('detail.money.payment.methodMissing')}
              </p>
            )}
          </div>

          {/* Montada desde que se abre: al escoger «Efectivo» ya se sabe qué cajas hay. */}
          <div hidden={!deLaCaja}>
            <SelectorDeCaja venueId={venueId} valor={caja} onCambio={setCaja} error={errorDeLaCaja} />
          </div>

          {conTarjeta && (
            <div role="status" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">
              <p>
                {[
                  t('detail.money.payment.card'),
                  ficha.status === 'DELIVERED'
                    ? t('detail.money.payment.cardDelivered', { folio, name: customer.name })
                    : ficha.actions?.includes('TERMINAL') && t('detail.money.payment.cardTerminal'),
                ]
                  .filter(Boolean)
                  .join(' ')}
              </p>
              {ficha.actions?.includes('TERMINAL') && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  disabled={vieja}
                  onClick={onTerminal}
                  data-tour="work-order-payment-terminal"
                >
                  {t('detail.actions.terminal')}
                </Button>
              )}
            </div>
          )}

          {nota === undefined ? (
            <Button
              type="button"
              variant="link"
              className="h-auto self-start p-0"
              onClick={() => setNota('')}
              data-tour="work-order-payment-add-note"
            >
              {t('detail.money.payment.addNote')}
            </Button>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="work-order-payment-note">{t('detail.money.payment.note')}</Label>
              <Textarea
                id="work-order-payment-note"
                rows={2}
                className="md:text-base"
                maxLength={TOPE_DE_LA_NOTA}
                aria-describedby={quedanEnLaNota <= 20 ? 'work-order-payment-note-left' : undefined}
                autoFocus
                value={nota}
                onChange={e => setNota(e.target.value)}
                data-tour="work-order-payment-note"
              />
              {quedanEnLaNota <= 20 && (
                <p id="work-order-payment-note-left" className="text-xs text-muted-foreground">
                  {t('detail.money.payment.noteLeft', { count: quedanEnLaNota })}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </Ventana>
  )
}

const enfocar = (id: string) => document.getElementById(id)?.focus()
