/**
 * hz:c222f6db:D1 · La ventana «Importar» de Clientes: subir el Excel, revisar y guardar por tandas. Con los textos reales en español. Qué pasa con cada
 * renglón lo decide el SERVIDOR; aquí se fija que lo dudoso no se manda sin palomita, que un corte se retoma y que nada se queda sin decir.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, expect, it, vi } from 'vitest'

import es from '@/locales/es/customers.json'
import type { RenglonDelExcel, RenglonRevisado } from '@/services/customerImport.service'

const servicio = vi.hoisted(() => ({
  leerExcel: vi.fn(),
  previewCustomerImport: vi.fn(),
  importCustomerRows: vi.fn(),
  crearFormato: vi.fn(),
  crearFaltantes: vi.fn(),
  descargarLibro: vi.fn(),
}))
vi.mock('@/services/customerImport.service', async original => ({ ...(await original<object>()), ...servicio }))
const paquetes = vi.hoisted(() => ({ getCreditPacks: vi.fn() }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))

import ImportCustomersDialog from '../ImportCustomersDialog'

const renglon = (fila: number, nombre: string): RenglonDelExcel => ({ fila, nombre, telefono: `55000000${fila}`, paquete: '8 CLASES' })
const revisado = (fila: number, nombre: string, extra: Partial<RenglonRevisado> = {}): RenglonRevisado => ({
  fila,
  persona: `+5255000000${fila}`,
  nombre,
  estado: 'LISTA',
  clienta: 'NUEVA',
  paquete: {
    nombre: '8 CLASES',
    compradoEl: '2026-12-15',
    venceEl: '2027-01-14',
    desdeLaPrimera: false,
    quedan: 5,
    de: 8,
    ilimitado: false,
    productTypes: ['CLASS'],
  },
  avisos: [],
  huella: `h${fila}`,
  ...extra,
})
const POR_REVISAR = revisado(3, 'Bea Ruiz', { estado: 'POR_REVISAR', avisos: [{ codigo: 'NOTA', texto: 'es de 10' }] })
const CON_ERROR = revisado(4, 'Carla Paz', { estado: 'ERROR', clienta: null, paquete: null, error: 'No existe el paquete «9 CLASES»' })

const alCerrar = vi.fn()
const invalidar = vi.fn()

function pintar() {
  const i18n = i18next.createInstance()
  i18n
    .use(initReactI18next)
    .init({ lng: 'es', ns: ['customers', 'common'], resources: { es: { customers: es, common: { close: 'Cerrar' } } } })
  const cliente = new QueryClient()
  cliente.invalidateQueries = invalidar as never
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={cliente}>
        <ImportCustomersDialog venueId="v1" open onClose={alCerrar} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
}
async function subir(...revisados: RenglonRevisado[]) {
  servicio.leerExcel.mockResolvedValue({ rows: revisados.map(r => renglon(r.fila, r.nombre)), unknownHeaders: [] })
  servicio.previewCustomerImport.mockResolvedValue(revisados)
  pintar()
  await userEvent.upload(screen.getByLabelText('Sube tu archivo'), new File(['x'], 'clientas.xlsx'))
}
const importar = () => screen.findByRole('button', { name: /^Importar \d/ })
const mandados = (llamada: number) => servicio.importCustomerRows.mock.calls[llamada][1].map((r: { fila: number }) => r.fila)
const todoBien = () =>
  servicio.importCustomerRows.mockImplementation(async (_v: string, rows: { fila: number }[]) =>
    rows.map(r => ({ fila: r.fila, resultado: 'IMPORTADA' })),
  )

beforeEach(() => {
  vi.clearAllMocks()
  todoBien()
})

it('lo que trae aviso no se manda sin palomita; con palomita va con sus avisos aceptados', async () => {
  await subir(revisado(2, 'Ana López'), POR_REVISAR, CON_ERROR)
  expect(await importar()).toHaveTextContent('Importar 1')
  expect(screen.getByText('No existe el paquete «9 CLASES»')).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: /Por revisar/ }))
  expect(screen.getByText('es de 10')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('checkbox', { name: /Bea Ruiz/ }))
  await userEvent.click(await importar())

  await waitFor(() => expect(servicio.importCustomerRows).toHaveBeenCalledTimes(1))
  expect(servicio.importCustomerRows.mock.calls[0]).toEqual([
    'v1',
    [
      { ...renglon(2, 'Ana López'), huella: 'h2', aceptados: [] },
      { ...renglon(3, 'Bea Ruiz'), huella: 'h3', aceptados: ['NOTA'] },
    ],
  ])
  expect(await screen.findByText('2 importados')).toBeInTheDocument()
  expect(invalidar).toHaveBeenCalledWith({ queryKey: ['customers', 'v1'] })
})

it('doble clic en «Importar» manda una sola vez', async () => {
  await subir(revisado(2, 'Ana López'))
  await userEvent.dblClick(await importar())
  expect(await screen.findByText('1 importado')).toBeInTheDocument()
  expect(servicio.importCustomerRows).toHaveBeenCalledTimes(1)
})

it('se corta la red a la mitad: dice cuántas van y «Seguir donde se quedó» manda sólo lo que falta', async () => {
  const muchas = Array.from({ length: 60 }, (_, i) => revisado(i + 10, `Clienta ${i}`))
  servicio.importCustomerRows
    .mockImplementationOnce(async (_v: string, rows: { fila: number }[]) => rows.map(r => ({ fila: r.fila, resultado: 'IMPORTADA' })))
    .mockRejectedValueOnce(new Error('Network Error'))
  await subir(...muchas)
  await userEvent.click(await importar())

  expect(await screen.findByText(/Van 50 de 60/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Seguir donde se quedó' }))
  expect(await screen.findByText('60 importados')).toBeInTheDocument()
  expect(mandados(1)).toEqual(mandados(2))
  expect(mandados(2)).toHaveLength(10)
})

it('lo que cambió desde la vista previa regresa a «Por revisar» con lo de ahora y sin palomita', async () => {
  servicio.importCustomerRows.mockResolvedValue([
    {
      fila: 2,
      resultado: 'CAMBIO',
      ahora: revisado(2, 'Ana López', {
        estado: 'POR_REVISAR',
        huella: 'nueva',
        avisos: [{ codigo: 'YA_TIENE_PAQUETE', texto: 'Ya tiene 8 CLASES' }],
      }),
    },
  ])
  await subir(revisado(2, 'Ana López'))
  await userEvent.click(await importar())
  expect(await screen.findByText('Ya tiene 8 CLASES')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /Ana López/ })).not.toBeChecked()
  expect(screen.getByText(/1 cambió desde que lo revisaste/)).toBeInTheDocument()
})

it('algo que cambió pero sigue listo también se vuelve a enseñar antes de guardarse', async () => {
  servicio.importCustomerRows.mockResolvedValueOnce([
    { fila: 2, resultado: 'CAMBIO', ahora: revisado(2, 'Ana López', { huella: 'nueva' }) },
  ])
  await subir(revisado(2, 'Ana López'))
  await userEvent.click(await importar())
  expect(await screen.findByText(/1 cambió desde que lo revisaste/)).toBeInTheDocument()
  expect(servicio.importCustomerRows).toHaveBeenCalledTimes(1)
  await userEvent.click(await importar())
  expect(servicio.importCustomerRows.mock.calls[1][1][0].huella).toBe('nueva')
})

it('al final se descargan los que faltan, con qué corregir', async () => {
  await subir(revisado(2, 'Ana López'), POR_REVISAR, CON_ERROR)
  await userEvent.click(await importar())
  await userEvent.click(await screen.findByRole('button', { name: /Descargar los 2 que faltan/ }))
  expect(servicio.crearFaltantes).toHaveBeenCalledWith([
    { renglon: renglon(3, 'Bea Ruiz'), motivo: 'es de 10' },
    { renglon: renglon(4, 'Carla Paz'), motivo: 'No existe el paquete «9 CLASES»' },
  ])
})

it('dice qué se entendió de cada paquete y si sólo entra el cliente', async () => {
  await subir(revisado(2, 'Ana López'), revisado(5, 'Dora Gil', { sinPaquete: 'VENCIDO' }))
  expect(
    within((await screen.findByText('Dora Gil')).closest('li')!).getByText(/ya venció: entra el cliente, sin este paquete/),
  ).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Listos · 1' }))
  const ana = screen.getByText('Ana López').closest('li')!
  expect(within(ana).getByText(/le quedan 5 de 8/)).toBeInTheDocument()
  expect(within(ana).getByText(/vence el 14 ene 2027/)).toBeInTheDocument()
})

it.each([
  ['NO_ES_EXCEL', /No pudimos leer ese archivo/],
  ['SIN_ENCABEZADOS', /No encontramos las columnas/],
  ['VACIO', /no trae clientes/],
  ['DEMASIADAS', /más de 1,000/],
])('archivo %s: lo explica y deja subir otro', async (codigo, texto) => {
  servicio.leerExcel.mockRejectedValue(new Error(codigo))
  pintar()
  await userEvent.upload(screen.getByLabelText('Sube tu archivo'), new File(['x'], 'x.xlsx'))
  expect(await screen.findByRole('alert')).toHaveTextContent(texto)
  expect(screen.getByLabelText('Sube tu archivo')).toBeEnabled()
})

it('sin permiso de paquetes: enseña lo que contestó el SERVIDOR', async () => {
  servicio.leerExcel.mockResolvedValue({ rows: [renglon(2, 'Ana')], unknownHeaders: [] })
  servicio.previewCustomerImport.mockRejectedValue({
    response: { status: 403, data: { message: 'Para importar paquetes necesitas permiso' } },
  })
  pintar()
  await userEvent.upload(screen.getByLabelText('Sube tu archivo'), new File(['x'], 'x.xlsx'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Para importar paquetes necesitas permiso')
})

it('el formato sale con la lista de paquetes; si no se pueden leer, sale sin ella', async () => {
  paquetes.getCreditPacks.mockResolvedValueOnce([{ name: '8 CLASES' }]).mockRejectedValueOnce(new Error('403'))
  pintar()
  await userEvent.click(screen.getByRole('button', { name: 'Descargar formato' }))
  await waitFor(() => expect(servicio.crearFormato).toHaveBeenLastCalledWith(['8 CLASES']))
  await userEvent.click(screen.getByRole('button', { name: 'Descargar formato' }))
  await waitFor(() => expect(servicio.crearFormato).toHaveBeenLastCalledWith([]))
})

it('antes de importar, «los que faltan» no cuenta los que sí van a entrar; al terminar, el botón es «Listo» y cierra', async () => {
  todoBien()
  await subir(revisado(2, 'Ana López'), CON_ERROR)
  expect(await screen.findByRole('button', { name: 'Descargar el que falta' })).toBeInTheDocument()
  await userEvent.click(await importar())
  await screen.findByText('1 importado')
  expect(screen.queryByRole('button', { name: /^Importar \d/ })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Listo' }))
  expect(alCerrar).toHaveBeenCalled()
})

it('tras un corte, lo que ya había entrado cuenta como importado: ella importó las dos', async () => {
  servicio.importCustomerRows.mockRejectedValueOnce(new Error('Network Error'))
  servicio.importCustomerRows.mockResolvedValueOnce([
    { fila: 2, resultado: 'YA_ESTABA' },
    { fila: 3, resultado: 'IMPORTADA' },
  ])
  await subir(revisado(2, 'Ana López'), revisado(3, 'Bea Ruiz'))
  await userEvent.click(await importar())
  await userEvent.click(await screen.findByRole('button', { name: 'Seguir donde se quedó' }))
  expect(await screen.findByText('2 importados')).toBeInTheDocument()
})

it('el mismo archivo otra vez: no hay nada que importar y el botón es «Listo»', async () => {
  await subir(revisado(2, 'Ana López', { estado: 'YA_ESTABA' }))
  expect(await screen.findByRole('button', { name: 'Listo' })).toBeEnabled()
})

it('un paquete que no entra se ve aparte, no como «Ya estaban», y se puede descargar con su motivo', async () => {
  const nota = [{ codigo: 'NOTA' as const, texto: 'le dimos un mes más' }]
  await subir(
    revisado(2, 'Ana López', { estado: 'YA_ESTABA' }),
    revisado(3, 'Eva Sol', { estado: 'YA_ESTABA', clienta: 'EXISTE', sinPaquete: 'VENCIDO', avisos: nota }),
  )
  expect(await screen.findByRole('button', { name: 'Sin su paquete · 1' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(/ya venció: este paquete no se agrega/)).toBeInTheDocument()
  expect(screen.getByText('le dimos un mes más')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Descargar el que falta' }))
  expect(servicio.crearFaltantes).toHaveBeenCalledWith([
    { renglon: renglon(3, 'Eva Sol'), motivo: 'ya venció: este paquete no se agrega · le dimos un mes más' },
  ])
})

// hz:05efe1a4:D2: la palabra sale de lo que trae el paquete de cada renglón.
it.each([
  ['clases', ['CLASS'], 'primera clase', 'clases', 'sin clases disponibles'],
  ['citas', ['APPOINTMENTS_SERVICE'], 'primera cita', 'créditos', 'sin citas disponibles'],
  ['clases y citas', ['CLASS', 'APPOINTMENTS_SERVICE'], 'primera clase o cita', 'créditos', 'sin clases ni citas disponibles'],
])('un paquete de %s se describe con su palabra', async (_caso, productTypes, primera, unidad, sinDisponibles) => {
  const paquete = { ...revisado(2, '').paquete!, productTypes }
  const sinUso = {
    estado: 'POR_REVISAR' as const,
    paquete: { ...paquete, venceEl: null, desdeLaPrimera: true },
    avisos: [{ codigo: 'NO_SE_PUEDE_USAR' as const, texto: 'x' }],
  }
  await subir(
    revisado(2, 'Ana López', sinUso),
    revisado(4, 'Bea Ruiz', sinUso),
    revisado(3, 'Eva Sol', { sinPaquete: 'SIN_CLASES', paquete }),
  )
  expect(await screen.findByRole('button', { name: `Aceptar los 2 ${sinDisponibles}` })).toBeInTheDocument()
  expect(screen.getAllByText(new RegExp(`sus días empiezan con su ${primera}$`))).toHaveLength(2)
  await userEvent.click(screen.getByRole('button', { name: 'Sin su paquete · 1' }))
  expect(screen.getByText(new RegExp(`ya no le quedan ${unidad}: entra el cliente`))).toBeInTheDocument()
})

it('una persona nueva que entra sin su paquete: cuenta como importada y sigue diciendo que le falta', async () => {
  todoBien()
  await subir(revisado(2, 'Dora Gil', { sinPaquete: 'SIN_CLASES' }))
  await userEvent.click(await importar())
  expect(await screen.findByText('1 importado')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Sin su paquete · 1' })).toBeInTheDocument()
})

it('«Revisar otra vez» conserva la palomita si no cambió nada, y la quita si cambió', async () => {
  const otra = revisado(5, 'Dora Gil', { estado: 'POR_REVISAR', avisos: [{ codigo: 'NOTA', texto: 'pagó doble' }] })
  await subir(POR_REVISAR, otra)
  for (const casilla of await screen.findAllByRole('checkbox')) await userEvent.click(casilla)
  servicio.previewCustomerImport.mockResolvedValue([POR_REVISAR, { ...otra, huella: 'otra' }])
  await userEvent.click(screen.getByRole('button', { name: 'Revisar otra vez' }))
  await waitFor(() => expect(screen.getByRole('checkbox', { name: /Dora Gil/ })).not.toBeChecked())
  expect(screen.getByRole('checkbox', { name: /Bea Ruiz/ })).toBeChecked()
})

it('cerrar con palomitas puestas pregunta antes; sin nada que perder, cierra', async () => {
  await subir(POR_REVISAR)
  await userEvent.click(await screen.findByRole('checkbox'))
  await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
  expect(alCerrar).not.toHaveBeenCalled()
  await userEvent.click(await screen.findByRole('button', { name: 'Salir sin importar' }))
  expect(alCerrar).toHaveBeenCalledTimes(1)
})

it('«Revisar otra vez» también vuelve a ver al que ya estaba y se quedó sin su paquete (corrigieron los días del paquete)', async () => {
  await subir(revisado(3, 'Eva Sol', { estado: 'YA_ESTABA', clienta: 'EXISTE', sinPaquete: 'VENCIDO' }))
  servicio.previewCustomerImport.mockResolvedValue([revisado(3, 'Eva Sol', { clienta: 'EXISTE' })])
  await userEvent.click(await screen.findByRole('button', { name: 'Revisar otra vez' }))
  expect(await screen.findByRole('button', { name: 'Listos · 1' })).toBeInTheDocument()
})
