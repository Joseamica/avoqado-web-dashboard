import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Plus } from 'lucide-react'
import { DateTime } from 'luxon'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { ConfirmDialog } from '@/components/ConfirmDialog'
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
import { toast } from '@/hooks/use-toast'
import { useWorkOrderAction, useWorkOrderSettings } from '@/hooks/use-work-orders'
import { falloDeCarga, reintentarSirve } from '@/lib/falloDeCarga'
import { motivoDelError } from '@/lib/motivoDelError'
import { cambioLaCuenta, sinRespuestaClara } from '@/lib/sinRespuestaClara'
import { cn } from '@/lib/utils'
import type { AvisosDeCampo } from '@/pages/Settings/components/workOrders/borrador'
import { useLeaveGuard } from '@/pages/Settings/FloorPlan/editor/useLeaveGuard'
import { ClienteDelEncargo } from '@/pages/WorkOrders/components/ClienteDelEncargo'
import {
  approveWorkOrder,
  createWorkOrder,
  deleteWorkOrderPhoto,
  getWorkOrder,
  saveWorkOrderDraft,
  sendWorkOrder,
  uploadWorkOrderPhoto,
} from '@/services/workOrder.service'
import type { AjustesVista, FichaVista, FotoSubida, TasaDeEncargo } from '@/types/workOrder'
import { Currency } from '@/utils/currency'
import { useVenueDateTime, zonaValida } from '@/utils/datetime'
import { leerImporte } from '@/utils/leerNumero'
import {
  conPreciosFijos,
  escritoDe,
  esLoMismo,
  estaVacia,
  loEscrito,
  MAX,
  piezaNueva,
  revisar,
  uuid,
  type Escrito,
  type FotoEscrita,
  type PiezaEscrita,
} from './borrador'
import { CampoDeTexto } from './CampoDeTexto'
import { PiezaForm } from './PiezaForm'

const TASAS: TasaDeEncargo[] = ['IVA_16', 'IVA_8', 'IVA_0', 'EXENTO']

/** Lo que sigue a guardar. */
type Despues = 'nada' | 'mandar' | 'aprobar'
/** En qué va un guardado. `hecho`: el SERVIDOR ya hizo todo lo que se pidió. */
type Fase = 'guardar' | 'foto' | 'fotosElegidas' | 'despues' | 'hecho'
interface Props {
  venueId: string
  /** `null`: un encargo nuevo. */
  ficha: FichaVista | null
  open: boolean
  onClose: () => void
  /** Ya quedó en el SERVIDOR y aquí no falta nada: quien lo abrió lo cierra y abre la ficha. `'mandar'`: se mandó; lo que sigue es pasarle la liga. */
  onGuardada: (ficha: FichaVista, siguiente?: 'mandar') => void
}

/** El encargo ya no es el que esta persona estaba editando. `hoy`: como está ahora, si se pudo leer. */
class Cambio extends Error {
  constructor(readonly hoy: FichaVista | null) {
    super('WORK_ORDER_CHANGED')
  }
}
/** La persona se fue a media operación: lo que ya salió se queda; lo que faltaba no sale. */
class SeFue extends Error {}

const preparando = (e: Escrito) => e.pieces.some(p => p.photos.some(f => f.estado === 'preparando'))
const codigoDe = (e: unknown) => (e as { response?: { data?: { code?: string } } }).response?.data?.code
/** Pudo entrar. Con otra persona en el navegador se sabe que no. */
const quienSabe = (e: unknown) => !(e instanceof Cambio) && sinRespuestaClara(e) && !cambioLaCuenta(e)

