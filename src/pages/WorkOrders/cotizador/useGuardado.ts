/**
 * El guardado del Cotizador: deja en el SERVIDOR lo que se ve, sube las fotos, y manda o aprueba. Aquí vive en qué va, qué salió mal y qué quedó guardado;
 * la pantalla sólo lo enseña.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { useContacto } from '@/components/ContactoOculto'
import { useAccess } from '@/hooks/use-access'
import { toast } from '@/hooks/use-toast'
import { useWorkOrderAction, workOrderKeys } from '@/hooks/use-work-orders'
import { queSeMando, yaSeSupo } from '@/lib/avisosDeGuardado'
import { conTope, marcarViejas } from '@/lib/lecturaVieja'
import { cambioLaCuenta, sinRespuestaClara } from '@/lib/sinRespuestaClara'
import {
  approveWorkOrder,
  createWorkOrder,
  deleteWorkOrderPhoto,
  getWorkOrder,
  saveWorkOrderDraft,
  sendWorkOrder,
  setReceivedBefore,
  uploadWorkOrderPhoto,
} from '@/services/workOrder.service'
import type { FichaVista } from '@/types/workOrder'
import { fueLaNuestra, pasoDe } from '../acciones'
import { motivoDelNo } from '../motivoDelNo'
import { esLoMismo, loEscrito, revisar, uuid, type Contexto, type Escrito, type FotoEscrita } from './borrador'

/** Lo que sigue a guardar. */
export type Despues = 'nada' | 'mandar' | 'aprobar'
/** Lo que le toca a quien abrió el Cotizador. Un objeto: se guardó, pero lo demás no, y su porqué se queda en la ficha con lo que hay que hacer. */
export type Siguiente = 'mandar' | { titulo: string; detalle: string }
/** En qué va un guardado. `antes`: lo recibido antes de usar Avoqado. `hecho`: el SERVIDOR ya hizo todo lo que se pidió. */
type Fase = 'guardar' | 'antes' | 'foto' | 'fotosElegidas' | 'despues' | 'hecho'
/** El encargo ya no es el que esta persona estaba editando. `hoy`: como está ahora, si se pudo leer. */
class Cambio extends Error {
  constructor(readonly hoy: FichaVista | null) {
    super('WORK_ORDER_CHANGED')
  }
}
/** La persona se fue a media operación: lo que ya salió se queda; lo que faltaba no sale. */
class SeFue extends Error {}

export const preparando = (e: Escrito) => e.pieces.some(p => p.photos.some(f => f.estado === 'preparando'))
const codigoDe = (e: unknown) => (e as { response?: { data?: { code?: string } } }).response?.data?.code
/** Pudo entrar. */
const quienSabe = (e: unknown) => !(e instanceof Cambio) && sinRespuestaClara(e)
/** De una duda, lo que trae escrito el error no dice nada útil, salvo si entró otra persona en este navegador. */
const sinMotivo = (e: unknown) => e instanceof Cambio || (quienSabe(e) && !cambioLaCuenta(e))

/** Un estado con su valor de este instante: lo que corre entre respuestas no puede leer el del último render. */
export function useAlDia<T extends object | null>(inicial: () => T) {
  const [valor, pintar] = useState(inicial)
  const ahora = useRef(valor)
  const [poner] = useState(() => (cambio: (antes: T) => T) => {
    ahora.current = cambio(ahora.current)
    pintar(ahora.current)
  })
  return [valor, poner, ahora] as const
}

