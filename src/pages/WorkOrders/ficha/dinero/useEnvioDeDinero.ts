import { useEffect, useRef, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAccess } from '@/hooks/use-access'
import { releerVentasYPagos } from '@/hooks/use-socket-events'
import { toast } from '@/hooks/use-toast'
import { releerFicha, useWorkOrderAction, workOrderKeys } from '@/hooks/use-work-orders'
import { queSeMando, yaSeSupo } from '@/lib/avisosDeGuardado'
import { marcarViejas } from '@/lib/lecturaVieja'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado, useLlaveDeLaVentana } from '@/lib/llaveDeEnvio'
import { cambioLaCuenta, sinRespuestaClara } from '@/lib/sinRespuestaClara'
import type { FichaVista } from '@/types/workOrder'
import { fueLaNuestra } from '../../acciones'
import { motivoDelNo } from '../../motivoDelNo'

type Peticion = (moneyKey: string) => Promise<FichaVista>
/**
 * Para lo que no lleva llave: ver `fueLaNuestra`. `desde`: su `expectedVersion`; `null`, si no la lleva y basta con cómo quedó. Al cancelar,
 * `cancela: true`; sin él nunca se reconoce.
 */
interface PorVersion {
  desde: number | null
  quedo: (f: FichaVista) => boolean
  cancela?: true
}
/** Lo que se tocó: en una duda se manda otra vez tal cual. */
interface Envio {
  peticion: Peticion
  porVersion?: PorVersion
  desde: Date
}
/** Dónde va lo que salió mal. Se decide por código; `texto` es el del SERVIDOR (`motivoDelNo`), salvo en una duda. */
export interface ErrorDeEnvio {
  tipo: 'duda' | 'cambio' | 'terminal' | 'sinTerminal' | 'otraOperacion' | 'importe' | 'forma' | 'caja' | 'fecha' | 'otro'
  texto: string
  /** Sólo con `importe`: el que sí cabe. */
  sugerido?: number
  /** Sólo con `duda`: cuándo se tocó por PRIMERA vez, según el reloj de este aparato. Se borra al cerrar la ventana. */
  desde?: Date
  /** Sólo con `duda`: cuál fue, para quitar su aviso general (`yaSeSupo`) cuando la ventana diga en qué quedó después de cerrarla. */
  que?: string
}
const TIPOS: Partial<Record<string, ErrorDeEnvio['tipo']>> = {
  IDEMPOTENCY_KEY_REUSED: 'otraOperacion',
  WORK_ORDER_CHANGED: 'cambio',
  WORK_ORDER_AT_TERMINAL: 'terminal',
  WORK_ORDER_NO_TERMINAL: 'sinTerminal',
  WORK_ORDER_AMOUNT: 'importe',
  WORK_ORDER_REGISTER: 'caja',
  WORK_ORDER_DUE_ON: 'fecha',
  // Los de siempre al devolver: sin permiso de sacar efectivo, o ese cobro sólo regresa por donde entró.
  REFUND_NEEDS_REFUND_TO_CASH: 'forma',
  NO_ADMITIDO_EN_ESTA_ENTRADA: 'forma',
}

/** Lo que enseña este dinero fuera de Encargos: Pagos, ventas, la caja y sus turnos, y «Cuentas por cobrar». */
function releerElDinero(qc: QueryClient, venueId: string) {
  releerVentasYPagos(qc, venueId)
  marcarViejas(
    qc,
    { queryKey: ['cash-drawer'], predicate: q => q.queryKey[2] === venueId },
    { queryKey: ['shifts', venueId] },
    { queryKey: ['pay-later-aging', venueId] },
  )
}

/**
 * El envío de una ventana de dinero. Uno por ventana: lleva su llave, el doble toque y la respuesta que se pierde, para que nada se anote dos veces.
 *
 * Lo que se corta lo averigua primero el guardado seguro (`lib/guardadoSeguro.ts`). Si él tampoco sabe, hay una duda (`tipo: 'duda'`) y `congelado`: lo
 * escrito ya no se cambia, y `enviar` otra vez manda LO MISMO que quedó en duda, no lo que la ventana arme con la ficha recién leída. Con llave, el
 * SERVIDOR contesta la ficha sin anotar otra vez. Con `porVersion` se vuelve a leer la ficha y se reconoce lo propio; repetirlo tampoco lo hace dos veces,
 * porque la versión ya es otra.
 *
 * `alQuedar` corre aunque la persona ya se haya ido de la ficha: ahí la ventana y la página pueden ya no existir. Un «no», o un «no
 * sabemos», que llega entonces sale como aviso, salvo que ya lo haya dicho el guardado seguro.
 *
 * `estrenar`: la ventana ya supo en qué quedó lo dudoso y sigue abierta; lo que se mande después es otra cosa.
 *
 * `congelado` sin `tipo: 'duda'`: entró otra persona en este navegador. No se ofrece repetir, que saldría a su nombre, y `enviar` ya no manda nada.
 */
