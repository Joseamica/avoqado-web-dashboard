/** hz:99e19f75:D2 · Una clase o un servicio con cita se puede poner en $0; el formulario pedía «mayor que cero» y el estudio la dejaba en $1. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ServiceFormDialog } from '../ServiceFormDialog'

const m = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), foto: null as string | null, t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k, nada: () => {} }))
vi.mock('@/api', () => ({ default: { get: m.get, put: m.put, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1' }, fullBasePath: '/venues/negocio' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.nada }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/hooks/use-image-uploader', () => ({
  useImageUploader: () => ({ uploading: false, imageUrl: m.foto, imageForCrop: null, crop: { x: 0, y: 0 }, zoom: 1, setImageUrl: m.nada, initializeWithExistingUrl: m.nada }),
}))
vi.mock('@/pages/CreditPacks/PaquetesQueDejanDeVenderse', () => ({ PaquetesQueDejanDeVenderse: () => null }))
vi.mock('../ClassLayoutEditor', () => ({ ClassLayoutEditor: () => null }))

const abrir = async (type: string, price: number, guardada: string | null = null) => {
  m.get.mockImplementation(async (url: string) => ({
    data: /products\/p1/.test(url) ? { id: 'p1', name: 'Yoga', type, price, categoryId: 'cat1', active: true, imageUrl: guardada, description: '' } : [],
  }))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ServiceFormDialog open onOpenChange={m.nada} mode="edit" productId="p1" />
    </QueryClientProvider>,
  )
  return (await screen.findByDisplayValue(String(price))) as HTMLInputElement
}
const guardar = () => fireEvent.click(screen.getByRole('button', { name: /^save$/ }))

beforeEach(() => m.put.mockResolvedValue({ data: {} }))
afterEach(() => {
  cleanup()
  m.foto = null
  vi.clearAllMocks()
})

it.each(['CLASS', 'APPOINTMENTS_SERVICE'])('%s de un peso se guarda en cero y la vista previa dice «Gratis»', async type => {
  const precio = await abrir(type, 1)
  fireEvent.change(precio, { target: { value: '0' } })
  expect(await screen.findByText('services.free')).toBeInTheDocument()
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1]).toMatchObject({ price: 0 })
})

it('una clase que ya es gratis se abre y se guarda sin tocar el precio', async () => {
  await abrir('CLASS', 0)
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  expect(m.put.mock.calls[0][1]).toMatchObject({ price: 0 })
})

it.each([
  ['', 'products.create.priceRequired'],
  ['-1', 'services.form.priceNegative'],
])('con «%s» no guarda y lo dice', async (valor, aviso) => {
  fireEvent.change(await abrir('CLASS', 100), { target: { value: valor } })
  guardar()
  expect(await screen.findByText(aviso)).toBeInTheDocument()
  expect(m.put).not.toHaveBeenCalled()
})

it.each([
  ['sin tocarla no viaja: no deshace la que otro le puso', 'https://x/a.jpg', 'https://x/a.jpg', {}],
  ['quitarla viaja en null', 'https://x/a.jpg', null, { imageUrl: null }],
  ['cambiarla viaja', 'https://x/a.jpg', 'https://x/b.jpg', { imageUrl: 'https://x/b.jpg' }],
])('la foto del servicio: %s (hz:15ec4b14:D1)', async (_caso, guardada, enPantalla, esperado) => {
  m.foto = enPantalla
  await abrir('CLASS', 100, guardada)
  guardar()
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  const { imageUrl } = m.put.mock.calls[0][1]
  expect(imageUrl === undefined ? {} : { imageUrl }).toEqual(esperado)
})
