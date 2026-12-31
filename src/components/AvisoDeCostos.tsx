import { accessQueryKey } from '@/hooks/access-query-key'
import { useAccess } from '@/hooks/use-access'
import { useAvisoDeRecargar } from '@/hooks/use-aviso-de-recargar'

/** Le dieron «Ver costos y márgenes» con el panel abierto (hz:e255fb63:D1): se enseñan al recargar, cuando la persona quiera (`costosAlDia.ts`). */
export function AvisoDeCostos() {
  const { access } = useAccess()
  useAvisoDeRecargar(!!access?.costosAlRecargar, 'costsGranted', accessQueryKey(access?.venueId ?? null))
  return null
}
