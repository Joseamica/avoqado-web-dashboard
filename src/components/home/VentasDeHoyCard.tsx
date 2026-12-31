import { useTranslation } from 'react-i18next'
import { DateTime } from 'luxon'
import { useQuery } from '@tanstack/react-query'
import api from '@/api'
import { AvisoCobrosQrIncompletos } from '@/components/AvisoCobrosQrIncompletos'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { reintentarSalvoSinPermiso } from '@/lib/reintentoSinPermiso'
import { Currency } from '@/utils/currency'
import { getIntlLocale } from '@/utils/i18n-locale'

interface VentasDeHoy {
  dia: string
  hasta: string
  cobrado: number
  cobros: number
  devoluciones: number
  formasDePago: Array<{ clave: string; importe: number }>
  legacyUnavailable?: true
}

const UN_MINUTO = 60_000
const UNA_HORA = 60 * UN_MINUTO

/**
 * «Ventas de hoy», para quien no puede ver los demás días (hz:e255fb63:D1, fase 6). El día lo pone el SERVIDOR: aquí no hay fecha que
 * elegir. «Cobrado» es la suma de las formas de pago, sin quitar comisiones: no es «Ventas netas» ni «Neto cobrado».
 */
export function VentasDeHoyCard({ venueId, venueTimezone }: { venueId: string; venueTimezone: string }) {
  const { t, i18n } = useTranslation(['home', 'reports'])
  const query = useQuery({
    queryKey: ['ventas_de_hoy', venueId],
    queryFn: async () => (await api.get<{ data: VentasDeHoy }>(`/api/v1/dashboard/venues/${venueId}/ventas-de-hoy`)).data.data,
    staleTime: UN_MINUTO,
    retry: reintentarSalvoSinPermiso,
    refetchOnWindowFocus: true, // la pestaña escondida a las 4:00 a. m. no se entera del día nuevo hasta que vuelven a ella
    // Al terminar el día de negocio se vuelve a pedir. Entre un minuto y una hora: con el reloj de la computadora adelantado el
    // SERVIDOR sigue contestando el mismo día, y muy atrasado la espera no cabe en el temporizador del navegador (dispararía sin parar).
    refetchInterval: q =>
      q.state.data ? Math.min(UNA_HORA, Math.max(UN_MINUTO, Date.parse(q.state.data.hasta) - Date.now() + 1000)) : false,
  })
  // Lo leído antes de que terminara su día no se queda como «hoy» si la lectura nueva falla. Los dos lados con el reloj de esta computadora.
  const fin = query.data ? Date.parse(query.data.hasta) : 0
  const hoy = query.dataUpdatedAt <= fin && Date.now() > fin ? undefined : query.data
  const locale = getIntlLocale(i18n.language)
  const dia = hoy && DateTime.fromISO(hoy.dia).setLocale(locale).toFormat('ccc d LLL')
  const hora = DateTime.fromMillis(query.dataUpdatedAt).setZone(venueTimezone).setLocale(locale).toLocaleString(DateTime.TIME_SIMPLE)

  return (
    <Card className="rounded-2xl border-input xl:col-span-9" data-testid="ventas-de-hoy">
      <CardContent className="space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{t('newHome.ventasDeHoy.title')}</h2>
            {hoy && <p className="text-sm text-muted-foreground">{t('newHome.ventasDeHoy.leido', { dia, hora })}</p>}
          </div>
          {hoy && (
            <Button variant="outline" size="sm" className="cursor-pointer" disabled={query.isFetching} onClick={() => void query.refetch()}>
              {t(query.isFetching ? 'newHome.ventasDeHoy.actualizando' : 'newHome.ventasDeHoy.actualizar')}
            </Button>
          )}
        </div>
        <AvisoDeCarga query={query} hayDatos={hoy !== undefined} />
        {!hoy && !falloDeCarga(query) && <Skeleton className="h-40 w-full" />}
        {hoy && (
          <>
            <AvisoCobrosQrIncompletos incompleto={hoy.legacyUnavailable} onRetry={() => void query.refetch()} />
            <div>
              <p className="text-sm text-muted-foreground">{t('newHome.ventasDeHoy.cobrado')}</p>
              <p className="mt-1 text-4xl font-bold tracking-tight">{Currency(hoy.cobrado, false)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('newHome.ventasDeHoy.cobradoNota')}</p>
            </div>
            <dl className="grid gap-x-12 gap-y-4 border-t border-border pt-6 text-sm md:grid-cols-2">
              <Renglon nombre={t('newHome.ventasDeHoy.cobros')} valor={hoy.cobros.toLocaleString(locale)} />
              <Renglon nombre={t('newHome.ventasDeHoy.reembolsos')} valor={Currency(hoy.devoluciones, false)} />
              {hoy.formasDePago.map(f => (
                <Renglon
                  key={f.clave}
                  nombre={t(`reports:paymentMethods.methods.${f.clave}`, f.clave)}
                  valor={Currency(f.importe, false)}
                />
              ))}
            </dl>
          </>
        )}
      </CardContent>
    </Card>
  )
}

const Renglon = ({ nombre, valor }: { nombre: string; valor: string }) => (
  <div className="flex items-baseline justify-between gap-3">
    <dt className="text-muted-foreground">{nombre}</dt>
    <dd className="text-lg font-semibold">{valor}</dd>
  </div>
)
