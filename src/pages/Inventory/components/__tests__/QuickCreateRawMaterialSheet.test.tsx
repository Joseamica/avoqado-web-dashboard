// hz:fefe1a4f:D4: con la red lenta, la respuesta de «Crear y Seleccionar» llegaba con la ventana ya cerrada y cambiaba el ingrediente que la persona eligió después.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { QuickCreateRawMaterialSheet } from '../QuickCreateRawMaterialSheet'

const m = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/inventory.service', async original => ({ ...(await original<object>()), rawMaterialsApi: { create: m.create } }))

const elegir = vi.fn()
function Receta() {
  const [abierta, setAbierta] = useState(true)
  return <QuickCreateRawMaterialSheet open={abierta} onOpenChange={setAbierta} initialName="Harina" onSuccess={elegir} />
}

it('🔴 mientras crea el insumo no se cierra; al terminar lo elige y se cierra sola', async () => {
  let contestar: (r: unknown) => void = () => undefined
  m.create.mockReturnValue(new Promise(ok => (contestar = ok)))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Receta />
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'rawMaterials.quickCreateButton' }))
  await waitFor(() => expect(m.create).toHaveBeenCalled())
  await waitFor(() => expect(screen.getByRole('button', { name: /close/i })).toBeDisabled())
  expect(screen.getByRole('button', { name: 'cancel' })).toBeDisabled()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(screen.getByRole('dialog')).toBeInTheDocument()

  await act(async () => contestar({ data: { data: { id: 'A' } } }))
  expect(elegir).toHaveBeenCalledExactlyOnceWith({ id: 'A' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})
