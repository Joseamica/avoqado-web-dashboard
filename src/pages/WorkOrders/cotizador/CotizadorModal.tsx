import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { DateTime } from 'luxon'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DatoOculto, useContacto } from '@/components/ContactoOculto'
import { SelectorDeCliente } from '@/components/SelectorDeCliente'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { useAccess } from '@/hooks/use-access'
import { useWorkOrderSettings, workOrderKeys } from '@/hooks/use-work-orders'
import { falloDeCarga, reintentarSirve } from '@/lib/falloDeCarga'
import { marcarViejas } from '@/lib/lecturaVieja'
import { cn } from '@/lib/utils'
import type { AvisosDeCampo, ErrorDeCampo } from '@/pages/Settings/components/workOrders/borrador'
import { useLeaveGuard } from '@/pages/Settings/FloorPlan/editor/useLeaveGuard'
import type { AjustesVista, FichaVista, TasaDeEncargo } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime, zonaValida } from '@/utils/datetime'
import { leerImporte } from '@/utils/leerNumero'
import {
  avisoDelPrecio,
  conPrecioFijo,
  escritoDe,
  estaVacia,
  MAX,
  piezaNueva,
  revisar,
  yaHayAbonos,
  type Escrito,
  type FotoEscrita,
  type PiezaEscrita,
} from './borrador'
import { CampoDeTexto } from './CampoDeTexto'
import { PiezaForm } from './PiezaForm'
import { preparando, useAlDia, useGuardado, type Despues, type Siguiente } from './useGuardado'

const TASAS: TasaDeEncargo[] = ['IVA_16', 'IVA_8', 'IVA_0', 'EXENTO']

interface Props {
  venueId: string
  /** `null`: un encargo nuevo. */
  ficha: FichaVista | null
  open: boolean
  onClose: () => void
  /**
   * Ya quedó en el SERVIDOR y aquí no falta nada: quien lo abrió lo cierra y abre la ficha. `siguiente`: se mandó y falta pasarle la liga, o por qué no se
   * mandó, para decirlo ahí.
   */
  onGuardada: (ficha: FichaVista, siguiente?: Siguiente) => void
}

/**
 * El Cotizador: escribir la cotización de un encargo (nuevo, o el de `ficha`) y guardarla, mandarla o aprobarla. Quien lo abre pone la llave de lo
 * que se edita en `ficha`; lo que se escribe vive aquí hasta que se cierra.
 */
export function CotizadorModal({ open, ...props }: Props) {
  return open ? <Abierto key={`${props.venueId}:${props.ficha?.id ?? ''}`} {...props} /> : null
}

function Abierto(props: Omit<Props, 'open'>) {
  const { t } = useTranslation('workOrders')
  const query = useWorkOrderSettings(props.venueId)
  // Con lo último que sirvió: si una lectura falla a media captura, lo escrito no se va con ella.
  const [ajustes, setAjustes] = useState<AjustesVista | null>(null)
  const { data } = query
  if (data?.available === true && data !== ajustes) setAjustes(data)
  if (ajustes) return <Formulario {...props} ajustes={ajustes} />

  const seCayo = falloDeCarga(query) && reintentarSirve(query.error)
  return (
    <FullScreenModal
      open
      onClose={props.onClose}
      title={t(props.ficha ? 'quote.titleEdit' : 'quote.titleNew', { folio: props.ficha?.folio })}
    >
      {seCayo || (data && !data.available) || query.isError ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">
          <p className="text-sm text-muted-foreground">{t(seCayo ? 'unavailable.loadError' : 'quote.unavailable')}</p>
          {seCayo && <BotonReintentar query={query} />}
        </div>
      ) : (
        <div className="flex justify-center py-16" role="status" aria-label={t('quote.loading')}>
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}
    </FullScreenModal>
  )
}

