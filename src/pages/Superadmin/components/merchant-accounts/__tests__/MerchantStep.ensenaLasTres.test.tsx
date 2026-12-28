/** Al abrir, el resumen llega después de pintar «Cuentas»: la 2.ª y la 3.ª quedaban escondidas aunque el menú decía «3 cuentas» (na86e4ce). */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
const blumon = vi.hoisted(() => ({ contesta: null as unknown as (r: unknown) => void }))
vi.mock('@/services/paymentProvider.service', () => ({
  paymentProviderAPI: {},
  autoFetchBlumonCredentials: () => new Promise(res => (blumon.contesta = res)),
}))
import { MerchantStep } from '../wizard-steps/MerchantStep'

const cuenta = (n: number) => ({ mode: 'existing', merchantId: `acc-${n}`, merchant: { id: `acc-${n}`, displayName: `Cuenta ${n}` } })
const paso = (merchants: any, dispatch: any = () => {}, onCreando: any = () => {}) => (
  <MerchantStep
    state={{ merchants } as any}
    dispatch={dispatch}
    onCreando={onCreando}
    allMerchants={[]}
    existingSummary={null}
    context={{ organizationId: 'org-1' } as any}
    onMerchantsRefresh={() => {}}
  />
)

it('enseña la 2.ª y la 3.ª cuenta aunque lleguen después de abrir', () => {
  const { rerender } = render(paso({ primary: null, secondary: null, tertiary: null }))
  expect(screen.queryByText('Cuenta 2')).toBeNull()
  rerender(paso({ primary: cuenta(1), secondary: cuenta(2), tertiary: cuenta(3) }))
  expect(screen.getByText('Cuenta 2')).toBeInTheDocument()
  expect(screen.getByText('Cuenta 3')).toBeInTheDocument()
})

it('avisa que está creando una cuenta hasta que queda elegida, para que nadie guarde a la mitad (Codex r2 N9)', async () => {
  const pasos: unknown[] = []
  render(
    <QueryClientProvider client={new QueryClient()}>
      {paso({ primary: null, secondary: null, tertiary: null }, () => pasos.push('elegida'), (si: boolean) => pasos.push(si))}
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: /Crear nueva/ }))
  fireEvent.click(screen.getByRole('button', { name: /Blumon/ }))
  fireEvent.change(screen.getByPlaceholderText('0821234567'), { target: { value: '1' } })
  fireEvent.click(screen.getByRole('button', { name: /Obtener Credenciales/ }))
  expect(pasos).toEqual([true])
  await act(async () => blumon.contesta({ id: 'acc-9', displayName: 'Nueva' }))
  await waitFor(() => expect(pasos).toEqual([true, 'elegida', false]))
})
