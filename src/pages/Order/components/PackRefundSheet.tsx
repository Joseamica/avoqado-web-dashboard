/**
 * hz:433063d4:D18 · El paquete de clases en el folio: «Devolver paquete», «Devolver más» y «Ya se devolvió por fuera» (diseño §4.1),
 * y «Retirar el paquete» (§4.2). El dinero del paquete está apartado: sólo esta puerta lo devuelve, un cobro por operación.
 *
 * Cada hoja toma su FOTO del folio al abrirse (las clases, los movimientos y las devoluciones que vio el gerente) y manda esa foto. Si el
 * SERVIDOR contesta que algo cambió (otra devolución, una clase usada, el tope), se vuelve a leer y la hoja se repinta con lo de ahora;
 * nunca manda algo que la pantalla no enseñó. La llave nace al abrir y se reusa en el reintento (D1, `llaveDeEnvio`). El SERVIDOR
 * vuelve a decidir todo: los topes de aquí sólo evitan mandar lo que de seguro rechaza.
 */
import { useEffect, useId, useRef, useState, type MutableRefObject } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { NoCerrarMientras, useVentanaGuardando } from '@/components/ui/no-cerrar-mientras'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { useCandado, useLlaveDeLaVentana } from '@/lib/llaveDeEnvio'
import { leerMonto } from '@/pages/GiftCards/giftCardText'
import {
  codigoDelPaquete,
  devolverPaquete,
  paqueteDelFolioKey,
  registrarDevolucionPorFuera,
  retirarPaquete,
  type CobroDelPaquete,
  type DestinoEfectivo,
  type DevolucionPorFueraBody,
  type DevolverPaqueteBody,
  type EstadoDelPaqueteEnElFolio,
  type PaqueteDelFolio,
} from '@/services/creditPackFolio.service'
import { useVenueDateTime } from '@/utils/datetime'

import {
  clasesDelPaquete,
  cobroParaPorFuera,
  estaVivo,
  aDondeVaElDinero,
  llaveNuevaTras,
  nombreDelDestino,
  nombresDeCobros,
  origenDeLaDevolucion,
  pesos,
  pideRepintar,
  quedaAlRenglon,
  releerPaquete,
  releerSiQuedoEnDuda,
  seDevuelveEnLaTerminal,
  textoDelRechazo,
  trasGuardar,
  unidadDe,
} from '../paqueteDelFolio'

export type ModoDeLaHoja = 'devolver' | 'devolverMas' | 'porFuera'
type Eleccion = {
  cobroId: string
  destino: DestinoEfectivo | null
  /** Lo que se tecleó a mano (`null`: nadie tocó el campo). */ montoTecleado: string | null
}

const aTexto = (cents: number) => (cents / 100).toFixed(2)
const aCentavos = (texto: string): number | null => {
  const n = leerMonto(texto)
  return n === null ? null : Math.round(n * 100)
}
/** Un importe opcional: vacío es 0; mal escrito, `null`. */
const opcional = (texto: string) => (texto.trim() === '' ? 0 : aCentavos(texto))
const clasesVistas = (p: PaqueteDelFolio) => (p.compra?.clases ?? []).map(c => ({ productId: c.productId, restantes: c.restantes }))

// ── La hoja ──────────────────────────────────────────────────────────────

interface SheetProps {
  venueId: string
  orderId: string
  orderItemId: string
  /** El folio como lo ve el panel al abrir la hoja: es la foto que se manda. */
  estado: EstadoDelPaqueteEnElFolio
  modo: ModoDeLaHoja
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Cuándo se abrió el folio: un cobro de otro día dice también su fecha. */
  creadoEn?: string
}

