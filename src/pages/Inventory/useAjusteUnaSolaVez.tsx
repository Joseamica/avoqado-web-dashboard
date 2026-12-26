import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import { useToast } from '@/hooks/use-toast'
import { aMilesimas } from '@/lib/existencia'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import { sinRespuestaClara } from '@/lib/sinRespuestaClara'
import { useVenueDateTime } from '@/utils/datetime'

/** Lo que manda el SERVIDOR con su 409 `STOCK_ADJUST_LOOKS_REPEATED`: el ajuste igual más nuevo, y todos los que esta pregunta enseña. */
interface Repetido {
  lastMovementId: string
  itemName: string
  quantity: number
  count: number
  createdAt: string
  createdByName: string | null
}
interface Ajuste {
  nombre: string
  cantidad: number
}
/** Lo que se pregunta cuando la existencia ya no es la que enseñaba la pantalla de un recuento. */
interface Cambio {
  item: string
  before: number
  now: number
  counted: number
}
type Que = { repetido: Repetido } | { duda: Ajuste } | { cambio: Cambio }
type Pregunta = { id: number; responder: (si: boolean) => void } & Que

const conSigno = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`

/**
 * hz:5b427945:D1 y D2 · Un ajuste de existencias a mano se guarda una sola vez.
 *
 * - Repetir DESDE la misma ventana lleva la misma llave y el mismo cuerpo: si el primero sí entró, el SERVIDOR contesta lo mismo.
 * - Desde otra ventana, otra computadora u otra persona, el SERVIDOR ve que ya hay uno igual y pregunta; aquí sólo se enseña. No se guarda
 *   ninguna duda en la pantalla (catálogo de mecanismos: recordarla entre ventanas se tumbó tres veces).
 *
 * `ajustar` termina con la respuesta, o con `undefined` si no hay nada que festejar (ya dijo por qué): en los dos casos la ventana se cierra.
 * Un «no» claro del SERVIDOR se lanza: la ventana sigue abierta para corregirlo. Sin `duda` (la merma, que tiene su folio y su propio aviso)
 * también se lanza lo que quedó sin respuesta.
 */
export function useAjusteUnaSolaVez() {
  const { t } = useTranslation('inventory')
  const { toast } = useToast()
  const [preguntas, setPreguntas] = useState<Pregunta[]>([])
  const siguiente = useRef(0)
  /** Las que nadie ha contestado. `null`: la pantalla ya no está para preguntar, y la respuesta es «no». */
  const abiertas = useRef<Set<Pregunta> | null>(null)
  useEffect(() => {
    const mias = (abiertas.current = new Set<Pregunta>())
    return () => {
      abiertas.current = null
      mias.forEach(p => p.responder(false))
    }
  }, [])

  const preguntar = (que: Que) =>
    new Promise<boolean>(contestar => {
      if (!abiertas.current) return contestar(false)
      const pregunta: Pregunta = {
        ...que,
        id: siguiente.current++,
        responder: si => {
          abiertas.current?.delete(pregunta)
          setPreguntas(todas => todas.filter(p => p !== pregunta))
          contestar(si)
        },
      }
      abiertas.current.add(pregunta)
      setPreguntas(todas => [...todas, pregunta])
    })

  /** `enviar` recibe lo que la persona ya vio (`lastSeenMovementId`). */
  const ajustar = async <R extends { data: unknown }>(enviar: (visto: string | null) => Promise<R>, duda?: Ajuste): Promise<R | undefined> => {
    let visto: string | null = null
    for (;;) {
      try {
        const respuesta = await enviar(visto)
        // Un 200 sin la existencia que quedó no es del SERVIDOR (la página de un WiFi, un intermediario): no se sabe si llegó.
        const datos = respuesta?.data as { data?: { currentStock?: unknown }; success?: unknown } | undefined
        if (datos?.data?.currentStock != null && datos.success !== false) return respuesta
        throw new Error('respuesta ajena')
      } catch (error) {
        const { code, error: motivo, details } = (error as any).response?.data ?? {}
        if (code === 'STOCK_ADJUST_LOOKS_REPEATED') {
          const repetido: Repetido = details
          if (!(await preguntar({ repetido }))) {
            toast({
              title: t('adjustOnce.notAddedTitle'),
              description: t('adjustOnce.notAdded', { item: repetido.itemName, quantity: conSigno(repetido.quantity) }),
            })
            return undefined
          }
          visto = repetido.lastMovementId
          continue
        }
        if (duda && motivo === 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY') {
          toast({
            title: t('adjustOnce.alreadySavedTitle'),
            description: t('adjustOnce.alreadySaved', { item: duda.nombre }),
            variant: 'destructive',
          })
          return undefined
        }
        if (!duda || !sinRespuestaClara(error)) throw error
        if (!(await preguntar({ duda }))) {
          toast({
            title: t('adjustOnce.unsureTitle'),
            description: t('adjustOnce.unsureClosed', { item: duda.nombre }),
            variant: 'destructive',
          })
          return undefined
        }
      }
    }
  }

  /**
   * hz:5b427945:D4 · Un recuento dice cuánto HAY, pero viaja como diferencia contra lo que enseñaba la pantalla. Se manda también eso
   * (`expectedStock`): si alguien vendió o ajustó mientras tanto, el SERVIDOR no escribe nada, dice cuánto hay y aquí se pregunta. No lleva
   * `lastSeenMovementId`: repetir un recuento deja el mismo total, no suma dos veces.
   */
  const recontar = async <R extends { data: unknown }>(
    enviar: (recuento: { quantity: number; expectedStock: number }) => Promise<R>,
    nombre: string,
    contado: number,
    enseñaba: number,
  ): Promise<R | undefined> => {
    // Una sola vez: si el botón dice «Dejar en 7.001», eso es lo que se manda, no la diferencia de 7.0005 redondeada aparte.
    contado = aMilesimas(contado)
    for (let hay = enseñaba; ; ) {
      const recuento = { quantity: aMilesimas(contado - hay), expectedStock: hay }
      try {
        return await ajustar(() => enviar(recuento), { nombre, cantidad: recuento.quantity })
      } catch (error) {
        const { code, details } = (error as any).response?.data ?? {}
        if (code !== 'STOCK_CHANGED_SINCE_SEEN') throw error
        const cambio = { item: nombre, before: hay, now: details.currentStock, counted: contado }
        // Con −5 de antes se puede «contar» −3; si ya hay 0 o más, el SERVIDOR no deja bajar de cero: no se ofrece.
        const sePuedeDejar = contado >= 0 || cambio.now < 0
        if (!sePuedeDejar || !(await preguntar({ cambio }))) {
          toast({ title: t('adjustOnce.recountNotSavedTitle'), description: t('adjustOnce.recountNotSaved', { item: nombre }) })
          return undefined
        }
        hay = cambio.now
      }
    }
  }

  const primera = preguntas[0]
  return { ajustar, recontar, dialogo: primera ? <PreguntaDelAjuste key={primera.id} pregunta={primera} /> : null }
}

function PreguntaDelAjuste({ pregunta }: { pregunta: Pregunta }) {
  const { t } = useTranslation('inventory')
  const { formatTime } = useVenueDateTime()
  // Sale donde estaba «Guardar»: el segundo clic de un doble clic no la contesta. Cuenta desde que se pintó.
  const contestable = useRef(false)
  useEffect(() => {
    const rato = setTimeout(() => (contestable.current = true), RATO_DEL_DOBLE_CLIC_MS)
    return () => clearTimeout(rato)
  }, [])
  const contestar = (si: boolean) => contestable.current && pregunta.responder(si)
  const repetido = 'repetido' in pregunta ? pregunta.repetido : null
  const cambio = 'cambio' in pregunta ? pregunta.cambio : null

  return (
    <AlertDialog open onOpenChange={abierta => !abierta && contestar(false)}>
      {/* El foco va a la ventana, no a un botón: un Enter sostenido sobre «Guardar» no contesta la pregunta (como en compras). */}
      <AlertDialogContent
        onOpenAutoFocus={e => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement | null)?.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t(cambio ? 'adjustOnce.changedTitle' : repetido ? 'adjustOnce.repeatedTitle' : 'adjustOnce.unsureTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {cambio && t('adjustOnce.changed', { ...cambio })}
            {repetido
              ? [
                  t('adjustOnce.repeated', {
                    who: repetido.createdByName ?? t('adjustOnce.someone'),
                    item: repetido.itemName,
                    quantity: conSigno(repetido.quantity),
                    time: formatTime(repetido.createdAt),
                  }),
                  repetido.count > 1 && t('adjustOnce.repeatedMany', { count: repetido.count }),
                  t('adjustOnce.repeatedHint'),
                ]
                  .filter(Boolean)
                  .join(' ')
              : 'duda' in pregunta && t('adjustOnce.unsure', { item: pregunta.duda.nombre, quantity: conSigno(pregunta.duda.cantidad) })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(cambio ? 'adjustOnce.recount' : repetido ? 'adjustOnce.no' : 'adjustOnce.close')}</AlertDialogCancel>
          <Button onClick={() => contestar(true)}>
            {cambio ? t('adjustOnce.keepCounted', { counted: cambio.counted }) : t(repetido ? 'adjustOnce.yes' : 'adjustOnce.retry')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