/** Un estado con su valor de este instante: lo que corre entre respuestas no puede leer el del último render. */
function useAlDia<T extends object | null>(inicial: () => T) {
  const [valor, pintar] = useState(inicial)
  const ahora = useRef(valor)
  const [poner] = useState(() => (cambio: (antes: T) => T) => {
    ahora.current = cambio(ahora.current)
    pintar(ahora.current)
  })
  return [valor, poner, ahora] as const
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
  const { venueTimezone } = useVenueDateTime()
  const hoy = DateTime.now().setZone(zonaValida(venueTimezone)).toISODate()!
  const accion = useWorkOrderAction<FichaVista>(venueId)
  const subida = useWorkOrderAction<FotoSubida>(venueId)

  const [escrito, cambiar, ahora] = useAlDia<Escrito>(() => escritoDe(ficha, ajustes, hoy))
  /** Como lo dejó el último guardado de aquí. Su versión es la que se manda: si alguien más guardó después, el SERVIDOR lo rechaza. */
  const [guardada, ponerGuardada, laGuardada] = useAlDia<FichaVista | null>(() => ficha)
  const [limpio, setLimpio] = useState(() => loEscrito(escrito))
  /** Nace al abrir y se queda: repetir un alta que se quedó sin respuesta contesta la misma. */
  const [altaKey] = useState(uuid)
  /** Un alta sin respuesta pudo nacer a nombre de este cliente. */
  const [altaEnDuda, setAltaEnDuda] = useState(false)
  const [intentado, setIntentado] = useState<Despues | null>(null)
  /** Lo que se está esperando, en llano. */
  const [paso, setPaso] = useState<string | null>(null)
  const [clienteOcupado, setClienteOcupado] = useState(false)
  /** `quedo`: no es un problema; se guardó, y lo que sigue lo toca la persona. */
  const [problema, setProblema] = useState<{ titulo: string; detalle?: string; ver?: FichaVista; quedo?: boolean } | null>(null)
  const [terminado, setTerminado] = useState<{ ficha: FichaVista; siguiente?: 'mandar' } | null>(null)
  const [preguntaSalir, setPreguntaSalir] = useState(false)
  // Aparte de si la ventana está abierta: se sigue leyendo mientras se desvanece.
  const [porQuitar, setPorQuitar] = useState<{ pieza?: PiezaEscrita; nombre?: string; foto?: FotoEscrita } | null>(null)
  const [preguntaQuitar, setPreguntaQuitar] = useState(false)

  const vivo = useRef(true)
  useEffect(() => {
    vivo.current = true
    return () => {
      vivo.current = false
    }
  }, [])
  // Dos toques en el mismo instante llegan antes de que la pantalla apague los botones.
  const ocupado = useRef(false)
  /** Lo que se pidió cuando una foto no se subió, y cómo estaba todo: «Reintentar» sólo lo retoma completo si sigue igual. */
  const pendiente = useRef<{ despues: Despues; soloGuarda: boolean; como: string } | null>(null)

  const veCostos = ajustes.markupPercent !== null
  const [losVeia, setLosVeia] = useState(veCostos)
  if (losVeia !== veCostos) {
    setLosVeia(veCostos)
    // Le quitaron el permiso: el precio que salía de los costos no baja a $0, se queda como lo estaba viendo.
    if (losVeia) cambiar(conPreciosFijos)
  }
  const contexto = { ajustes, hoy, veCostos }
  const { errores, alMandar, total, anticipo, anticipoDeHoy, vigencia } = revisar(escrito, contexto)

  const espera = paso ?? (preparando(escrito) ? t('quote.preparingPhotos') : clienteOcupado ? t('paymentLinks:customer.saving') : null)
  const sinSubir = escrito.pieces.some(p => p.photos.some(f => !f.photoId))
  const sucio = !terminado && (sinSubir || loEscrito(escrito) !== limpio)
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
  const loQueFrena = (despues: Despues) => Object.keys(despues === 'mandar' ? { ...errores, ...alMandar } : errores)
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
  const enFoto = (id: string, cambio: Partial<FotoEscrita>) =>
    cambiar(e => ({ ...e, pieces: e.pieces.map(p => ({ ...p, photos: p.photos.map(f => (f.id === id ? { ...f, ...cambio } : f)) })) }))

  /** Nada nuevo sale si la persona ya no está para ver en qué quedó. */
  const sigueAqui = () => {
    if (!vivo.current) throw new SeFue()
  }
  const adoptar = (nueva: FichaVista) => {
    ponerGuardada(() => nueva)
    // Lo guardado viene en el mismo orden en que se mandó: por lugar y no por nombre, que se puede repetir.
    cambiar(e => ({
      ...e,
      pieces: e.pieces.map((p, i) => ({ ...p, itemId: nueva.draft?.pieces[i]?.itemId, costosTocados: p.costosTocados && !veCostos })),
    }))
    setLimpio(loEscrito(ahora.current))
  }

  /**
   * Deja en el SERVIDOR justo lo que se ve, o truena. Contesta si alguien más tocó el encargo en ese momento (sin cambiar lo nuestro). Si ya estaba
   * igual, no escribe.
   */
  const asegurar = async (): Promise<boolean> => {
    const { customer } = ahora.current
    const { draft } = revisar(ahora.current, contexto)
    const antes = laGuardada.current
    const fotos = !ahora.current.pieces.some(p => p.photos.some(f => !f.photoId))
    if (antes && esLoMismo(draft, antes.draft, { fotos })) {
      adoptar(antes)
      return false
    }
    sigueAqui()
    if (!antes) {
      let nueva: FichaVista
      try {
        nueva = await accion.mutateAsync(() => createWorkOrder(venueId, { altaKey, customerId: customer!.id, draft }))
      } catch (e) {
        if (quienSabe(e)) setAltaEnDuda(true)
        throw e
      }
      if (esLoMismo(draft, nueva.draft)) {
        adoptar(nueva)
        return nueva.version !== 1
      }
      // Con la misma llave contesta el que nació en el intento anterior, con lo de entonces: lo de ahora se guarda encima, si nadie más lo ha tocado.
      if (nueva.version !== 1) throw new Cambio(nueva)
      ponerGuardada(() => nueva)
      return asegurar()
    }
    let nueva: FichaVista
    try {
      nueva = await accion.mutateAsync(() => saveWorkOrderDraft(venueId, antes.id, { expectedVersion: antes.version, draft }))
    } catch (e) {
      if (codigoDe(e) !== 'WORK_ORDER_CHANGED') throw e
      sigueAqui()
      // ¿Lo cambió alguien más, o es nuestro guardado de hace rato, que entró y se quedó sin respuesta?
      nueva = await getWorkOrder(venueId, antes.id).catch(() => {
        throw new Cambio(null)
      })
    }
    if (!esLoMismo(draft, nueva.draft)) throw new Cambio(nueva)
    adoptar(nueva)
    return nueva.version !== antes.version + 1
  }

  /** Todo lo que se ve y todo lo que se mandaría: también cambia si cambiaron los ajustes. */
  const comoEsta = () => loEscrito(ahora.current) + JSON.stringify(revisar(ahora.current, contexto).draft)

  /** `soloGuarda`: `despues` es lo que se había pedido, pero algo cambió desde entonces; se guarda y lo demás lo vuelve a tocar la persona. */
  const guardar = async (despues: Despues, soloGuarda = false) => {
    if (ocupado.current || clienteOcupado || preparando(ahora.current)) return
    const revisa = soloGuarda ? 'nada' : despues
    setIntentado(revisa)
    setProblema(null)
    const [primero] = loQueFrena(revisa)
    if (primero) return document.getElementById(`wq-${primero}`)?.focus()
    ocupado.current = true
    setPaso(t('quote.saving'))
    let fase: Fase = 'guardar'
    try {
      let tocada = await asegurar()

      const pendientes = ahora.current.pieces.flatMap(p => p.photos.filter(f => !f.photoId).map(foto => ({ foto, itemId: p.itemId! })))
      fase = 'foto'
      // De una en una: cada una ocupa hasta 8 MB del SERVIDOR mientras contesta.
      for (const [i, { foto, itemId }] of pendientes.entries()) {
        sigueAqui()
        setPaso(t('quote.uploadingPhoto', { n: i + 1, total: pendientes.length }))
        enFoto(foto.id, { estado: 'subiendo' })
        try {
          // Su ficha no se usa: subir no cambia la versión, y si trae otra es de alguien más.
          const { photoId } = await subida.mutateAsync(() =>
            uploadWorkOrderPhoto(venueId, laGuardada.current!.id, itemId, foto.archivo!, foto.id),
          )
          enFoto(foto.id, { photoId, estado: undefined })
        } catch (e) {
          enFoto(foto.id, { estado: 'fallo' })
          throw e
        }
      }
      fase = 'fotosElegidas'
      setPaso(t('quote.saving'))
      // Sólo escribe si alguna de las nuevas la verá el cliente.
      if (pendientes.length) tocada = (await asegurar()) || tocada

      let final = laGuardada.current!
      if (despues !== 'nada') {
        fase = 'despues'
        sigueAqui()
        if (tocada) throw new Cambio(final)
        if (soloGuarda)
          return setProblema({ titulo: t(`quote.problems.${despues === 'mandar' ? 'savedNowSend' : 'savedNowApprove'}`), quedo: true })
        setPaso(t(despues === 'mandar' ? 'quote.sending' : 'quote.approving'))
        final = await accion.mutateAsync(() =>
          despues === 'mandar'
            ? sendWorkOrder(venueId, final.id, final.version)
            : approveWorkOrder(venueId, final.id, { expectedVersion: final.version, quoteNumber: final.draft!.number }),
        )
      }
      fase = 'hecho'
      if (despues === 'mandar') sigueAqui()
      else toast({ title: t(despues === 'aprobar' ? 'quote.approved' : 'quote.saved') })
      setTerminado({ ficha: final, siguiente: despues === 'mandar' ? 'mandar' : undefined })
    } catch (e) {
      const enDuda = quienSabe(e)
      const motivo = enDuda || e instanceof Cambio ? undefined : motivoDelError(e)
      if (fase === 'foto') pendiente.current = { despues, soloGuarda, como: comoEsta() }
      if (!vivo.current) return avisarDeLejos(fase, e, enDuda, motivo)
      if (fase === 'despues') {
        const que = despues === 'mandar' ? 'Sent' : 'Approved'
        toast({
          variant: 'destructive',
          title: t(`quote.problems.${enDuda ? 'savedMaybe' : 'savedNot'}${que}`),
          description: motivo ?? t(enDuda ? 'quote.problems.checkHere' : 'quote.problems.someoneElse'),
        })
        setTerminado({ ficha: laGuardada.current! })
      } else if (fase === 'foto') {
        const y = { nada: '', mandar: 'NotSent', aprobar: 'NotApproved' }[despues]
        setProblema({ titulo: t(`quote.problems.photoFailed${y}`), detalle: motivo })
      } else if (e instanceof Cambio) {
        setProblema({ titulo: t('quote.problems.changed'), detalle: t('quote.problems.changedHint'), ver: e.hoy ?? undefined })
      } else if (enDuda) setProblema({ titulo: t('quote.problems.unconfirmed') })
      else {
        // El del SERVIDOR dice «Vuelve a abrir esta pantalla»: aquí no hace falta, y se perdería lo escrito.
        const detalle = codigoDe(e) === 'WORK_ORDER_SETTINGS_CHANGED' ? t('quote.problems.settingsChanged') : motivo
        setProblema({ titulo: t('quote.problems.notSaved'), detalle })
      }
    } finally {
      ocupado.current = false
      setPaso(null)
    }
  }
  const reintentar = () => {
    const { despues, soloGuarda, como } = pendiente.current!
    void guardar(despues, soloGuarda || como !== comoEsta())
  }

  /** Ya no hay pantalla donde decirlo: un aviso flotante que se entienda desde cualquier lado. */
  const avisarDeLejos = (fase: Fase | 'borrarFoto', e: unknown, enDuda: boolean, motivo?: string) => {
    const { customer } = ahora.current
    const folio = laGuardada.current?.folio
    const suNombre = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ') || customer?.email || customer?.phone
    const name = folio ? `${suNombre} (${folio})` : suNombre
    const duration = 10_000 // llega cuando ya está en otra cosa
    if (fase === 'hecho')
      return toast({ title: t('quote.problems.awaySent', { name }), description: t('quote.problems.awaySentHint'), duration })
    const que =
      fase === 'borrarFoto'
        ? enDuda
          ? 'awayPhotoUnknown'
          : 'awayPhoto'
        : e instanceof SeFue || fase !== 'guardar'
          ? 'awayHalf'
          : enDuda
            ? 'awayUnknown'
            : 'awayNotSaved'
    const description =
      que === 'awayHalf' || enDuda ? t(`quote.problems.${que}Hint`) : e instanceof Cambio ? t('quote.problems.changed') : motivo
    toast({ variant: 'destructive', title: t(`quote.problems.${que}`, { name }), description, duration })
  }

  /** Una foto que ya está en el SERVIDOR se borra en ese momento, y eso sí cambia la versión. */
  const borrarFoto = async ({ photoId }: FotoEscrita) => {
    if (ocupado.current) return
    ocupado.current = true
    setProblema(null)
    setPaso(t('quote.removingPhoto'))
    const antes = laGuardada.current!
    const estabaLimpio = loEscrito(ahora.current) === limpio
    try {
      const nueva = await accion
        .mutateAsync(() => deleteWorkOrderPhoto(venueId, antes.id, photoId!, antes.version))
        .catch(async e => {
          // Pudo borrarse y perderse la respuesta, o ya la había quitado alguien.
          const hoy = await getWorkOrder(venueId, antes.id).catch(() => null)
          if (hoy && !hoy.photos.some(f => f.id === photoId)) return hoy
          throw codigoDe(e) === 'WORK_ORDER_CHANGED' ? new Cambio(hoy) : e
        })
      // Un paso y no más: si trae otros cambios, el siguiente guardado choca en vez de pisarlos.
      ponerGuardada(() => ({ ...nueva, version: antes.version + 1 }))
      cambiar(e => ({ ...e, pieces: e.pieces.map(p => ({ ...p, photos: p.photos.filter(f => f.photoId !== photoId) })) }))
      if (estabaLimpio) setLimpio(loEscrito(ahora.current))
    } catch (e) {
      const enDuda = quienSabe(e)
      const motivo = enDuda || e instanceof Cambio ? undefined : motivoDelError(e)
      if (!vivo.current) avisarDeLejos('borrarFoto', e, enDuda, motivo)
      else if (e instanceof Cambio)
        setProblema({ titulo: t('quote.problems.changed'), detalle: t('quote.problems.changedHint'), ver: e.hoy ?? undefined })
      else setProblema({ titulo: t('quote.photos.removeError'), detalle: motivo })
    } finally {
      ocupado.current = false
      setPaso(null)
    }
  }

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
  const nombreDelCliente = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ') || customer?.email || customer?.phone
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
                  <p className="font-medium">{nombreDelCliente}</p>
                  {customer?.phone && nombreDelCliente !== customer.phone && (
                    <p className="text-sm text-muted-foreground">{customer.phone}</p>
                  )}
                  {!guardada && (
                    <p className="mt-2 text-sm text-muted-foreground">{t('quote.customer.locked', { name: nombreDelCliente })}</p>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {avisos.texto('customer-search')}
                  <ClienteDelEncargo
                    venueId={venueId}
                    selected={customer}
                    seCierraAlElegir
                    onChange={elegido => poner({ customer: elegido })}
                    onBusyChange={setClienteOcupado}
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
                  className="flex flex-wrap gap-x-6 gap-y-3"
                  value={escrito.ivaTratamiento}
                  onValueChange={tasa => poner({ ivaTratamiento: tasa as TasaDeEncargo })}
                  data-tour="work-order-quote-tax"
                >
                  {TASAS.map(tasa => (
                    <div key={tasa} className="flex items-center gap-2">
                      <RadioGroupItem id={`wq-tax-${tasa}`} value={tasa} />
                      <Label htmlFor={`wq-tax-${tasa}`} className="cursor-pointer font-normal">
                        {t(`settings.quote.taxOptions.${tasa}`)}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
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
                      <p className="text-sm text-muted-foreground">{t('quote.money.depositAuto', { percent: ajustes.depositPercent })}</p>
                    ) : (
                      total > 0 &&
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
              </div>
            </section>
            <p className="text-sm text-muted-foreground">{t('quote.approveHint')}</p>
          </fieldset>

          <div className="sticky bottom-0 z-10 border-t border-border bg-card">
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
                      onClick={() => setTerminado({ ficha: problema.ver! })}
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
