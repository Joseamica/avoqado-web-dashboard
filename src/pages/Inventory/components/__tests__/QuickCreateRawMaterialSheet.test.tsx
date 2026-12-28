// hz:dffff673:D9 (Codex r4 #6): la respuesta de «Crear y Seleccionar» puede llegar tarde (red lenta o recuperada). Si la persona ya cerró la ventana,
// el ingrediente queda creado, pero no le cambia el que eligió después.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { QuickCreateRawMaterialSheet } from '../QuickCreateRawMaterialSheet'

const m = vi.hoisted(() => ({ create: vi.fn(), toast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/services/inventory.service', async original => ({ ...(await original<object>()), rawMaterialsApi: { create: m.create } }))

let contestar: (id: string) => void
const elegir = vi.fn()
function Receta() {
  const [abierta, setAbierta] = useState(true)
  return (
    <>
      <button onClick={() => setAbierta(true)}>otro ingrediente</button>
      <QuickCreateRawMaterialSheet open={abierta} onOpenChange={setAbierta} initialName="Harina" onSuccess={elegir} />
    </>
  )
}
const guardar = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'rawMaterials.quickCreateButton' }))
  await waitFor(() => expect(m.create).toHaveBeenCalled())
}

beforeEach(() => {
  elegir.mockReset()
  m.toast.mockReset()
  m.create.mockReset().mockImplementation(() => new Promise(ok => (contestar = id => ok({ data: { data: { id } } }))))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Receta />
    </QueryClientProvider>,
  )
})

it('con la ventana abierta: lo elige y la cierra', async () => {
  await guardar()
  await act(async () => contestar('A'))
  expect(elegir).toHaveBeenCalledExactlyOnceWith({ id: 'A' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it.each([false, true])(
  '🔴 la cerró antes de la respuesta (y la volvió a abrir: %s): avisa que se creó, y no toca lo elegido',
  async reabre => {
    await guardar()
    fireEvent.click(screen.getByRole('button', { name: /close/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    if (reabre) fireEvent.click(screen.getByText('otro ingrediente'))
    await act(async () => contestar('A'))
    expect(elegir).not.toHaveBeenCalled()
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'rawMaterials.messages.created' }))
    expect(!!screen.queryByRole('dialog')).toBe(reabre)
  },
)