export function useEnvioDeDinero({
  venueId,
  id,
  abierta,
  alQuedar,
}: {
  venueId: string
  id: string
  abierta: boolean
  alQuedar: (ficha: FichaVista) => void
}) {
  const { t } = useTranslation('workOrders')
  const { can } = useAccess()
  const qc = useQueryClient()
  const accion = useWorkOrderAction(venueId)
  const { llave, estrenar } = useLlaveDeLaVentana(abierta)
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const [enviando, setEnviando] = useState(false)
  // `llave`: la de su operación. Al quedar, o al volver a abrir la ventana, la llave es otra y esto ya no cuenta.
  const [ultimo, setUltimo] = useState<{
    llave: string
    error: ErrorDeEnvio
    congelado: boolean
    enDuda?: Envio
  } | null>(null)
  const fallo = ultimo?.llave === llave ? ultimo : null
  const sigueAqui = useRef(true)
  useEffect(() => {
    sigueAqui.current = true
    return () => void (sigueAqui.current = false)
  }, [])

  const mandar = async (envio: Envio, yaEnDuda: boolean) => {
    const { peticion, porVersion, desde } = envio
    const folio = qc.getQueryData<FichaVista>(workOrderKeys.detail(venueId, id))?.folio
    try {
      return await accion.mutateAsync(() => peticion(llave))
    } catch (e) {
      const { status, data } =
        (e as { response?: { status?: number; data?: { code?: string; details?: { suggested?: number } } } }).response ?? {}
      const que = queSeMando(e)
      const otraPersona = cambioLaCuenta(e)
      // Con una duda abierta sólo la cierra una respuesta del encargo (400 o 409), que ya buscó la llave o la versión. «No llegó» o «no tienes permiso»
      // hablan de este intento, y el primero pudo entrar.
      let duda = !otraPersona && (sinRespuestaClara(e) || (yaEnDuda && status !== 400 && status !== 409))
      // Entonces cualquiera de esas respuestas puede ser por lo que ya entró: «cambió», o «ya está en la terminal».
      if (porVersion && !otraPersona && (duda || yaEnDuda)) {
        const hoy = await releerFicha(qc, venueId, id)
        if (hoy && fueLaNuestra(hoy, porVersion)) {
          yaSeSupo(que)
          return hoy
        }
        duda ||= !hoy
      }
      if (yaEnDuda && !duda) yaSeSupo(que)
      const tipo = duda ? 'duda' : (TIPOS[data?.code ?? ''] ?? 'otro')
      if (duda || tipo === 'otraOperacion') releerElDinero(qc, venueId) // pudo moverse, o sí se movió
      const texto = duda
        ? t(porVersion ? 'detail.money.unknown.done' : 'detail.money.unknown.recorded')
        : motivoDelNo(e, t, sigueAqui.current, can)
      // Los `GUARDADO_*` ya los dijo el guardado seguro. «Intenta otra vez» no va: al irse se perdió la llave.
      if (!sigueAqui.current && !data?.code?.startsWith('GUARDADO_'))
        toast({
          title: t(duda ? 'detail.money.unsure' : 'detail.money.failed', { folio }),
          description: duda ? t('detail.checkThere') : texto,
          variant: 'destructive',
          duration: 10_000,
        })
      setUltimo({
        llave,
        error: {
          tipo,
          texto,
          sugerido: tipo === 'importe' ? data?.details?.suggested : undefined,
          desde: duda ? desde : undefined,
          que: duda ? que : undefined,
        },
        congelado: duda || otraPersona,
        enDuda: duda ? envio : undefined,
      })
      throw e // el candado sólo se queda cerrado si quedó
    }
  }

  /** `peticion` recibe la llave de la ventana; lo que va por versión la ignora. */
  const enviar = async (peticion: Peticion, porVersion?: PorVersion) => {
    const enDuda = fallo?.enDuda
    if (fallo?.congelado && !enDuda) return
    const envio = enDuda ?? { peticion, porVersion, desde: new Date() }
    const ficha = await conCandado(async () => {
      setEnviando(true)
      if (!enDuda) setUltimo(null)
      try {
        return await mandar(envio, !!enDuda)
      } finally {
        setEnviando(false)
      }
    }).catch(() => undefined) // ya está en `error`
    if (!ficha) return
    estrenar()
    releerElDinero(qc, venueId)
    alQuedar(ficha)
  }

  return { enviar, enviando, congelado: !!fallo?.congelado, error: fallo?.error ?? null, estrenar }
}

/**
 * Lo que enseña la ventana: lo recién leído. Mientras se manda, o si quedó en duda, lo que se mandó: al quedar, la ficha llega antes de que se cierre, y
 * en duda se relee.
 */
export function useLoMandado<T>(leido: T, { enviando, congelado }: { enviando: boolean; congelado: boolean }): T {
  const visto = useRef(leido)
  if (!enviando && !congelado) visto.current = leido
  return visto.current
}

/** La ventana acaba de abrir, o su cifra de cambiar: el toque que ya iba no acepta una que la persona no leyó. */
export function useReciente(cifra: number): boolean {
  const [leida, setLeida] = useState<number>()
  useEffect(() => {
    const rato = setTimeout(() => setLeida(cifra), RATO_DEL_DOBLE_CLIC_MS)
    return () => clearTimeout(rato)
  }, [cifra])
  return leida !== cifra
}
