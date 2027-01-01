/** Una foto que termina de subir tarde no cae donde no va (hz:01fda15a:D5): cerrar o descartar suelta la subida en camino. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ProductGroupDetail } from '@/types/productGroup'
import type { Promotion } from '@/types/promotion'

const m = vi.hoisted(() => ({ get: vi.fn(), t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k, toast: () => {} }))
vi.mock('@/api', () => ({ default: { get: m.get, put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'v1',
    venueSlug: 'spa',
    venue: { id: 'v1', slug: 'spa', timezone: 'America/Mexico_City', organizationId: 'o1' },
    fullBasePath: '/venues/spa',
  }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useVenueTier: () => ({}),
  useTierFeatureAccess: () => ({ hasAccess: true, isResolved: true, requiredTier: 'PRO', isLoading: false }),
}))
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/pages/CreditPacks/PaquetesQueDejanDeVenderse', () => ({ PaquetesQueDejanDeVenderse: () => null }))
vi.mock('@/pages/Menu/Services/ClassLayoutEditor', () => ({ ClassLayoutEditor: () => null }))
vi.mock('@/pages/Menu/Products/components/SelectorIva', () => ({
  SelectorIva: () => null,
  bloqueosDelError: () => undefined,
  esperaDelIva: () => false,
  useEstadoIva: () => ({ data: { encendido: true } }),
  ConfirmarEncendidoIva: () => null,
}))
vi.mock('@/components/PrintStationField', () => ({ PrintStationField: () => null }))
vi.mock('@/components/SatKeyPicker', () => ({ SatKeyPicker: () => null }))
vi.mock('@/pages/Promotions/hooks/useDiscountFormData', () => ({ useDiscountFormData: () => ({ products: [], productOptions: [], dayOptions: [] }) }))
// El cargador es el de verdad; sólo se simulan Firebase y el recorte.
const nube = vi.hoisted(() => ({ subidas: [] as Array<() => Promise<void>> }))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('@/utils/cropImage', () => ({ getCroppedImg: async () => 'blob:recortada' }))
vi.mock('firebase/storage', () => ({
  ref: () => ({}),
  getDownloadURL: async () => 'https://cdn.example.com/tardia.jpg',
  deleteObject: async () => {},
  uploadBytesResumable: () => ({
    snapshot: { ref: {} },
    on: (_e: string, _p: unknown, _err: unknown, completa: () => Promise<void>) => nube.subidas.push(completa),
  }),
}))
vi.mock('react-easy-crop', async () => {
  const { useEffect } = await import('react')
  return {
    default: function Recorte({ onCropComplete }: { onCropComplete: (a: unknown, b: unknown) => void }) {
      // Como el de verdad: avisa su área un instante después de pintarse.
      useEffect(() => void setTimeout(() => onCropComplete(null, { x: 0, y: 0, width: 400, height: 400 }), 80), []) // eslint-disable-line react-hooks/exhaustive-deps
      return null
    },
  }
})

import { GroupParentForm } from '../Products/components/GroupParentForm'
import { ServiceFormDialog } from '../Services/ServiceFormDialog'
import { BundleEditor } from '@/pages/Promotions/components/BundleEditor'

configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 30_000 })

const archivo = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
const fotos = () => Array.from(document.querySelectorAll('img')).map(i => i.getAttribute('src'))
const soltar = (texto: string) => fireEvent.drop(screen.getByText(texto), { dataTransfer: { files: [archivo] } })
async function confirmar(boton: string) {
  // Antes de que el recorte avise su medida, «Confirmar» no sube nada: se repite el toque hasta que empieza a subir.
  await waitFor(() => {
    if (!nube.subidas.length) fireEvent.click(screen.getByRole('button', { name: boton }))
    expect(nube.subidas).toHaveLength(1)
  })
}
const terminaLaSubida = () => act(() => nube.subidas[0]())
const conQuery = (ui: React.ReactElement, qc: QueryClient) => (
  <QueryClientProvider client={qc}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{ui}</MemoryRouter>
  </QueryClientProvider>
)
const cliente = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

beforeEach(() => {
  nube.subidas.length = 0
  global.fetch = vi.fn(async () => ({ blob: async () => new Blob(['x']) })) as unknown as typeof fetch
})

it('Servicios: la foto que subía en «Masaje» no aparece en «Facial»', async () => {
  const servicio = (id: string, name: string, imageUrl: string | null) => ({
    id, name, type: 'APPOINTMENTS_SERVICE', price: 500, categoryId: 'c1', active: true, imageUrl, description: '',
  })
  m.get.mockImplementation(async (url: string) => ({
    data: url.includes('products/masaje')
      ? servicio('masaje', 'Masaje', null)
      : url.includes('products/facial')
        ? servicio('facial', 'Facial', 'https://cdn.example.com/facial.jpg')
        : [],
  }))
  const qc = cliente()
  const arbol = (open: boolean, id?: string) =>
    conQuery(<ServiceFormDialog open={open} onOpenChange={() => {}} mode="edit" productId={id} />, qc)
  const r = render(arbol(true, 'masaje'))
  await screen.findByDisplayValue('Masaje')
  soltar('products.create.dropImage')
  await confirmar('products.create.confirm')
  r.rerender(arbol(false))
  r.rerender(arbol(true, 'facial'))
  await screen.findByDisplayValue('Facial')
  await terminaLaSubida()
  expect(fotos()).toContain('https://cdn.example.com/facial.jpg')
  expect(fotos()).not.toContain('https://cdn.example.com/tardia.jpg')
})

it('Servicios: una foto elegida cuando «Masaje» ya se cerró no abre su recorte en «Facial»', async () => {
  m.get.mockImplementation(async (url: string) => ({
    data: /products\/(masaje|facial)/.test(url)
      ? { id: 'x', name: url.includes('masaje') ? 'Masaje' : 'Facial', type: 'APPOINTMENTS_SERVICE', price: 500, categoryId: 'c1', active: true, imageUrl: null }
      : [],
  }))
  const abreSelector = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  const qc = cliente()
  const arbol = (open: boolean, id: string) =>
    conQuery(<ServiceFormDialog open={open} onOpenChange={() => {}} mode="edit" productId={id} />, qc)
  const r = render(arbol(true, 'masaje'))
  await screen.findByDisplayValue('Masaje')
  fireEvent.click(screen.getByText('products.create.dropImage'))
  const selector = abreSelector.mock.contexts[0] as HTMLInputElement
  abreSelector.mockRestore()
  r.rerender(arbol(false, 'masaje')) // terminó de guardar con el selector de archivos todavía abierto
  Object.defineProperty(selector, 'files', { value: [archivo] })
  await act(async () => {
    selector.onchange!({ target: selector } as unknown as Event)
    await new Promise(listo => setTimeout(listo, 100))
  })
  r.rerender(arbol(true, 'facial'))
  await screen.findByDisplayValue('Facial')
  expect(screen.queryByRole('button', { name: 'products.create.confirm' })).not.toBeInTheDocument()
  expect(screen.getByText('products.create.dropImage')).toBeInTheDocument()
})

it('Promociones: la foto que subía en una no aparece en la otra', async () => {
  const promo = (id: string, name: string, imageUrl: string | null) =>
    ({ id, name, imageUrl, pricingMode: 'FIXED_TOTAL', price: 100, groups: [], daysOfWeek: [] }) as unknown as Promotion
  const qc = cliente()
  const arbol = (open: boolean, p: Promotion) =>
    conQuery(<BundleEditor open={open} onClose={() => {}} venueId="v1" editPromotion={p} onSaved={() => {}} />, qc)
  const a = promo('a', 'Martes de facial', null)
  const r = render(arbol(true, a))
  await screen.findByDisplayValue('Martes de facial')
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [archivo] } })
  await confirmar('bundles.form.imageConfirm')
  r.rerender(arbol(false, a))
  r.rerender(arbol(true, promo('b', 'Combo novia', 'https://cdn.example.com/novia.jpg')))
  await screen.findByDisplayValue('Combo novia')
  await terminaLaSubida()
  expect(fotos()).toEqual(['https://cdn.example.com/novia.jpg'])
})

it('Promociones: una foto elegida mientras se cierra una no abre su recorte en la otra', async () => {
  const promo = (id: string, name: string) =>
    ({ id, name, imageUrl: null, pricingMode: 'FIXED_TOTAL', price: 100, groups: [], daysOfWeek: [] }) as unknown as Promotion
  const qc = cliente()
  const arbol = (open: boolean, p: Promotion) =>
    conQuery(<BundleEditor open={open} onClose={() => {}} venueId="v1" editPromotion={p} onSaved={() => {}} />, qc)
  const a = promo('a', 'Martes de facial')
  const r = render(arbol(true, a))
  await screen.findByDisplayValue('Martes de facial')
  // La ventana sigue montada mientras se anima al cerrar: el selector contesta ahí.
  const input = document.querySelector('input[type="file"]')!
  const alElegir = Object.entries(input).find(([k]) => k.startsWith('__reactProps'))![1] as { onChange: (e: unknown) => void }
  r.rerender(arbol(false, a))
  await act(async () => {
    alElegir.onChange({ target: { files: [archivo], value: '' } })
    await new Promise(listo => setTimeout(listo, 100))
  })
  r.rerender(arbol(true, promo('b', 'Combo novia')))
  await screen.findByDisplayValue('Combo novia')
  expect(screen.queryByRole('button', { name: 'bundles.form.imageConfirm' })).not.toBeInTheDocument()
})

const familia = {
  id: 'g1', name: 'Playera', description: null, imageUrl: null, categoryId: 'c1', type: 'REGULAR', ivaTratamiento: 'IVA_16',
  satProductKey: null, satUnitKey: null, printStationId: null, source: 'MANUAL', modifierGroupIds: [], options: [], variants: [],
  archivedCount: 0, archived: false, archivedAt: null,
} as unknown as ProductGroupDetail

it('Familia: la foto se puede arrastrar al recuadro, y «Descartar» mientras sube no la deja volver', async () => {
  m.get.mockResolvedValue({ data: [] })
  render(conQuery(<GroupParentForm venueId="v1" familia={familia} disabled={false} />, cliente()))
  fireEvent.change(screen.getByLabelText('padre.nombre'), { target: { value: 'Playera básica' } })
  soltar('wizard.step1.dropImage')
  await confirmar('wizard.step1.confirm')
  fireEvent.click(screen.getByRole('button', { name: 'padre.descartar' }))
  await terminaLaSubida()
  expect(fotos()).toEqual([])
  expect(screen.getByRole('button', { name: 'padre.guardar' })).toBeDisabled()
})
