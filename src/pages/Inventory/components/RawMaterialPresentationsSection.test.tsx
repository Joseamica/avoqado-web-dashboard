import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/inventory.json'
import { RawMaterialPresentationsSection } from './RawMaterialPresentationsSection'

/**
 * «Empaque vacío» de cada presentación (CEDIS fase 1, hz:8c61d087:D1): lo que pesa el empaque solo, para recibir pesando.
 *  - Insumo por peso: se ve la columna, se manda y se puede quitar (vacío = null).
 *  - Insumo por pieza: ni se ve ni se manda (el SERVIDOR conserva lo que hubiera).
 */
const t = (key: string | string[], opts?: Record<string, unknown>) => {
  if (typeof key !== 'string') return String(key)
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es)
  if (typeof raw !== 'string') return (opts?.defaultValue as string) ?? key
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ''))
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
const getPresentations = vi.fn()
const setPresentations = vi.fn()
vi.mock('@/services/inventory.service', () => ({
  getRawMaterialPresentations: (...a: unknown[]) => getPresentations(...a),
  setRawMaterialPresentations: (...a: unknown[]) => setPresentations(...a),
}))

const caja = (tareWeight: string | null) => ({
  id: 'p1',
  rawMaterialId: 'rm1',
  venueId: 'v1',
  name: 'caja',
  factorToBase: '21.900000',
  tareWeight,
  isPurchase: true,
  isDefaultOut: false,
})

function pinta(baseUnit: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RawMaterialPresentationsSection venueId="v1" rawMaterialId="rm1" baseUnit={baseUnit} canEdit />
    </QueryClientProvider>,
  )
}
const campoDeTara = () => screen.getByRole('spinbutton', { name: /Empaque vacío/ })
const guardar = () => fireEvent.click(screen.getByRole('button', { name: es.presentations.save }))

describe('RawMaterialPresentationsSection · empaque vacío', () => {
  beforeEach(() => {
    getPresentations.mockReset()
    setPresentations.mockReset().mockResolvedValue([])
  })

  it('insumo en kilos: enseña el empaque vacío guardado y manda el nuevo', async () => {
    getPresentations.mockResolvedValue([caja('2.000000')])
    pinta('KILOGRAM')
    await waitFor(() => expect(campoDeTara()).toHaveValue(2))
    fireEvent.change(campoDeTara(), { target: { value: '2.5' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations.mock.calls[0][2]).toEqual([{ name: 'caja', factorToBase: 21.9, tareWeight: 2.5, isPurchase: true, isDefaultOut: false }])
  })

  it('insumo en kilos: dejarlo vacío lo quita (manda null)', async () => {
    getPresentations.mockResolvedValue([caja('2.000000')])
    pinta('KILOGRAM')
    await waitFor(() => expect(campoDeTara()).toHaveValue(2))
    fireEvent.change(campoDeTara(), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations.mock.calls[0][2]).toEqual([{ name: 'caja', factorToBase: 21.9, tareWeight: null, isPurchase: true, isDefaultOut: false }])
  })

  it('un empaque vacío negativo no deja guardar y dice por qué', async () => {
    getPresentations.mockResolvedValue([caja(null)])
    pinta('KILOGRAM')
    await waitFor(() => expect(campoDeTara()).toHaveValue(null))
    fireEvent.change(campoDeTara(), { target: { value: '-1' } })
    expect(screen.getByText('El empaque vacío de "caja" debe ser 0 o más')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.presentations.save })).toBeDisabled()
  })

  it('REGRESIÓN: insumo por pieza no enseña ni manda el empaque vacío', async () => {
    getPresentations.mockResolvedValue([{ ...caja(null), factorToBase: '360.000000' }])
    pinta('PIECE')
    await waitFor(() => expect(screen.getByDisplayValue('caja')).toBeInTheDocument())
    expect(screen.queryByRole('spinbutton', { name: /Empaque vacío/ })).toBeNull()
    fireEvent.change(screen.getByDisplayValue('360'), { target: { value: '300' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations.mock.calls[0][2]).toEqual([{ name: 'caja', factorToBase: 300, isPurchase: true, isDefaultOut: false }])
  })

  it('renombrar una y agregar otra conserva sus marcas y manda el nombre de antes (hz:5e629f81:D2, hz:2f62da98:D2)', async () => {
    getPresentations.mockResolvedValue([
      { ...caja(null), factorToBase: '360' },
      { ...caja(null), id: 'p2', name: 'cono', factorToBase: '30', isPurchase: false, isDefaultOut: true },
    ])
    pinta('PIECE')
    fireEvent.change(await screen.findByDisplayValue('caja'), { target: { value: 'caja grande' } })
    fireEvent.click(screen.getByRole('button', { name: es.presentations.add }))
    const nombres = screen.getAllByPlaceholderText(es.presentations.namePlaceholder)
    fireEvent.change(nombres[2], { target: { value: 'medio cono' } })
    fireEvent.change(screen.getAllByRole('spinbutton')[2], { target: { value: '15' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations.mock.calls[0][2]).toEqual([
      { name: 'caja grande', previousName: 'caja', factorToBase: 360, isPurchase: true, isDefaultOut: false },
      { name: 'cono', factorToBase: 30, isPurchase: false, isDefaultOut: true },
      { name: 'medio cono', factorToBase: 15, isPurchase: false, isDefaultOut: false },
    ])
  })
})
