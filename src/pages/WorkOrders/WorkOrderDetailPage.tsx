import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Loader2, MoreHorizontal } from 'lucide-react'
import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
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
import { conTope, useConVieja } from '@/lib/lecturaVieja'
import { motivoDelError } from '@/lib/motivoDelError'
import { cambioLaCuenta, sinRespuestaClara } from '@/lib/sinRespuestaClara'
import {
  approveWorkOrder,
  cancelWorkOrder,
  discardWorkOrderChange,
  moveWorkOrderDate,
  renewWorkOrderLink,
  sendWorkOrder,
} from '@/services/workOrder.service'
import type { AjustesVista, FichaVista } from '@/types/workOrder'
import { useVenueDateTime } from '@/utils/datetime'
import { accionesDe, type Accion, type Mensaje } from './acciones'
import { PaginaNoDisponible } from './components/PaginaNoDisponible'
import { CotizadorModal } from './cotizador/CotizadorModal'
import { CancelarDialog } from './ficha/CancelarDialog'
import { Cotizaciones } from './ficha/Cotizaciones'
import { FechaDialog } from './ficha/FechaDialog'
import { Fotos } from './ficha/Fotos'
import { Historial } from './ficha/Historial'
import { MandarDialog } from './ficha/MandarDialog'
import { Piezas } from './ficha/Piezas'
import { PreguntaDialog } from './ficha/PreguntaDialog'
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
type Que = Extract<Accion['tipo'], 'send' | 'approve' | 'discard' | 'newLink' | 'moveDate' | 'cancel'>
type Abierta = { accion: Exclude<Accion, { tipo: 'send' | 'renew' | 'edit' }>; ficha: FichaVista; vez: number }

