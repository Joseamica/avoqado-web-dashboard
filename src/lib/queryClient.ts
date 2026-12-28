import { MutationCache, QueryClient } from '@tanstack/react-query'
import { isAxiosError, isCancel } from 'axios'
import i18n from 'i18next'
import { toast } from '@/hooks/use-toast'
import { textoDelServidor } from '@/utils/apiError'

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
      // Para el guardado que no trae su propio aviso de error: sin esto fallaría callado. Se mira que la petición se haya quedado
      // SIN respuesta, no si el navegador se cree conectado: con el Wi-Fi prendido y sin internet también falla (Codex r2 #4).
      onError: (error, _variables, _context, mutation) => {
        if (mutation.options.onError || !isAxiosError(error) || isCancel(error)) return
        // Se cortó y después se supo que no se guardó, o que lo rechazaron (`guardadoSeguro.ts`): la persona ya llevaba un rato esperando.
        if ('tardio' in error) return void toast({ title: textoDelServidor(error), variant: 'destructive' })
        if (error.response) return
        toast({ title: i18n.t('errors.connectionIssue'), description: i18n.t('errors.checkConnection'), variant: 'destructive' })
      },
    }),
  })
  // Excepción a propósito: pago al personal y puestos sí esperan la red; lo dicen en pantalla y se puede cancelar (`staffPayPausa.ts`).
  for (const clave of ['staff-pay', 'rh']) qc.setMutationDefaults([clave], { networkMode: 'online' })
  return qc
}
