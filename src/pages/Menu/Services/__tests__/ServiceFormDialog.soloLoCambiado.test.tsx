/** hz:e8fc64b1:D1 · Editar un servicio manda sólo lo que cambió esa persona: antes regresaba el precio que otra acababa de cambiar. */
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ServiceFormDialog } from '../ServiceFormDialog'

const m = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  toast: vi.fn(),
  cerrar: vi.fn(),
  t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k,
}))
vi.mock('@/api', () => ({ default: { get: m.get, put: m.put, post: m.post, patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1' }, fullBasePath: '/venues/negocio' }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (d: string) => `el ${d}` }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }), toast: m.toast }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/pages/CreditPacks/PaquetesQueDejanDeVenderse', () => ({ PaquetesQueDejanDeVenderse: () => null }))
vi.mock('../ClassLayoutEditor', () => ({
  ClassLayoutEditor: ({ value, onChange }: { value: ReturnType<typeof salon> | null; onChange: (l: unknown) => void }) => (
    <>
      <button type="button" onClick={() => onChange(salon(3))}>
        {`salón de ${value?.rows ?? 0}`}
      </button>
      <button type="button" onClick={() => onChange(null)}>
        sin lugares
      </button>
      {/* «Reiniciar» rearma las casillas: lo mismo, con las llaves en otro orden que el de la base. */}
      <button type="button" onClick={() => onChange(Object.fromEntries(Object.entries(value!).reverse()))}>
        reiniciar
      </button>
      <button type="button" onClick={() => onChange({ ...value, spots: salon(value!.rows).spots.map(l => ({ ...l, enabled: false })) })}>
        apagar lugares
      </button>
      <button type="button" onClick={() => onChange({ ...value, iconType: 'bike' })}>
        otro icono
      </button>
      <button type="button" onClick={() => onChange({ ...value, showInstructor: false })}>
        sin instructor
      </button>
      <button
        type="button"
        onClick={() => onChange({ ...value, spots: value!.spots.map((l, i) => (i ? l : { ...l, enabled: !l.enabled })) })}
      >
        primer lugar
      </button>
      {/* El editor real regresa la fila con sus mismos ids; aquí vuelve con otro, para ver que el cupo no depende de eso. */}
      <button type="button" onClick={() => onChange({ ...value, rows: value!.rows - 1, spots: value!.spots.slice(0, -1) })}>
        una fila menos
      </button>
      <button
        type="button"
        onClick={() =>
          onChange({
            ...value,
            rows: value!.rows + 1,
            spots: [...value!.spots, { ...salon(value!.rows + 1).spots[value!.rows], id: 'otro' }],
          })
        }
      >
        una fila más
      </button>
    </>
  ),
}))

/** Un salón de una columna con `n` lugares. */
const salon = (n: number) => ({
  iconType: 'mat',
  rows: n,
  cols: 1,
  spots: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, row: i, col: 0, label: `${i + 1}`, enabled: true })),
})
const CORTE = {
  id: 'p1',
  name: 'Corte',
  type: 'APPOINTMENTS_SERVICE',
  price: '350.00',
  description: 'Con lavado',
  categoryId: 'cat1',
  active: true,
  imageUrl: 'https://cdn.example.com/corte.jpg',
  duration: 45,
  bufferAfterMin: null,
  allowCreditRedemption: true,
  requireCreditForBooking: false,
  upfrontPolicy: 'inherit',
}
const YOGA = { ...CORTE, name: 'Yoga', type: 'CLASS', duration: null, maxParticipants: 2, layoutConfig: salon(2) }

