import { MutationCache, onlineManager, QueryClient } from '@tanstack/react-query'
import i18n from 'i18next'
import { toast } from '@/hooks/use-toast'

/**
 * El cliente de datos del panel. Las consultas pesadas configuran staleTime/retry/focus localmente: aquí no se tocan.
 *
 * Guardar sin internet (hz:f12ba928:D1): de fábrica TanStack deja el guardado EN PAUSA y lo manda solo al volver la red; el botón se
 * quedaba girando sin decir nada y el cambio se aplicaba aunque la persona ya se hubiera arrepentido. Aquí se intenta en el momento:
 * falla, la pantalla lo dice y la persona decide si lo repite.
 */
export function crearQueryClient() {
  const qc = new QueryClient({
    defaultOptions: { mutations: { networkMode: 'always' } },
    mutationCache: new MutationCache({
      // Para el guardado que no trae su propio aviso de error (p. ej. el orden del menú): sin esto fallaría callado.
      // Sólo si de verdad no hubo respuesta: un rechazo del servidor no es falta de internet aunque la red se caiga justo después.
      onError: (error, _variables, _context, mutation) => {
        if (onlineManager.isOnline() || (error as { response?: unknown } | null)?.response || mutation.options.onError) return
        toast({ title: i18n.t('errors.offline'), description: i18n.t('errors.offlineDescription'), variant: 'destructive' })
      },
    }),
  })
  // Excepción a propósito: pago al personal y puestos sí esperan la red; lo dicen en pantalla y se puede cancelar (`staffPayPausa.ts`).
  for (const clave of ['staff-pay', 'rh']) qc.setMutationDefaults([clave], { networkMode: 'online' })
  return qc
}
