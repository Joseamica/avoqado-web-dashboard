// Planes libres D3b (T3, plan B2–B4 «D3b · plan fino»): quitar la tarjeta y «Paga 12 meses» con la tarjeta ya guardada (vía APUNTE).
// Las dos mandan la identidad y la revisión que vio la DUEÑA: si algo cambió (otra pestaña, el cobro empezó), el SERVIDOR contesta 409
// con su texto, se dice aquí y se relee. No se repiten solas (una repetición contestaría 409 sobre un cambio que sí se hizo).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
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
import { DowngradeReconcileDialog } from '@/components/billing/DowngradeReconcileDialog'
import { esDePlan, sePuedeCancelar } from '@/components/billing/esDePlan'
import { LoadingButton } from '@/components/ui/loading-button'
import { useToast } from '@/hooks/use-toast'
import { getDowngradePreview } from '@/services/features.service'
import { hybridBilling } from '@/services/hybridBilling.service'
import { planesLibres } from '@/services/planesLibres.service'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { REFRESH, serverMessage } from './usePlanOperations'

export type CambioDeLaTarjeta =
  | {
      tipo: 'QUITAR'
      obligacionId: string
      revision: number
      planName: string
      ultimos4: string | null
      /** Hasta cuándo sigue con el plan sin la tarjeta; null = no se sabe y no se promete fecha. */
      sigueHasta: string | null
      /** FALLO o REVISAR: la renovación no se cobró; quitarla deja de intentarlo. */
      enLaGracia: boolean
      /** `false` = le queda otro acceso encima: en la gracia no se le dice que pasa a Gratis. */
      pasaAGratis: boolean
      /** El nombre del plan gratis de la escalera (el founder lo puede renombrar). */
      gratis: string
    }
  | { tipo: 'ANUAL'; apunteId: string; revision: number; planName: string; importeCents: number; desde: string | null }

