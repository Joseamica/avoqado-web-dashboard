// hz:eebc2dd4:D1: «Factura del cliente» depende del permiso y del plan, que cargan después de montar el diálogo: salía sin marcar y el
// archivo no la traía.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { ExportDialog } from '@/components/export-dialog'
import { exportRunsService } from '@/services/exportRuns.service'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k, i18n: { language: 'es' } }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/components/ui/full-screen-modal', () => ({
  FullScreenModal: ({ actions, children }: any) => (
    <div>
      {actions}
      {children}
    </div>
  ),
}))
vi.mock('@/services/exportRuns.service', () => ({
  exportRunsService: { pedir: vi.fn(), recientes: vi.fn().mockResolvedValue([]), estado: vi.fn() },
  descargarBlob: vi.fn(),
}))

const HOY = new Date('2026-12-31T10:00:00.000Z')
const FECHA = { id: 'createdAt', label: 'Fecha', required: true }
const TOTAL = { id: 'total', label: 'Total' }
const FACTURA = { id: 'factura', label: 'Factura del cliente' }
const cliente = new QueryClient()
const dialogo = (columns: { id: string; label: string; required?: boolean }[]) => (
  <QueryClientProvider client={cliente}>
    <ExportDialog
      open
      onClose={() => {}}
      title="Exportar ventas"
      endpoint="/x"
      baseParams={{}}
      columns={columns}
      initialDateFrom={HOY}
      initialDateTo={HOY}
      filenameStem="orders"
      segundoPlano={{ venueId: 'v1', kind: 'ordenes' }}
    />
  </QueryClientProvider>
)
const pedidas = async () => {
  vi.mocked(exportRunsService.pedir)
    .mockReset()
    .mockReturnValue(new Promise(() => {}) as never)
  fireEvent.click(screen.getByRole('button', { name: /^(Exportar|export)/i }))
  await waitFor(() => expect(exportRunsService.pedir).toHaveBeenCalled())
  return vi.mocked(exportRunsService.pedir).mock.calls[0][2].columns
}

it('una columna que llega después de montar sale marcada', async () => {
  const { rerender } = render(dialogo([FECHA, TOTAL]))
  rerender(dialogo([FECHA, TOTAL, FACTURA]))
  expect(await pedidas()).toEqual(['createdAt', 'total', 'factura'])
})

it('si la persona ya eligió, se respeta lo suyo', async () => {
  const { rerender } = render(dialogo([FECHA, TOTAL]))
  fireEvent.click(screen.getByText('Total'))
  rerender(dialogo([FECHA, TOTAL, FACTURA]))
  expect(await pedidas()).toEqual(['createdAt'])
})