let guardado: Record<string, unknown> // lo que tiene el SERVIDOR
let qc: QueryClient
const arbol = (open = true, id = 'p1') => (
  <MemoryRouter>
    <QueryClientProvider client={qc}>
      <ServiceFormDialog open={open} onOpenChange={m.cerrar} mode="edit" productId={id} />
    </QueryClientProvider>
  </MemoryRouter>
)
const abrir = async (servicio: Record<string, unknown>) => {
  guardado = servicio
  const r = render(arbol())
  await screen.findByDisplayValue(String(servicio.name))
  return r
}
const escribir = (campo: RegExp, value: string) => {
  const donde = screen.getByLabelText(campo)
  fireEvent[donde instanceof HTMLSelectElement ? 'change' : 'input'](donde, { target: { value } })
}
const PRECIO = /priceLabel/
const DESCRIPCION = /descriptionLabel/
const guardar = async () => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^save$/ })))
  await waitFor(() => expect(screen.getByRole('button', { name: /^save$/ })).toBeEnabled())
}
const mandado = () => m.put.mock.calls.map(([, cuerpo]) => cuerpo)
/** Otra persona guarda algo y el panel se entera (volver a la pestaña, reconectar, otra pantalla que lo leyó). */
const otraPersonaCambia = async (cambio: Record<string, unknown>) => {
  guardado = { ...guardado, ...cambio }
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] })
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    qc.setQueryData(['product', 'v1', 'p1'], guardado)
    await new Promise(pintada => setTimeout(pintada, 0)) // TanStack avisa a la pantalla en el siguiente turno
  })
}

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  m.get.mockImplementation(async (url: string) => ({
    data: /products\/p1/.test(url)
      ? guardado
      : /products\/p2/.test(url)
        ? { ...CORTE, id: 'p2', name: 'Tinte', price: '900.00', categoryId: 'cat2' }
        : /menucategories/.test(url)
          ? [
              { id: 'cat1', name: 'Cabello' },
              { id: 'cat2', name: 'Facial' },
            ]
          : [],
  }))
  m.put.mockResolvedValue({ data: {} })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('manda sólo lo que cambió esta persona', () => {
  it('🔴 cambiar la descripción no lleva el precio ni nada más', async () => {
    await abrir(CORTE)
    escribir(DESCRIPCION, 'Con lavado y peinado')
    await guardar()
    expect(mandado()).toEqual([{ description: 'Con lavado y peinado' }])
    expect(m.cerrar).toHaveBeenCalledWith(false)
  })

  it.each([
    [PRECIO, '400', { price: 400 }],
    [/nameLabel/, 'Corte y barba', { name: 'Corte y barba' }],
    [DESCRIPCION, '', { description: null }],
    [/durationLabel/, '60', { duration: 60 }],
    [/durationLabel/, '', { duration: null }],
    [/bufferAfterLabel/, '10', { bufferAfterMin: 10 }],
    [/Política de pago anticipado/, 'required', { upfrontPolicy: 'required' }],
  ])('%s → «%s» viaja solo', async (campo, valor, cuerpo) => {
    await abrir(CORTE)
    escribir(campo, valor)
    await guardar()
    expect(mandado()).toEqual([cuerpo])
  })

  it('escribir el mismo precio de otra forma no cuenta como cambio; sin cambios no manda nada y cierra', async () => {
    await abrir(CORTE)
    escribir(PRECIO, '350')
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
    expect(m.cerrar).toHaveBeenCalledWith(false)
  })

  it('pasar por una descripción de varios renglones (importada de Excel) sin escribir no es un cambio', async () => {
    await abrir({ ...CORTE, description: 'Lavado\r\nPeinado' })
    fireEvent.focus(screen.getByLabelText(DESCRIPCION))
    fireEvent.blur(screen.getByLabelText(DESCRIPCION))
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it('la foto viaja sólo si se quitó', async () => {
    await abrir(CORTE)
    fireEvent.click(screen.getByRole('button', { name: 'products.create.delete' }))
    await guardar()
    expect(mandado()).toEqual([{ imageUrl: null }])
  })

  it('una clase: los lugares viajan con su cupo; cambiar sólo el cupo no lleva los lugares', async () => {
    await abrir(YOGA)
    fireEvent.click(screen.getByRole('button', { name: 'salón de 2' }))
    await guardar()
    expect(mandado()).toEqual([{ layoutConfig: salon(3), maxParticipants: 3 }])
    cleanup()
    m.put.mockClear()
    qc.clear()
    await abrir(YOGA)
    escribir(/maxParticipantsLabel/, '5')
    await guardar()
    expect(mandado()).toEqual([{ maxParticipants: 5 }])
  })
})

describe('otra persona guarda mientras la ventana está abierta: se queda como abrió, como Square (founder, 29-dic)', () => {
  it('🔴 nada se mueve en pantalla y «Guardar» no regresa lo que cambió la otra persona', async () => {
    await abrir(CORTE)
    escribir(DESCRIPCION, 'Con lavado y peinado')
    await otraPersonaCambia({ price: '400.00', imageUrl: 'https://cdn.example.com/nueva.jpg', active: false })
    expect(screen.getByLabelText(PRECIO)).toHaveValue(350)
    expect(screen.getByLabelText(DESCRIPCION)).toHaveValue('Con lavado y peinado')
    expect(document.querySelector('img')).toHaveAttribute('src', CORTE.imageUrl)
    await guardar()
    expect(mandado()).toEqual([{ description: 'Con lavado y peinado' }])
  })

  it('un precio escrito y una foto quitada no regresan', async () => {
    await abrir(CORTE)
    escribir(PRECIO, '380')
    fireEvent.click(screen.getByRole('button', { name: 'products.create.delete' }))
    await otraPersonaCambia({ price: '400.00', name: 'Corte de dama' })
    expect(screen.getByLabelText(PRECIO)).toHaveValue(380)
    expect(document.querySelector('img')).toBeNull()
    await guardar()
    expect(mandado()).toEqual([{ price: 380, imageUrl: null }])
  })

  it('si el mapa deja el mismo cupo que se enseñó, no viaja: esta persona no lo cambió y el ajeno se queda', async () => {
    await abrir({ ...YOGA, maxParticipants: 3 })
    fireEvent.click(screen.getByRole('button', { name: 'salón de 2' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(3)
    await otraPersonaCambia({ maxParticipants: 9 })
    await guardar()
    expect(mandado()).toEqual([{ layoutConfig: salon(3) }])
  })

  it('quitar los lugares no lleva el cupo: el que otra persona puso se queda (Codex r1 #1)', async () => {
    await abrir(YOGA)
    fireEvent.click(screen.getByRole('button', { name: 'sin lugares' }))
    await otraPersonaCambia({ maxParticipants: 9 })
    await guardar()
    expect(mandado()).toEqual([{ layoutConfig: null }])
  })

  it('🔴 poner y quitar los lugares regresa el cupo guardado, y el que ponga otra persona se queda (Codex r2 #1)', async () => {
    await abrir({ ...YOGA, layoutConfig: null, maxParticipants: 15 })
    fireEvent.click(screen.getByRole('button', { name: 'salón de 0' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(3)
    fireEvent.click(screen.getByRole('button', { name: 'sin lugares' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(15)
    await otraPersonaCambia({ maxParticipants: 9 })
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(15)
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it.each(['350.0', '400'])('escribir «%s» y dejar el precio como se abrió no pisa el que puso otra persona', async escrito => {
    await abrir(CORTE)
    escribir(PRECIO, escrito)
    await otraPersonaCambia({ price: '380.00' })
    escribir(PRECIO, '350')
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it('el cupo escrito a mano se queda al quitar los lugares, aunque sea el mismo número (Codex r3 #2)', async () => {
    await abrir({ ...YOGA, layoutConfig: salon(12), maxParticipants: 9 })
    escribir(/maxParticipantsLabel/, '12')
    fireEvent.click(screen.getByRole('button', { name: 'sin lugares' }))
    await guardar()
    expect(mandado()).toEqual([{ maxParticipants: 12, layoutConfig: null }])
  })

  it('quitar los lugares respeta el cupo que esta persona escribió', async () => {
    await abrir(YOGA)
    escribir(/maxParticipantsLabel/, '20')
    fireEvent.click(screen.getByRole('button', { name: 'sin lugares' }))
    await guardar()
    expect(mandado()).toEqual([{ maxParticipants: 20, layoutConfig: null }])
  })

  it('apagar el último lugar nunca manda un cupo de 0: el SERVIDOR rechaza todo (Codex r2 #2)', async () => {
    await abrir({ ...YOGA, layoutConfig: salon(1), maxParticipants: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'apagar lugares' }))
    await guardar()
    fireEvent.click(screen.getByRole('button', { name: 'sin lugares' }))
    await guardar()
    expect(mandado()).toEqual([expect.objectContaining({ maxParticipants: null }), { layoutConfig: null }])
  })

  it('🔴 un precio a medio escribir no se reescribe solo (Codex r2 #3)', async () => {
    await abrir(CORTE)
    screen.getByLabelText(PRECIO).focus()
    escribir(PRECIO, '350.0')
    await otraPersonaCambia({ description: 'Con masaje', price: '380.00' })
    expect((screen.getByLabelText(PRECIO) as HTMLInputElement).value).toBe('350.0')
    escribir(PRECIO, '350.05')
    await guardar()
    expect(mandado()).toEqual([{ price: 350.05 }])
  })

  it('🔴 el mapa sólo pone el cupo si cambian los lugares: ni «Reiniciar» uno completo ni otro icono lo mueven (Codex r4 #1)', async () => {
    await abrir({ ...YOGA, layoutConfig: salon(12), maxParticipants: 9 })
    fireEvent.click(screen.getByRole('button', { name: 'reiniciar' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(9)
    fireEvent.click(screen.getByRole('button', { name: 'otro icono' }))
    await otraPersonaCambia({ maxParticipants: 7 })
    await guardar()
    expect(mandado()).toEqual([{ layoutConfig: { ...salon(12), iconType: 'bike' } }])
  })

  it.each([
    ['antes', ['sin instructor', 'primer lugar', 'primer lugar']],
    ['después', ['primer lugar', 'primer lugar', 'sin instructor']],
  ])(
    '🔴 apagar un lugar y volver a prenderlo no toca el cupo, aunque %s se cambie otra cosa del mapa (Codex r5 #2)',
    async (_n, toques) => {
      await abrir(YOGA)
      for (const toque of toques) fireEvent.click(screen.getByRole('button', { name: toque }))
      expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(2)
      await otraPersonaCambia({ maxParticipants: 1 })
      await guardar()
      expect(mandado()).toEqual([{ layoutConfig: { ...salon(2), showInstructor: false } }])
    },
  )

  it('🔴 quitar una fila y volver a ponerla no toca el cupo, aunque sus lugares traigan otro id (Codex r6 #1)', async () => {
    await abrir(YOGA)
    fireEvent.click(screen.getByRole('button', { name: 'una fila menos' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(1)
    fireEvent.click(screen.getByRole('button', { name: 'una fila más' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(2)
    await otraPersonaCambia({ maxParticipants: 7 })
    await guardar()
    expect(mandado()).toEqual([{ layoutConfig: expect.objectContaining({ rows: 2 }) }])
  })

  it('🔴 deshacer un lugar regresa el cupo escrito a mano, no el que se enseñó (Codex r6 #2)', async () => {
    await abrir({ ...YOGA, maxParticipants: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'sin instructor' }))
    escribir(/maxParticipantsLabel/, '2')
    fireEvent.click(screen.getByRole('button', { name: 'primer lugar' }))
    fireEvent.click(screen.getByRole('button', { name: 'primer lugar' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(2)
    await guardar()
    expect(mandado()).toEqual([{ maxParticipants: 2, layoutConfig: { ...salon(2), showInstructor: false } }])
  })

  it.each([
    ['el que se enseñó', null, 1, []],
    ['el escrito a mano', '2', 2, [{ maxParticipants: 2 }]],
  ])('🔴 apagar el mapa y volver a prenderlo regresa el cupo: %s (Codex r7 #1)', async (_n, escrito, queda, viaja) => {
    await abrir({ ...YOGA, layoutConfig: salon(3), maxParticipants: 1 })
    if (escrito) escribir(/maxParticipantsLabel/, escrito)
    for (const vuelta of [1, 2]) {
      fireEvent.click(screen.getByRole('button', { name: 'sin lugares' }))
      fireEvent.click(screen.getByRole('button', { name: 'salón de 0' }))
      expect(screen.getByLabelText(/maxParticipantsLabel/), `vuelta ${vuelta}`).toHaveValue(queda)
    }
    await guardar()
    expect(mandado()).toEqual(viaja)
  })

  it('🔴 escribir encima el mismo número que puso el mapa también es escribirlo a mano (Codex r8 #1)', async () => {
    await abrir(YOGA)
    escribir(/maxParticipantsLabel/, '5')
    fireEvent.click(screen.getByRole('button', { name: 'primer lugar' }))
    escribir(/maxParticipantsLabel/, '1') // el mapa ya decía 1: el navegador avisa, React no lo cuenta como cambio
    fireEvent.click(screen.getByRole('button', { name: 'primer lugar' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(2)
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it('🔴 sin lugares prendidos el cupo queda vacío: un 0 no dejaba guardar al pasar por el campo (Codex r7 #2)', async () => {
    await abrir(YOGA)
    fireEvent.click(screen.getByRole('button', { name: 'apagar lugares' }))
    fireEvent.focus(screen.getByLabelText(/maxParticipantsLabel/))
    fireEvent.blur(screen.getByLabelText(/maxParticipantsLabel/))
    await guardar()
    expect(mandado()).toEqual([expect.objectContaining({ maxParticipants: null })])
  })

  it('🔴 entrar y salir de un nombre importado con salto de línea no es un cambio (Codex r5 #1)', async () => {
    guardado = { ...CORTE, name: 'Corte\nDama' }
    render(arbol())
    const nombre = await screen.findByDisplayValue('CorteDama')
    fireEvent.focus(nombre)
    fireEvent.blur(nombre)
    await otraPersonaCambia({ name: 'Corte con peinado' })
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it('apagar lugares y volver a prenderlos regresa el cupo que tenía', async () => {
    await abrir({ ...YOGA, layoutConfig: salon(3), maxParticipants: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'apagar lugares' }))
    fireEvent.click(screen.getByRole('button', { name: 'salón de 3' }))
    expect(screen.getByLabelText(/maxParticipantsLabel/)).toHaveValue(2)
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it('los mismos lugares en otro orden no son un cambio (Codex r1 #2)', async () => {
    await abrir(YOGA)
    fireEvent.click(screen.getByRole('button', { name: 'reiniciar' }))
    await otraPersonaCambia({ layoutConfig: salon(1), maxParticipants: 1 })
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it.each([
    [PRECIO, { price: '0.00' }, '', null],
    [/durationLabel/, { duration: null }, '0', 0],
  ])('%s a medio escribir sigue ahí al quitar la foto, y no deja guardar (Codex r1 #3)', async (campo, over, valor, queda) => {
    await abrir({ ...CORTE, ...over })
    escribir(campo, valor)
    fireEvent.click(screen.getByRole('button', { name: 'products.create.delete' }))
    expect(screen.getByLabelText(campo)).toHaveValue(queda)
    await otraPersonaCambia({ name: 'Corte de dama' })
    expect(screen.getByLabelText(campo)).toHaveValue(queda)
    await guardar()
    expect(m.put).not.toHaveBeenCalled()
  })

  it('la categoría creada desde un servicio no se le pone al que se abrió después (Codex r1 #4)', async () => {
    let creada!: (r: unknown) => void
    m.post.mockReturnValue(new Promise(listo => (creada = listo)))
    const { rerender } = await abrir(CORTE)
    fireEvent.change(screen.getByPlaceholderText('products.create.categoryPlaceholder'), { target: { value: 'Barba' } })
    fireEvent.click(await screen.findByRole('button', { name: /^Barba/ }))
    rerender(arbol(false))
    rerender(arbol(true, 'p2'))
    await screen.findByDisplayValue('Tinte')
    await act(async () => creada({ data: { id: 'cat9', name: 'Barba' } }))
    escribir(DESCRIPCION, 'Con decoloración')
    await guardar()
    expect(mandado()).toEqual([{ description: 'Con decoloración' }])
  })

  it('🔴 al abrir otro servicio se ve SU categoría, no la que se estaba creando (Codex r2 #4)', async () => {
    let contesta = (_r: unknown) => {}
    m.post.mockReturnValue(new Promise(r => (contesta = r)))
    const { rerender } = await abrir(CORTE)
    fireEvent.change(screen.getByPlaceholderText('products.create.categoryPlaceholder'), { target: { value: 'Barba' } })
    fireEvent.click(await screen.findByRole('button', { name: /^Barba/ }))
    rerender(arbol(false))
    await act(async () => contesta({ data: { id: 'cat9', name: 'Barba' } }))
    rerender(arbol(true, 'p2'))
    await screen.findByDisplayValue('Tinte')
    expect(screen.getByPlaceholderText('products.create.categoryPlaceholder')).toHaveValue('Facial')
  })

  it('mientras se crea la categoría no se guarda, y si se elige otra gana la última (Codex r2 #5)', async () => {
    let contesta = (_r: unknown) => {}
    m.post.mockReturnValue(new Promise(r => (contesta = r)))
    await abrir(CORTE)
    const categoria = screen.getByPlaceholderText('products.create.categoryPlaceholder')
    fireEvent.change(categoria, { target: { value: 'Barba' } })
    fireEvent.click(await screen.findByRole('button', { name: /^Barba/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^save$/ })).toBeDisabled())
    // Elegir otra ya no espera a la que se está creando.
    fireEvent.change(categoria, { target: { value: 'Faci' } })
    fireEvent.click(await screen.findByText('Facial'))
    expect(screen.getByRole('button', { name: /^save$/ })).toBeEnabled()
    await act(async () => contesta({ data: { id: 'cat9', name: 'Barba' } }))
    expect(categoria).toHaveValue('Facial')
    await guardar()
    expect(mandado()).toEqual([{ categoryId: 'cat2' }])
  })

  it('con dos categorías creándose gana la última que se pidió (Codex r3 #3)', async () => {
    const contesta: Record<string, (_r: unknown) => void> = {}
    m.post.mockImplementation((_u: string, { name }: { name: string }) => new Promise(r => (contesta[name] = r)))
    await abrir(CORTE)
    const categoria = screen.getByPlaceholderText('products.create.categoryPlaceholder')
    for (const nombre of ['Barba', 'Uñas']) {
      fireEvent.change(categoria, { target: { value: nombre } })
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${nombre}`) }))
      await waitFor(() => expect(contesta[nombre]).toBeDefined())
    }
    await act(async () => contesta['Uñas']({ data: { id: 'cat8', name: 'Uñas' } }))
    await act(async () => contesta.Barba({ data: { id: 'cat9', name: 'Barba' } }))
    await guardar()
    expect(mandado()).toEqual([{ categoryId: 'cat8' }])
  })

  it('la categoría creada en el servicio abierto sí queda elegida', async () => {
    m.post.mockResolvedValue({ data: { id: 'cat9', name: 'Barba' } })
    await abrir(CORTE)
    fireEvent.change(screen.getByPlaceholderText('products.create.categoryPlaceholder'), { target: { value: 'Barba' } })
    fireEvent.click(await screen.findByRole('button', { name: /^Barba/ }))
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    await guardar()
    expect(mandado()).toEqual([{ categoryId: 'cat9' }])
  })

  it('al cerrar se olvida lo escrito: el siguiente servicio abre con lo suyo', async () => {
    const { rerender } = await abrir(CORTE)
    escribir(PRECIO, '1')
    rerender(arbol(false))
    rerender(arbol(true, 'p2'))
    await screen.findByDisplayValue('Tinte')
    expect(screen.getByLabelText(PRECIO)).toHaveValue(900)
    rerender(arbol(false))
    rerender(arbol())
    await screen.findByDisplayValue('Corte')
    expect(screen.getByLabelText(PRECIO)).toHaveValue(350)
  })
})

describe('volver a abrir', () => {
  it('🔴 enseña lo de ahora, no la copia de la vez anterior', async () => {
    const { rerender } = await abrir(CORTE)
    rerender(arbol(false))
    guardado = { ...CORTE, price: '380.00' }
    rerender(arbol())
    expect(screen.queryByLabelText(PRECIO)).toBeNull() // todavía no se sabe
    expect(screen.getByRole('button', { name: /^save$/ })).toBeDisabled()
    expect(await screen.findByLabelText(PRECIO)).toHaveValue(380)
  })

  it('si no se puede leer lo dice y ofrece «Reintentar»: no enseña lo de la vez anterior', async () => {
    const { rerender } = await abrir(CORTE)
    rerender(arbol(false))
    const leer = m.get.getMockImplementation()!
    m.get.mockImplementation(async (url: string) => (/products\/p1/.test(url) ? Promise.reject({ response: { status: 500 } }) : leer(url)))
    rerender(arbol())
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByLabelText(PRECIO)).toBeNull()
    guardado = { ...CORTE, price: '380.00' }
    m.get.mockImplementation(leer)
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    expect(await screen.findByLabelText(PRECIO)).toHaveValue(380)
  })
})

describe('la lectura al abrir', () => {
  it('🔴 cerrar y reabrir con la primera a medias pide otra: la vieja traía el precio de antes (Codex r5 #3)', async () => {
    const contestan: ((r: unknown) => void)[] = []
    const leer = m.get.getMockImplementation()!
    m.get.mockImplementation((url: string) => (/products\/p1/.test(url) ? new Promise(r => contestan.push(r)) : leer(url)))
    const { rerender } = render(arbol())
    await waitFor(() => expect(contestan).toHaveLength(1))
    rerender(arbol(false))
    rerender(arbol())
    await waitFor(() => expect(contestan).toHaveLength(2))
    await act(async () => contestan[0]({ data: CORTE }))
    expect(screen.queryByLabelText(PRECIO)).toBeNull()
    await act(async () => contestan[1]({ data: { ...CORTE, price: '380.00' } }))
    expect(await screen.findByLabelText(PRECIO)).toHaveValue(380)
  })

  it('🔴 no se cuelga de la lectura a medias de otra pantalla: pide la suya (Codex r6 #3)', async () => {
    void qc.fetchQuery({ queryKey: ['product', 'v1', 'p1'], queryFn: () => new Promise(() => {}) }) // la ficha del producto, sin contestar
    await abrir({ ...CORTE, price: '380.00' })
    expect(screen.getByLabelText(PRECIO)).toHaveValue(380)
  })

  it('🔴 si el SERVIDOR se queda mudo hay un tope, y sale «Reintentar» (Codex r5 #4)', async () => {
    const leer = m.get.getMockImplementation()!
    let config: { timeout?: number } | undefined
    m.get.mockImplementation((url: string, c: typeof config) => {
      if (!/products\/p1/.test(url)) return leer(url)
      config = c
      return Promise.reject(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })) // lo que axios contesta al agotarse el tope
    })
    render(arbol())
    expect(await screen.findByRole('button', { name: 'retry' })).toBeInTheDocument()
    expect(config?.timeout).toBeGreaterThan(0)
    expect(config?.timeout).toBeLessThanOrEqual(30_000)
  })
})

describe('«Guardar» falla', () => {
  it('🔴 sin saberse si entró, regresar el precio a como estaba sí se manda', async () => {
    await abrir(CORTE)
    m.put.mockRejectedValueOnce(new Error('Network Error'))
    escribir(PRECIO, '400')
    await guardar()
    escribir(PRECIO, '350')
    await guardar()
    expect(mandado()).toEqual([{ price: 400 }, { price: 350 }])
  })

  it('lo que quedó en duda y se regresó se manda aunque el panel ya se haya enterado de que sí entró', async () => {
    await abrir(CORTE)
    m.put.mockRejectedValueOnce(new Error('Network Error'))
    escribir(PRECIO, '400')
    await guardar()
    escribir(PRECIO, '350')
    await otraPersonaCambia({ price: '400.00' }) // sí había entrado
    expect(screen.getByLabelText(PRECIO)).toHaveValue(350)
    await guardar()
    expect(mandado()).toEqual([{ price: 400 }, { price: 350 }])
  })

  it('con un rechazo claro no entró nada: lo que se regresó no se manda', async () => {
    await abrir(CORTE)
    m.put.mockRejectedValueOnce({ response: { status: 400, data: { message: 'no' } } })
    escribir(PRECIO, '400')
    await guardar()
    escribir(PRECIO, '350')
    escribir(DESCRIPCION, 'Otra')
    await guardar()
    expect(mandado()).toEqual([{ price: 400 }, { description: 'Otra' }])
  })

  // hz:3558a552:D4: con todos los lugares apagados decía «Intenta de nuevo», y otra vez no lo arregla.
  it.each([
    ['🔴 si el SERVIDOR dice por qué no, se lee ese motivo', { response: { status: 400, data: { message: 'El mapa necesita al menos un lugar activo' } } }, 'El mapa necesita al menos un lugar activo'],
    ['sin respuesta sigue el aviso de siempre, nunca el inglés de axios', new Error('Network Error'), 'services.toasts.errorDesc'],
  ])('%s', async (_, error, dice) => {
    await abrir(YOGA)
    m.put.mockRejectedValueOnce(error)
    fireEvent.click(screen.getByText('apagar lugares'))
    await guardar()
    expect(m.toast).toHaveBeenLastCalledWith(expect.objectContaining({ description: dice, variant: 'destructive' }))
  })
})

describe('quitar del mapa un lugar que alguien ya reservó (hz:3558a552:D6)', () => {
  const rechazo = (total: number) => ({
    response: {
      status: 409,
      data: {
        code: 'LUGARES_RESERVADOS',
        message: 'texto del SERVIDOR',
        details: {
          total,
          huella: `huella-${total}`,
          reservas: [
            { id: 'r1', nombre: 'Ana López', lugares: ['2'], startsAt: '2027-01-08T01:00:00.000Z', instructora: 'Mar Díaz' },
            { id: 'r2', nombre: null, lugares: ['2'], startsAt: '2027-01-09T01:00:00.000Z', instructora: null },
          ],
        },
      },
    },
  })
  const quitarFila = async (total = 2) => {
    m.put.mockRejectedValueOnce(rechazo(total))
    await abrir(YOGA)
    fireEvent.click(screen.getByRole('button', { name: 'una fila menos' }))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^save$/ })))
    return screen.findByRole('alertdialog')
  }

  it('dice de quién es, y volver al mapa no guarda ni pierde lo escrito', async () => {
    const aviso = await quitarFila()
    expect(aviso).toHaveTextContent('Ana López')
    expect(screen.getByRole('link', { name: 'Ana López' })).toHaveAttribute('href', '/venues/negocio/reservations/r1') // allá se le cambia el lugar
    expect(aviso).toHaveTextContent('el 2027-01-08T01:00:00.000Z · Mar Díaz')
    expect(aviso).toHaveTextContent('layout.reservedSpots.noName')
    expect(aviso).not.toHaveTextContent('layout.reservedSpots.more')
    fireEvent.click(screen.getByRole('button', { name: 'layout.reservedSpots.back' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(m.put).toHaveBeenCalledTimes(1)
    expect(m.toast).not.toHaveBeenCalled()
    expect(m.cerrar).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'salón de 1' })).toBeInTheDocument()
  })

  it('«Guardar de todas formas» manda lo mismo con la huella de las reservas que vio, y cierra', async () => {
    const aviso = await quitarFila(25)
    expect(aviso).toHaveTextContent('layout.reservedSpots.more')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'layout.reservedSpots.saveAnyway' })))
    await waitFor(() => expect(m.cerrar).toHaveBeenCalledWith(false))
    const [primero, segundo] = mandado()
    expect(segundo).toEqual({ ...primero, lugaresReservadosVistos: 'huella-25' })
  })

  it('sin permiso de ver reservas dice cuántas son y que pregunte, sin una lista vacía', async () => {
    const sinNombres = rechazo(2)
    sinNombres.response.data.details.reservas = []
    m.put.mockRejectedValueOnce(sinNombres)
    await abrir(YOGA)
    fireEvent.click(screen.getByRole('button', { name: 'una fila menos' }))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: /^save$/ })))
    const aviso = await screen.findByRole('alertdialog')
    expect(aviso).toHaveTextContent('layout.reservedSpots.noPermission')
    expect(aviso).not.toHaveTextContent('layout.reservedSpots.more')
  })

  it('si mientras tanto entró otra reserva, vuelve a preguntar con la lista nueva', async () => {
    await quitarFila()
    m.put.mockRejectedValueOnce(rechazo(3))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'layout.reservedSpots.saveAnyway' })))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('layout.reservedSpots.more')
    expect(m.cerrar).not.toHaveBeenCalled()
  })
})
