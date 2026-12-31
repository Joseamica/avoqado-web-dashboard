import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/use-access'

/** La liga directa a una pantalla que es sólo de costos, para quien no tiene esa casilla (hz:e255fb63:D1). */
export function NoVeCostos() {
  const { t } = useTranslation('inventory')
  // Mientras llegan los permisos todavía no se sabe: ni la pantalla ni la negativa.
  if (useAccess().isLoading) return <Skeleton className="m-6 h-64 rounded-2xl" />
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-16 text-center">
      <h1 className="text-xl font-semibold">{t('costosOcultos.pantalla')}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{t('costosOcultos.pantallaAyuda')}</p>
    </div>
  )
}