export function PackRefundSheet({ venueId, orderId, orderItemId, estado, modo: modoInicial, open, onOpenChange, creadoEn }: SheetProps) {
  const { t } = useTranslation('orders')
  const queryClient = useQueryClient()
  const [foto, setFoto] = useState(estado)
  const [version, setVersion] = useState(0)
  const [modo, setModo] = useState(modoInicial)
  const [cobroPorFuera, setCobroPorFuera] = useState<string | null>(null)
  // Lo que la persona escogió en «Devolver»: si el folio se repinta tras un rechazo, la hoja vuelve a armarse con esto (si sigue ofrecido).
  const eleccion = useRef<Eleccion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { llave, estrenar } = useLlaveDeLaVentana(open)
  const conCandado = useCandado()
  const paquete = foto.paquetes.find(p => p.orderItemId === orderItemId)

  const alRechazar = async (err: unknown) => {
    setError(textoDelRechazo(err, t))
    if (llaveNuevaTras(err)) estrenar()
    releerSiQuedoEnDuda(queryClient, venueId, orderId, err)
    if (!pideRepintar(err)) return
    try {
      setFoto(await releerPaquete(queryClient, venueId, orderId))
      setVersion(v => v + 1)
    } catch {
      // Sin la relectura se queda la foto de antes; el rechazo ya se dijo.
    }
  }
  const terminar = () => {
    estrenar()
    onOpenChange(false)
  }
  const irAlFolio = () => {
    onOpenChange(false)
    document.getElementById(`pack-line-${orderItemId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const comun = {
    venueId,
    orderId,
    foto,
    llave,
    conCandado,
    onRechazo: alRechazar,
    limpiarError: () => setError(null),
    onDone: terminar,
    creadoEn,
  }

  const titulo = !paquete
    ? ''
    : modo === 'porFuera'
      ? t('pack.external.title', { name: paquete.name })
      : t(modo === 'devolverMas' ? 'pack.sheet.titleMore' : 'pack.sheet.title', { name: paquete.name, total: pesos(paquete.totalCents) })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hasTitle className="flex flex-col max-w-2xl p-0 gap-0 [&>button]:hidden overflow-x-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-border/60">
          <DialogClose asChild>
            <Button variant="secondary" size="icon" className="rounded-full h-9 w-9 cursor-pointer">
              <X className="h-4 w-4" />
            </Button>
          </DialogClose>
          <DialogTitle className="flex-1 text-center text-lg font-semibold pr-9">{titulo}</DialogTitle>
        </div>
        <DialogDescription className="sr-only">
          {modo === 'porFuera' ? t('pack.external.description') : t('pack.sheet.description')}
        </DialogDescription>
        {error && (
          <div className="px-6 pt-4">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        )}
        {paquete &&
          (modo === 'porFuera' ? (
            <PorFuera
              key={`${version}-${cobroPorFuera}`}
              {...comun}
              paquete={paquete}
              cobroId={cobroPorFuera}
              onElegirCobro={setCobroPorFuera}
              onIrAlFolio={irAlFolio}
              onCancel={() => onOpenChange(false)}
            />
          ) : (
            <Devolver
              key={version}
              {...comun}
              paquete={paquete}
              mas={modo === 'devolverMas'}
              eleccion={eleccion}
              onCancel={() => onOpenChange(false)}
              onPorFuera={paymentId => {
                // Otra operación: su propia llave.
                estrenar()
                setError(null)
                setCobroPorFuera(paymentId)
                setModo('porFuera')
              }}
            />
          ))}
      </DialogContent>
    </Dialog>
  )
}

interface ComunProps {
  venueId: string
  orderId: string
  foto: EstadoDelPaqueteEnElFolio
  paquete: PaqueteDelFolio
  llave: string
  conCandado: ReturnType<typeof useCandado>
  onRechazo: (err: unknown) => Promise<void>
  limpiarError: () => void
  onDone: () => void
  onCancel: () => void
  creadoEn?: string
}

function Pie({ children, onCancel }: { children?: React.ReactNode; onCancel: () => void }) {
  const { t: tCommon } = useTranslation('common')
  const guardando = useVentanaGuardando()
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-4 border-t border-border/60">
      <div className="flex-1" />
      <Button variant="secondary" className="rounded-full" onClick={onCancel} disabled={guardando}>
        {tCommon('cancel')}
      </Button>
      {children}
    </div>
  )
}

const primario = 'rounded-full px-6 bg-foreground text-background hover:bg-foreground/90'

// ── «Devolver paquete» y «Devolver más» ──────────────────────────────────

function Devolver({
  venueId,
  orderId,
  foto,
  paquete,
  mas,
  llave,
  conCandado,
  onRechazo,
  limpiarError,
  onDone,
  onCancel,
  creadoEn,
  onPorFuera,
  eleccion,
}: ComunProps & { mas: boolean; onPorFuera: (paymentId: string | null) => void; eleccion: MutableRefObject<Eleccion | null> }) {
  const { t } = useTranslation('orders')
  const { can } = useAccess()
  const { toast } = useToast()
  const qc = useQueryClient()
  const idMonto = useId()
  const formatos = useVenueDateTime()

  const cobros = paquete.cobros.filter(c => c.quedanVentaCents > 0)
  const nombres = nombresDeCobros(cobros, t, formatos, creadoEn, (c, nombre) =>
    t('pack.sheet.paymentLeft', { label: nombre, left: pesos(c.quedanVentaCents) }),
  )
  const queda = quedaAlRenglon(paquete)
  // Lo que viene escrito es el sugerido del SERVIDOR (en «Devolver más», lo que falta), sin pasar de lo que le queda al cobro ni al renglón.
  // Sin sugerido (0, o `null` por ilimitadas o vencido), vacío: nadie devuelve de más por aceptar lo que venía.
  const base = paquete.sugeridoCents
  const inicial = (c?: CobroDelPaquete) => (base == null || base <= 0 || !c ? '' : aTexto(Math.min(base, queda, c.quedanVentaCents)))
  // Con tarjeta de la terminal no hay destino escogido de entrada: el dinero NO regresa a la tarjeta desde aquí y lo escoge una persona.
  const destinoDe = (c?: CobroDelPaquete): DestinoEfectivo | null =>
    !c || seDevuelveEnLaTerminal(c) ? null : ((c.destinos.find(d => can(d.permisoRequerido)) ?? c.destinos[0])?.destino ?? null)

  // Tras repintar por un aviso: el cobro que escogió, si sigue ofrecido (si no, NINGUNO: no se escoge otro en silencio), su destino sólo si
  // sigue ofrecido y lo que tecleó a mano si todavía cabe (si no, el campo vacío). El sugerido es sólo para un campo que nadie tocó.
  const previa = eleccion.current
  const cobroInicial = previa ? cobros.find(c => c.paymentId === previa.cobroId) : cobros[0]
  const destinoInicial = (c?: CobroDelPaquete): DestinoEfectivo | null =>
    !previa
      ? destinoDe(c)
      : c && c.paymentId === previa.cobroId && c.destinos.some(d => d.destino === previa.destino)
        ? previa.destino
        : null
  const [cobroId, setCobroId] = useState(cobroInicial?.paymentId ?? '')
  const [destino, setDestino] = useState(() => destinoInicial(cobroInicial))
  const [tocado, setTocado] = useState(() => previa?.montoTecleado != null)
  const [monto, setMonto] = useState(() => {
    if (previa?.montoTecleado == null) return inicial(cobroInicial)
    const cents = aCentavos(previa.montoTecleado)
    return cobroInicial && cents !== null && cents > 0 && cents <= Math.min(cobroInicial.quedanVentaCents, queda)
      ? previa.montoTecleado
      : ''
  })
  useEffect(() => {
    eleccion.current = { cobroId, destino, montoTecleado: tocado ? monto : null }
  }, [cobroId, destino, tocado, monto, eleccion])
  const cobro = cobros.find(c => c.paymentId === cobroId)
  const elegirCobro = (id: string) => {
    const c = cobros.find(x => x.paymentId === id)
    setCobroId(id)
    setDestino(destinoDe(c))
    if (!tocado) setMonto(inicial(c))
  }

  const montoCents = aCentavos(monto)
  const excede = !!cobro && montoCents !== null && montoCents > Math.min(cobro.quedanVentaCents, queda)
  const topadoPorCobro = !!cobro && cobro.quedanVentaCents < queda && Math.max(base ?? 0, montoCents ?? 0) > cobro.quedanVentaCents
  const elDestino = cobro?.destinos.find(d => d.destino === destino)
  const sinPermiso = !!elDestino && !can(elDestino.permisoRequerido)
  // Una tarjeta de la terminal sólo vuelve a la tarjeta, con la tarjeta presente: el panel no la devuelve «por el mismo medio».
  const deLaTerminal = !!cobro && seDevuelveEnLaTerminal(cobro)
  // Una tarjeta de OTRA terminal (o de otro lado) no se devuelve aquí: se devuelve donde se cobró y se registra.
  const deOtraTerminal = !!cobro && cobro.porFuera && !deLaTerminal && !cobro.destinos.some(d => d.destino === 'MISMO_MEDIO')
  // Tarjetas sin venta por devolver pero con propina: el selector de «por fuera» sí las ofrece.
  const hayPropinaPorFuera = paquete.cobros.some(c => c.quedanVentaCents === 0 && cobroParaPorFuera(c))
  const sinVerLosCobros = paquete.cobros.length === 0 && !can('payments:read')
  const clases = mas ? null : clasesDelPaquete(paquete)

  const mutation = useMutation({
    mutationFn: (body: DevolverPaqueteBody) => devolverPaquete(venueId, orderId, paquete.orderItemId, body),
    onSuccess: (res, body) => {
      // El renglón se pinta con el paquete de la respuesta (sin cambiar la hora de la lectura: los botones esperan la relectura de verdad).
      if (res?.paquete) {
        qc.setQueryData<EstadoDelPaqueteEnElFolio>(
          paqueteDelFolioKey(venueId, orderId),
          old => (old ? { ...old, paquetes: old.paquetes.map(p => (p.orderItemId === res.paquete.orderItemId ? res.paquete : p)) } : old),
          { updatedAt: qc.getQueryState(paqueteDelFolioKey(venueId, orderId))?.dataUpdatedAt },
        )
      }
      trasGuardar(qc, venueId, orderId, body.paymentId)
      toast({ title: t('pack.sheet.success') })
      onDone()
    },
  })

  // Tras repintar, el paquete pudo dejar de admitir esta operación (otro gerente lo retiró): se dice el rechazo y ya no se manda.
  const vale = mas ? paquete.devolverMas : estaVivo(paquete)
  const puedeMandar =
    vale && !!cobro && !!elDestino && !sinPermiso && montoCents !== null && montoCents > 0 && !excede && !mutation.isPending
  const devolver = () =>
    conCandado(async () => {
      if (!cobro || !destino || montoCents === null) return
      limpiarError()
      await mutation
        .mutateAsync({
          idempotencyKey: llave,
          paymentId: cobro.paymentId,
          amountCents: montoCents,
          destino,
          clasesVistas: clasesVistas(paquete),
          movimientosVistos: paquete.compra?.movimientos ?? 0,
          devolucionesDelFolioVistas: foto.devolucionesDelFolio.map(d => d.refundPaymentId),
        })
        .catch(onRechazo)
    })

  const importe = pesos(montoCents ?? 0)
  // Cuando el dinero no regresa por el mismo medio, el botón lo dice («… a saldo a favor …»).
  const adonde = cobro && destino ? aDondeVaElDinero(destino, cobro) : null
  const para = adonde ? { to: t(`pack.sheet.toWhere.${adonde}`) } : null
  const etiqueta = mutation.isPending
    ? t('pack.sheet.refunding')
    : mas
      ? para
        ? t('pack.sheet.refundOnlyTo', { amount: importe, ...para })
        : t('pack.sheet.refundOnly', { amount: importe })
      : clases && clases.restantes > 0
        ? t(para ? 'pack.sheet.refundAndRetireTo' : 'pack.sheet.refundAndRetire', {
            amount: importe,
            count: clases.restantes,
            ...para,
            ...unidadDe(paquete),
          })
        : para
          ? t('pack.sheet.refundAndRetirePackTo', { amount: importe, ...para })
          : t('pack.sheet.refundAndRetirePack', { amount: importe })

  return (
    <>
      <NoCerrarMientras guarda={mutation.isPending} />
      <div className="px-6 py-6 space-y-5 max-h-[60vh] overflow-y-auto">
        {clases && (
          <p className="text-sm font-medium">
            {t('pack.sheet.used', {
              count: clases.total,
              used: clases.total - clases.restantes,
              total: clases.total,
              ...unidadDe(paquete),
            })}
          </p>
        )}
        {mas && paquete.devueltoFueraDespuesDelRetiroCents > 0 && (
          <Alert>
            <AlertDescription>
              {t('pack.sheet.afterRetire', { amount: pesos(paquete.devueltoFueraDespuesDelRetiroCents) })}
            </AlertDescription>
          </Alert>
        )}

        {cobros.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t(sinVerLosCobros ? 'pack.sheet.needsReadPayments' : 'pack.sheet.noPayments')}</p>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-sm font-medium">{t('pack.sheet.fromPayment')}</p>
              <RadioGroup value={cobroId} onValueChange={elegirCobro} data-tour="pack-refund-payment">
                {cobros.map(c => {
                  const texto = nombres.get(c.paymentId) ?? ''
                  return (
                    <label
                      key={c.paymentId}
                      className="flex items-center gap-3 rounded-lg border border-input px-4 py-3 cursor-pointer hover:bg-muted/50"
                    >
                      <RadioGroupItem value={c.paymentId} aria-label={texto} />
                      <span className="text-sm">{texto}</span>
                    </label>
                  )
                })}
              </RadioGroup>
            </div>

            {cobro && deLaTerminal && (
              <div className="space-y-1 rounded-lg border border-input bg-muted/30 px-4 py-3 text-sm">
                <p>{t(estaVivo(paquete) ? 'pack.sheet.terminalCard' : 'pack.sheet.terminalCardRetired')}</p>
                <p className="text-muted-foreground">{t('pack.sheet.terminalCutoff')}</p>
              </div>
            )}
            {cobro && deOtraTerminal && (
              <div className="rounded-lg border border-input bg-muted/30 px-4 py-3 text-sm">
                <p>{t('pack.sheet.otherTerminalCard')}</p>
              </div>
            )}

            {cobro && cobro.destinos.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">{t('pack.sheet.to')}</p>
                <RadioGroup value={destino ?? ''} onValueChange={v => setDestino(v as DestinoEfectivo)}>
                  {cobro.destinos.map(d => (
                    <label key={d.destino} className="flex items-center gap-3 cursor-pointer text-sm">
                      <RadioGroupItem value={d.destino} aria-label={nombreDelDestino(d.destino, cobro, t)} />
                      <span>{nombreDelDestino(d.destino, cobro, t)}</span>
                    </label>
                  ))}
                </RadioGroup>
              </div>
            )}
            {sinPermiso && <p className="text-sm text-destructive">{t('pack.sheet.needsPermission')}</p>}
            {cobro && destino === null && cobro.destinos.length > 0 && (
              <p className="text-xs text-muted-foreground">{t('pack.sheet.pickDestination')}</p>
            )}

            {cobro && cobro.destinos.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor={idMonto}>{t('pack.sheet.amount')}</Label>
                <Input
                  id={idMonto}
                  inputMode="decimal"
                  value={monto}
                  onChange={e => {
                    setTocado(true)
                    setMonto(e.target.value)
                  }}
                  className="h-12 text-base"
                  data-tour="pack-refund-amount"
                />
                {clases && paquete.sugeridoCents !== null && (
                  <p className="text-xs text-muted-foreground">
                    {t('pack.sheet.suggested', {
                      amount: pesos(paquete.sugeridoCents),
                      left: clases.restantes,
                      total: clases.total,
                      ...unidadDe(paquete),
                    })}
                  </p>
                )}
                {!mas && !clases && base != null && base > 0 && (
                  <p className="text-xs text-muted-foreground">{t('pack.sheet.suggestedAmount', { amount: pesos(base) })}</p>
                )}
                {mas && base != null && base > 0 && (
                  <p className="text-xs text-muted-foreground">{t('pack.sheet.suggestedMore', { amount: pesos(base) })}</p>
                )}
                {topadoPorCobro ? (
                  <p className={excede ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                    {t('pack.sheet.capByPayment', { max: pesos(cobro.quedanVentaCents) })}
                  </p>
                ) : (
                  excede && <p className="text-sm text-destructive">{t('pack.sheet.overLine', { max: pesos(queda) })}</p>
                )}
              </div>
            )}
          </>
        )}

        {/* Una tarjeta que ya no tiene venta pero sí propina no sale arriba (aquí sólo se devuelve venta): su devolución se anota por fuera. */}
        {(cobro?.porFuera || hayPropinaPorFuera) && (
          <Button
            variant="outline"
            className="rounded-full"
            disabled={mutation.isPending}
            onClick={() => onPorFuera(hayPropinaPorFuera || !cobro ? null : cobro.paymentId)}
          >
            {t('pack.actions.external')}
          </Button>
        )}
      </div>
      <Pie onCancel={onCancel}>
        {cobros.length > 0 && cobro && cobro.destinos.length > 0 && (
          <Button className={primario} disabled={!puedeMandar} onClick={devolver} data-tour="pack-refund-submit">
            {etiqueta}
          </Button>
        )}
      </Pie>
    </>
  )
}

// ── «Ya se devolvió por fuera» ───────────────────────────────────────────

function PorFuera({
  venueId,
  orderId,
  foto,
  paquete,
  cobroId,
  onElegirCobro,
  llave,
  conCandado,
  onRechazo,
  limpiarError,
  onDone,
  onIrAlFolio,
  onCancel,
  creadoEn,
}: ComunProps & { cobroId: string | null; onElegirCobro: (paymentId: string) => void; onIrAlFolio: () => void }) {
  const { t } = useTranslation('orders')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const formatos = useVenueDateTime()
  const { formatTime } = formatos
  const { can } = useAccess()
  const qc = useQueryClient()
  const ids = { numero: useId(), sinNumero: useId(), descripcion: useId(), loDemas: useId(), propina: useId(), paquete: useId() }

  // Sólo cobros con tarjeta (la terminal de Avoqado, otra terminal o en línea): lo demás lo devuelve Avoqado.
  const tarjetas = paquete.cobros.filter(cobroParaPorFuera)
  const nombresDeLasTarjetas = nombresDeCobros(tarjetas, t, formatos, creadoEn, (c, nombre) =>
    c.quedanPropinaCents > 0
      ? t('pack.sheet.paymentLeftWithTip', { label: nombre, left: pesos(c.quedanVentaCents), tip: pesos(c.quedanPropinaCents) })
      : t('pack.sheet.paymentLeft', { label: nombre, left: pesos(c.quedanVentaCents) }),
  )
  const cobro = tarjetas.find(c => c.paymentId === (cobroId ?? (tarjetas.length === 1 ? tarjetas[0].paymentId : null)))

  const [paso, setPaso] = useState<'previas' | 'captura' | 'confirmar' | null>(null)
  const [numero, setNumero] = useState('')
  const [sinNumero, setSinNumero] = useState(false)
  const [descripcion, setDescripcion] = useState('')
  const [montos, setMontos] = useState<Record<string, string>>({})
  const [loDemas, setLoDemas] = useState('')
  const [propina, setPropina] = useState('')

  const mutation = useMutation({
    mutationFn: (body: DevolucionPorFueraBody) => registrarDevolucionPorFuera(venueId, orderId, body),
    onSuccess: (_res, body) => {
      trasGuardar(qc, venueId, orderId, body.paymentId)
      toast({ title: t('pack.external.success') })
      onDone()
    },
  })

  if (!cobro) {
    return (
      <>
        <div className="px-6 py-6 space-y-3">
          <p className="text-sm font-medium">{t('pack.external.choosePayment')}</p>
          {tarjetas.map(c => (
            <Button key={c.paymentId} variant="outline" className="w-full justify-start" onClick={() => onElegirCobro(c.paymentId)}>
              {nombresDeLasTarjetas.get(c.paymentId)}
            </Button>
          ))}
          {tarjetas.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t(paquete.cobros.length === 0 && !can('payments:read') ? 'pack.sheet.needsReadPayments' : 'pack.sheet.noPayments')}
            </p>
          )}
        </div>
        <Pie onCancel={onCancel} />
      </>
    )
  }

  const hayPrevias = cobro.devolucionesPrevias.length > 0
  const pasoActual = paso ?? (hayPrevias ? 'previas' : 'captura')

  // Un importe por cada paquete de ESTE cobro: el que se eligió sugiere lo que le queda (hasta lo que le queda al cobro); los demás, 0.
  const delCobro = foto.paquetes.filter(p => p.cobros.some(c => c.paymentId === cobro.paymentId))
  const valorDe = (p: PaqueteDelFolio) =>
    montos[p.orderItemId] ?? (p.orderItemId === paquete.orderItemId ? aTexto(Math.min(quedaAlRenglon(p), cobro.quedanVentaCents)) : '')
  const porPaquete = delCobro.map(p => ({ p, cents: opcional(valorDe(p)) }))
  const loDemasCents = opcional(loDemas)
  const propinaCents = opcional(propina)
  const malEscrito = [...porPaquete.map(x => x.cents), loDemasCents, propinaCents].some(c => c === null)
  const sumaPaquetes = porPaquete.reduce((s, x) => s + (x.cents ?? 0), 0)
  const venta = sumaPaquetes + (loDemasCents ?? 0)
  const total = venta + (propinaCents ?? 0)
  const pasaVenta = venta > cobro.quedanVentaCents
  const pasaPropina = (propinaCents ?? 0) > cobro.quedanPropinaCents
  const pasaRenglon = porPaquete.some(x => (x.cents ?? 0) > quedaAlRenglon(x.p))
  const conNumero = sinNumero ? descripcion.trim() !== '' : /[A-Za-z0-9]/.test(numero)
  const listo = !malEscrito && !pasaVenta && !pasaPropina && !pasaRenglon && total > 0 && conNumero

  const registrar = () =>
    conCandado(async () => {
      limpiarError()
      await mutation
        .mutateAsync({
          idempotencyKey: llave,
          paymentId: cobro.paymentId,
          devolucionesDelFolioVistas: foto.devolucionesDelFolio.map(d => d.refundPaymentId),
          receiptNumber: sinNumero ? null : numero.trim(),
          description: sinNumero ? descripcion.trim() : null,
          paquetes: porPaquete
            .filter(x => (x.cents ?? 0) > 0)
            .map(({ p, cents }) => ({
              orderItemId: p.orderItemId,
              amountCents: cents ?? 0,
              clasesVistas: clasesVistas(p),
              movimientosVistos: p.compra?.movimientos ?? 0,
            })),
          loDemasCents: loDemasCents ?? 0,
          propinaCents: propinaCents ?? 0,
        })
        .catch(onRechazo)
    })

  if (pasoActual === 'previas') {
    return (
      <>
        <div className="px-6 py-6 space-y-3">
          <p className="text-sm font-medium">{t('pack.external.previous')}</p>
          <ul className="space-y-1 text-sm">
            {cobro.devolucionesPrevias.map(d => (
              <li key={d.refundPaymentId}>
                {[pesos(d.amountCents), d.quien, origenDeLaDevolucion(d.origen, t), formatTime(d.at)].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{t('pack.external.previousHint')}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-4 border-t border-border/60">
          <Button variant="secondary" className="rounded-full" onClick={onIrAlFolio}>
            {t('pack.external.goToFolio')}
          </Button>
          <Button className={primario} onClick={() => setPaso('captura')}>
            {t('pack.external.itIsAnother')}
          </Button>
        </div>
      </>
    )
  }

  if (pasoActual === 'confirmar') {
    return (
      <>
        <NoCerrarMientras guarda={mutation.isPending} />
        <div className="px-6 py-6">
          <p className="text-base font-medium">
            {cobro.last4
              ? t('pack.external.confirm', { amount: pesos(total), last4: cobro.last4 })
              : t('pack.external.confirmNoLast4', { amount: pesos(total) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-4 border-t border-border/60">
          <Button variant="secondary" className="rounded-full" disabled={mutation.isPending} onClick={() => setPaso('captura')}>
            {t('pack.external.back')}
          </Button>
          <Button className={primario} disabled={mutation.isPending} onClick={registrar} data-tour="pack-external-submit">
            {mutation.isPending ? t('pack.external.saving') : t('pack.external.confirmButton')}
          </Button>
        </div>
      </>
    )
  }

  return (
    <>
      <div className="px-6 py-6 space-y-5 max-h-[60vh] overflow-y-auto">
        <div className="space-y-2">
          {!sinNumero && (
            <div className="space-y-1.5">
              <Label htmlFor={ids.numero}>{t('pack.external.receiptNumber')}</Label>
              <Input
                id={ids.numero}
                value={numero}
                onChange={e => setNumero(e.target.value)}
                maxLength={100}
                placeholder={t('pack.external.receiptPlaceholder')}
                className="h-12 text-base"
                data-tour="pack-external-number"
              />
            </div>
          )}
          <div className="flex items-center gap-2">
            <Checkbox id={ids.sinNumero} checked={sinNumero} onCheckedChange={v => setSinNumero(v === true)} />
            <Label htmlFor={ids.sinNumero} className="cursor-pointer font-normal">
              {t('pack.external.noNumber')}
            </Label>
          </div>
          {sinNumero && (
            <div className="space-y-1.5">
              <Label htmlFor={ids.descripcion}>{t('pack.external.descriptionLabel')}</Label>
              <Textarea id={ids.descripcion} value={descripcion} onChange={e => setDescripcion(e.target.value)} maxLength={500} />
            </div>
          )}
        </div>

        <div className="space-y-3">
          <p className="text-sm font-medium">{t('pack.external.whatWasRefunded')}</p>
          {porPaquete.map(({ p, cents }, i) => (
            <div key={p.orderItemId} className="space-y-1">
              <Label htmlFor={`${ids.paquete}-${i}`}>{p.name}</Label>
              <Input
                id={`${ids.paquete}-${i}`}
                inputMode="decimal"
                value={valorDe(p)}
                onChange={e => setMontos(m => ({ ...m, [p.orderItemId]: e.target.value }))}
                className="h-12 text-base"
              />
              {(cents ?? 0) > quedaAlRenglon(p) && (
                <p className="text-sm text-destructive">{t('pack.sheet.overLine', { max: pesos(quedaAlRenglon(p)) })}</p>
              )}
            </div>
          ))}
          <div className="space-y-1">
            <Label htmlFor={ids.loDemas}>{t('pack.external.rest')}</Label>
            <Input
              id={ids.loDemas}
              inputMode="decimal"
              value={loDemas}
              onChange={e => setLoDemas(e.target.value)}
              className="h-12 text-base"
            />
            <p className="text-xs text-muted-foreground">
              {t('pack.external.upTo', { max: pesos(Math.max(0, cobro.quedanVentaCents - sumaPaquetes)) })}
            </p>
            {pasaVenta && (
              <p className="text-sm text-destructive">
                {t('pack.external.overPayment', { max: pesos(Math.max(0, cobro.quedanVentaCents - sumaPaquetes)) })}
              </p>
            )}
          </div>
          {cobro.quedanPropinaCents > 0 && (
            <div className="space-y-1">
              <Label htmlFor={ids.propina}>{t('pack.external.tip')}</Label>
              <Input
                id={ids.propina}
                inputMode="decimal"
                value={propina}
                onChange={e => setPropina(e.target.value)}
                className="h-12 text-base"
              />
              <p className="text-xs text-muted-foreground">{t('pack.external.upTo', { max: pesos(cobro.quedanPropinaCents) })}</p>
              {pasaPropina && (
                <p className="text-sm text-destructive">{t('pack.external.overTip', { max: pesos(cobro.quedanPropinaCents) })}</p>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-4 border-t border-border/60">
        {hayPrevias && (
          <Button variant="secondary" className="rounded-full" onClick={() => setPaso('previas')}>
            {t('pack.external.back')}
          </Button>
        )}
        <div className="flex-1" />
        <Button variant="secondary" className="rounded-full" onClick={onCancel}>
          {tCommon('cancel')}
        </Button>
        <Button className={primario} disabled={!listo} onClick={() => setPaso('confirmar')}>
          {t('pack.external.review')}
        </Button>
      </div>
    </>
  )
}

// ── «Retirar el paquete» ─────────────────────────────────────────────────

interface RetireProps {
  venueId: string
  orderId: string
  paquete: PaqueteDelFolio
  /** El faltante del caso que vio el gerente (desde el caso); `null` desde el renglón. */
  faltanteVistoCents: number | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Avisa si su petición va en camino (quien lo abrió no lo cierra mientras tanto). */
  onPendiente?: (pendiente: boolean) => void
}

/** «Retirar el paquete»: deja la compra devuelta y sus saldos en 0, sin mover dinero. Confirma con las clases que se retiran. */
export function RetirePackDialog({ venueId, orderId, paquete: inicial, faltanteVistoCents, open, onOpenChange, onPendiente }: RetireProps) {
  const { t } = useTranslation('orders')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const qc = useQueryClient()
  const [paquete, setPaquete] = useState(inicial)
  const { llave, estrenar } = useLlaveDeLaVentana(open)
  const conCandado = useCandado()
  const clases = clasesDelPaquete(paquete)

  const mutation = useMutation({
    mutationFn: () =>
      retirarPaquete(venueId, orderId, paquete.orderItemId, {
        idempotencyKey: llave,
        clasesVistas: clasesVistas(paquete),
        movimientosVistos: paquete.compra?.movimientos ?? 0,
        faltanteVistoCents,
      }),
    onSuccess: res => {
      estrenar()
      toast({ title: res?.resultado === 'YA_TIENE_DINERO' ? t('pack.retire.alreadyFunded') : t('pack.retire.success') })
      trasGuardar(qc, venueId, orderId)
      onOpenChange(false)
    },
  })

  useEffect(() => {
    onPendiente?.(mutation.isPending)
    return () => onPendiente?.(false)
  }, [mutation.isPending, onPendiente])

  const retirar = () =>
    conCandado(async () => {
      await mutation.mutateAsync().catch(async err => {
        toast({ title: t('pack.errors.title'), description: textoDelRechazo(err, t), variant: 'destructive' })
        if (llaveNuevaTras(err)) estrenar()
        releerSiQuedoEnDuda(qc, venueId, orderId, err)
        if (!pideRepintar(err)) return
        try {
          const ahora = (await releerPaquete(qc, venueId, orderId)).paquetes.find(p => p.orderItemId === paquete.orderItemId)
          // Si cambió el caso, sus números se repintan en el folio; si cambiaron las clases, aquí mismo.
          if (codigoDelPaquete(err) === 'PACK_CASE_CHANGED' || !ahora || !estaVivo(ahora)) onOpenChange(false)
          else setPaquete(ahora)
        } catch {
          onOpenChange(false)
        }
      })
    })

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('pack.retire.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {clases && clases.restantes > 0
              ? t('pack.retire.body', { count: clases.restantes, name: paquete.name, ...unidadDe(paquete) })
              : t('pack.retire.bodyPack', { name: paquete.name, ...unidadDe(paquete) })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending}>{tCommon('cancel')}</AlertDialogCancel>
          <Button variant="destructive" disabled={mutation.isPending} onClick={retirar} data-tour="pack-retire-confirm">
            {mutation.isPending ? t('pack.retire.retiring') : t('pack.actions.retire')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