function Formulario({ venueId, ficha, ajustes, onClose, onGuardada }: Omit<Props, 'open'> & { ajustes: AjustesVista }) {
  const { t } = useTranslation(['workOrders', 'paymentLinks'])
  const { nombre } = useContacto()
  const { venueTimezone } = useVenueDateTime()
  const hoy = DateTime.now().setZone(zonaValida(venueTimezone)).toISODate()!
  const [escrito, cambiar, ahora] = useAlDia<Escrito>(() => escritoDe(ficha, ajustes, hoy))
  const [intentado, setIntentado] = useState<Despues | null>(null)
  const [clienteOcupado, setClienteOcupado] = useState(false)
  /** Un cliente nuevo a medio escribir: guardar se iría con el que ya estaba elegido. */
  const [altaPendiente, setAltaPendiente] = useState(false)
  const [preguntaSalir, setPreguntaSalir] = useState(false)
  // Aparte de si la ventana está abierta: se sigue leyendo mientras se desvanece.
  const [porQuitar, setPorQuitar] = useState<{ pieza?: PiezaEscrita; nombre?: string; foto?: FotoEscrita } | null>(null)
  const [preguntaQuitar, setPreguntaQuitar] = useState(false)

  // En uno guardado manda con qué permiso se leyó la ficha que se abrió: los ajustes pueden ir adelante, y una sección vacía haría escribir encima de
  // los costos que no trajo. Se queda como al abrir aunque se relea: lo que está en la pantalla salió de aquélla.
  const [losTrae] = useState(!ficha || !!ficha.costsVisible)
  const puedeVerlos = ajustes.markupPercent !== null
  const veCostos = puedeVerlos && losTrae
  const costosPorVer = puedeVerlos && !losTrae
  const queryClient = useQueryClient()
  const idDeLaFicha = ficha?.id
  useEffect(() => {
    // Al cerrar y volver a abrir ya deben venir: quien lo abre espera la relectura.
    if (costosPorVer && idDeLaFicha) marcarViejas(queryClient, { queryKey: workOrderKeys.detail(venueId, idDeLaFicha) })
  }, [costosPorVer, idDeLaFicha, queryClient, venueId])
  const [losVeia, setLosVeia] = useState(true)
  if (losVeia !== veCostos) {
    setLosVeia(veCostos)
    // Ya no los puede ver: el precio que salía de los costos no baja a $0, se queda como lo estaba viendo.
    if (losVeia) cambiar(e => ({ ...e, pieces: e.pieces.map(p => conPrecioFijo(p, e.ivaTratamiento)) }))
  }
  // Lo recibido antes, sólo mientras no se haya mandado: después se corrige en la ficha, porque guardarlo aquí dejaría además un cambio idéntico por mandar.
  // Los dos, como al abrir: si mientras tanto entra un abono, el «no» lo dice el SERVIDOR, y aquí se tiene que poder corregir lo escrito.
  const { can } = useAccess()
  const [puedeLoDeAntes] = useState(
    () => can('work-orders:refund') && (!ficha || (!ficha.agreed && !ficha.pending && !!ficha.actions?.includes('RECEIVED_BEFORE'))),
  )
  const [ivaFijo] = useState(() => yaHayAbonos(ficha))
  const contexto = { ajustes, hoy, veCostos, puedeLoDeAntes }
  const { errores: delEscrito, alMandar, total, anticipo, anticipoDeHoy, vigencia } = revisar(escrito, contexto)
  const delPrecio = avisoDelPrecio(total, ficha?.money)
  // Va en vez de «Elige un cliente.»: primero hay que decidir qué pasa con éste.
  const { 'customer-search': _sinElegir, ...losDemas } = delEscrito
  const faltaElAlta: ErrorDeCampo = {
    texto: 'customer.pending',
    datos: { save: t('paymentLinks:customer.save'), cancel: t('paymentLinks:customer.cancelNew') },
    falta: true,
  }
  const errores = altaPendiente ? { 'customer-name': faltaElAlta, ...losDemas } : delEscrito
  const loQueFrena = (despues: Despues) => Object.keys(despues === 'mandar' ? { ...errores, ...alMandar } : errores)
  const { guardada, altaEnDuda, paso, problema, terminado, estaLimpio, guardar, reintentar, borrarFoto, verActual } = useGuardado({
    venueId,
    ficha,
    contexto,
    cambiar,
    ahora,
    clienteOcupado,
    puede: despues => {
      setIntentado(despues)
      const [primero] = loQueFrena(despues)
      if (primero) document.getElementById(`wq-${primero}`)?.focus()
      return !primero
    },
  })

  const espera = paso ?? (preparando(escrito) ? t('quote.preparingPhotos') : clienteOcupado ? t('paymentLinks:customer.saving') : null)
  const sinSubir = escrito.pieces.some(p => p.photos.some(f => !f.photoId))
  const sucio = !terminado && (sinSubir || altaPendiente || !estaLimpio(escrito))
  const salida = useLeaveGuard({ dirty: sucio, saving: !!paso })

  // En un efecto y no al contestar: para entonces «Salir sin guardar» ya sabe que no hay nada que perder, y quien lo abrió puede navegar.
  const avisar = useRef(onGuardada)
  avisar.current = onGuardada
  useEffect(() => {
    if (terminado) avisar.current(terminado.ficha, terminado.siguiente)
  }, [terminado])

  const errorDe = (campo: string) => {
    const error = errores[campo] ?? alMandar[campo]
    return error && (intentado || !error.falta) ? error : undefined
  }
  const avisos: AvisosDeCampo = {
    props: campo => ({
      id: `wq-${campo}`,
      ...(errorDe(campo) && { 'aria-invalid': true as const, 'aria-describedby': `wq-${campo}-error` }),
    }),
    texto: campo => {
      const error = errorDe(campo)
      return error ? (
        <p id={`wq-${campo}-error`} role="alert" className="text-sm text-destructive">
          {t(`quote.${error.texto}`, error.datos)}
        </p>
      ) : null
    },
  }

  const poner = (cambio: Partial<Escrito>) => cambiar(e => ({ ...e, ...cambio }))
  const enPieza = (id: string, cambio: (p: PiezaEscrita) => PiezaEscrita) =>
    cambiar(e => ({ ...e, pieces: e.pieces.map(p => (p.id === id ? cambio(p) : p)) }))

  /** El SERVIDOR sólo borra las fotos de una pieza que no está en ninguna versión: ni en lo aprobado, ni en lo mandado ni en una que ya se reemplazó. */
  const seBorranSusFotos = ({ itemId, photos }: PiezaEscrita) =>
    photos.length > 0 &&
    !photos.some(f => f.locked) &&
    ![guardada?.agreed, guardada?.pending].some(version => version?.pieces.some(p => p.itemId === itemId))
  const quitarPieza = (pieza: PiezaEscrita) => cambiar(e => ({ ...e, pieces: e.pieces.filter(p => p.id !== pieza.id) }))
  const preguntarSiQuita = (que: NonNullable<typeof porQuitar>) => {
    setPorQuitar(que)
    setPreguntaQuitar(true)
  }

  const pedirCierre = () => {
    if (paso) return
    if (sucio) setPreguntaSalir(true)
    else onClose()
  }

  const seguirAqui = () => {
    setPreguntaSalir(false)
    if (salida.asking) salida.stay()
  }

  const Nombre = ajustes.itemNoun.charAt(0).toLocaleUpperCase() + ajustes.itemNoun.slice(1)
  const nombreDe = (i: number) => `${Nombre} ${i + 1}`
  const { customer, pieces } = escrito
  const clienteFijo = !!guardada || altaEnDuda
  const suNombre = customer && nombre(customer)
  const seccion = 'flex flex-col gap-5 rounded-2xl border border-input bg-card p-4 md:p-6'
  const boton = (despues: Despues, etiqueta: string, variant: 'default' | 'outline') => (
    <Button
      type="button"
      variant={variant}
      className={cn('h-12', despues === 'mandar' && 'col-span-2')}
      disabled={!!espera}
      onClick={() => void guardar(despues)}
      data-tour={`work-order-quote-save-${despues}`}
    >
      {t(`quote.${etiqueta}`)}
    </Button>
  )

  return (
    <>
      <FullScreenModal
        open
        onClose={pedirCierre}
        closeDisabled={!!paso}
        title={guardada ? t('quote.titleEdit', { folio: guardada.folio }) : t('quote.titleNew')}
        contentClassName="bg-muted/30 scroll-pb-56"
      >
        <div className="flex min-h-full flex-col">
          <fieldset disabled={!!paso} className="mx-auto flex w-full min-w-0 max-w-4xl flex-1 flex-col gap-6 p-4 md:p-6">
            {guardada?.agreed && (
              <p className="rounded-xl border border-input bg-card p-4 text-sm font-medium">{t('quote.needsApproval')}</p>
            )}

            <section className={seccion}>
              <h3 className="text-base font-semibold">{t('quote.customer.title')}</h3>
              {clienteFijo ? (
                <div>
                  <p className="font-medium">{suNombre}</p>
                  {customer?.phone && suNombre !== customer.phone && <p className="text-sm text-muted-foreground">{customer.phone}</p>}
                  {customer?.contactoOculto?.telefono && (
                    <div className="text-sm text-muted-foreground">
                      <DatoOculto de={customer} dato="telefono" />
                    </div>
                  )}
                  {!guardada && <p className="mt-2 text-sm text-muted-foreground">{t('quote.customer.locked', { name: suNombre })}</p>}
                </div>
              ) : (
                <div className="space-y-4">
                  {avisos.texto('customer-search')}
                  <SelectorDeCliente
                    venueId={venueId}
                    selected={customer}
                    seCierraAlElegir
                    onChange={elegido => poner({ customer: elegido })}
                    onBusyChange={setClienteOcupado}
                    onPendienteChange={setAltaPendiente}
                    avisoDelAlta={avisos.texto('customer-name')}
                    texto={(llave, datos) => t([`quote.customer.${llave}`, `paymentLinks:customer.${llave}`], datos)}
                    idPrefix="wq-customer"
                    tour="work-order-quote-customer"
                  />
                </div>
              )}
            </section>

            {pieces.map((pieza, i) => (
              <PiezaForm
                key={pieza.id}
                pieza={pieza}
                n={i}
                nombre={nombreDe(i)}
                ajustes={ajustes}
                tasa={escrito.ivaTratamiento}
                veCostos={veCostos}
                costosPorVer={costosPorVer}
                avisos={avisos}
                ocupado={!!espera}
                onChange={cambio => enPieza(pieza.id, cambio)}
                onQuitar={
                  pieces.length > 1
                    ? () => (estaVacia(pieza) ? quitarPieza(pieza) : preguntarSiQuita({ pieza, nombre: pieza.title.trim() || nombreDe(i) }))
                    : undefined
                }
                onQuitarFoto={foto => preguntarSiQuita({ foto })}
                onReintentar={reintentar}
              />
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                className="h-12"
                disabled={pieces.length >= MAX.piezas}
                onClick={() => poner({ pieces: [...pieces, piezaNueva(ajustes)] })}
                data-tour="work-order-quote-piece-add"
              >
                <Plus className="mr-1 h-4 w-4" />
                {t('quote.piece.add', { noun: ajustes.itemNoun })}
              </Button>
              {pieces.length >= MAX.piezas && <p className="text-sm text-muted-foreground">{t('quote.piece.full', { max: MAX.piezas })}</p>}
            </div>

            <section className={seccion}>
              <h3 className="text-base font-semibold">{t('quote.delivery.title')}</h3>
              <div className="grid gap-4 sm:grid-cols-3">
                <CampoDeTexto
                  campo="promisedOn"
                  tipo="date"
                  etiqueta={t('quote.delivery.promisedOn')}
                  valor={escrito.promisedOn}
                  onChange={promisedOn => poner({ promisedOn })}
                  avisos={avisos}
                />
                <CampoDeTexto
                  campo="promisedTime"
                  tipo="time"
                  etiqueta={t('quote.delivery.promisedTime')}
                  valor={escrito.promisedTime}
                  onChange={promisedTime => poner({ promisedTime })}
                  avisos={avisos}
                />
                <CampoDeTexto
                  campo="validUntil"
                  tipo="date"
                  etiqueta={t('quote.delivery.validUntil')}
                  valor={vigencia}
                  onChange={validUntil => poner({ validUntil })}
                  avisos={avisos}
                  ayuda={<p className="text-sm text-muted-foreground">{t('quote.delivery.validUntilHint')}</p>}
                />
              </div>
              <div className="flex flex-col gap-3">
                <Label id="wq-tax">{t('quote.delivery.tax')}</Label>
                <RadioGroup
                  aria-labelledby="wq-tax"
                  aria-describedby={ivaFijo ? 'wq-tax-locked' : undefined}
                  disabled={ivaFijo}
                  className="flex flex-wrap gap-x-6 gap-y-3"
                  value={escrito.ivaTratamiento}
                  onValueChange={tasa => poner({ ivaTratamiento: tasa as TasaDeEncargo })}
                  data-tour="work-order-quote-tax"
                >
                  {TASAS.map(tasa => (
                    <div key={tasa} className="flex items-center gap-2">
                      <RadioGroupItem id={`wq-tax-${tasa}`} value={tasa} />
                      <Label htmlFor={`wq-tax-${tasa}`} className={cn('font-normal', ivaFijo ? 'text-muted-foreground' : 'cursor-pointer')}>
                        {t(`settings.quote.taxOptions.${tasa}`)}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
                {ivaFijo && (
                  <p id="wq-tax-locked" className="text-sm text-muted-foreground">
                    {t('quote.delivery.taxLocked')}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="wq-terms">{t('quote.delivery.terms')}</Label>
                <Textarea
                  rows={4}
                  className="text-base"
                  value={escrito.terms}
                  onChange={e => poner({ terms: e.target.value })}
                  data-tour="work-order-quote-terms"
                  {...avisos.props('terms')}
                />
                {avisos.texto('terms')}
                <p className="text-sm text-muted-foreground">{t('quote.delivery.termsHint')}</p>
              </div>
            </section>

            <section className={seccion}>
              <h3 className="text-base font-semibold">{t('quote.money.title')}</h3>
              <div className="flex flex-wrap items-start gap-x-12 gap-y-4">
                <div>
                  <p className="mb-1.5 text-sm font-medium leading-none">{t('quote.money.total')}</p>
                  <p id="wq-total" tabIndex={-1} className="text-2xl font-semibold outline-none" data-testid="cotizador-total">
                    {Currency(total)}
                  </p>
                  {avisos.texto('total')}
                </div>
                <CampoDeTexto
                  campo="depositAmount"
                  etiqueta={t('quote.money.deposit')}
                  valor={anticipo}
                  onChange={depositAmount => poner({ depositAmount })}
                  avisos={avisos}
                  decimal
                  className="w-full max-w-xs"
                  ayuda={
                    escrito.depositAmount === null ? (
                      <p className="text-sm text-muted-foreground">
                        {t(`quote.money.${ajustes.depositPercent === 100 ? 'depositAutoTotal' : 'depositAuto'}`, {
                          percent: ajustes.depositPercent,
                        })}
                      </p>
                    ) : (
                      anticipoDeHoy > 0 &&
                      leerImporte(anticipo) !== anticipoDeHoy && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                          <span>{t('quote.money.depositToday', { percent: ajustes.depositPercent, amount: Currency(anticipoDeHoy) })}</span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => poner({ depositAmount: null })}
                            data-tour="work-order-quote-deposit-use"
                          >
                            {t('quote.money.depositUse')}
                          </Button>
                        </div>
                      )
                    )
                  }
                />
                {puedeLoDeAntes && (
                  <CampoDeTexto
                    campo="receivedBefore"
                    etiqueta={t('detail.money.receivedBefore')}
                    valor={escrito.receivedBefore}
                    onChange={receivedBefore => poner({ receivedBefore })}
                    avisos={avisos}
                    decimal
                    className="w-full max-w-xs"
                    ayuda={<p className="text-sm text-muted-foreground">{t('quote.money.receivedBeforeHint')}</p>}
                  />
                )}
              </div>
              {delPrecio.length > 0 && (
                <div role="status" className="rounded-xl bg-muted p-4 text-sm font-medium" data-testid="cotizador-precio">
                  {delPrecio.map(({ texto, datos }) => (
                    <p key={texto}>{t(`quote.money.${texto}`, datos)}</p>
                  ))}
                </div>
              )}
            </section>
            <p className="text-sm text-muted-foreground">{t('quote.approveHint')}</p>
          </fieldset>

          <div className="sticky bottom-0 z-10 border-t border-border bg-card" data-pie-pegado>
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 p-4 md:px-6">
              {!veCostos && pieces.some(p => p.costs.length) && <p className="text-sm font-medium">{t('quote.costs.revoked')}</p>}
              {intentado && loQueFrena(intentado).length > 0 && (
                <p className="text-sm font-medium text-destructive">{t('quote.problems.review')}</p>
              )}
              {problema && (
                <div
                  role={problema.quedo ? 'status' : 'alert'}
                  className={cn('flex flex-col items-start gap-1 text-sm', !problema.quedo && 'text-destructive')}
                >
                  <p className="font-medium">{problema.titulo}</p>
                  {problema.detalle && <p>{problema.detalle}</p>}
                  {problema.ver && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-1 text-foreground"
                      onClick={() => verActual(problema.ver!)}
                      data-tour="work-order-quote-see-current"
                    >
                      {t('quote.problems.see')}
                    </Button>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center sm:justify-end">
                {espera && (
                  <p role="status" className="col-span-2 flex items-center gap-2 text-sm text-muted-foreground sm:mr-auto">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {espera}
                  </p>
                )}
                {boton('nada', 'save', 'outline')}
                {boton('aprobar', 'saveAndApprove', 'outline')}
                {boton('mandar', 'saveAndSend', 'default')}
              </div>
            </div>
          </div>
        </div>
      </FullScreenModal>

      {/* onOpenChange sólo baja la bandera propia: «Salir sin guardar» también cierra la ventana, y con stay() cancelaría la navegación que leave()
          acaba de dejar pasar. */}
      <AlertDialog open={preguntaSalir || salida.asking} onOpenChange={abierta => !abierta && setPreguntaSalir(false)}>
        <AlertDialogContent onEscapeKeyDown={seguirAqui}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('quote.leave.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(altaEnDuda && !guardada ? 'quote.leave.unknown' : 'quote.leave.description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={seguirAqui}>{t('quote.leave.stay')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => (salida.asking ? salida.leave() : onClose())} data-tour="work-order-quote-leave-confirm">
              {t('quote.leave.go')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConfirmDialog
        open={preguntaQuitar}
        onOpenChange={setPreguntaQuitar}
        title={porQuitar?.foto ? t('quote.photos.removeTitle') : t('quote.piece.removeTitle', { name: porQuitar?.nombre })}
        description={
          porQuitar?.foto
            ? t('quote.photos.removeDescription')
            : [t('quote.piece.removeDescription'), porQuitar?.pieza && seBorranSusFotos(porQuitar.pieza) && t('quote.piece.removePhotos')]
                .filter(Boolean)
                .join(' ')
        }
        confirmText={t('quote.confirmRemove')}
        cancelText={t('quote.cancel')}
        onConfirm={() => {
          if (porQuitar?.foto) void borrarFoto(porQuitar.foto)
          else if (porQuitar?.pieza) quitarPieza(porQuitar.pieza)
        }}
        variant="destructive"
        icon="delete"
      />
    </>
  )
}
