import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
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

function pinta(baseUnit: string, conPrecio = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RawMaterialPresentationsSection venueId="v1" rawMaterialId="rm1" baseUnit={baseUnit} canEdit conPrecio={conPrecio} />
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
    expect(setPresentations.mock.calls[0][2]).toEqual([
      { name: 'caja', factorToBase: 21.9, tareWeight: 2.5, isPurchase: true, isDefaultOut: false },
    ])
  })

  it('insumo en kilos: dejarlo vacío lo quita (manda null)', async () => {
    getPresentations.mockResolvedValue([caja('2.000000')])
    pinta('KILOGRAM')
    await waitFor(() => expect(campoDeTara()).toHaveValue(2))
    fireEvent.change(campoDeTara(), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations.mock.calls[0][2]).toEqual([
      { name: 'caja', factorToBase: 21.9, tareWeight: null, isPurchase: true, isDefaultOut: false },
    ])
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

  it('renombrar una y agregar otra conserva cuál es la de compra y cuál la de salida (hz:5e629f81:D2)', async () => {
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
      { name: 'caja grande', factorToBase: 360, isPurchase: true, isDefaultOut: false },
      { name: 'cono', factorToBase: 30, isPurchase: false, isDefaultOut: true },
      { name: 'medio cono', factorToBase: 15, isPurchase: false, isDefaultOut: false },
    ])
  })
})

