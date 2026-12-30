/**
 * hz:ddfcd1d0:D15 · Editar receta en el DASHBOARD.
 * 1) El DUEÑO cambia «Porciones» de 24 a 12 sin guardar y guarda la cantidad de un ingrediente: la receta se vuelve a
 *    leer y el formulario no debe regresar a 24.
 * 2) Un ingrediente de 250 g de un insumo a $30/kg cuesta $7.50, no $7,500.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeDialog } from '../RecipeDialog'

const m = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  toast: vi.fn(),
  t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
  venue: { venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', name: 'Mi negocio' } },
}))
vi.mock('@/api', () => ({ default: { get: m.get, patch: m.patch, put: m.put, post: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }), Trans: () => null }))
vi.mock('../AddIngredientDialog', () => ({ AddIngredientDialog: () => null }))

const producto = { id: 'p1', name: 'Pastel', price: 100 }
const receta = (cantidad: number) => ({
  id: 'r1',
  productId: 'p1',
  portionYield: 24,
  totalCost: 0.31,
  prepTime: null,
  cookTime: null,
  notes: '',
  lines: [
    {
      id: 'l1',
      rawMaterialId: 'rm1',
      quantity: cantidad,
      unit: 'GRAM',
      costPerServing: null, // sin costo derivado: el panel lo calcula con el del insumo
      isOptional: false,
      isVariable: false,
      rawMaterial: { id: 'rm1', name: 'Harina', unit: 'KILOGRAM', costPerUnit: 30 },
    },
  ],
})

let cantidadGuardada = 250
function montar(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const r = render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
  return { ...r, rerender: (otra: ReactElement) => r.rerender(<QueryClientProvider client={qc}>{otra}</QueryClientProvider>) }
}
const porciones = () => document.getElementById('portionYield') as HTMLInputElement

beforeEach(() => {
  cantidadGuardada = 250
  m.get.mockImplementation(async () => ({ data: { data: receta(cantidadGuardada) } }))
  m.patch.mockImplementation(async (_url: string, body: { quantity: number }) => {
    cantidadGuardada = body.quantity
    return { data: { data: {} } }
  })
})

afterEach(() => vi.restoreAllMocks())

describe('Editar receta', () => {
  it('guardar un ingrediente no regresa «Porciones» a lo guardado', async () => {
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
    await waitFor(() => expect(porciones().value).toBe('24'))

    fireEvent.change(porciones(), { target: { value: '12' } })
    fireEvent.click(screen.getByTitle('Editar'))
    fireEvent.change(screen.getByDisplayValue('250'), { target: { value: '300' } })
    fireEvent.click(screen.getByTitle('Guardar'))

    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(2)) // la receta se volvió a leer
    await waitFor(() => expect(screen.getByText(/300\.00/)).toBeTruthy())
    expect(porciones().value).toBe('12')
  })

  it('al cerrar y volver a abrir sí carga lo guardado', async () => {
    const { rerender } = montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
    await waitFor(() => expect(porciones().value).toBe('24'))
    fireEvent.change(porciones(), { target: { value: '12' } })

    rerender(<RecipeDialog open={false} onOpenChange={() => undefined} mode="edit" product={producto} />)
    rerender(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
    await waitFor(() => expect(porciones().value).toBe('24'))
  })

  it('250 g de un insumo a $30/kg cuestan $7.50, no $7,500', async () => {
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
    await waitFor(() => expect(screen.getByText(/Harina/)).toBeTruthy())
    const renglon = screen.getByText(/250\.00/).textContent ?? ''
    expect(renglon).toMatch(/0\.25/) // «(= 0.25 kg)»
    expect(renglon).toMatch(/7\.50/)
    expect(renglon).not.toMatch(/7,500/)
  })
})

// hz:fefe1a4f:D4 — la respuesta de «Guardar» cierra la receta y se llevaba el ingrediente que se empezaba a capturar.
it('mientras se guarda la receta no deja abrir «Añadir ingrediente»', async () => {
  m.put.mockReturnValue(new Promise(() => undefined))
  montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones().value).toBe('24'))
  const anadir = () => screen.getByRole('button', { name: 'recipes.addIngredient' })
  expect(anadir()).toBeEnabled()
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.put).toHaveBeenCalled())
  await waitFor(() => expect(anadir()).toBeDisabled())
})

// hz:e8fc64b1:D5 y hz:2cf27d4c:D3 — mandaba la receta entera, con los ingredientes que leyó al abrir.
it('🔴 «Guardar» manda sólo lo que se cambió: ni los ingredientes ni las notas que otra persona pudo cambiar', async () => {
  m.put.mockResolvedValue({ data: {} })
  montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones().value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.put).toHaveBeenCalledTimes(1))
  expect(m.put.mock.calls[0][1]).toEqual({ portionYield: 12 })
})

// Codex un envío r2 #1: la ventana sigue abierta después de guardar; lo ya guardado seguía contando como cambio y volvía a viajar.
it('🔴 después de guardar las porciones, guardar sólo las notas no regresa las que otra persona acaba de poner', async () => {
  let porcionesGuardadas = 24
  m.get.mockImplementation(async () => ({ data: { data: { ...receta(250), portionYield: porcionesGuardadas } } }))
  m.put.mockImplementation(async () => {
    porcionesGuardadas = 6 // la otra persona guarda justo después
    return { data: {} }
  })
  montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones().value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(porciones().value).toBe('6')) // la relectura enseña lo de ahora
  fireEvent.change(document.getElementById('notes')!, { target: { value: 'Nota nueva' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.put).toHaveBeenCalledTimes(2))
  expect(m.put.mock.calls[1][1]).toEqual({ notes: 'Nota nueva' })
})

// Codex un envío r3 #1: escribir mientras guarda dejaba en pantalla 24 y guardadas 12, y la siguiente vez no viajaban.
it('🔴 mientras se guarda no se escribe; al terminar, regresar a lo de antes sí es un cambio, aunque la relectura tarde', async () => {
  let contestar!: (r: unknown) => void
  m.put.mockReturnValueOnce(new Promise(r => (contestar = r))).mockResolvedValue({ data: {} })
  montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones().value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.put).toHaveBeenCalledTimes(1))
  for (const campo of ['portionYield', 'prepTime', 'cookTime', 'notes']) expect(document.getElementById(campo)).toBeDisabled()
  m.get.mockReturnValue(new Promise(() => undefined)) // la relectura no termina
  contestar({ data: {} })
  await waitFor(() => expect(porciones()).toBeEnabled())
  fireEvent.change(porciones(), { target: { value: '24' } })
  fireEvent.change(document.getElementById('notes')!, { target: { value: 'segunda' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.put).toHaveBeenCalledTimes(2))
  expect(m.put.mock.calls[1][1]).toEqual({ portionYield: 24, notes: 'segunda' })
})

// Codex un envío r3 #3: un número vaciado nunca era «igual» a lo guardado y volvía a viajar encima de lo de otra persona.
it.each(['prepTime', 'cookTime'])('🔴 %s vaciado y guardado no vuelve a viajar con el siguiente cambio', async campo => {
  let minutos: number | null = 5
  m.get.mockImplementation(async () => ({ data: { data: { ...receta(250), [campo]: minutos } } }))
  m.put.mockImplementation(async () => {
    minutos = 9 // la otra persona guarda justo después
    return { data: {} }
  })
  montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
  const input = () => document.getElementById(campo) as HTMLInputElement
  await waitFor(() => expect(input()?.value).toBe('5'))
  fireEvent.change(input(), { target: { value: '' } })
  fireEvent.submit(input().closest('form')!)
  await waitFor(() => expect(input().value).toBe('9'))
  fireEvent.change(document.getElementById('notes')!, { target: { value: 'Nueva' } })
  fireEvent.submit(input().closest('form')!)
  await waitFor(() => expect(m.put).toHaveBeenCalledTimes(2))
  expect(JSON.parse(JSON.stringify(m.put.mock.calls))[0][1]).toEqual({ [campo]: null })
  expect(m.put.mock.calls[1][1]).toEqual({ notes: 'Nueva' })
})

// Codex dirección r2 #2: si entró y se perdió la respuesta, seguir en la ventana volvía a mandar las porciones encima de las de otra persona.
it.each([
  ['se perdió la respuesta', new Error('Network Error'), true],
  ['contestó un intermediario', { response: { status: 504, data: { message: 'Gateway Timeout' } } }, true],
  ['el SERVIDOR falló', { response: { status: 500, data: { message: 'No se guardó' }, headers: { 'x-envio-unico': '1' } } }, false],
  ['el SERVIDOR dijo que no', { response: { status: 400, data: { message: 'No se guardó' } } }, false],
])('🔴 guardar la receta y %s: se cierra sólo si no se sabe', async (_caso, error, seCierra) => {
  const onOpenChange = vi.fn()
  m.toast.mockClear()
  m.put.mockReset().mockRejectedValue(error)
  montar(<RecipeDialog open onOpenChange={onOpenChange} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones().value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
  if (seCierra) {
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'wizard.saveUnknown.title', variant: 'destructive' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  } else {
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se guardó', variant: 'destructive' }))
    expect(onOpenChange).not.toHaveBeenCalled()
    await waitFor(() => expect(porciones()).toBeEnabled())
    expect(porciones().value).toBe('12')
  }
})

// Codex un envío r4 #3 (regresión): sin internet desde antes no salió nada, y la ventana se cerraba con lo escrito.
it('🔴 guardar sin internet no manda nada: lo dice y lo escrito sigue ahí', async () => {
  const onOpenChange = vi.fn()
  m.toast.mockClear()
  m.put.mockReset()
  montar(<RecipeDialog open onOpenChange={onOpenChange} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones().value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'wizard.offline.title' })))
  expect(m.put).not.toHaveBeenCalled()
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(porciones().value).toBe('12')
})

// Codex un envío r4 #4: «Ábrelo otra vez y revisa» enseñaba la copia de antes, y dejarla como se veía no viajaba.
it('🔴 al volver a abrir tras «no sabemos si se guardó» espera la lectura nueva, no enseña la de antes', async () => {
  m.put.mockReset().mockRejectedValue(new Error('Network Error'))
  const ventana = (open: boolean) => <RecipeDialog open={open} onOpenChange={() => undefined} mode="edit" product={producto} />
  const { rerender } = montar(ventana(true))
  await waitFor(() => expect(porciones().value).toBe('24'))
  let contestar!: (r: unknown) => void
  m.get.mockReturnValue(new Promise(r => (contestar = r)))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.get).toHaveBeenCalledTimes(2))
  rerender(ventana(false))
  rerender(ventana(true))
  expect(porciones()).toBeNull()
  contestar({ data: { data: { ...receta(250), portionYield: 12 } } })
  await waitFor(() => expect(porciones()?.value).toBe('12'))
})

// Codex un envío r4 #5: el vacío leído y el vacío escrito eran distintos, y viajaba «bórralo» encima de los minutos del gerente.
it.each(['prepTime', 'cookTime'])('🔴 escribir %s y volver a dejarlo vacío no es un cambio', async campo => {
  m.put.mockReset().mockResolvedValue({ data: {} })
  montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  const input = document.getElementById(campo)!
  fireEvent.change(input, { target: { value: '6' } })
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.change(document.getElementById('notes')!, { target: { value: 'Nueva' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.put).toHaveBeenCalledTimes(1))
  // Y sin número no se repite sola (r4 #2): el segundo intento escondería que el primero sí entró.
  expect(m.put.mock.calls[0].slice(1)).toEqual([{ notes: 'Nueva' }, { soloConNumero: true }])
})
