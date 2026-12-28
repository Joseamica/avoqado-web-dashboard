import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockPut = vi.fn()
const mockToast = vi.fn()
const mockCan = vi.fn()

vi.mock('@/api', () => ({ default: { put: (...args: unknown[]) => mockPut(...args) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: mockCan }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

// 🔴 El import va DESPUÉS de los mocks a propósito: `vi.mock` se iza, pero su
// factory corre al importar el módulo. Si el componente se importara arriba, las
// consts `mockPut`/`mockCan` aún no existirían (TDZ) y el archivo reventaría.
// Mismo patrón que CashReconciliationSetting.test.tsx.
import { CorteQueCuadraSetting } from './CorteQueCuadraSetting'

function renderSetting(storedSetting = false) {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
  const view = render(
    <QueryClientProvider client={queryClient}>
      <CorteQueCuadraSetting venueId="venue-1" storedSetting={storedSetting} />
    </QueryClientProvider>,
  )
  return { ...view, invalidateSpy }
}

describe('CorteQueCuadraSetting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCan.mockImplementation((permission: string) => permission === 'venues:update')
    mockPut.mockResolvedValue({ data: { corteQueCuadraEnabled: true } })
  })

  it('nace apagado y manda el booleano exacto al prenderlo', async () => {
    const { invalidateSpy } = renderSetting(false)

    const toggle = screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' })
    expect(toggle).not.toBeChecked()

    fireEvent.click(toggle)

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith('/api/v1/dashboard/venues/venue-1/settings', {
        corteQueCuadraEnabled: true,
      }),
    )
    expect(toggle).toBeChecked()
    // Codex r7 #6: lo guardado lo confirma una lectura del servidor (el formulario ya no se reinicia por el switch, r7 #5).
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['get-venue-data', 'venue-1'] }))
  })

  it('P1 r7 #6: una respuesta atrasada no vuelve a prender el switch que una lectura más nueva ya mostró apagado', async () => {
    let contestar: (v: unknown) => void = () => {}
    mockPut.mockReturnValueOnce(new Promise(r => (contestar = r)))
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const pintar = (syncedAt: number) => (
      <QueryClientProvider client={queryClient}>
        <CorteQueCuadraSetting venueId="venue-1" storedSetting={false} syncedAt={syncedAt} />
      </QueryClientProvider>
    )
    const { rerender } = render(pintar(1))
    const toggle = screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' })
    fireEvent.click(toggle)
    expect(toggle).toBeChecked()
    // Otro administrador lo apagó y llegó una lectura nueva antes que la respuesta de este guardado.
    rerender(pintar(2))
    expect(toggle).not.toBeChecked()
    contestar({ data: {} })
    await waitFor(() => expect(toggle).toBeEnabled())
    expect(toggle).not.toBeChecked()
  })

  it('🔴 r6 #10: una lectura nueva del servidor vuelve a pintar lo guardado aunque el valor no haya cambiado en caché', async () => {
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const pintar = (syncedAt: number) => (
      <QueryClientProvider client={queryClient}>
        <CorteQueCuadraSetting venueId="venue-1" storedSetting={false} syncedAt={syncedAt} />
      </QueryClientProvider>
    )
    const { rerender } = render(pintar(1))
    const toggle = screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toBeChecked())
    await waitFor(() => expect(toggle).toBeEnabled())
    // Otro administrador lo apagó: la siguiente lectura dice `false`, igual que la de antes.
    rerender(pintar(2))
    expect(toggle).not.toBeChecked()
  })

  it('se puede apagar', async () => {
    renderSetting(true)

    fireEvent.click(screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' }))

    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith('/api/v1/dashboard/venues/venue-1/settings', {
        corteQueCuadraEnabled: false,
      }),
    )
  })

  it('🔴 es core: se ve y se puede prender sin ningún gate de plan', () => {
    renderSetting(false)

    // Se renderiza sin que ningún hook de tier esté mockeado — si el componente
    // dependiera de `useTierFeatureAccess`, este test no llegaría hasta aquí.
    expect(screen.getByText('edit.corteQueCuadra.title')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' })).toBeEnabled()
  })

  it('sin permiso venues:update el switch queda deshabilitado y no manda nada', () => {
    mockCan.mockReturnValue(false)
    renderSetting(false)

    const toggle = screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' })
    expect(toggle).toBeDisabled()

    fireEvent.click(toggle)
    expect(mockPut).not.toHaveBeenCalled()
    expect(screen.getByText('edit.corteQueCuadra.readOnly')).toBeInTheDocument()
  })

  // La segunda es como llega desde que el panel averigua solo si se guardó (hz:dffff673:D9).
  it.each([
    new Error('Network Error'),
    { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } } },
  ])('P1 r8 #6: sin respuesta (se perdió la conexión) no dice «no se guardó» y vuelve a leer lo guardado', async error => {
    mockPut.mockRejectedValueOnce(error)
    const { invalidateSpy } = renderSetting(false)

    fireEvent.click(screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' }))

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['get-venue-data', 'venue-1'] }))
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.corteQueCuadra.unconfirmedTitle' }))
    expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.corteQueCuadra.errorTitle' }))
  })

  it('🔴 r9 #5: un error atrasado regresa a lo ÚLTIMO que se leyó del servidor, no a como estaba antes del toque', async () => {
    let fallar: (e: unknown) => void = () => {}
    mockPut.mockReturnValueOnce(new Promise((_, r) => (fallar = r)))
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    const pintar = (storedSetting: boolean, syncedAt: number) => (
      <QueryClientProvider client={queryClient}>
        <CorteQueCuadraSetting venueId="venue-1" storedSetting={storedSetting} syncedAt={syncedAt} />
      </QueryClientProvider>
    )
    const { rerender } = render(pintar(false, 1))
    const toggle = screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' })
    fireEvent.click(toggle)
    // Una lectura ya lo confirma prendido; la respuesta del guardado se pierde y tampoco se puede volver a leer.
    rerender(pintar(true, 2))
    fallar(new Error('Network Error'))
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.corteQueCuadra.unconfirmedTitle' })))
    await waitFor(() => expect(toggle).toBeEnabled())
    expect(toggle).toBeChecked()
  })

  it('revierte el switch si el PUT falla', async () => {
    mockPut.mockRejectedValueOnce({ response: { status: 500 } })
    renderSetting(false)

    const toggle = screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' })
    fireEvent.click(toggle)

    await waitFor(() => expect(toggle).not.toBeChecked())
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }))
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.corteQueCuadra.errorTitle' }))
  })

  it('sin internet lo dice y no se queda en espera para aplicarse solo al volver la red', async () => {
    mockPut.mockRejectedValue({ message: 'Network Error' })
    onlineManager.setOnline(false)
    try {
      renderSetting(false)
      fireEvent.click(screen.getByRole('switch', { name: 'edit.corteQueCuadra.switchLabel' }))
      await waitFor(() =>
        expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'edit.corteQueCuadra.unconfirmedTitle' })),
      )
      mockPut.mockClear()
    } finally {
      onlineManager.setOnline(true)
    }
    await new Promise(r => setTimeout(r, 50))
    expect(mockPut).not.toHaveBeenCalled()
  })
})
