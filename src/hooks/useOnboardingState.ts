import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useIsMutating, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { toast } from '@/hooks/use-toast'
import { motivoDelPanel } from '@/lib/sinRespuestaClara'
import { onboardingStateService, type OnboardingStateMap } from '@/services/onboardingState.service'

/**
 * Reads ALL onboarding state for the current venue at once. Backed by a
 * single TanStack Query cache key per venue so every consumer shares one
 * network request and one reactive source of truth.
 *
 * Individual features should prefer `useOnboardingKey` below for ergonomics.
 */
export function useOnboardingStateMap() {
  const { venueId } = useCurrentVenue()

  const query = useQuery({
    queryKey: ['onboarding-state', venueId],
    queryFn: () => onboardingStateService.getAll(venueId!),
    enabled: !!venueId,
    // Onboarding state changes rarely; don't auto-refetch on window focus.
    staleTime: Infinity,
    // Keep in cache across route changes so the banner doesn't flash on navigation.
    gcTime: 30 * 60 * 1000,
    // Back off on 401/403 — guards + login flow will handle session issues.
    retry: false,
  })

  return {
    data: query.data ?? {},
    isLoading: query.isLoading,
    isFetched: query.isFetched,
    error: query.error,
  }
}

/**
 * Read/write a single onboarding state key with optimistic updates.
 *
 * Returns:
 *  - `value`: current state value (or `defaultValue` until the fetch resolves).
 *  - `isLoaded`: `true` after the initial fetch completes — use this to avoid
 *    flashing dismissable UI before hydration.
 *  - `setValue(next)`: optimistically updates the cache and PUTs to the API.
 *    Rolls back on failure so the UI stays consistent. Pass `{ warnOnError: true }`
 *    when the person tapped something: otherwise it just comes back with no explanation.
 *    Automatic writes (tour progress, auto-marks) stay silent and pass `solo`.
 *  - `isSaving`: a write is in flight. Disable the other buttons: every write sends the whole value of
 *    the key, so two overlapping ones can leave the screen (or the server) with the wrong one.
 *  - `clear()`: deletes the key (back to default).
 */
export function useOnboardingKey<T = unknown>(
  key: string,
  defaultValue: T,
): {
  value: T
  isLoaded: boolean
  setValue: (next: T, options?: { warnOnError?: boolean; solo?: boolean }) => void
  isSaving: boolean
  clear: () => void
} {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { t } = useTranslation('common')
  const { data, isFetched } = useOnboardingStateMap()

  const value = useMemo<T>(() => {
    if (!(key in data)) return defaultValue
    return data[key] as T
  }, [data, key, defaultValue])

  const queryKey = useMemo(() => ['onboarding-state', venueId], [venueId])

  // El «guardando» es del dato, no del componente: si la tarjeta se vuelve a montar (pestañas del Inicio) sigue ahí.
  const mutationKey = useMemo(() => [...queryKey, key], [queryKey, key])
  const isSaving = useIsMutating({ mutationKey }) > 0

  const setMutation = useMutation({
    mutationKey,
    // `solo`: nadie lo pidió (el avance del recorrido). No le quita el turno a un guardado que se está averiguando.
    mutationFn: async ({ next, solo }: { next: T; warnOnError?: boolean; solo?: boolean }) => {
      if (!venueId) throw new Error('No active venue')
      await onboardingStateService.set(venueId, key, next, solo)
    },
    onMutate: async ({ next }) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<OnboardingStateMap>(queryKey)
      queryClient.setQueryData<OnboardingStateMap>(queryKey, {
        ...(previous ?? {}),
        [key]: next,
      })
      return { previous }
    },
    // Aquí y no en `mutate(..., { onError })`: ése se pierde si otra escritura sale antes de que ésta conteste.
    onError: (err, { warnOnError }, ctx) => {
      // Sólo se deshace lo de ESTE guardado: devolver el mapa entero borraba lo que otro ya había guardado.
      // Sin lectura previa no hay copia: se quita, para que lo rechazado no se quede en pantalla.
      if (ctx) {
        queryClient.setQueryData<OnboardingStateMap>(queryKey, current => {
          const map = { ...(current ?? {}) }
          if (ctx.previous && key in ctx.previous) map[key] = ctx.previous[key]
          else delete map[key]
          return map
        })
      }
      if (warnOnError && !motivoDelPanel(err)) {
        toast({ title: t('onboardingSaveFailed.title'), description: t('onboardingSaveFailed.description'), variant: 'destructive' })
      }
    },
    // Trust the optimistic update; don't re-fetch after every write.
  })

  const clearMutation = useMutation({
    mutationFn: async () => {
      if (!venueId) throw new Error('No active venue')
      await onboardingStateService.clear(venueId, key)
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<OnboardingStateMap>(queryKey)
      const next = { ...(previous ?? {}) }
      delete next[key]
      queryClient.setQueryData<OnboardingStateMap>(queryKey, next)
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(queryKey, ctx.previous)
      }
    },
  })

  const setValue = useCallback(
    (next: T, options?: { warnOnError?: boolean; solo?: boolean }) => setMutation.mutate({ next, ...options }),
    [setMutation],
  )
  const clear = useCallback(() => clearMutation.mutate(), [clearMutation])

  return {
    value,
    isLoaded: isFetched,
    setValue,
    isSaving,
    clear,
  }
}
