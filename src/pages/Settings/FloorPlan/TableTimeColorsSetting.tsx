import api from '@/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { guardadoSinConfirmar } from '@/lib/sinRespuestaClara'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

export interface TimeColorsStored {
  enabled: boolean
  orangeMinutes: number
  redMinutes: number
  /** La que leyó el GET; el PUT la manda de vuelta y el servidor responde 409 si otra escritura ya la cambió. */
  revision?: number
}

type Outcome = 'saved' | 'limits' | 'invalid' | 'conflict' | 'saveError' | 'unconfirmed' | null

/**
 * «Colores por tiempo» del plano: prende/apaga y fija los minutos de naranja y rojo de las mesas ocupadas.
 * Su llave de TanStack es propia (`['floor-plan-time-colors', venueId]`): publicar el plano no la toca.
 * Sin red o con respuesta perdida NO adivina: dice que no pudo confirmar (el PUT no se repite solo).
 */
export function TableTimeColorsSetting({ venueId, stored }: { venueId: string; stored: TimeColorsStored }) {
  const { t } = useTranslation('floorPlan')
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const canConfigure = can('tables:configure')
  const [enabled, setEnabled] = useState(stored.enabled)
  const [orange, setOrange] = useState(String(stored.orangeMinutes))
  const [red, setRed] = useState(String(stored.redMinutes))
  const [outcome, setOutcome] = useState<Outcome>(null)
  // La revisión sobre la que se empezó el borrador: lo que se manda en el PUT, para que el 409 avise si otro guardó encima.
  const [baseRevision, setBaseRevision] = useState(stored.revision ?? 0)
  // Con el borrador tocado, una lectura nueva no lo pisa ni le cambia la revisión.
  const [dirty, setDirty] = useState(false)
  // Candado síncrono: dos clics en el mismo instante llegan antes de que `isPending` apague el botón (QA en la D3).
  const enviando = useRef(false)

  useEffect(() => {
    if (dirty) return
    setEnabled(stored.enabled)
    setOrange(String(stored.orangeMinutes))
    setRed(String(stored.redMinutes))
    setBaseRevision(stored.revision ?? 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `dirty` sólo frena: soltarlo no debe recargar el borrador
  }, [stored.enabled, stored.orangeMinutes, stored.redMinutes, stored.revision])

  const save = useMutation({
    networkMode: 'always',
    retry: false,
    onSettled: () => {
      enviando.current = false
    },
    mutationFn: async (body: { enabled: boolean; orangeMinutes: number; redMinutes: number; revision: number }) => {
      const res = await api.put(`/api/v1/dashboard/venues/${venueId}/floor-plan/time-colors`, body, { repetible: false })
      const d = res?.data?.data
      const ok =
        d &&
        d.enabled === body.enabled &&
        d.orangeMinutes === body.orangeMinutes &&
        d.redMinutes === body.redMinutes &&
        typeof d.revision === 'number'
      if (!ok) throw new Error('respuesta-sin-confirmar')
      return d as TimeColorsStored
    },
    onSuccess: async d => {
      setBaseRevision(d.revision ?? 0)
      setDirty(false)
      setOutcome('saved')
      // Una lectura que salió antes del guardado y termina después regresaría los minutos viejos: se cancela primero.
      await queryClient.cancelQueries({ queryKey: ['floor-plan-time-colors', venueId] })
      queryClient.setQueryData(['floor-plan-time-colors', venueId], d)
      // Y se vuelve a leer: si alguien guardó después de nosotros, se ve lo vigente y no lo nuestro (Codex código r2).
      void queryClient.invalidateQueries({ queryKey: ['floor-plan-time-colors', venueId] })
    },
    onError: (e: any) => {
      const status = e?.response?.status
      setOutcome(
        status === 409
          ? 'conflict'
          : !guardadoSinConfirmar(e)
            ? 'saveError'
            : e?.message === 'respuesta-sin-confirmar'
              ? 'saveError'
              : 'unconfirmed',
      )
    },
  })

  const submit = () => {
    if (enviando.current) return
    const o = Number(orange)
    const r = Number(red)
    // Texto vacío da 0 (Number('')), que cae fuera de rango igual que un 0 escrito.
    if (!Number.isInteger(o) || !Number.isInteger(r) || o < 1 || o > 720 || r < 1 || r > 1440) {
      setOutcome('limits')
      return
    }
    if (r <= o) {
      setOutcome('invalid')
      return
    }
    setOutcome(null)
    enviando.current = true
    save.mutate({ enabled, orangeMinutes: o, redMinutes: r, revision: baseRevision })
  }

  const disabled = !canConfigure || save.isPending
  const message: Record<string, string> = {
    saved: t('timeColors.saved'),
    limits: t('timeColors.limits'),
    invalid: t('timeColors.redMustBeHigher'),
    conflict: t('timeColors.conflict'),
    saveError: t('timeColors.saveError'),
    unconfirmed: t('timeColors.unconfirmed'),
  }

  return (
    <div className="space-y-4 rounded-2xl border border-input bg-card p-4" data-testid="floor-plan-time-colors">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <p className="text-base font-medium">{t('timeColors.title')}</p>
          <p className="text-sm text-muted-foreground">{t('timeColors.help')}</p>
        </div>
        <Switch
          checked={enabled}
          onCheckedChange={v => {
            setOutcome(null)
            setDirty(true)
            setEnabled(v)
          }}
          disabled={disabled}
          aria-label={t('timeColors.enabled')}
        />
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {(
          [
            ['tc-orange', 'timeColors.orange', orange, setOrange],
            ['tc-red', 'timeColors.red', red, setRed],
          ] as const
        ).map(([id, label, value, set]) => (
          <div key={id} className="space-y-1">
            <Label htmlFor={id}>{t(label)}</Label>
            <div className="flex items-center gap-2">
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                className="w-24"
                value={value}
                disabled={disabled}
                onChange={e => {
                  setOutcome(null)
                  setDirty(true)
                  set(e.target.value)
                }}
              />
              <span className="text-sm text-muted-foreground">{t('timeColors.min')}</span>
            </div>
          </div>
        ))}
        <Button className="cursor-pointer" onClick={submit} disabled={disabled}>
          {save.isPending ? t('timeColors.saving') : t('timeColors.save')}
        </Button>
      </div>
      {outcome && (
        <p role="status" className={outcome === 'saved' ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}>
          {message[outcome]}
        </p>
      )}
      {!canConfigure && <p className="text-sm text-muted-foreground">{t('page.noPermission')}</p>}
    </div>
  )
}
