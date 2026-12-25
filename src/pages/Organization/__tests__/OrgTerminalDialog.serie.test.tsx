// hz:7d798c6d:D7 — con el «AVQD-» en minúsculas o un espacio delante, la serie salía con el prefijo repetido: era OTRA serie, y el
// SERVIDOR no podía reconocer que es la de una terminal retirada.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { OrgTerminalDialog } from '../components/OrgTerminalDialog'

vi.mock('react-i18next', () => {
  const traduccion = { t: (k: string) => k, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/services/organization.service', () => ({ getOrganizationVenues: async () => [] }))
vi.mock('@/services/organizationDashboard.service', () => ({ getOrgMerchantAccounts: async () => [] }))

it.each(['2840744167', 'AVQD-2840744167', 'avqd-2840744167', ' AVQD-2840744167 '])('«%s» viaja con un solo prefijo', async tecleada => {
  const onSave = vi.fn(async () => undefined)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OrgTerminalDialog open onOpenChange={() => undefined} orgId="org-1" onSave={onSave} />
    </QueryClientProvider>,
  )
  const serie = screen.getAllByRole('textbox').find(i => i.className.includes('font-mono'))!
  fireEvent.change(serie, { target: { value: tecleada } })
  fireEvent.submit(serie.closest('form')!)
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ serialNumber: 'AVQD-2840744167' })))
})
