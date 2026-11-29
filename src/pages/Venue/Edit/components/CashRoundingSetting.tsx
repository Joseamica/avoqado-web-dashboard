import api from '@/api'
import { Button } from '@/components/ui/button'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { conSigno } from '@/lib/redondeoDeEfectivo'
import { Currency } from '@/utils/currency'
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { AlertTriangle, Coins, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

export type CashRoundingMode = 'OFF' | 'DOWN' | 'NEAREST' | 'UP'
type ModoQueRedondea = Exclude<CashRoundingMode, 'OFF'>

const MODOS: CashRoundingMode[] = ['OFF', 'DOWN', 'NEAREST', 'UP']
const MAX_EJEMPLOS = 3

/** `GET /dashboard/venues/:venueId/settings/cash-rounding-preview` (SERVIDOR, Task 6). `sum` en pesos; ejemplos: centavos con signo. */
interface CashRoundingPreview {
  days: number
  cashPayments: number
  withOddCents: number
  /**
   * `changed` y `examples` (Codex final #3, aditivos): cuántos cobros cambian con ESE modo y hasta 3 que ESE modo sí cambia, con su
   * ajuste `r` en centavos. Sin ellos (SERVIDOR de antes), se filtra `examples` como siempre y no se dice cuántos cambian.
   */
  byMode: Record<ModoQueRedondea, { sum: number; changed?: number; examples?: Array<{ dueCents: number; r: number }> }>
  examples: Array<{ dueCents: number } & Record<ModoQueRedondea, number>>
}

interface CashRoundingSettingProps {
  venueId: string
  /** `VenueSettings.cashRoundingMode`; sin el campo (servidor viejo) es «Apagado». */
  storedMode?: CashRoundingMode | null
}

/**
 * Redondeo de efectivo (27-nov): cómo redondea el POS el cobro en efectivo, al $0.50. La venta queda exacta; el ajuste va aparte.
 *
 * 🔴 Switch CANÓNICO del venue: escribe `VenueSettings.cashRoundingMode` y el POS sólo lo lee. Core, todos los planes, nace
 * «Apagado». Se elige y luego «Guardar» (no al tocar): así se ve la vista previa con sus cobros antes de cambiar la caja.
 * «Hacia arriba» lleva el aviso de Profeco; la decisión es del negocio.
 */
export function CashRoundingSetting({ venueId, storedMode }: CashRoundingSettingProps) {
  const { t } = useTranslation('venue')
  const { can } = useAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const guardadoDelServidor = storedMode ?? 'OFF'
  const [guardado, setGuardado] = useState<CashRoundingMode>(guardadoDelServidor)
  const [elegido, setElegido] = useState<CashRoundingMode>(guardadoDelServidor)

  useEffect(() => {
    setGuardado(guardadoDelServidor)
    setElegido(guardadoDelServidor)
  }, [guardadoDelServidor])

  const canUpdate = can('venues:update')

  // Mismo permiso que editar los ajustes: sin él, ni se pide.
  const preview = useQuery({
    queryKey: ['cash-rounding-preview', venueId],
    queryFn: async () => (await api.get<CashRoundingPreview>(`/api/v1/dashboard/venues/${venueId}/settings/cash-rounding-preview`)).data,
    enabled: canUpdate,
    staleTime: 5 * 60_000,
    retry: false,
  })

  const guardar = useMutation({
    mutationFn: async (modo: CashRoundingMode) => {
      await api.put(`/api/v1/dashboard/venues/${venueId}/settings`, { cashRoundingMode: modo })
      return modo
    },
    onSuccess: modo => {
      setGuardado(modo)
      toast({ title: t('edit.cashRounding.savedTitle'), description: t('edit.cashRounding.saved') })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
    onError: (error: any) => {
      // Vuelve a lo guardado: nunca se queda marcada una opción que el SERVIDOR no guardó.
      setElegido(guardado)
      const status = error?.response?.status
      toast({
        title: t('edit.cashRounding.errorTitle'),
        description:
          error?.response?.data?.message || (status === 403 ? t('edit.cashRounding.permissionError') : t('edit.cashRounding.saveError')),
        variant: 'destructive',
      })
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
  })

  const bloqueado = !canUpdate || guardar.isPending

  return (
    <div data-tour="cash-rounding-setting" className="rounded-xl border border-border/50 bg-card shadow-sm">
      <div className="flex min-w-0 gap-3 p-4 pb-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Coins className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <p className="text-base font-medium text-foreground">{t('edit.cashRounding.title')}</p>
          <p className="text-sm leading-relaxed text-muted-foreground">{t('edit.cashRounding.description')}</p>
          {/* iOS va después (docs/proyectos/ios-por-hacer.md, «Mientras iOS espera» 6): el iPad todavía cobra exacto. */}
          <p className="text-xs text-muted-foreground">{t('edit.cashRounding.iosNotice')}</p>
        </div>
      </div>

      <div className="space-y-3 px-4 pb-4">
        <RadioGroup
          value={elegido}
          onValueChange={v => !bloqueado && setElegido(v as CashRoundingMode)}
          disabled={bloqueado}
          aria-label={t('edit.cashRounding.groupLabel')}
          className="grid gap-2 sm:grid-cols-2"
        >
          {MODOS.map(modo => (
            <label
              key={modo}
              htmlFor={`cash-rounding-${modo}`}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 ${
                elegido === modo ? 'border-primary/40 bg-primary/5' : 'border-input bg-background hover:bg-muted/40'
              } ${bloqueado ? 'cursor-not-allowed opacity-70' : ''}`}
            >
              <RadioGroupItem id={`cash-rounding-${modo}`} value={modo} className="mt-0.5" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{t(`edit.cashRounding.options.${modo}.label`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`edit.cashRounding.options.${modo}.hint`)}</span>
              </span>
            </label>
          ))}
        </RadioGroup>

        {elegido === 'UP' && (
          <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('edit.cashRounding.upWarning')}</span>
          </p>
        )}

        {canUpdate && <VistaPrevia query={preview} modo={elegido} />}

        {canUpdate ? (
          <div className="flex justify-end">
            <Button type="button" size="sm" onClick={() => guardar.mutate(elegido)} disabled={elegido === guardado || guardar.isPending}>
              {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('edit.cashRounding.save')}
            </Button>
          </div>
        ) : (
          <p className="border-t border-border pt-3 text-xs text-muted-foreground">{t('edit.cashRounding.readOnly')}</p>
        )}
      </div>
    </div>
  )
}

function VistaPrevia({ query, modo }: { query: UseQueryResult<CashRoundingPreview>; modo: CashRoundingMode }) {
  const { t } = useTranslation('venue')
  const data = query.data
  // Sólo los ejemplos que esta opción SÍ cambia («nunca a $0» o ya en $0.50 dan ajuste 0: «$0.10 → $0.10» no enseña nada). Los del
  // modo, si el SERVIDOR los manda (Codex final #3: los comunes de un modo pueden no ser los de otro); si no, los de siempre filtrados.
  const delModo = modo === 'OFF' ? undefined : data?.byMode[modo]
  const ejemplos =
    modo === 'OFF'
      ? []
      : (delModo?.examples ?? (data?.examples ?? []).map(e => ({ dueCents: e.dueCents, r: e[modo] })))
          .filter(e => e.r !== 0)
          .slice(0, MAX_EJEMPLOS)

  return (
    <div className="space-y-1.5 rounded-lg bg-muted/50 p-3 text-sm" data-tour="cash-rounding-preview">
      {query.isLoading ? (
        <p className="text-muted-foreground">{t('edit.cashRounding.preview.loading')}</p>
      ) : !data ? (
        <div className="flex items-center gap-3">
          <p className="text-destructive">{t('edit.cashRounding.preview.error')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>
            {t('edit.cashRounding.preview.retry')}
          </Button>
        </div>
      ) : data.cashPayments === 0 ? (
        <p className="text-muted-foreground">{t('edit.cashRounding.preview.empty')}</p>
      ) : (
        <>
          <p className="text-foreground">{t('edit.cashRounding.preview.count', { count: data.cashPayments, odd: data.withOddCents })}</p>
          {modo === 'OFF' ? (
            <p className="text-muted-foreground">{t('edit.cashRounding.preview.chooseOne')}</p>
          ) : (
            <>
              {ejemplos.length > 0 && (
                <ul className="space-y-0.5 tabular-nums text-foreground">
                  {ejemplos.map((e, i) => (
                    <li key={i}>
                      {t('edit.cashRounding.preview.example', {
                        due: Currency(e.dueCents / 100),
                        rounded: Currency((e.dueCents + e.r) / 100),
                      })}
                    </li>
                  ))}
                </ul>
              )}
              {typeof delModo?.changed === 'number' && (
                <p className="text-foreground">{t('edit.cashRounding.preview.changed', { count: delModo.changed })}</p>
              )}
              <p className="text-foreground">{t('edit.cashRounding.preview.total', { amount: conSigno(delModo?.sum ?? 0) })}</p>
            </>
          )}
          <p className="text-xs text-muted-foreground">{t('edit.cashRounding.preview.approx')}</p>
        </>
      )}
    </div>
  )
}
