// hz:f12ba928:D1 · sin internet, un guardado del panel falla en el momento y lo dice; nunca se queda girando para aplicarse solo al
// volver la red. Cliente REAL del panel y hooks reales; la red se apaga con `onlineManager`.
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider, onlineManager, useMutation } from '@tanstack/react-query'
import { AxiosError, type AxiosResponse } from 'axios'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSetTips } from '@/hooks/useStaffPay'
import { useArchivePosition } from '@/hooks/useRh'
import { crearQueryClient } from '../queryClient'

const m = vi.hoisted(() => ({ toast: vi.fn(), setTips: vi.fn(), archivePosition: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: m.toast, useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/services/staffPay.service', () => ({ staffPayService: { setTips: m.setTips } }))
vi.mock('@/services/rh.service', () => ({ rhService: { archivePosition: m.archivePosition } }))

const montar = <T,>(hook: () => T) => {
  const qc = crearQueryClient()
  return renderHook(hook, {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  })
}
const volverLaRed = () =>
  act(async () => {
    onlineManager.setOnline(true)
    await new Promise(r => setTimeout(r, 50))
  })
const sinRed = () => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK'))

beforeEach(() => {
  vi.clearAllMocks()
  onlineManager.setOnline(false)
})
afterEach(() => onlineManager.setOnline(true))

describe('guardar sin internet', () => {
  it('🔴 falla en el momento y al volver la red NO se manda solo', async () => {
    const guardar = vi.fn(sinRed)
    const onError = vi.fn()
    const { result } = montar(() => useMutation<unknown, Error, void>({ mutationFn: guardar, onError }))
    act(() => result.current.mutate())
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.isPending).toBe(false)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(m.toast).not.toHaveBeenCalled() // la pantalla ya lo dice con sus palabras
    await volverLaRed()
    expect(guardar).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['sin conexión', false],
    ['con el Wi-Fi prendido pero sin internet', true],
  ])('🔴 si la pantalla no dice nada al fallar, lo dice el panel: %s', async (_n, enLinea) => {
    onlineManager.setOnline(enLinea)
    const { result } = montar(() => useMutation({ mutationFn: sinRed }))
    act(() => result.current.mutate())
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(m.toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ variant: 'destructive' }))
  })

  it('un rechazo del servidor no se anuncia como falta de internet aunque la red se caiga justo después', async () => {
    const { result } = montar(() =>
      useMutation({
        mutationFn: () => Promise.reject(new AxiosError('409', 'ERR_BAD_REQUEST', undefined, undefined, { status: 409 } as AxiosResponse)),
      }),
    )
    act(() => result.current.mutate())
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(m.toast).not.toHaveBeenCalled()
  })

  // hz:dffff673:D9, Codex código r11 #4 y #7: el precio no trae su propio aviso, y lo que se supo tarde se quedaba sin decir.
  it.each([
    ['sin aviso propio', undefined, 1],
    ['con el suyo', vi.fn(), 0],
  ])('🔴 se cortó y luego se supo que no se guardó (%s): el panel lo dice con su motivo', async (_n, onError, veces) => {
    const error = Object.assign(
      new AxiosError('424', 'ERR_BAD_REQUEST', undefined, undefined, { status: 424, data: { message: 'No se guardó porque se cortó la conexión.' } } as AxiosResponse),
      { tardio: true },
    )
    const { result } = montar(() => useMutation<unknown, Error, void>({ mutationFn: () => Promise.reject(error), onError }))
    act(() => result.current.mutate())
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(m.toast).toHaveBeenCalledTimes(veces)
    if (veces) expect(m.toast).toHaveBeenCalledWith({ title: 'No se guardó porque se cortó la conexión.', variant: 'destructive' })
  })

  it('un error que no es de la red sigue como antes', async () => {
    onlineManager.setOnline(true)
    const { result } = montar(() => useMutation({ mutationFn: () => Promise.reject(new Error('500')) }))
    act(() => result.current.mutate())
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(m.toast).not.toHaveBeenCalled()
  })

  it.each([
    ['pago al personal', () => useSetTips(), true, m.setTips],
    ['puestos', () => useArchivePosition(), 'p1', m.archivePosition],
  ] as const)('%s conserva su espera a propósito: avisa, se puede cancelar y se manda al volver', async (_n, hook, valor, servicio) => {
    servicio.mockResolvedValue({})
    const { result } = montar(hook as () => ReturnType<typeof useSetTips>)
    act(() => result.current.mutate(valor as boolean))
    await waitFor(() => expect(result.current.isPaused).toBe(true))
    expect(servicio).not.toHaveBeenCalled()
    await volverLaRed()
    expect(servicio).toHaveBeenCalledTimes(1)
  })
})
