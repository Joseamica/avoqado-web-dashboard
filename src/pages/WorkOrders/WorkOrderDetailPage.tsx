import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, MoreHorizontal } from 'lucide-react'
import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
import { DatoOculto } from '@/components/ContactoOculto'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useWorkOrderAction, useWorkOrderDetail, useWorkOrderSettings, workOrderKeys } from '@/hooks/use-work-orders'
import { esNoEncontrado } from '@/lib/falloDeCarga'
import { conTope, marcarViejas } from '@/lib/lecturaVieja'
import { cambioLaCuenta, sinRespuestaClara } from '@/lib/sinRespuestaClara'
import {
  approveWorkOrder,
  cancelWorkOrder,
  discardWorkOrderChange,
  moveWorkOrderDate,
  moveWorkOrderItem,
  renewWorkOrderLink,
  sendWorkOrder,
} from '@/services/workOrder.service'
import type { AjustesVista, FichaVista } from '@/types/workOrder'
import { useVenueDateTime } from '@/utils/datetime'
import { accionesDe, estadoDe, fueLaNuestra, mensajeDe, pasoDe, type Accion } from './acciones'
import { PaginaNoDisponible } from './components/PaginaNoDisponible'
import { CotizadorModal } from './cotizador/CotizadorModal'
import { CancelarDialog } from './ficha/CancelarDialog'
import { Cotizaciones } from './ficha/Cotizaciones'
import { Dinero } from './ficha/dinero/Dinero'
import { EnLaTerminal } from './ficha/dinero/Terminal'
import { VentanasDeDinero, type DineroAbierto } from './ficha/dinero/VentanasDeDinero'
import { FechaDialog } from './ficha/FechaDialog'
import { Fotos } from './ficha/Fotos'
import { Historial } from './ficha/Historial'
import { MandarDialog } from './ficha/MandarDialog'
import { Piezas } from './ficha/Piezas'
import { PreguntaDialog } from './ficha/PreguntaDialog'
import { motivoDelNo } from './motivoDelNo'
import { useDias } from './useDias'

/** La ficha de un encargo. Se abre aunque la función esté apagada en la sucursal: lo que ya existe se termina. */
export default function WorkOrderDetailPage() {
  const { t } = useTranslation('workOrders')
  const { workOrderId = '' } = useParams()
  const { venueId } = useCurrentVenue()
  const ajustes = useWorkOrderSettings(venueId ?? undefined)
  if (ajustes.isLoading) return <Cargando />
  if (ajustes.data?.available !== true) return <PaginaNoDisponible query={ajustes} detalle={t('detail.unavailable')} />
  return <Ficha key={`${venueId}:${workOrderId}`} venueId={venueId!} id={workOrderId} ajustes={ajustes.data} />
}