export function useGuardado({
  venueId,
  ficha,
  contexto,
  cambiar,
  ahora,
  clienteOcupado,
  puede,
}: {
  venueId: string
  /** La que se abrió; `null`, un encargo nuevo. */
  ficha: FichaVista | null
  contexto: Contexto
  /** Lo que se escribe, de `useAlDia`. */
  cambiar: (cambio: (antes: Escrito) => Escrito) => void
  ahora: { readonly current: Escrito }
  /** Se está dando de alta un cliente: guardar ahora se iría con otro. */
  clienteOcupado: boolean
  /** Enseña lo que falta y lleva a lo primero. `false`: así no se puede guardar. */
  puede: (despues: Despues) => boolean
}) {
  const { t } = useTranslation('workOrders')
  const { can } = useAccess()
  const { nombre } = useContacto()
  const accion = useWorkOrderAction(venueId)
  const qc = useQueryClient()

  /** Como lo dejó el último guardado de aquí. Su versión es la que se manda: si alguien más guardó después, el SERVIDOR lo rechaza. */
  const [guardada, ponerGuardada, laGuardada] = useAlDia<FichaVista | null>(() => ficha)
  const [limpio, setLimpio] = useState(() => loEscrito(ahora.current))
  /** Nace al abrir y se queda: repetir un alta que se quedó sin respuesta contesta la misma. */
  const [altaKey] = useState(uuid)
  /** Un alta sin respuesta pudo nacer a nombre de este cliente. */
  const [altaEnDuda, setAltaEnDuda] = useState(false)
  /** Lo que se está esperando, en llano. */
  const [paso, setPaso] = useState<string | null>(null)
  /** `quedo`: no es un problema; se guardó, y lo que sigue lo toca la persona. */
  const [problema, setProblema] = useState<{ titulo: string; detalle?: string; ver?: FichaVista; quedo?: boolean } | null>(null)
  const [terminado, setTerminado] = useState<{ ficha: FichaVista; siguiente?: Siguiente } | null>(null)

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
  /**
   * Alguien más lo tocó y aquí no se ha visto. Dura lo que la ventana: el toque que lo descubre se queda con su versión, así que el siguiente ya no
   * chocaría y le pisaría lo suyo.
   */
  const tocada = useRef(false)
  /** Lo recibido antes que salió y no se sabe si entró. */
  const antesEnDuda = useRef<(Parameters<typeof fueLaNuestra>[1] & { error: unknown }) | null>(null)
  /** Las altas y los borradores que se quedaron sin respuesta. Al quedar lo que se ve, el aviso general de cada uno ya no es cierto. */
  const sinSaber = useRef<unknown[]>([])
  const yaQuedo = () => sinSaber.current.splice(0).forEach(e => yaSeSupo(queSeMando(e)))

  const enFoto = (id: string, cambio: Partial<FotoEscrita>) =>
    cambiar(e => ({ ...e, pieces: e.pieces.map(p => ({ ...p, photos: p.photos.map(f => (f.id === id ? { ...f, ...cambio } : f)) })) }))

  /** Cómo está hoy, o `undefined` si no se pudo leer: sin red, o con un SERVIDOR mudo al que se le esperan 10 s. */
  const leerHoy = (id: string) => conTope(getWorkOrder(venueId, id)).catch(() => undefined)

  /** Nada nuevo sale si la persona ya no está para ver en qué quedó. */
  const sigueAqui = () => {
    if (!vivo.current) throw new SeFue()
  }
  const adoptar = (nueva: FichaVista) => {
    ponerGuardada(() => nueva)
    // Lo guardado viene en el mismo orden en que se mandó: por lugar y no por nombre, que se puede repetir.
    cambiar(e => ({
      ...e,
      pieces: e.pieces.map((p, i) => ({
        ...p,
        itemId: nueva.draft?.pieces[i]?.itemId,
        costosTocados: p.costosTocados && !contexto.veCostos,
      })),
    }))
    // Lo recibido antes se guarda aparte: mientras no quede, lo escrito sigue sin guardar.
    setLimpio(loEscrito({ ...ahora.current, receivedBefore: String(nueva.receivedBefore ?? 0) }))
  }

  /**
   * Deja en el SERVIDOR justo lo que se ve, o truena. Contesta si alguien más tocó el encargo en ese momento (sin cambiar lo nuestro). Si ya estaba
   * igual, no escribe: cada pieza ya es la guardada en ese lugar, y no otra que se llama y cuesta lo mismo.
   */
  const asegurar = async (): Promise<boolean> => {
    const { customer } = ahora.current
    const { draft, recibidoAntes } = revisar(ahora.current, contexto)
    const antes = laGuardada.current
    const fotos = !ahora.current.pieces.some(p => p.photos.some(f => !f.photoId))
    if (antes && draft.pieces.every(p => p.itemId) && esLoMismo(draft, antes.draft, { fotos })) {
      adoptar(antes)
      return false
    }
    sigueAqui()
    if (!antes) {
      let nueva: FichaVista
      try {
        nueva = await accion.mutateAsync(() =>
          createWorkOrder(venueId, {
            altaKey,
            customerId: customer!.id,
            draft,
            ...(recibidoAntes > 0 && { receivedBefore: recibidoAntes }),
          }),
        )
      } catch (e) {
        if (quienSabe(e)) {
          setAltaEnDuda(true)
          sinSaber.current.push(e)
        }
        throw e
      }
      yaQuedo()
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
      if (quienSabe(e)) sinSaber.current.push(e)
      if (codigoDe(e) !== 'WORK_ORDER_CHANGED') throw e
      sigueAqui()
      // ¿Lo cambió alguien más, o es nuestro guardado de hace rato, que entró y se quedó sin respuesta?
      const hoy = await leerHoy(antes.id)
      if (!hoy) throw new Cambio(null)
      // Nuestro guardado le puso a cada pieza nueva un id que antes no existía. Si trae uno de antes, es la que se quitó, y se ve igual.
      const deAntes = [antes.draft, antes.pending, antes.agreed].flatMap(c => c?.pieces.map(p => p.itemId) ?? [])
      if (draft.pieces.some((p, i) => !p.itemId && deAntes.some(id => id === hoy.draft?.pieces[i]?.itemId))) throw new Cambio(hoy)
      nueva = hoy
    }
    if (!esLoMismo(draft, nueva.draft)) throw new Cambio(nueva)
    yaQuedo()
    adoptar(nueva)
    return nueva.version !== antes.version + 1
  }

  /**
   * Lo recibido antes de usar Avoqado queda con la cifra que se ve, o truena. Va aparte del borrador y después: se topa con el total que ya quedó. Se
   * compara con lo que contestó el SERVIDOR y no con lo que se mandó, porque un alta repetida contesta la cifra de entonces.
   */
  const asegurarLoDeAntes = async () => {
    const { recibidoAntes: amount } = revisar(ahora.current, contexto)
    const antes = laGuardada.current!
    const quedo = (f: FichaVista) => (f.receivedBefore ?? 0) === amount
    if (!contexto.puedeLoDeAntes || quedo(antes)) return
    if (tocada.current) throw new Cambio(antes) // pudo ser justo esa cifra la que cambió alguien más
    sigueAqui()
    try {
      const nueva = await accion.mutateAsync(() => setReceivedBefore(venueId, antes.id, { expectedVersion: antes.version, amount }))
      if (nueva.version !== antes.version + 1) tocada.current = true
      adoptar(nueva)
    } catch (e) {
      const choco = codigoDe(e) === 'WORK_ORDER_CHANGED'
      if (cambioLaCuenta(e) || !(choco || quienSabe(e))) throw e
      // Como el borrador: pudo entrar y perderse la respuesta.
      const hoy = await leerHoy(antes.id)
      if (hoy && fueLaNuestra(hoy, { desde: antes.version, quedo })) {
        yaSeSupo(queSeMando(e))
        return adoptar(hoy)
      }
      if (choco) throw new Cambio(hoy ?? null)
      antesEnDuda.current = { desde: antes.version, quedo, error: e }
      throw e
    }
  }
  /** Antes de guardar otra cosa encima: si aquello sí entró, la versión que sigue es la suya, y no la cambió nadie más. */
  const salirDeLaDuda = async () => {
    const duda = antesEnDuda.current
    if (!duda) return
    const hoy = await leerHoy(laGuardada.current!.id)
    if (!hoy) throw duda.error
    antesEnDuda.current = null
    yaSeSupo(queSeMando(duda.error))
    if (fueLaNuestra(hoy, duda)) ponerGuardada(() => hoy)
  }

  /** Que cambió y, si se sabe, de qué estado a cuál: lo más común es que la clienta la haya aprobado. */
  const comoCambio = ({ hoy }: Cambio) => ({
    titulo: t('quote.problems.changed'),
    detalle: [hoy && laGuardada.current && pasoDe(laGuardada.current, hoy, t), t('quote.problems.changedHint')].filter(Boolean).join(' '),
    ver: hoy ?? undefined,
  })

  const motivoDe = (e: unknown) => (sinMotivo(e) ? undefined : motivoDelNo(e, t, vivo.current, can))

  /** Todo lo que se ve y todo lo que se mandaría: también cambia si cambiaron los ajustes. */
  const comoEsta = () => loEscrito(ahora.current) + JSON.stringify(revisar(ahora.current, contexto).draft)

  /** `soloGuarda`: `despues` es lo que se había pedido, pero algo cambió desde entonces; se guarda y lo demás lo vuelve a tocar la persona. */
  const guardar = async (despues: Despues, soloGuarda = false) => {
    if (ocupado.current || clienteOcupado || preparando(ahora.current)) return
    const revisa = soloGuarda ? 'nada' : despues
    setProblema(null)
    if (!puede(revisa)) return
    ocupado.current = true
    setPaso(t('quote.saving'))
    let fase: Fase = 'guardar'
    try {
      await salirDeLaDuda()
      if (await asegurar()) tocada.current = true
      fase = 'antes'
      await asegurarLoDeAntes()

      const pendientes = ahora.current.pieces.flatMap(p => p.photos.filter(f => !f.photoId).map(foto => ({ foto, itemId: p.itemId! })))
      fase = 'foto'
      const { id } = laGuardada.current!
      try {
        // De una en una: cada una ocupa hasta 8 MB del SERVIDOR mientras contesta.
        for (const [i, { foto, itemId }] of pendientes.entries()) {
          sigueAqui()
          setPaso(t('quote.uploadingPhoto', { n: i + 1, total: pendientes.length }))
          enFoto(foto.id, { estado: 'subiendo' })
          try {
            const { photoId } = await uploadWorkOrderPhoto(venueId, id, itemId, foto.archivo!, foto.id)
            enFoto(foto.id, { photoId, estado: undefined })
          } catch (e) {
            enFoto(foto.id, { estado: 'fallo', ...(quienSabe(e) && { enDuda: true }) })
            throw e
          }
        }
      } finally {
        // Una vez por todas: hasta 120 fotos releerían la ficha 120 veces.
        if (pendientes.length)
          marcarViejas(qc, { queryKey: workOrderKeys.detail(venueId, id) }, { queryKey: workOrderKeys.history(venueId, id) })
      }
      fase = 'fotosElegidas'
      setPaso(t('quote.saving'))
      // Sólo escribe si alguna de las nuevas la verá el cliente.
      if (pendientes.length && (await asegurar())) tocada.current = true

      let final = laGuardada.current!
      if (despues !== 'nada') {
        fase = 'despues'
        sigueAqui()
        if (tocada.current) throw new Cambio(final)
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
      const motivo = motivoDe(e)
      if (fase === 'foto') pendiente.current = { despues, soloGuarda, como: comoEsta() }
      if (!vivo.current) return avisarDeLejos(fase, e, enDuda, motivo)
      const y = { nada: '', mandar: 'NotSent', aprobar: 'NotApproved' }[despues]
      if (fase === 'despues') {
        const que = despues === 'mandar' ? 'Sent' : 'Approved'
        const titulo = t(`quote.problems.${enDuda ? 'savedMaybe' : 'savedNot'}${que}`)
        const detalle = motivo ?? t(enDuda ? 'quote.problems.checkHere' : 'quote.problems.someoneElse')
        const final = laGuardada.current!
        // En todo encargo aprobado (`money` viene desde ahí, aunque no se haya recibido nada) o con algo recibido antes: suele faltar hacer algo
        // («Devuelve $100…»), y un mensaje que se va a los segundos no alcanza.
        if (final.money || final.receivedBefore) return setTerminado({ ficha: final, siguiente: { titulo, detalle } })
        toast({ variant: 'destructive', title: titulo, description: detalle })
        setTerminado({ ficha: final })
      } else if (fase === 'antes') {
        if (enDuda) setProblema({ titulo: motivo ?? t(`quote.problems.beforeUnknown${y}`) })
        else if (e instanceof Cambio)
          setProblema({ titulo: t(`quote.problems.beforeFailed${y}`), detalle: t('quote.problems.someoneElse'), ver: e.hoy ?? undefined })
        else setProblema({ titulo: t(`quote.problems.beforeFailed${y}`), detalle: motivo })
      } else if (fase === 'foto') {
        setProblema({ titulo: t(`quote.problems.photoFailed${y}`), detalle: motivo })
      } else if (e instanceof Cambio) {
        setProblema(comoCambio(e))
      } else if (enDuda) setProblema({ titulo: motivo ?? t('quote.problems.unconfirmed') })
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
    const folio = laGuardada.current?.folio
    const suNombre = nombre(ahora.current.customer!)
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
      que === 'awayHalf'
        ? // Lo recibido antes sí lo pudo rechazar el SERVIDOR: sin su motivo, no se entiende qué le falta.
          [fase === 'antes' && !(e instanceof SeFue) && motivo, t('quote.problems.awayHalfHint')].filter(Boolean).join(' ')
        : (motivo ?? t(e instanceof Cambio ? 'quote.problems.changed' : `quote.problems.${que}Hint`))
    toast({ variant: 'destructive', title: t(`quote.problems.${que}`, { name }), description, duration })
  }

  /**
   * Una foto que ya está en el SERVIDOR se borra en ese momento, y eso sí cambia la versión. Una que se quedó sin respuesta al subirla puede estar allá:
   * se busca por su llave y, si no se puede saber, se queda aquí; quitarla y volver a subirla dejaría dos.
   */
  const borrarFoto = async (foto: FotoEscrita) => {
    if (ocupado.current) return
    ocupado.current = true
    setProblema(null)
    setPaso(t('quote.removingPhoto'))
    const antes = laGuardada.current!
    const estabaLimpio = loEscrito(ahora.current) === limpio
    let { photoId } = foto
    try {
      if (!photoId) {
        const hoy = await leerHoy(antes.id)
        if (!hoy) return vivo.current ? setProblema({ titulo: t('quote.photos.removeUnknown') }) : avisarDeLejos('borrarFoto', null, true)
        photoId = hoy.photos.find(f => f.clientKey === foto.id)?.id
      }
      if (photoId) {
        const nueva = await accion
          .mutateAsync(() => deleteWorkOrderPhoto(venueId, antes.id, photoId!, antes.version))
          .catch(async e => {
            if (cambioLaCuenta(e)) throw e // tampoco se sabe, y la lectura ya sería a nombre de otra persona
            // Pudo borrarse y perderse la respuesta, o ya la había quitado alguien.
            const hoy = await leerHoy(antes.id)
            if (hoy && !hoy.photos.some(f => f.id === photoId)) return hoy
            throw codigoDe(e) === 'WORK_ORDER_CHANGED' ? new Cambio(hoy ?? null) : e
          })
        // Un paso y no más: si trae otros cambios, el siguiente guardado choca en vez de pisarlos.
        ponerGuardada(() => ({ ...nueva, version: antes.version + 1 }))
      }
      cambiar(e => ({ ...e, pieces: e.pieces.map(p => ({ ...p, photos: p.photos.filter(f => f.id !== foto.id) })) }))
      if (estabaLimpio) setLimpio(loEscrito(ahora.current))
    } catch (e) {
      const enDuda = quienSabe(e)
      const motivo = motivoDe(e)
      if (!vivo.current) avisarDeLejos('borrarFoto', e, enDuda, motivo)
      else if (e instanceof Cambio) setProblema(comoCambio(e))
      else setProblema(cambioLaCuenta(e) ? { titulo: motivo! } : { titulo: t('quote.photos.removeError'), detalle: motivo })
    } finally {
      ocupado.current = false
      setPaso(null)
    }
  }

  return {
    guardada,
    altaEnDuda,
    paso,
    problema,
    terminado,
    /** ¿Lo escrito es justo lo que quedó guardado? */
    estaLimpio: (e: Escrito) => loEscrito(e) === limpio,
    guardar,
    reintentar,
    borrarFoto,
    /** Dejar lo escrito y abrir el encargo como está hoy. */
    verActual: (hoy: FichaVista) => setTerminado({ ficha: hoy }),
  }
}