function Ficha({ venueId, id, ajustes }: { venueId: string; id: string; ajustes: AjustesVista }) {
  const { t } = useTranslation('workOrders')
  const { fullBasePath } = useCurrentVenue()
  const { can } = useAccess()
  const { toast } = useToast()
  const { formatDate } = useVenueDateTime()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
  const query = useConVieja(useWorkOrderDetail(venueId, id), workOrderKeys.detail(venueId, id))
  const accion = useWorkOrderAction(venueId)
  const ficha = query.data

  const [editando, setEditando] = useState(false)
  const [ventana, setVentana] = useState<Abierta | null>(null)
  // Aparte de `ventana`, que se queda para que su texto no cambie mientras se desvanece.
  const [abierta, setAbierta] = useState(false)
  const [haciendo, setHaciendo] = useState<Que | null>(null)
  const [revisando, setRevisando] = useState(false)
  const [fallo, setFallo] = useState<{ titulo: string; detalle: string } | null>(null)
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

  const abrir = (cual: Abierta['accion'], de: FichaVista) => {
    setFallo(null)
    setVentana(v => ({ accion: cual, ficha: de, vez: (v?.vez ?? 0) + 1 }))
    setAbierta(true)
  }
  const abrirMandar = (de: FichaVista) => {
    const mensaje: Mensaje = de.pending ? 'quote' : 'order'
    abrir({ tipo: 'share', texto: 'sendAgain', mensaje }, de)
  }
  const cerrar = () => setAbierta(false)

  /**
   * Una acción a la vez, y se dice cómo terminó aunque la persona ya se haya ido. `quedo`: cómo se ve la ficha si sí entró. Sin respuesta no se dice que
   * falló: se vuelve a leer y, si ya se ve hecha, se sigue como si nada.
   */
  const hacer = async (que: Que, peticion: () => Promise<FichaVista>, quedo: (f: FichaVista) => boolean) => {
    if (enCurso.current) return
    enCurso.current = true
    setHaciendo(que)
    setFallo(null)
    const conFolio = { folio: ficha.folio }
    const listo = (nueva: FichaVista) => {
      const daLiga = que === 'send' || que === 'newLink'
      if (sigueAqui.current && daLiga) return abrirMandar(nueva)
      cerrar()
      toast({ title: t(`detail.done.${que}`, conFolio), description: daLiga ? t('detail.done.stillToShare') : undefined })
    }
    const noQuedo = (titulo: string, detalle: string) => {
      if (!sigueAqui.current) return toast({ title: titulo, description: detalle, variant: 'destructive', duration: 10_000 })
      // Lo que alguien escribió se queda abierto con el aviso adentro. Una pregunta se cierra: lo que decía puede ya no ser cierto.
      if (que !== 'moveDate' && que !== 'cancel') cerrar()
      setFallo({ titulo, detalle })
    }
    try {
      listo(await accion.mutateAsync(peticion))
    } catch (error) {
      if (sinRespuestaClara(error) && !cambioLaCuenta(error)) {
        setRevisando(true)
        const leida = await conTope(query.refetch({ cancelRefetch: false }))
        if (leida?.isSuccess && quedo(leida.data)) listo(leida.data)
        else noQuedo(t(`detail.unknown.${que}`, conFolio), t(sigueAqui.current ? 'detail.checkHere' : 'detail.checkThere'))
      } else {
        const cambio = (error as { response?: { data?: { code?: unknown } } }).response?.data?.code === 'WORK_ORDER_CHANGED'
        noQuedo(t(`detail.failed.${que}`, conFolio), cambio ? t('detail.changed') : motivoDelError(error))
      }
    } finally {
      enCurso.current = false
      setHaciendo(null)
      setRevisando(false)
    }
  }

  const acciones = accionesDe(ficha, can)
  const tocar = (a: Accion) => {
    if (a.tipo === 'send')
      return void hacer(
        'send',
        () => sendWorkOrder(venueId, id, ficha.version),
        f => !f.draft && f.pending?.number === a.version,
      )
    if (a.tipo !== 'renew' && a.tipo !== 'edit') return abrir(a, ficha)
    setFallo(null)
    setEditando(true)
  }
  const aceptar = ({ accion: a, ficha: leida }: Abierta) => {
    const { version } = leida
    if (a.tipo === 'approve')
      void hacer(
        'approve',
        () => approveWorkOrder(venueId, id, { expectedVersion: version, quoteNumber: a.version }),
        f => f.agreed?.number === a.version,
      )
    if (a.tipo === 'discard')
      void hacer(
        'discard',
        () => discardWorkOrderChange(venueId, id, version),
        f => !f.draft && (f.agreed ?? f.pending)?.number === a.queda && !(f.agreed && f.pending),
      )
    if (a.tipo === 'newLink')
      void hacer(
        'newLink',
        () => renewWorkOrderLink(venueId, id, version),
        f => f.link !== leida.link,
      )
  }

  const apagado = !!haciendo || query.vieja
  const espera = haciendo ? t(revisando ? 'detail.doing.checking' : `detail.doing.${haciendo}`) : ''
  const boton = (a: Accion, variant?: 'outline') => {
    const mandando = a.tipo === 'send' && haciendo === 'send'
    return (
      <Button key={a.texto} variant={variant} disabled={apagado} onClick={() => tocar(a)} data-tour={`work-order-${a.tipo}`}>
        {mandando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
        {mandando ? espera : t(`detail.actions.${a.texto}`)}
      </Button>
    )
  }
  const [fuerte, segunda, ...demas] = acciones
  const aviso: ReactNode = fallo && (
    <Alert variant="destructive">
      <AlertTitle className="line-clamp-none">{fallo.titulo}</AlertTitle>
      <AlertDescription>{fallo.detalle}</AlertDescription>
    </Alert>
  )
  const deVentana = { abierta, onCerrar: cerrar, ocupado: !!haciendo, esperando: espera }
  const yaNo = (tipo: Que) => query.vieja || !acciones.some(a => a.tipo === tipo)
  const { agreed } = ficha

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
            <p className="break-words text-sm text-muted-foreground">
              {[
                ficha.customer.phone,
                ficha.seller && t('detail.seller', { name: ficha.seller.name }),
                t('detail.created', { date: formatDate(ficha.createdAt) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {fuerte && (
            <div className="flex flex-wrap gap-2 md:shrink-0 md:justify-end">
              {boton(fuerte)}
              {boton(segunda, 'outline')}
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
                  {demas.map(a => (
                    <DropdownMenuItem
                      key={a.texto}
                      className={a.tipo === 'cancel' ? 'text-destructive focus:text-destructive' : undefined}
                      onSelect={() => tocar(a)}
                    >
                      {t(`detail.actions.${a.texto}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
      </header>

      <AvisoDeCarga query={query} hayDatos deUnRegistro />
      <Actualizando query={query} />
      {!abierta && aviso}

      {ficha.status === 'CANCELLED' && (
        <section className="rounded-2xl border border-input bg-card p-4 text-sm md:p-6">
          {ficha.cancelledAt && <p className="font-medium">{t('detail.cancelledOn', { date: formatDate(ficha.cancelledAt) })}</p>}
          {ficha.cancelReason && <p className="break-words">{t('detail.cancelReason', { reason: ficha.cancelReason })}</p>}
        </section>
      )}
      {agreed && <Entrega ficha={ficha} acordada={agreed} />}
      {ficha.items.length > 0 && <Piezas items={ficha.items} etapas={ajustes.stages} />}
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
          ficha={ficha}
          apagada={yaNo('moveDate')}
          aviso={aviso}
          onAceptar={(promisedOn, promisedTime) =>
            void hacer(
              'moveDate',
              () => moveWorkOrderDate(venueId, id, { expectedVersion: ficha.version, promisedOn, promisedTime }),
              f => f.promisedOn === promisedOn && f.promisedTime === promisedTime,
            )
          }
        />
      )}
      {ventana?.accion.tipo === 'cancel' && (
        <CancelarDialog
          {...deVentana}
          key={ventana.vez}
          ficha={ficha}
          apagada={yaNo('cancel')}
          aviso={aviso}
          onAceptar={reason =>
            void hacer(
              'cancel',
              () => cancelWorkOrder(venueId, id, { expectedVersion: ficha.version, reason }),
              f => f.status === 'CANCELLED',
            )
          }
        />
      )}
      <CotizadorModal
        venueId={venueId}
        ficha={ficha}
        open={editando}
        onClose={() => setEditando(false)}
        onGuardada={(guardada, siguiente) => {
          setEditando(false)
          if (siguiente === 'mandar') abrirMandar(guardada)
        }}
      />
    </div>
  )
}

function estadoDe({ status, agreed, pending, draft, items }: FichaVista) {
  if (status === 'CANCELLED') return 'cancelled'
  if (status === 'DELIVERED') return 'delivered'
  if (agreed) {
    if (pending || draft) return 'changePending'
    return items.length > 0 && items.every(p => p.ready) ? 'ready' : 'approved'
  }
  if (!pending) return 'draft'
  return pending.expired ? 'expired' : 'sent'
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
