import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { useAccess } from '@/hooks/use-access'
import { useCambiarFormaDePago, useFormaDePagoDeApp, useGuardandoFormaDePago } from '@/hooks/use-cfdi'
import { useToast } from '@/hooks/use-toast'
import type { ClaveComprobable } from '@/services/cfdi.service'
import { textoDelServidor } from '@/utils/apiError'

const CLAVES: ClaveComprobable[] = ['28', '04', '31']

/**
 * hz:9509ef76:D2: Rappi, Uber Eats y DiDi Food no dicen si el cliente pagó con crédito o débito, así que su factura sale con 31
 * «Intermediario de pagos». Si el cliente enseña su comprobante, el dueño la cambia aquí para ESTA venta (Facturar y Sustituir).
 * Sin cobro de una app no pinta nada.
 */
export function FormaDePagoDeApp({
  orderId,
  open,
  bloqueado = false,
  onOcupado,
}: {
  orderId: string | null | undefined
  open: boolean
  /** Codex código r2 #1: mientras el diálogo emite o confirma el IVA, no se abre el cambio (la factura ya va con la forma de antes). */
  bloqueado?: boolean
  /** Codex código r1 #1: mientras el cambio está abierto o guardándose, el diálogo no deja emitir (saldría con la forma de antes). */
  onOcupado?: (ocupado: boolean) => void
}) {
  const { t } = useTranslation('cfdi')
  const { can } = useAccess()
  const { toast } = useToast()
  const consulta = useFormaDePagoDeApp(orderId ?? undefined, { enabled: open })
  const cambiar = useCambiarFormaDePago(orderId ?? undefined)
  // Codex código r2 #1: el guardado sigue aunque se cierre el diálogo; al volver a abrirlo, «Emitir» espera a que termine.
  const guardando = useGuardandoFormaDePago(orderId ?? undefined)
  const [editando, setEditando] = useState(false)
  const [clave, setClave] = useState<ClaveComprobable>('28')
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Codex código r1 #3: la forma que se VIO al tocar «Cambiar». Si otra pantalla la cambia y la consulta se refresca sola, el servidor
  // debe comparar contra ésta (y contestar «alguien más la cambió»), no contra la nueva. Tras ese aviso, la que el servidor dijo (r3 #5).
  const [desde, setDesde] = useState<string | null>(null)
  // Doble clic: el segundo toque llega antes de que React pinte el botón apagado.
  const enviando = useRef(false)

  useEffect(() => {
    setEditando(false)
    setNota('')
    setError(null)
  }, [open, orderId])

  const ocupado = editando || guardando
  useEffect(() => {
    onOcupado?.(ocupado)
    return () => onOcupado?.(false)
  }, [ocupado, onOcupado])

  // Codex código r2 #2: si falla un refresco se queda lo último que se vio (con «Cancelar»); sin nada, no se pinta.
  const forma = consulta.data
  if (!forma) return null

  const nombre = (c: string) => (CLAVES.includes(c as ClaveComprobable) ? t(`formaDePagoApp.claves.${c}`) : c)
  const notaLista = nota.trim().length >= 5

  const guardar = () => {
    if (enviando.current || !notaLista || clave === forma.clave || desde === null) return
    enviando.current = true
    setError(null)
    cambiar.mutate(
      { clave, anterior: desde, nota: nota.trim() },
      {
        onSuccess: () => {
          toast({ title: t('formaDePagoApp.saved', { forma: `${clave} · ${nombre(clave)}` }) })
          setEditando(false)
          setNota('')
        },
        onError: (err: any) => {
          setError(textoDelServidor(err) ?? t('formaDePagoApp.error'))
          // Codex código r2 #3 y r3 #5: el 409 trae la de ahora y el encabezado ya la enseña: el siguiente «Guardar» compara contra ésa.
          const actual = err?.response?.data?.actual
          if (err?.response?.data?.code === 'CAMBIO_EN_OTRA_PANTALLA' && typeof actual === 'string') setDesde(actual)
        },
        onSettled: () => {
          enviando.current = false
        },
      },
    )
  }

  return (
    <section className="rounded-2xl border border-input bg-card p-4 text-sm space-y-2" data-tour="cfdi-forma-de-pago-app">
      <p className="font-medium">{t('formaDePagoApp.title', { app: forma.app })}</p>
      <p>
        {t('formaDePagoApp.current')}{' '}
        <span className="font-medium">
          {forma.clave} · {nombre(forma.clave)}
        </span>
      </p>
      {forma.clave === '31' && <p className="text-muted-foreground">{t('formaDePagoApp.explain', { app: forma.app })}</p>}

      {!editando && guardando && <p className="text-xs text-muted-foreground">{t('formaDePagoApp.saving')}</p>}
      {!editando &&
        (can('cfdi:configure') ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={bloqueado || guardando}
            onClick={() => {
              setClave(forma.clave === '28' ? '04' : '28')
              setDesde(forma.clave)
              setError(null)
              setEditando(true)
            }}
            data-tour="cfdi-forma-de-pago-app-cambiar"
          >
            {t('formaDePagoApp.change')}
          </Button>
        ) : (
          forma.clave === '31' && <p className="text-muted-foreground">{t('formaDePagoApp.askOwner')}</p>
        ))}

      {editando && (
        <div className="space-y-3 pt-1">
          <RadioGroup value={clave} onValueChange={v => setClave(v as ClaveComprobable)} className="space-y-1">
            {CLAVES.map(c => (
              <div key={c} className="flex items-center gap-2">
                <RadioGroupItem value={c} id={`forma-app-${c}`} />
                <Label htmlFor={`forma-app-${c}`} className="font-normal">
                  {c} · {nombre(c)}
                </Label>
              </div>
            ))}
          </RadioGroup>
          <div className="space-y-1">
            <Label htmlFor="forma-app-nota">{t('formaDePagoApp.noteLabel')}</Label>
            <Textarea
              id="forma-app-nota"
              value={nota}
              maxLength={300}
              onChange={e => setNota(e.target.value)}
              placeholder={t('formaDePagoApp.notePlaceholder', { app: forma.app })}
            />
            <p className="text-xs text-muted-foreground">{t('formaDePagoApp.noteHelp')}</p>
          </div>
          <p className="text-xs text-muted-foreground">{t('formaDePagoApp.finishFirst')}</p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={guardando}
              onClick={() => {
                setEditando(false)
                setError(null)
              }}
            >
              {t('formaDePagoApp.cancel')}
            </Button>
            <Button
              type="button"
              onClick={guardar}
              disabled={guardando || !notaLista || clave === forma.clave}
              data-tour="cfdi-forma-de-pago-app-guardar"
            >
              {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('formaDePagoApp.save')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
