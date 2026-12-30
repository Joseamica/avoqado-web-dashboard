/**
 * hz:ddfcd1d0:D15 · Editar receta en el DASHBOARD.
 * 1) El DUEÑO cambia «Porciones» de 24 a 12 sin guardar y guarda la cantidad de un ingrediente: la receta se vuelve a
 *    leer y el formulario no debe regresar a 24.
 * 2) Un ingrediente de 250 g de un insumo a $30/kg cuesta $7.50, no $7,500.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeDialog } from '../RecipeDialog'

const m = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  borrar: vi.fn(),
  toast: vi.fn(),
  t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
  venue: { venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', name: 'Mi negocio' } },
}))
vi.mock('@/api', () => ({ default: { get: m.get, patch: m.patch, put: m.put, post: vi.fn(), delete: m.borrar } }))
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

// Codex dirección r2 #2: si entró y se perdió la respuesta, seguir con lo escrito volvía a mandar las porciones encima de las de otra persona. Se queda
// abierta (un envío r5): vuelve a leer y enseña lo que quedó.
it.each([
  ['se perdió la respuesta', new Error('Network Error'), true],
  ['contestó un intermediario', { response: { status: 504, data: { message: 'Gateway Timeout' } } }, true],
  ['el SERVIDOR falló', { response: { status: 500, data: { message: 'No se guardó' }, headers: { 'x-envio-unico': '1' } } }, false],
  ['el SERVIDOR dijo que no', { response: { status: 400, data: { message: 'No se guardó' } } }, false],
])('🔴 guardar la receta y %s: si no se sabe, enseña lo que quedó; si no se guardó, conserva lo escrito', async (_caso, error, noSeSabe) => {
  const onOpenChange = vi.fn()
  m.toast.mockClear()
  m.put.mockReset().mockRejectedValue(error)
  montar(<RecipeDialog open onOpenChange={onOpenChange} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones().value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  let contestar!: (r: unknown) => void
  m.get.mockReturnValue(new Promise(r => (contestar = r)))
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
  if (noSeSabe) {
    expect(m.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'wizard.saveUnknown.title', description: 'recipes.messages.saveUnknownShown', variant: 'destructive' }),
    )
    await waitFor(() => expect(porciones()).toBeNull()) // ni lo escrito ni lo de antes: todavía no se sabe
    contestar({ data: { data: { ...receta(250), portionYield: 6 } } })
    await waitFor(() => expect(porciones()?.value).toBe('6'))
    fireEvent.change(document.getElementById('notes')!, { target: { value: 'Nueva' } })
    m.put.mockResolvedValue({ data: {} })
    fireEvent.submit(porciones().closest('form')!)
    await waitFor(() => expect(m.put).toHaveBeenCalledTimes(2))
    expect(m.put.mock.calls[1][1]).toEqual({ notes: 'Nueva' })
  } else {
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se guardó', variant: 'destructive' }))
    await waitFor(() => expect(porciones()).toBeEnabled())
    expect(porciones().value).toBe('12')
  }
  expect(onOpenChange).not.toHaveBeenCalled()
})

// Codex un envío r5 #2: se cerraba, se perdían la nota y las porciones que nunca se mandaron, y al reabrir seguían los 200 g que no quedaron.
it('🔴 si no se sabe si quedó un ingrediente, enseña el guardado y conserva lo que todavía no se mandaba', async () => {
  const onOpenChange = vi.fn()
  m.toast.mockClear()
  m.patch.mockReset().mockRejectedValue(new Error('Network Error'))
  montar(<RecipeDialog open onOpenChange={onOpenChange} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.change(document.getElementById('notes')!, { target: { value: 'Borrador' } })
  fireEvent.click(screen.getByTitle('Editar'))
  fireEvent.change(screen.getByDisplayValue('250'), { target: { value: '300' } })
  fireEvent.click(screen.getByTitle('Guardar'))
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'wizard.saveUnknown.title' })))
  await waitFor(() => expect(screen.getByText(/250\.00/)).toBeInTheDocument())
  expect(screen.queryByDisplayValue('300')).toBeNull()
  expect(porciones().value).toBe('12')
  expect(document.getElementById('notes')).toHaveValue('Borrador')
  expect(onOpenChange).not.toHaveBeenCalled()
})

it('🔴 una cantidad que se empezó a corregir no sigue ahí al cerrar y volver a abrir', async () => {
  const ventana = (open: boolean) => <RecipeDialog open={open} onOpenChange={() => undefined} mode="edit" product={producto} />
  const { rerender } = montar(ventana(true))
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  fireEvent.click(screen.getByTitle('Editar'))
  fireEvent.change(screen.getByDisplayValue('250'), { target: { value: '300' } })
  rerender(ventana(false))
  rerender(ventana(true))
  await waitFor(() => expect(screen.getByText(/250\.00/)).toBeInTheDocument())
  expect(screen.queryByDisplayValue('300')).toBeNull()
})

// Codex un envío r5 #3 y #7: guardar o quitar un ingrediente dejaba cerrar la ventana y abrir otra receta, y con Enter salían dos cantidades a la vez.
it.each(['guardar', 'quitar'])('🔴 al %s un ingrediente, la ventana no se cierra ni se toca hasta que contesta', async accion => {
  const onOpenChange = vi.fn()
  m.patch.mockReset().mockReturnValue(new Promise(() => undefined))
  m.borrar.mockReset().mockReturnValue(new Promise(() => undefined))
  montar(<RecipeDialog open onOpenChange={onOpenChange} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  if (accion === 'guardar') {
    fireEvent.click(screen.getByTitle('Editar'))
    fireEvent.change(screen.getByDisplayValue('250'), { target: { value: '300' } })
    fireEvent.keyDown(screen.getByDisplayValue('300'), { key: 'Enter' })
    await waitFor(() => expect(screen.getByDisplayValue('300')).toBeDisabled())
  } else {
    fireEvent.click(screen.getByTitle('Eliminar'))
    await waitFor(() => expect(m.borrar).toHaveBeenCalledTimes(1))
  }
  await waitFor(() => expect(porciones()).toBeDisabled())
  for (const nombre of ['Cancelar', 'save', 'recipes.delete', 'recipes.addIngredient'])
    for (const boton of screen.getAllByRole('button', { name: nombre })) expect(boton).toBeDisabled()
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  expect(onOpenChange).not.toHaveBeenCalled()
})

// Codex un envío r5 #1 (regresión): el SERVIDOR contesta `null` cuando ya no hay receta, y la pantalla tronaba después de «Receta eliminada».
it('🔴 eliminar la receta no truena cuando la relectura dice que ya no hay', async () => {
  const onOpenChange = vi.fn()
  m.borrar.mockReset().mockResolvedValue({ data: {} })
  montar(<RecipeDialog open onOpenChange={onOpenChange} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  m.get.mockResolvedValue({ data: { data: null } })
  fireEvent.click(screen.getByRole('button', { name: 'recipes.delete' }))
  fireEvent.click(await screen.findByRole('button', { name: 'delete' }))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(await screen.findByText('recipes.messages.noRecipe')).toBeInTheDocument()
})

// Codex un envío r5 #5: una lectura que salió antes de guardar llegaba después y quitaba la marca de vieja; la ventana del producto enseñaba lo de antes.
it('🔴 una lectura de la receta que salió antes de guardar no se queda como la buena', async () => {
  m.put.mockReset().mockResolvedValue({ data: {} })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let llegar!: (r: unknown) => void
  void qc.fetchQuery({ queryKey: ['product-recipe', 'v1', 'p1'], queryFn: () => new Promise(r => (llegar = r)) }).catch(() => undefined)
  render(
    <QueryClientProvider client={qc}>
      <RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.submit(porciones().closest('form')!)
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'recipes.messages.updated' })))
  llegar({ ...receta(250) })
  await new Promise(r => setTimeout(r, 20))
  expect(qc.getQueryData(['product-recipe', 'v1', 'p1'])).toBeUndefined()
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

// Codex un envío r6 #1 (regresión): mientras llegaba la receta de verdad se podía volver a tocar el lápiz con la cantidad de antes, y ✓ la regresaba.
it.each([
  ['se perdió la respuesta', () => m.patch.mockRejectedValue(new Error('Network Error'))],
  ['quedó guardado', () => m.patch.mockResolvedValue({ data: {} })],
])('🔴 %s: los ingredientes esperan la lectura nueva, también si falla y se reintenta', async (_caso, contesta) => {
  m.patch.mockReset()
  contesta()
  montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  fireEvent.change(porciones(), { target: { value: '12' } })
  fireEvent.click(screen.getByTitle('Editar'))
  fireEvent.change(screen.getByDisplayValue('250'), { target: { value: '300' } })
  let falla!: (e: unknown) => void
  m.get.mockReturnValue(new Promise((_, rechazar) => (falla = rechazar)))
  fireEvent.click(screen.getByTitle('Guardar'))
  await waitFor(() => expect(porciones()).toBeEnabled())
  const quietos = () => {
    for (const boton of [screen.getByTitle('Editar'), screen.getByTitle('Eliminar'), screen.getByRole('button', { name: 'recipes.addIngredient' })])
      expect(boton).toBeDisabled()
  }
  quietos()
  falla({ response: { status: 400, data: { message: 'No' } } })
  const reintentar = await screen.findByRole('button', { name: 'retry' })
  quietos()
  m.get.mockResolvedValue({ data: { data: receta(300) } })
  fireEvent.click(reintentar)
  await waitFor(() => expect(screen.getByTitle('Editar')).toBeEnabled())
  fireEvent.click(screen.getByTitle('Editar'))
  expect(screen.getByDisplayValue('300')).toBeInTheDocument()
  expect(porciones().value).toBe('12')
})

// Codex un envío r6 #4: «Guardar» decía «Receta actualizada» sin mandar la cantidad que seguía escrita en el renglón.
describe('«Guardar» con una cantidad escrita y sin ✓', () => {
  const escribir = async (cantidad: string) => {
    m.put.mockReset().mockResolvedValue({ data: {} })
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />)
    await waitFor(() => expect(porciones()?.value).toBe('24'))
    fireEvent.click(screen.getByTitle('Editar'))
    fireEvent.change(screen.getByDisplayValue('250'), { target: { value: cantidad } })
    m.toast.mockClear()
    m.patch.mockClear()
  }
  const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'save' }))

  it('🔴 guarda lo demás y al final esa cantidad', async () => {
    await escribir('300')
    fireEvent.change(porciones(), { target: { value: '12' } })
    guardar()
    await waitFor(() => expect(m.patch).toHaveBeenCalledTimes(1))
    expect(m.put.mock.calls.map(c => c[1])).toEqual([{ portionYield: 12 }])
    expect(m.patch.mock.calls[0][1]).toEqual({ quantity: 300 })
    expect(m.put.mock.invocationCallOrder[0]).toBeLessThan(m.patch.mock.invocationCallOrder[0])
    await waitFor(() => expect(screen.queryByDisplayValue('300')).toBeNull())
  })

  it('con sólo la cantidad, sólo viaja la cantidad', async () => {
    await escribir('300')
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ingrediente actualizado' })))
    expect(m.put).not.toHaveBeenCalled()
  })

  // Codex un envío r7 #3 (regresión): salía primero la cantidad; si quedaba en duda, se veían 12 porciones que nunca se mandaron, con «Te mostramos cómo quedó».
  it.each([
    ['queda en duda', new Error('Network Error'), false],
    ['la rechaza el SERVIDOR', { response: { status: 400, data: { message: 'No se guardó' } } }, true],
  ])('🔴 si la cantidad %s, las porciones que se ven son las guardadas', async (_caso, error, sigueEscrita) => {
    let porcionesGuardadas = 24
    m.get.mockImplementation(async () => ({ data: { data: { ...receta(250), portionYield: porcionesGuardadas } } }))
    await escribir('300')
    m.put.mockImplementation(async (_url: string, body: { portionYield: number }) => {
      porcionesGuardadas = body.portionYield
      return { data: {} }
    })
    m.patch.mockRejectedValueOnce(error)
    fireEvent.change(porciones(), { target: { value: '12' } })
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryAllByDisplayValue('300')).toHaveLength(sigueEscrita ? 1 : 0))
    expect([porciones().value, porcionesGuardadas]).toEqual(['12', 12])
  })

  it('🔴 si lo demás no quedó, la cantidad no se manda y sigue escrita', async () => {
    await escribir('300')
    m.put.mockRejectedValueOnce({ response: { status: 400, data: { message: 'No se guardó' } } })
    fireEvent.change(porciones(), { target: { value: '12' } })
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se guardó' })))
    expect(m.toast).toHaveBeenCalledTimes(1)
    expect(m.patch).not.toHaveBeenCalled()
    expect(porciones().value).toBe('12')
    expect(screen.getByDisplayValue('300')).toBeInTheDocument()
  })

  it.each(['', '0'])('🔴 una cantidad «%s» no se da por guardada', async cantidad => {
    await escribir(cantidad)
    guardar()
    await new Promise(r => setTimeout(r, 20))
    expect(m.put).not.toHaveBeenCalled()
    expect(m.patch).not.toHaveBeenCalled()
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('🔴 abrir el lápiz y no cambiar nada no manda la cantidad de antes', async () => {
    await escribir('250')
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'recipes.messages.updated' })))
    expect(m.patch).not.toHaveBeenCalled()
    expect(screen.queryByDisplayValue('250')).toBeNull()
  })

  it('🔴 si con el lápiz abierto llega la cantidad que puso otra persona, ✓ sin cambiar nada no la regresa', async () => {
    m.patch.mockClear()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(porciones()?.value).toBe('24'))
    fireEvent.click(screen.getByTitle('Editar'))
    m.get.mockResolvedValue({ data: { data: { ...receta(300), portionYield: 6 } } })
    await act(() => qc.refetchQueries({ queryKey: ['recipe'] }))
    await waitFor(() => expect(porciones().value).toBe('6'))
    fireEvent.click(screen.getByTitle('Guardar'))
    expect(await screen.findByText(/300\.00/)).toBeInTheDocument()
    expect(m.patch).not.toHaveBeenCalled()
  })
})

describe('la cantidad que se escribe es de su ingrediente', () => {
  const linea = (id: string, insumo: string, nombre: string, quantity: number) => {
    const base = receta(quantity).lines[0]
    return { ...base, id, rawMaterialId: insumo, rawMaterial: { ...base.rawMaterial, id: insumo, name: nombre } }
  }
  const conDos = (sufijo = '', azucar = 100) => ({
    ...receta(250),
    lines: [linea(`harina${sufijo}`, 'rm1', 'Harina', 250), linea(`azucar${sufijo}`, 'rm2', 'Azúcar', azucar)],
  })
  const lapices = () => screen.getAllByTitle('Editar')
  let qc: QueryClient
  beforeEach(async () => {
    m.toast.mockClear()
    m.patch.mockReset().mockResolvedValue({ data: {} })
    m.put.mockReset().mockResolvedValue({ data: {} })
    m.get.mockImplementation(async () => ({ data: { data: conDos() } }))
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RecipeDialog open onOpenChange={() => undefined} mode="edit" product={producto} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(porciones()?.value).toBe('24'))
    fireEvent.click(lapices()[0])
    fireEvent.change(screen.getByDisplayValue('250'), { target: { value: '300' } })
  })
  const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'save' }))
  const mandadas = () => m.patch.mock.calls.map(c => [c[0].split('/').pop(), c[1].quantity])

  // Codex un envío r7 #1: tocar otro lápiz tiraba la primera cantidad, y «Guardar» confirmaba lo demás.
  it('🔴 tocar el lápiz de otro guarda la que se dejó escrita', async () => {
    fireEvent.click(lapices()[0]) // el del azúcar: el de la harina está abierto
    const azucar = await screen.findByDisplayValue('100')
    expect(mandadas()).toEqual([['harina', 300]])
    await waitFor(() => expect(azucar).toBeEnabled())
    expect(azucar).toHaveFocus()
    fireEvent.change(azucar, { target: { value: '120' } })
    fireEvent.change(porciones(), { target: { value: '12' } })
    guardar()
    await waitFor(() =>
      expect(mandadas()).toEqual([
        ['harina', 300],
        ['azucar', 120],
      ]),
    )
    expect(m.put.mock.calls.map(c => c[1])).toEqual([{ portionYield: 12 }])
  })

  it('🔴 si esa cantidad no quedó, sigue abierta con lo escrito', async () => {
    m.patch.mockRejectedValueOnce({ response: { status: 400, data: { message: 'No se guardó' } } })
    fireEvent.click(lapices()[0])
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se guardó' })))
    expect(screen.getByDisplayValue('300')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('100')).toBeNull()
  })

  it('una cantidad vacía no se deja atrás: el campo dice que falta', async () => {
    const campo = screen.getByDisplayValue('300') as HTMLInputElement
    fireEvent.change(campo, { target: { value: '' } })
    const dice = vi.spyOn(campo, 'reportValidity')
    fireEvent.click(lapices()[0])
    expect(dice).toHaveBeenCalled()
    expect(campo).toBeInTheDocument()
    expect(m.patch).not.toHaveBeenCalled()
  })

  // Codex un envío r7 #2: otra persona guarda la receta, los renglones cambian de id, y lo escrito desaparecía con «Receta actualizada».
  it('🔴 si otra persona cambia otro ingrediente, lo escrito sigue ahí y se guarda en su renglón de ahora', async () => {
    m.get.mockImplementation(async () => ({ data: { data: conDos('-nuevo', 110) } }))
    fireEvent.change(porciones(), { target: { value: '12' } })
    await act(() => qc.refetchQueries({ queryKey: ['recipe'] }))
    expect(await screen.findByText(/110\.00/)).toBeInTheDocument()
    expect(screen.getByDisplayValue('300')).toBeInTheDocument()
    guardar()
    await waitFor(() => expect(mandadas()).toEqual([['harina-nuevo', 300]]))
  })

  it('🔴 si otra persona quitó ese ingrediente, lo dice en vez de darlo por guardado', async () => {
    m.get.mockImplementation(async () => ({ data: { data: { ...conDos('-nuevo'), lines: conDos('-nuevo').lines.slice(1) } } }))
    await act(() => qc.refetchQueries({ queryKey: ['recipe'] }))
    await waitFor(() => expect(screen.queryByText(/Harina/)).toBeNull())
    guardar()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'recipes.messages.ingredientGone' })))
    expect(m.patch).not.toHaveBeenCalled()
  })
})

// Codex un envío r7 #5: lo recordado de otra apertura se dejaba editar, y lo que coincidía con ello no viajaba.
it('🔴 al volver a abrir espera lo de ahora, aunque nadie haya marcado lo recordado', async () => {
  const ventana = (open: boolean) => <RecipeDialog open={open} onOpenChange={() => undefined} mode="edit" product={producto} />
  const { rerender } = montar(ventana(true))
  await waitFor(() => expect(porciones()?.value).toBe('24'))
  rerender(ventana(false))
  let llega!: (r: unknown) => void
  m.get.mockReturnValue(new Promise(r => (llega = r)))
  rerender(ventana(true))
  await new Promise(r => setTimeout(r, 20))
  expect(porciones()).toBeNull()
  await act(async () => llega({ data: { data: { ...receta(300), portionYield: 12 } } }))
  await waitFor(() => expect(porciones()?.value).toBe('12'))
  expect(screen.getByText(/300\.00/)).toBeInTheDocument()
})