export function CambioDeLaTarjetaDialog({
  venueId,
  cambio,
  onClose,
}: {
  venueId: string
  /** null = cerrado. */
  cambio: CambioDeLaTarjeta | null
  onClose: () => void
}) {
  const { t, i18n } = useTranslation('billing')
  const { toast } = useToast()
  const { formatDate } = useVenueDateTime()
  const client = useQueryClient()
  const enVuelo = useRef(false)
  const refrescar = () => Promise.all([...REFRESH, 'hybrid-current'].map(key => client.invalidateQueries({ queryKey: [key, venueId] })))
  const quitar = cambio?.tipo === 'QUITAR'
  // Codex d3b r3 #1 (plan D3, «Pasar a Gratis»): sin la tarjeta el plan termina y pasa a Gratis; si sobran personas, la dueña elige
  // quién se queda (el mismo `downgrade-preview` sin plan). La elección vale sólo para ESTA apertura del diálogo.
  const quienSeQueda = useQuery({
    queryKey: ['plan-quien-se-queda', venueId, 'GRATIS'],
    queryFn: () => getDowngradePreview(venueId),
    enabled: quitar,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  // Las funciones compradas aparte tienen su propio cobro: quitar la tarjeta del plan no lo detiene. Es la misma lectura de «Tus contratos».
  // ponytail: sólo mira los 10 contratos más nuevos (la primera página); si alguien junta más, que el SERVIDOR mande las que siguen vivas.
  const contratos = useQuery({
    queryKey: ['hybrid-contracts', venueId, 1],
    queryFn: () => hybridBilling.contracts(venueId, 1),
    enabled: quitar,
    staleTime: 30000,
    retry: false,
  })
  // Sólo lo que ahí se puede cancelar, que es a donde manda la frase.
  const sueltas = (contratos.data?.items ?? []).filter(c => !esDePlan(c) && sePuedeCancelar(c))
  // Por función y no por `c.name`, que el SERVIDOR manda sólo en español.
  const aparte = [...new Set(sueltas.flatMap(c => c.featureCodes))].map(code => t(`hybrid.featureNames.${code}`, { defaultValue: code }))
  const [elegidos, setElegidos] = useState<{ para: CambioDeLaTarjeta; keep?: string[] } | null>(null)
  const eleccion = elegidos && elegidos.para === cambio ? elegidos : null
  const enviar = useMutation({
    mutationFn: async ({ c, keep }: { c: CambioDeLaTarjeta; keep?: string[] }) =>
      c.tipo === 'QUITAR'
        ? planesLibres.quitarTarjeta(venueId, {
            obligacionId: c.obligacionId,
            revision: c.revision,
            ...(keep?.length ? { keepStaffVenueIds: keep } : {}),
          })
        : planesLibres.cambiarIntervalo(venueId, { intervalo: 'YEARLY', apunteId: c.apunteId, revision: c.revision }),
    onSettled: () => {
      enVuelo.current = false
      void refrescar()
    },
  })
  const cerrar = () => {
    enviar.reset()
    onClose()
  }
  const confirmar = () => {
    // Candado síncrono: el segundo toque no llega al SERVIDOR.
    if (!cambio || enVuelo.current) return
    enVuelo.current = true
    enviar.mutate(
      { c: cambio, keep: eleccion?.keep },
      {
        onSuccess: resultado => {
          // `quitada: false` (ya se había cobrado): no es un error, pero no pasó lo que pidió; se dice y no se cierra.
          if ('quitada' in resultado && resultado.quitada === false) return
          toast({ title: resultado.mensaje ?? t('tuPlan.d3b.listo') })
          cerrar()
        },
      },
    )
  }
  const money = (cents: number) =>
    new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(cents / 100)
  const fecha = (value: string | null) => (value ? formatDate(value) : null)

  if (!cambio) return null
  if (quitar && quienSeQueda.data?.required && !eleccion)
    return (
      <DowngradeReconcileDialog
        open
        onClose={cerrar}
        preview={quienSeQueda.data}
        confirmLabel={t('tuPlan.d3b.compra.seguir')}
        textos={{
          titulo: t('tuPlan.d3b.quien.titulo', { plan: cambio.gratis, cap: quienSeQueda.data.cap }),
          // Codex d3b r5 #1: en la gracia la fecha del cobro que falló no es cuándo termina (igual que la confirmación de abajo).
          cuerpo:
            !cambio.enLaGracia && fecha(cambio.sigueHasta)
              ? t('tuPlan.d3b.quien.alQuitarConFecha', { currentActive: quienSeQueda.data.currentActive, date: fecha(cambio.sigueHasta) })
              : t('tuPlan.d3b.quien.alQuitarSinFecha', { currentActive: quienSeQueda.data.currentActive }),
        }}
        onConfirm={keep => setElegidos({ para: cambio, keep })}
        onSkip={() => setElegidos({ para: cambio })}
      />
    )
  const titulo =
    cambio.tipo === 'QUITAR'
      ? cambio.ultimos4
        ? t('tuPlan.d3b.quitar.tituloCon', { ultimos4: cambio.ultimos4 })
        : t('tuPlan.d3b.quitar.titulo')
      : t('tuPlan.d3b.anual.titulo')
  const descripcion =
    cambio.tipo === 'QUITAR'
      ? cambio.enLaGracia && cambio.pasaAGratis
        ? t('tuPlan.d3b.quitar.enLaGracia', { plan: cambio.planName, gratis: cambio.gratis })
        : !cambio.enLaGracia && fecha(cambio.sigueHasta)
          ? t('tuPlan.d3b.quitar.conFecha', { plan: cambio.planName, date: fecha(cambio.sigueHasta) })
          : t('tuPlan.d3b.quitar.sinFecha', { plan: cambio.planName })
      : fecha(cambio.desde)
        ? t('tuPlan.d3b.anual.conFecha', { amount: money(cambio.importeCents), date: fecha(cambio.desde), plan: cambio.planName })
        : t('tuPlan.d3b.anual.sinFecha', { amount: money(cambio.importeCents), plan: cambio.planName })
  const resultado = enviar.data
  const aviso = enviar.isError
    ? serverMessage(enviar.error, t('tuPlan.d3b.errorGeneral'))
    : resultado && 'quitada' in resultado && resultado.quitada === false
      ? resultado.mensaje
      : null

  return (
    <AlertDialog open onOpenChange={open => !open && cerrar()}>
      <AlertDialogContent data-tour={cambio.tipo === 'QUITAR' ? 'tu-plan-quitar-tarjeta' : 'tu-plan-paga-12-meses'}>
        <AlertDialogHeader>
          <AlertDialogTitle>{titulo}</AlertDialogTitle>
          <AlertDialogDescription>{descripcion}</AlertDialogDescription>
          {quitar && (contratos.isError || aparte.length > 0) && (
            <p className="text-sm text-muted-foreground">
              {contratos.isError
                ? t('tuPlan.d3b.quitar.aparteSinLeer')
                : t('tuPlan.d3b.quitar.aparte', {
                    count: aparte.length,
                    funciones: new Intl.ListFormat(getIntlLocale(i18n.language), { type: 'conjunction' }).format(aparte),
                  })}
            </p>
          )}
        </AlertDialogHeader>
        {aviso && (
          <p role="alert" className="text-sm text-destructive">
            {aviso}
          </p>
        )}
        {quitar && quienSeQueda.isError && (
          <div className="flex items-center justify-between gap-3">
            <p role="alert" className="text-sm text-destructive">
              {serverMessage(quienSeQueda.error, t('tuPlan.d3b.errorGeneral'))}
            </p>
            <LoadingButton
              size="sm"
              variant="outline"
              isLoading={quienSeQueda.isFetching}
              onClick={() => void quienSeQueda.refetch()}
              data-tour="tu-plan-quitar-reintentar"
            >
              {t('tuPlan.reintentar')}
            </LoadingButton>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={enviar.isPending}>{t(aviso ? 'tuPlan.d3b.cerrar' : 'tuPlan.d3b.cancelar')}</AlertDialogCancel>
          {!aviso && (
            <LoadingButton
              variant={cambio.tipo === 'QUITAR' ? 'destructive' : 'default'}
              isLoading={enviar.isPending}
              // Codex d3b r4 #1: sólo con la vista previa recién leída (sin error ni otra lectura en curso) se sabe si hay que elegir.
              // Los contratos también se esperan, pero si fallan no la detienen: la frase de arriba lo dice.
              disabled={enviar.isPending || (quitar && (!quienSeQueda.isSuccess || quienSeQueda.isFetching || contratos.isFetching))}
              onClick={confirmar}
            >
              {cambio.tipo === 'QUITAR' ? t('tuPlan.d3b.quitar.confirmar') : t('tuPlan.d3b.anual.confirmar')}
            </LoadingButton>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