/** «Precio de surtido» (CEDIS fase 2, hz:5e629f81:D4): lo que dice la remisión por caja o por cono. No es el costo. */
describe('RawMaterialPresentationsSection · precio de surtido', () => {
  const campoDePrecio = () => screen.getByRole('spinbutton', { name: es.presentations.priceLabel })
  beforeEach(() => {
    getPresentations.mockReset()
    setPresentations.mockReset().mockResolvedValue([])
  })

  it('enseña el guardado, manda el nuevo y vacío lo quita', async () => {
    getPresentations.mockResolvedValue([{ ...caja(null), transferPrice: '600.00' }])
    pinta('KILOGRAM', true)
    await waitFor(() => expect(campoDePrecio()).toHaveValue(600))
    getPresentations.mockResolvedValue([{ ...caja(null), transferPrice: '845.50' }])
    fireEvent.change(campoDePrecio(), { target: { value: '845.5' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalledTimes(1))
    expect(setPresentations.mock.calls[0][2][0]).toMatchObject({ name: 'caja', transferPrice: 845.5 })

    await waitFor(() => expect(screen.getByRole('button', { name: es.presentations.save })).toBeDisabled())
    fireEvent.change(campoDePrecio(), { target: { value: '' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalledTimes(2))
    expect(setPresentations.mock.calls[1][2][0].transferPrice).toBeNull()
  })

  it('dos clics en el mismo instante guardan una sola vez', async () => {
    getPresentations.mockResolvedValue([{ ...caja('2'), transferPrice: '600.00' }])
    pinta('KILOGRAM', true)
    fireEvent.change(await screen.findByDisplayValue('21.9'), { target: { value: '22' } })
    act(() => {
      guardar()
      guardar()
    })
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations).toHaveBeenCalledTimes(1)
  })

  // Codex r3 F y r4 #2: otra persona puso el precio después de que esta ventana leyó.
  it('manda la lista que tenía a la vista y, si otro la cambió, enseña cómo quedó y lo dice', async () => {
    getPresentations.mockResolvedValueOnce([{ ...caja('2.000000'), transferPrice: null }])
    getPresentations.mockResolvedValue([{ ...caja('2.500000'), transferPrice: '840.00' }])
    const message = 'Alguien cambió las presentaciones mientras las editabas.'
    setPresentations.mockRejectedValue({ response: { status: 409, data: { code: 'PRESENTATIONS_CHANGED', message } } })
    pinta('KILOGRAM', true)
    fireEvent.change(await screen.findByDisplayValue('caja'), { target: { value: 'caja grande' } })
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations.mock.calls[0][2]).toEqual([
      { name: 'caja grande', factorToBase: 21.9, tareWeight: 2, transferPrice: null, isPurchase: true, isDefaultOut: false },
    ])
    expect(setPresentations.mock.calls[0][3]).toEqual([
      { name: 'caja', factorToBase: 21.9, tareWeight: 2, transferPrice: null, isPurchase: true, isDefaultOut: false },
    ])
    await waitFor(() => expect(campoDePrecio()).toHaveValue(840))
    expect(screen.getByDisplayValue('caja')).toBeInTheDocument()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: message }))
  })

  // Codex r5 #2: la recarga pisaba lo que el gerente volvía a teclear mientras llegaba.
  it('tras el aviso no deja escribir hasta enseñar la lista vigente', async () => {
    getPresentations.mockResolvedValueOnce([{ ...caja('2.000000'), transferPrice: null }])
    let llega!: (v: unknown) => void
    getPresentations.mockReturnValueOnce(new Promise(r => (llega = r)))
    setPresentations.mockRejectedValue({ response: { status: 409, data: { code: 'PRESENTATIONS_CHANGED', message: 'x' } } })
    pinta('KILOGRAM', true)
    fireEvent.change(await screen.findByDisplayValue('caja'), { target: { value: 'caja grande' } })
    guardar()
    await waitFor(() => expect(getPresentations).toHaveBeenCalledTimes(2))
    expect(screen.getByDisplayValue('caja grande')).toBeDisabled()
    expect(campoDePrecio()).toBeDisabled()
    expect(screen.getByRole('button', { name: es.presentations.add })).toBeDisabled()
    expect(screen.getByRole('button', { name: es.presentations.remove })).toBeDisabled()
    expect(screen.getByRole('button', { name: es.presentations.loading })).toBeDisabled()
    await act(async () => llega([{ ...caja('2.500000'), transferPrice: '840.00' }]))
    await waitFor(() => expect(campoDePrecio()).toBeEnabled())
    expect(campoDePrecio()).toHaveValue(840)
    expect(screen.getByDisplayValue('caja')).toBeEnabled()
  })

  it('si la lista vigente no carga, se queda sin editar y ofrece reintentar', async () => {
    getPresentations.mockResolvedValueOnce([{ ...caja('2.000000'), transferPrice: null }])
    getPresentations.mockRejectedValueOnce(new Error('Network Error'))
    getPresentations.mockResolvedValue([{ ...caja('2.500000'), transferPrice: '840.00' }])
    setPresentations.mockRejectedValue({ response: { status: 409, data: { code: 'PRESENTATIONS_CHANGED', message: 'x' } } })
    pinta('KILOGRAM', true)
    fireEvent.change(await screen.findByDisplayValue('caja'), { target: { value: 'caja grande' } })
    guardar()
    const reintentar = await screen.findByRole('button', { name: /retry|Reintentar/ })
    expect(screen.getByDisplayValue('caja grande')).toBeDisabled()
    fireEvent.click(reintentar)
    await waitFor(() => expect(campoDePrecio()).toHaveValue(840))
    expect(campoDePrecio()).toBeEnabled()
  })

  describe('sólo se edita sobre la última lectura terminada (Codex r6, misma regla que hz:025bca09:D3)', () => {
    afterEach(() => {
      focusManager.setFocused(undefined)
      onlineManager.setOnline(true)
    })
    const otroLaCambio = { response: { status: 409, data: { code: 'PRESENTATIONS_CHANGED', message: 'x' } } }
    const enSeiscientos = [{ ...caja(null), transferPrice: '600.00' }]
    const enOchocientosCuarenta = [{ ...caja(null), transferPrice: '840.00' }]
    const escribe = (valor: string) => fireEvent.change(campoDePrecio(), { target: { value: valor } })
    const abre = async () => {
      getPresentations.mockResolvedValueOnce(enSeiscientos)
      pinta('PIECE', true)
      await waitFor(() => expect(campoDePrecio()).toHaveValue(600))
    }

    it('si la red se cae justo al releer, sigue apagada hasta que vuelve y llega la lista', async () => {
      await abre()
      getPresentations.mockResolvedValue(enOchocientosCuarenta)
      setPresentations.mockImplementation(async () => {
        onlineManager.setOnline(false)
        throw otroLaCambio
      })
      escribe('820')
      guardar()
      expect(await screen.findByRole('button', { name: /retry|Reintentar/ })).toBeInTheDocument()
      expect(campoDePrecio()).toBeDisabled()
      act(() => onlineManager.setOnline(true))
      await waitFor(() => expect(campoDePrecio()).toHaveValue(840))
      expect(campoDePrecio()).toBeEnabled()
    })

    it('volver a la pestaña no pisa ni apaga lo que se está escribiendo', async () => {
      await abre()
      getPresentations.mockResolvedValue(enOchocientosCuarenta)
      escribe('820')
      await act(async () => {
        focusManager.setFocused(false)
        focusManager.setFocused(true)
        onlineManager.setOnline(false)
        onlineManager.setOnline(true)
      })
      expect(getPresentations).toHaveBeenCalledTimes(1)
      expect(campoDePrecio()).toHaveValue(820)
      expect(campoDePrecio()).toBeEnabled()
    })

    it('guardó, pero la lectura siguiente falla: lo dice, queda «Reintentar» y lo escrito sigue a la vista', async () => {
      await abre()
      getPresentations.mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }))
      escribe('820')
      guardar()
      const reintentar = await screen.findByRole('button', { name: /retry|Reintentar/ })
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: es.presentations.saved }))
      expect(campoDePrecio()).toHaveValue(820)
      expect(campoDePrecio()).toBeDisabled()
      getPresentations.mockResolvedValue([{ ...caja(null), transferPrice: '820.00' }])
      fireEvent.click(reintentar)
      await waitFor(() => expect(campoDePrecio()).toBeEnabled())
      expect(campoDePrecio()).toHaveValue(820)
    })

    const sinSaber: [string, unknown][] = [
      ['sin internet', new Error('Network Error')],
      ['se acabó el plazo', Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })],
      ['el SERVIDOR se estaba reiniciando', { response: { status: 502, data: '<html>' } }],
      ['el SERVIDOR tronó', { response: { status: 500, data: { message: 'Error interno' } } }],
    ]
    const boton = () => screen.getByRole('button', { name: es.presentations.save })

    it.each(sinSaber)('%s: dice que no se sabe y al repetirlo se confirma', async (_caso, error) => {
      await abre()
      setPresentations.mockRejectedValueOnce(error)
      escribe('820')
      act(() => onlineManager.setOnline(false)) // TanStack no se queda el envío para mandarlo solo al volver
      guardar()
      expect(await screen.findByText(es.presentations.noResponse)).toBeInTheDocument()
      expect(toast).toHaveBeenLastCalledWith({ description: es.presentations.noResponse, variant: 'destructive' })
      expect(campoDePrecio()).toHaveValue(820)
      act(() => onlineManager.setOnline(true))
      getPresentations.mockResolvedValue([{ ...caja(null), transferPrice: '820.00' }])
      guardar()
      await waitFor(() => expect(boton()).toBeDisabled())
      expect(setPresentations).toHaveBeenCalledTimes(2)
      expect(setPresentations.mock.calls[1]).toEqual(setPresentations.mock.calls[0])
      expect(screen.queryByText(es.presentations.noResponse)).toBeNull()
    })

    // Codex r7 y r8: la base ya tenía $820; regresar a $600 apagaba «Guardar» y la pantalla daba $600 por guardado.
    it('tras guardados sin confirmar, regresar el precio a lo de antes no apaga «Guardar»: el SERVIDOR contesta qué quedó', async () => {
      await abre()
      for (const [, error] of sinSaber) setPresentations.mockRejectedValueOnce(error)
      escribe('820')
      for (let intento = 1; intento <= sinSaber.length; intento++) {
        guardar()
        await waitFor(() => expect(setPresentations).toHaveBeenCalledTimes(intento))
        await waitFor(() => expect(boton()).toBeEnabled())
      }
      escribe('600')
      expect(boton()).toBeEnabled()
      getPresentations.mockResolvedValue([{ ...caja(null), transferPrice: '820.00' }])
      setPresentations.mockRejectedValueOnce(otroLaCambio)
      guardar()
      await waitFor(() => expect(campoDePrecio()).toHaveValue(820))
      expect(boton()).toBeDisabled()
    })

    it('un rechazo claro dice el motivo y deja corregir', async () => {
      await abre()
      setPresentations.mockRejectedValueOnce({ response: { status: 400, data: { message: 'No cabe' } } })
      escribe('820')
      guardar()
      await waitFor(() => expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ description: 'No cabe' })))
      await waitFor(() => expect(campoDePrecio()).toBeEnabled())
      expect(campoDePrecio()).toHaveValue(820)
    })
  })

  it.each(['-1', '600.555'])('%s no deja guardar y dice por qué', async malo => {
    getPresentations.mockResolvedValue([{ ...caja(null), transferPrice: null }])
    pinta('PIECE', true)
    await waitFor(() => expect(campoDePrecio()).toHaveValue(null))
    fireEvent.change(campoDePrecio(), { target: { value: malo } })
    expect(screen.getByText('El precio de surtido de "caja" debe ser 0 o más, con hasta 2 decimales')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: es.presentations.save })).toBeDisabled()
  })

  // Codex r2 #6: con la lista vacía nada decía si el SERVIDOR lo guarda; ahora lo dice el insumo.
  it('la PRIMERA presentación ya se puede crear con su precio', async () => {
    getPresentations.mockResolvedValue([])
    pinta('PIECE', true)
    fireEvent.click(await screen.findByRole('button', { name: es.presentations.add }))
    expect(campoDePrecio()).toHaveValue(null)
  })

  it('con un SERVIDOR que todavía no lo guarda, ni sale ni se manda', async () => {
    getPresentations.mockResolvedValue([caja(null)])
    pinta('PIECE')
    fireEvent.change(await screen.findByDisplayValue('21.9'), { target: { value: '300' } })
    expect(screen.queryByRole('spinbutton', { name: es.presentations.priceLabel })).toBeNull()
    guardar()
    await waitFor(() => expect(setPresentations).toHaveBeenCalled())
    expect(setPresentations.mock.calls[0][2][0]).not.toHaveProperty('transferPrice')
    expect(setPresentations.mock.calls[0][3]).toBeUndefined()
  })
})