const Cargando = () => {
  const { t } = useTranslation('workOrders')
  return (
    <div className="flex justify-center py-16" role="status" aria-label={t('detail.loading')}>
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

/** Lo que se le pide al SERVIDOR. Su nombre es su llave en `doing`, `done`, `failed` y `unknown`. */
type Que = Extract<Accion['tipo'], 'send' | 'approve' | 'discard' | 'newLink' | 'moveDate' | 'cancel'> | 'movePiece'
/** `ficha`: la que la persona leyó al abrirla; su versión es la que se manda. `cambio`: ya se dijo que hay una más nueva y falta leerla. */
type Abierta = { accion: Exclude<Accion, { tipo: 'send' | 'renew' | 'edit' | 'money' }>; ficha: FichaVista; vez: number; cambio?: boolean }
type Mandar = Extract<Accion, { tipo: 'share' }>

function Ficha({ venueId, id, ajustes }: { venueId: string; id: string; ajustes: AjustesVista }) {
  const { t } = useTranslation('workOrders')
  const { fullBasePath } = useCurrentVenue()
  const { can } = useAccess()
  const { toast } = useToast()
  const { formatDate } = useVenueDateTime()
  const { entrega } = useDias()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
  const qc = useQueryClient()
  const query = useWorkOrderDetail(venueId, id)
  const accion = useWorkOrderAction(venueId)
  const ficha = query.data

  const [editando, setEditando] = useState(false)
  const [ventana, setVentana] = useState<Abierta | null>(null)
  // Aparte de `ventana`, que se queda para que su texto no cambie mientras se desvanece.
  const [abierta, setAbierta] = useState(false)
  const [dinero, setDinero] = useState<DineroAbierto | null>(null)
  const [haciendo, setHaciendo] = useState<Que | 'share' | null>(null)
  const [revisando, setRevisando] = useState(false)
  /** `pieza`: la que no se pudo mover; se dice junto a ella. */
  const [fallo, setFallo] = useState<{ titulo: string; detalle?: string; pieza?: string } | null>(null)
  const [moviendo, setMoviendo] = useState<string>()
  // Aquí y no en su ventana: cerrarla y volverla a abrir no pierde lo escrito.
  const [motivo, setMotivo] = useState('')
  const enCurso = useRef(false)
  const sigueAqui = useRef(true)
  useEffect(() => {
    sigueAqui.current = true
    return () => void (sigueAqui.current = false)
  }, [])

  const folio = ficha?.folio
  useEffect(() => {
    if (!folio) return
    setCustomSegment(id, folio)
    return () => clearCustomSegment(id)
  }, [id, folio, setCustomSegment, clearCustomSegment])

  const abrir = (cual: Abierta['accion'], de: FichaVista) => {
    setFallo(null)
    setVentana(v => ({ accion: cual, ficha: de, vez: (v?.vez ?? 0) + 1 }))
    setAbierta(true)
  }

  /**
   * Lo que le sale al cliente parte de lo que hay ahora, no de lo que se leyó al llegar: se vuelve a leer y sólo se abre si todavía toca. Si no se pudo
   * leer, `AvisoDeCarga` lo dice y ofrece «Reintentar».
   */
  const revisarYAbrir = async (antes: FichaVista, texto: Mandar['texto']) => {
    if (enCurso.current) return
    enCurso.current = true
    setHaciendo('share')
    setFallo(null)
    const leyendo = query.refetch()
    // Sin red la lectura se queda esperando a que vuelva: no se espera con ella, o la ventana saldría sola más tarde.
    const leida = onlineManager.isOnline() ? await leyendo : null
    enCurso.current = false
    setHaciendo(null)
    if (!sigueAqui.current || !leida?.isSuccess) return
    const sigue = accionesDe(leida.data, can).find((a): a is Mandar => a.tipo === 'share' && a.texto === texto)
    if (sigue) abrir(sigue, leida.data)
    else setFallo({ titulo: t('detail.changed'), detalle: pasoDe(antes, leida.data, t) })
  }

  // La lista manda aquí con `mandar` al crear y mandar un encargo, o con `fallo` si se guardó y no se mandó. Se borra de la dirección antes de abrir: al
  // recargar o volver con «Atrás» ya no está.
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const alLlegar = useRef(revisarYAbrir)
  alLlegar.current = revisarYAbrir
  const mandar = state?.mandar === true
  const noSeMando = state?.fallo
  useEffect(() => {
    if (!(mandar || noSeMando) || !ficha) return
    navigate(pathname + search, { replace: true, state: null })
    if (noSeMando) setFallo(noSeMando)
    else void alLlegar.current(ficha, 'sendAgain')
  }, [mandar, noSeMando, ficha, navigate, pathname, search])

  const volver = (
    <Link
      to={`${fullBasePath}/work-orders`}
      className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t('detail.back')}
    </Link>
  )
  if (query.isLoading) return <Cargando />
  if (!ficha)
    return (
      <div className="flex flex-col gap-4 p-4 md:p-6">
        {volver}
        {esNoEncontrado(query.error) ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
            <h1 className="text-xl font-semibold">{t('detail.notFound.title')}</h1>
            <p className="text-sm text-muted-foreground">{t('detail.notFound.description')}</p>
          </div>
        ) : (
          <AvisoDeCarga query={query} hayDatos={false} />
        )}
      </div>
    )

  const abrirMandar = (de: FichaVista) => abrir({ tipo: 'share', texto: 'sendAgain', mensaje: mensajeDe(de) }, de)
  const cerrar = () => setAbierta(false)

  /**
   * Una acción a la vez, y se dice cómo terminó aunque la persona ya se haya ido. Sin respuesta no se dice que falló: se vuelve a leer y, si ya se ve
   * hecha y fue la nuestra (`desde` y `quedo`: ver `fueLaNuestra`), se sigue como si nada. `pieza`: sólo al mover una.
   */
  const hacer = async (
    que: Que,
    desde: number | null,
    peticion: () => Promise<FichaVista>,
    quedo: (f: FichaVista) => boolean,
    pieza?: { id: string; piece: string; to: string },
  ) => {
    if (enCurso.current) return
    enCurso.current = true
    setHaciendo(que)
    setFallo(null)
    setMoviendo(pieza?.id)
    const conFolio = { ...pieza, folio: ficha.folio }
    const seQueda = que === 'moveDate' || que === 'cancel'
    const listo = (nueva: FichaVista) => {
      const daLiga = que === 'send' || que === 'newLink'
      if (sigueAqui.current && daLiga) return abrirMandar(nueva)
      cerrar()
      toast({ title: t(`detail.done.${que}`, conFolio), description: daLiga ? t('detail.done.stillToShare') : undefined })
    }
    const noQuedo = (titulo: string, detalle: string) => {
      if (!sigueAqui.current) return toast({ title: titulo, description: detalle, variant: 'destructive', duration: 10_000 })
      // Lo que alguien escribió se queda abierto con el aviso adentro. Una pregunta se cierra: lo que decía puede ya no ser cierto.
      if (!seQueda) cerrar()
      setFallo({ titulo, detalle, pieza: pieza?.id })
    }
    try {
      listo(await accion.mutateAsync(peticion))
    } catch (error) {
      if (sinRespuestaClara(error) && !cambioLaCuenta(error)) {
        setRevisando(true)
        const leida = await conTope(query.refetch({ cancelRefetch: false }))
        if (leida?.isSuccess && fueLaNuestra(leida.data, { desde, quedo, cancela: que === 'cancel' })) listo(leida.data)
        else noQuedo(t(`detail.unknown.${que}`, conFolio), t(sigueAqui.current ? 'detail.checkHere' : 'detail.checkThere'))
      } else {
        const cambio = (error as { response?: { data?: { code?: unknown } } }).response?.data?.code === 'WORK_ORDER_CHANGED'
        // Si entró otra persona en este navegador tampoco se sabe, y no se averigua: la lectura ya sería a su nombre.
        noQuedo(
          t(`detail.${cambioLaCuenta(error) ? 'unknown' : 'failed'}.${que}`, conFolio),
          cambio ? t('detail.changed') : motivoDelNo(error, t, sigueAqui.current, can),
        )
        if (cambio && seQueda) setVentana(v => v && { ...v, cambio })
      }
    } finally {
      enCurso.current = false
      setHaciendo(null)
      setMoviendo(undefined)
      setRevisando(false)
    }
  }

  // Ya se dijo que cambió y ya se leyó: la ventana dice en qué quedó y desde aquí sigue con eso.
  if (ventana?.cambio && !query.vieja) {
    setVentana({ ...ventana, ficha, cambio: false })
    const nueva = entrega(ficha)
    // «5:30 p.m.» ya trae su punto.
    const laMovieron =
      ventana.accion.tipo === 'moveDate' &&
      nueva !== entrega(ventana.ficha) &&
      (ficha.promisedOn ? t('detail.date.nowOn', { date: nueva }).replace(/\.\.$/, '.') : t('detail.date.nowNone'))
    setFallo(f => f && { ...f, detalle: [t('detail.changed'), pasoDe(ventana.ficha, ficha, t), laMovieron].filter(Boolean).join(' ') })
  }

  const acciones = accionesDe(ficha, can)
  const pedirDinero = (cual: DineroAbierto) => {
    setFallo(null)
    // Lo que mueve dinero parte de lo que hay ahora: hasta que llegue una lectura buena, su ventana no manda nada.
    marcarViejas(qc, { queryKey: workOrderKeys.detail(venueId, id) })
    setDinero(cual)
  }
  const tocar = (a: Accion) => {
    if (a.tipo === 'send')
      return void hacer(
        'send',
        ficha.version,
        () => sendWorkOrder(venueId, id, ficha.version),
        f => !f.draft && f.pending?.number === a.version,
      )
    if (a.tipo === 'share') return void revisarYAbrir(ficha, a.texto)
    if (a.tipo === 'money') return pedirDinero({ accion: a.accion })
    if (a.tipo !== 'renew' && a.tipo !== 'edit') return abrir(a, ficha)
    setFallo(null)
    setEditando(true)
  }
  const aceptar = ({ accion: a, ficha: leida }: Abierta) => {
    const { version } = leida
    if (a.tipo === 'approve')
      void hacer(
        'approve',
        version,
        () => approveWorkOrder(venueId, id, { expectedVersion: version, quoteNumber: a.version }),
        f => f.agreed?.number === a.version,
      )
    if (a.tipo === 'discard')
      void hacer(
        'discard',
        version,
        () => discardWorkOrderChange(venueId, id, version),
        f => !f.draft && (f.agreed ?? f.pending)?.number === a.queda && !(f.agreed && f.pending),
      )
    if (a.tipo === 'newLink')
      void hacer(
        'newLink',
        version,
        () => renewWorkOrderLink(venueId, id, version),
        f => f.link !== leida.link,
      )
  }

  const mover = (pieza: FichaVista['items'][number], a: string, nombre: string) =>
    void hacer(
      'movePiece',
      null,
      () => moveWorkOrderItem(venueId, id, pieza.id, a),
      f => f.items.some(p => p.id === pieza.id && (p.ready ? 'ready' : p.stageId) === a),
      { id: pieza.id, piece: pieza.title, to: nombre },
    )

  const apagado = !!haciendo || query.vieja
  const espera = haciendo ? t(revisando ? 'detail.doing.checking' : `detail.doing.${haciendo}`) : ''
  const boton = (a: Accion, variant?: 'outline') => {
    const mandando = (a.tipo === 'send' || a.tipo === 'share') && haciendo === a.tipo
    return (
      <Button
        key={a.texto}
        // Deshacer no es lo que sigue, aunque sea lo único que haya.
        variant={a.texto === 'undoDelivery' ? 'outline' : variant}
        disabled={apagado}
        onClick={() => tocar(a)}
        data-tour={`work-order-${a.tipo === 'money' ? a.texto : a.tipo}`}
      >
        {mandando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
        {mandando ? espera : t(`detail.actions.${a.texto}`)}
      </Button>
    )
  }
  // Lo recibido antes y la factura del contador casi nunca hacen falta: siempre van en «⋯», aunque sean lo único.
  const [fuerte, segunda] = acciones.filter(a => a.texto !== 'receivedBefore' && a.texto !== 'invoicedOutside')
  const demas = acciones.filter(a => a !== fuerte && a !== segunda)
  // Cada cuenta pagada ya es una venta: aquí se llega a ella, también cuando no queda nada más que hacer.
  const ventas = can('orders:read') ? (ficha.money?.accounts.filter(c => c.state === 'PAID') ?? []) : []
  const opcion = (a: Accion) => (
    <DropdownMenuItem
      key={a.texto}
      className={a.texto === 'cancel' ? 'text-destructive focus:text-destructive' : undefined}
      onSelect={() => tocar(a)}
    >
      {t(`detail.actions.${a.texto}`)}
    </DropdownMenuItem>
  )
  const aviso: ReactNode = fallo && (
    <Alert variant="destructive">
      <AlertTitle className="line-clamp-none">{fallo.titulo}</AlertTitle>
      {fallo.detalle && <AlertDescription>{fallo.detalle}</AlertDescription>}
    </Alert>
  )
  // También dentro de las ventanas con algo escrito: tapan la página, y su botón se apaga mientras no se lea bien.
  // «Actualizando…» sale también al volver a la pestaña: ahí nada se apaga, pero la cifra puede ser de antes.
  const lectura = (
    <>
      <AvisoDeCarga query={query} hayDatos deUnRegistro textoConDatos={t('detail.stale')} />
      <Actualizando query={{ ...query, vieja: query.vieja || query.isRefetching }} />
    </>
  )
  const avisos = (
    <>
      {aviso}
      {lectura}
    </>
  )
  const deVentana = { abierta, onCerrar: cerrar, ocupado: !!haciendo, esperando: espera }
  const yaNo = (tipo: Que) => query.vieja || !acciones.some(a => a.tipo === tipo)
  const { agreed } = ficha
  // Si un cambio la sacó del encargo ya no tiene renglón: se dice arriba, como lo demás.
  const conAviso = ficha.items.find(p => p.id === fallo?.pieza)?.id

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-col gap-4">
        {volver}
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="text-xl font-semibold md:text-2xl">{ficha.folio}</h1>
              <Badge variant="secondary">{t(`detail.status.${estadoDe(ficha)}`)}</Badge>
            </div>
            <p className="break-words font-medium">{ficha.customer.name}</p>
            <div className="break-words text-sm text-muted-foreground">
              {ficha.customer.contactoOculto?.telefono && (
                <>
                  <DatoOculto de={ficha.customer} dato="telefono" />
                  {' · '}
                </>
              )}
              {[
                ficha.customer.phone,
                ficha.seller && t('detail.seller', { name: ficha.seller.name }),
                t('detail.created', { date: formatDate(ficha.createdAt) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
          {acciones.length + ventas.length > 0 && (
            <div className="flex flex-wrap gap-2 md:shrink-0 md:justify-end">
              {fuerte && boton(fuerte)}
              {segunda && boton(segunda, 'outline')}
              {demas.length + ventas.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="icon"
                      disabled={apagado}
                      aria-label={t('detail.actions.more')}
                      data-tour="work-order-more-actions"
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {demas.filter(a => a.texto !== 'cancel').map(opcion)}
                    {ventas.map(({ orderId, folio }) => (
                      <DropdownMenuItem key={orderId} asChild>
                        <Link to={`${fullBasePath}/orders/${orderId}`}>
                          {ventas.length > 1 ? t('detail.actions.viewSaleOf', { folio }) : t('detail.actions.viewSale')}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                    {demas.filter(a => a.texto === 'cancel').map(opcion)}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>
      </header>

      {lectura}
      {!abierta && !conAviso && aviso}
      <EnLaTerminal venueId={venueId} ficha={ficha} apagado={apagado} onQuitar={() => pedirDinero({ accion: 'TERMINAL_REMOVE' })} />

      {ficha.status === 'CANCELLED' && (
        <section className="rounded-2xl border border-input bg-card p-4 text-sm md:p-6">
          {ficha.cancelledAt && <p className="font-medium">{t('detail.cancelledOn', { date: formatDate(ficha.cancelledAt) })}</p>}
          {ficha.cancelReason && <p className="break-words">{t('detail.cancelReason', { reason: ficha.cancelReason })}</p>}
        </section>
      )}
      {agreed && <Entrega ficha={ficha} acordada={agreed} />}
      <Dinero
        ficha={ficha}
        apagado={apagado}
        alPedir={(movimiento, accion) => pedirDinero({ accion, movimiento })}
        alCorregirLoDeAntes={() => pedirDinero({ accion: 'RECEIVED_BEFORE' })}
      />
      {ficha.items.length > 0 && (
        <Piezas
          items={ficha.items}
          etapas={ajustes.stages}
          onMover={ficha.status === 'ACCEPTED' && can('work-orders:manage') ? mover : undefined}
          apagado={apagado}
          moviendo={moviendo}
          espera={espera}
          conAviso={conAviso}
          aviso={aviso}
        />
      )}
      <Cotizaciones ficha={ficha} />
      {ficha.photos.length > 0 && <Fotos ficha={ficha} releer={() => void query.refetch({ cancelRefetch: false })} />}
      <Historial venueId={venueId} id={id} />

      {ventana?.accion.tipo === 'share' && (
        <MandarDialog key={ventana.vez} ficha={ventana.ficha} mensaje={ventana.accion.mensaje} abierta={abierta} onCerrar={cerrar} />
      )}
      {(ventana?.accion.tipo === 'approve' || ventana?.accion.tipo === 'discard' || ventana?.accion.tipo === 'newLink') && (
        <PreguntaDialog {...deVentana} key={ventana.vez} accion={ventana.accion} ficha={ventana.ficha} onAceptar={() => aceptar(ventana)} />
      )}
      {ventana?.accion.tipo === 'moveDate' && (
        <FechaDialog
          {...deVentana}
          key={ventana.vez}
          ficha={ventana.ficha}
          apagada={yaNo('moveDate')}
          aviso={avisos}
          onAceptar={(promisedOn, promisedTime) =>
            void hacer(
              'moveDate',
              ventana.ficha.version,
              () => moveWorkOrderDate(venueId, id, { expectedVersion: ventana.ficha.version, promisedOn, promisedTime }),
              f => f.promisedOn === promisedOn && f.promisedTime === promisedTime,
            )
          }
        />
      )}
      {ventana?.accion.tipo === 'cancel' && (
        <CancelarDialog
          {...deVentana}
          key={ventana.vez}
          ficha={ventana.ficha}
          motivo={motivo}
          onMotivo={setMotivo}
          apagada={yaNo('cancel')}
          aviso={avisos}
          onAceptar={reason =>
            void hacer(
              'cancel',
              ventana.ficha.version,
              () => cancelWorkOrder(venueId, id, { expectedVersion: ventana.ficha.version, reason }),
              f => f.status === 'CANCELLED',
            )
          }
        />
      )}
      <VentanasDeDinero
        venueId={venueId}
        abierta={dinero}
        ficha={ficha}
        vieja={query.vieja}
        lectura={lectura}
        motivo={motivo}
        onMotivo={setMotivo}
        alCerrar={() => setDinero(null)}
        alPedir={pedirDinero}
      />
      <CotizadorModal
        venueId={venueId}
        ficha={ficha}
        open={editando}
        onClose={() => setEditando(false)}
        onGuardada={(guardada, siguiente) => {
          setEditando(false)
          if (siguiente === 'mandar') abrirMandar(guardada)
          else if (siguiente) setFallo(siguiente)
        }}
      />
    </div>
  )
}

/** Lo acordado es lo que se aprobó; si después se movió, se enseñan las dos. */
function Entrega({ ficha, acordada }: { ficha: FichaVista; acordada: NonNullable<FichaVista['agreed']> }) {
  const { t } = useTranslation('workOrders')
  const { entrega } = useDias()
  const antes = entrega(acordada)
  const ahora = entrega(ficha)
  return (
    <section aria-label={t('detail.delivery.title')} className="rounded-2xl border border-input bg-card p-4 md:p-6">
      <h2 className="text-base font-semibold">{t('detail.delivery.title')}</h2>
      <p>
        {antes !== ahora
          ? t('detail.delivery.moved', { agreed: antes, now: ahora })
          : ficha.promisedOn
            ? ahora
            : t('detail.delivery.noDate')}
      </p>
    </section>
  )
}
