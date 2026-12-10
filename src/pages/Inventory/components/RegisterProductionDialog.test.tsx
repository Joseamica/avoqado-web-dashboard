import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/inventory.json'
import { leerCantidad, olvidarIntentos, RegisterProductionDialog } from './RegisterProductionDialog'

/**
 * hz:ddfcd1d0:D4 · «Registrar producción» en el DASHBOARD, dirección A (founder, 7-dic): la clave del toque vive en memoria, cada
 * renglón manda la última producción que vio, y si ya hay otra el SERVIDOR no suma y el panel pregunta «¿Es otra tanda?».
 */
const makeT = (bundle: object) => (key: string | string[], opts?: Record<string, unknown>) => {
  if (typeof key !== 'string') return String(key)
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], bundle)
  if (typeof raw !== 'string') return key
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ''))
}
const t = makeT(es)
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-unit-translation', () => ({
  useUnitTranslation: () => ({ formatUnitWithQuantity: () => 'piezas' }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatTime: () => '10:32', formatDateTime: () => '7/12 10:32' }) }))
const listRawMaterials = vi.fn()
const register = vi.fn()
const listRuns = vi.fn()
const undo = vi.fn()
vi.mock('@/services/inventory.service', async importOriginal => {
  const mod = await importOriginal<typeof import('@/services/inventory.service')>()
  return {
    ...mod,
    productionApi: {
      listRawMaterials: (...a: unknown[]) => listRawMaterials(...a),
      register: (...a: unknown[]) => register(...a),
      listRuns: (...a: unknown[]) => listRuns(...a),
      undo: (...a: unknown[]) => undo(...a),
    },
  }
})

const ULTIMA = { runId: 'r-ultima', quantity: '40', createdAt: '2026-12-07T16:32:00.000Z', createdByName: 'Ana López', undoneAt: null }
const CONCHA = { id: 'c-concha', name: 'Concha horneada', sku: 'CH-001', unit: 'PIECE', currentStock: '-2', lastProduction: ULTIMA }
const BOLILLO = { id: 'c-bolillo', name: 'Bolillo horneado', unit: 'PIECE', currentStock: '0', lastProduction: null }
const pagina = (items: unknown[]) => ({ data: { success: true, data: { items, total: items.length, hasMore: false, nextOffset: null } } })
const ok = (data: Record<string, unknown>) => ({ data: { success: true, data: { items: [], ...data } } })
const otraTanda = (found: unknown[]) => ({
  response: { status: 409, data: { message: 'Ya se registró…', code: 'PRODUCTION_NEWER_EXISTS', details: { found } } },
})

let enLinea = true
beforeEach(() => {
  olvidarIntentos()
  enLinea = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLinea)
  listRawMaterials.mockImplementation(async (_v: string, { search }: { search?: string }) =>
    pagina(search === 'bol' ? [BOLILLO] : [CONCHA, BOLILLO]),
  )
  listRuns.mockResolvedValue(pagina([]))
})
afterEach(() => {
  vi.clearAllMocks()
  onlineManager.setOnline(true)
})

function abrir(qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  const onOpenChange = vi.fn()
  const vista = render(
    <QueryClientProvider client={qc}>
      <RegisterProductionDialog open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  )
  return { onOpenChange, qc, vista }
}
const cantidadDe = (nombre: string) => screen.getByLabelText(`Cantidad de ${nombre}`)
const boton = () => screen.getByRole('button', { name: es.rawMaterials.production.submit })
const p = es.rawMaterials.production

describe('leerCantidad', () => {
  it.each([
    ['', ''],
    ['40', 40],
    ['1.5', 1.5],
    ['0.125', 0.125],
    ['0', null],
    ['-3', null],
    ['1.2345', null],
    ['abc', null],
    ['1000000', null],
  ])('«%s» → %s', (texto, esperado) => expect(leerCantidad(texto)).toBe(esperado))
})

describe('RegisterProductionDialog', () => {
  it('enseña la última producción junto al campo, y manda la que vio con una clave', async () => {
    register.mockResolvedValue(ok({ runId: 'r1', replayed: false }))
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    expect(screen.getByText('Última producción: 40 piezas · 7/12 10:32 · Ana López')).toBeInTheDocument()
    expect(screen.getByText(/Vas a registrar: Concha horneada: 40 piezas \(quedarán cerca de 38 piezas\)/)).toBeInTheDocument()
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0]).toEqual([
      'v1',
      {
        idempotencyKey: expect.stringMatching(/^prod-[0-9a-f-]{36}$/),
        items: [{ rawMaterialId: 'c-concha', quantity: 40, lastSeenProductionRunId: 'r-ultima' }],
      },
    ])
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.registered }))
  })

  it('respuesta perdida: el formulario se queda y «Registrar» otra vez manda la MISMA clave', async () => {
    register.mockRejectedValueOnce({ message: 'Network Error' })
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: p.notConfirmed })))
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(cantidadDe('Concha horneada')).toHaveValue('40')

    register.mockResolvedValueOnce(ok({ runId: 'r1', replayed: true }))
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(register.mock.calls[1][1]).toEqual(register.mock.calls[0][1])
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.alreadyRegistered }))
  })

  it('Codex r5 #1: respuesta perdida, cierra y vuelve a abrir (la lista ya trae la nueva): lo mismo reusa la clave y no suma', async () => {
    register.mockRejectedValueOnce({ message: 'Network Error' })
    const primero = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const clave = register.mock.calls[0][1].idempotencyKey
    primero.vista.unmount()

    listRawMaterials.mockImplementation(async () => pagina([{ ...CONCHA, currentStock: '38', lastProduction: { ...ULTIMA, runId: 'r1' } }]))
    register.mockResolvedValueOnce(ok({ runId: 'r1', replayed: true }))
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(register.mock.calls[1][1].idempotencyKey).toBe(clave)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.alreadyRegistered }))
  })

  it.each([401, 403, 400, 429])(
    'Codex confirmación #1: un %i (llega antes de que el SERVIDOR mire la clave) NO suelta la tanda en duda',
    async status => {
      register.mockRejectedValueOnce({ message: 'Network Error' })
      register.mockRejectedValueOnce({ response: { status, data: { message: 'No se pudo' } } })
      abrir()
      fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
      await userEvent.click(boton())
      await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
      const clave = register.mock.calls[0][1].idempotencyKey
      await waitFor(() => expect(boton()).not.toBeDisabled())
      await userEvent.click(boton())
      await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(boton()).not.toBeDisabled())

      // Ya con permiso, la misma captura sale con la MISMA clave: si la primera sí se guardó, el SERVIDOR dice «ya estaba».
      register.mockResolvedValueOnce(ok({ runId: 'r1', replayed: true }))
      await userEvent.click(boton())
      await waitFor(() => expect(register).toHaveBeenCalledTimes(3))
      expect(register.mock.calls[2][1].idempotencyKey).toBe(clave)
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.alreadyRegistered }))
    },
  )

  it.each([
    [409, 'NOT_PRODUCED_IN_HOUSE', 'Marca «Lo hacemos aquí» en «Concha horneada»'],
    [403, 'FORBIDDEN', 'No tienes permiso'],
  ])(
    'Codex confirmación r2: un %i (%s) no vuelve a pedir la lista: el campo sigue a la vista para vaciarlo',
    async (status, code, message) => {
      register.mockRejectedValueOnce({ response: { status, data: { message, code } } })
      abrir()
      fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
      // Si la lista se volviera a pedir, ya no traería la concha (la desmarcaron) o contestaría el mismo 403.
      listRawMaterials.mockImplementation(async () => pagina([BOLILLO]))
      const antes = listRawMaterials.mock.calls.length
      await userEvent.click(boton())
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: message })))
      expect(listRawMaterials.mock.calls.length).toBe(antes)
      expect(cantidadDe('Concha horneada')).toHaveValue('40')
    },
  )

  it('QA en navegador: sin respuesta, la lista vuelve a preguntar (la «Última producción» no se queda vieja)', async () => {
    register.mockRejectedValueOnce({ message: 'Network Error' })
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    const antes = listRawMaterials.mock.calls.length
    await userEvent.click(boton())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: p.notConfirmed })))
    await waitFor(() => expect(listRawMaterials.mock.calls.length).toBeGreaterThan(antes))
  })

  it('Codex código r3 #1: registrar otra cosa en medio NO borra la clave de la tanda en duda', async () => {
    // Conchas: se pierde la respuesta (el SERVIDOR sí la registró como r1).
    register.mockRejectedValueOnce({ message: 'Network Error' })
    const primero = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const clave = register.mock.calls[0][1].idempotencyKey
    primero.vista.unmount()

    // Bolillos: salen bien.
    register.mockResolvedValueOnce(ok({ runId: 'r2', replayed: false }))
    const segundo = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Bolillo horneado'), { target: { value: '12' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(segundo.onOpenChange).toHaveBeenCalledWith(false))
    segundo.vista.unmount()

    // Las mismas 40 conchas, con la lista ya enseñando r1 como la última: misma clave, el SERVIDOR devuelve lo guardado.
    listRawMaterials.mockImplementation(async () => pagina([{ ...CONCHA, currentStock: '38', lastProduction: { ...ULTIMA, runId: 'r1' } }]))
    register.mockResolvedValueOnce(ok({ runId: 'r1', replayed: true }))
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(3))
    expect(register.mock.calls[2][1]).toEqual(register.mock.calls[0][1])
    expect(register.mock.calls[2][1].idempotencyKey).toBe(clave)
  })

  it('Codex código r3 #1: corregir la cantidad de la tanda en duda manda lo que veía ese envío (el SERVIDOR pregunta)', async () => {
    register.mockRejectedValueOnce({ message: 'Network Error' })
    const primero = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    primero.vista.unmount()

    listRawMaterials.mockImplementation(async () => pagina([{ ...CONCHA, currentStock: '38', lastProduction: { ...ULTIMA, runId: 'r1' } }]))
    register.mockResolvedValueOnce(ok({ runId: 'r9', replayed: false }))
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '45' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    // Lo que veía el envío sin respuesta (r-ultima), no la r1 que trae la lista: si r1 fue ese envío, el SERVIDOR pregunta.
    expect(register.mock.calls[1][1].items).toEqual([{ rawMaterialId: 'c-concha', quantity: 45, lastSeenProductionRunId: 'r-ultima' }])
    expect(register.mock.calls[1][1].idempotencyKey).not.toBe(register.mock.calls[0][1].idempotencyKey)
  })

  it('Codex código r3 #2: mientras el envío no se resuelve no se edita, y «Sí» reenvía ESE envío', async () => {
    let contestar: (e: unknown) => void = () => undefined
    register.mockImplementationOnce(() => new Promise((_, rechazar) => (contestar = rechazar)))
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(cantidadDe('Concha horneada')).toBeDisabled())
    expect(cantidadDe('Bolillo horneado')).toBeDisabled()
    contestar(
      otraTanda([
        {
          rawMaterialId: 'c-concha',
          name: 'Concha horneada',
          unit: 'PIECE',
          lastProductionRunId: 'r-60',
          unseen: [{ runId: 'r-60', quantity: '60', createdAt: '2026-12-07T16:35:00.000Z', createdByName: null, undoneAt: null }],
          moreUnseen: false,
        },
      ]),
    )
    const pregunta = await screen.findByRole('alertdialog')
    // Con la pregunta abierta tampoco se edita.
    expect(cantidadDe('Concha horneada')).toBeDisabled()
    register.mockResolvedValueOnce(ok({ runId: 'r2', replayed: false }))
    await userEvent.click(within(pregunta).getByRole('button', { name: p.anotherBatch.yes }))
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(register.mock.calls[1][1]).toEqual({
      idempotencyKey: register.mock.calls[0][1].idempotencyKey,
      items: [{ rawMaterialId: 'c-concha', quantity: 40, lastSeenProductionRunId: 'r-60' }],
    })
  })

  it('ya hay otra que no vio: pregunta «¿Es otra tanda?» con TODAS; «Sí» reenvía la misma clave aceptando sólo lo enseñado', async () => {
    register.mockRejectedValueOnce(
      otraTanda([
        {
          rawMaterialId: 'c-concha',
          name: 'Concha horneada',
          unit: 'PIECE',
          lastProductionRunId: 'r-60',
          unseen: [
            { runId: 'r-60', quantity: '60', createdAt: '2026-12-07T16:35:00.000Z', createdByName: 'Luis Pérez', undoneAt: null },
            { runId: 'r-40', quantity: '40', createdAt: '2026-12-07T16:32:00.000Z', createdByName: 'Ana López', undoneAt: null },
          ],
          moreUnseen: false,
        },
      ]),
    )
    register.mockResolvedValueOnce(ok({ runId: 'r2', replayed: false }))
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    const pregunta = await screen.findByRole('alertdialog')
    expect(within(pregunta).getByText(p.anotherBatch.title)).toBeInTheDocument()
    expect(within(pregunta).getByText('Concha horneada: 60 piezas · 10:32 · Luis Pérez')).toBeInTheDocument()
    expect(within(pregunta).getByText('Concha horneada: 40 piezas · 10:32 · Ana López')).toBeInTheDocument()
    await userEvent.click(within(pregunta).getByRole('button', { name: p.anotherBatch.yes }))
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(register.mock.calls[1][1]).toEqual({
      idempotencyKey: register.mock.calls[0][1].idempotencyKey,
      items: [{ rawMaterialId: 'c-concha', quantity: 40, lastSeenProductionRunId: 'r-60' }],
    })
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('«No»: no manda nada, lo dice y deja el formulario', async () => {
    register.mockRejectedValueOnce(
      otraTanda([
        { rawMaterialId: 'c-concha', name: 'Concha horneada', unit: 'PIECE', lastProductionRunId: 'r-60', unseen: [], moreUnseen: false },
      ]),
    )
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    const pregunta = await screen.findByRole('alertdialog')
    await userEvent.click(within(pregunta).getByRole('button', { name: p.anotherBatch.no }))
    expect(register).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.anotherBatch.nothingRegistered }))
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('Codex r5 #3: el reintento de una que ya deshicieron lo dice', async () => {
    register.mockResolvedValue(ok({ runId: 'r1', replayed: true, undoneAt: '2026-12-07T16:40:00.000Z', undoneByName: 'Ana López' }))
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Esta producción ya estaba registrada y Ana López la deshizo a las 10:32.' }),
      ),
    )
  })

  it('un rechazo con mensaje del SERVIDOR: el diálogo sigue abierto con lo tecleado', async () => {
    register.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Marca «Lo hacemos aquí» en «Concha horneada»', code: 'NOT_PRODUCED_IN_HOUSE' } },
    })
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/Lo hacemos aquí/) })),
    )
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(cantidadDe('Concha horneada')).toHaveValue('40')
  })

  it('sin red al tocar: no manda y lo dice', async () => {
    enLinea = false
    const { onOpenChange } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    expect(register).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.offline }))
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('doble toque: sale UN registro', async () => {
    let terminar: (v: unknown) => void = () => undefined
    register.mockImplementation(() => new Promise(r => (terminar = r)))
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    fireEvent.click(boton())
    fireEvent.click(boton())
    await waitFor(() => expect(boton()).toBeDisabled())
    terminar(ok({ runId: 'r1', replayed: false }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(register).toHaveBeenCalledTimes(1)
  })

  it('lo capturado se conserva aunque la búsqueda lo saque de la lista', async () => {
    register.mockResolvedValue(ok({ runId: 'r1', replayed: false }))
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '40' } })
    const buscador = screen.getByPlaceholderText(p.search)
    await userEvent.type(buscador, 'bol')
    await waitFor(() => expect(screen.queryByLabelText('Cantidad de Concha horneada')).not.toBeInTheDocument())
    fireEvent.change(cantidadDe('Bolillo horneado'), { target: { value: '12' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0][1].items).toEqual([
      { rawMaterialId: 'c-concha', quantity: 40, lastSeenProductionRunId: 'r-ultima' },
      { rawMaterialId: 'c-bolillo', quantity: 12, lastSeenProductionRunId: null },
    ])
  })

  it('lo visto es lo de cuando se empezó a teclear: si la lista se refresca a media captura, no cambia', async () => {
    register.mockResolvedValue(ok({ runId: 'r1', replayed: false }))
    const { qc } = abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '4' } })
    listRawMaterials.mockImplementation(async () => pagina([{ ...CONCHA, lastProduction: { ...ULTIMA, runId: 'r-de-otro' } }, BOLILLO]))
    await qc.invalidateQueries()
    await waitFor(() => expect(listRawMaterials).toHaveBeenCalledTimes(2))
    fireEvent.change(cantidadDe('Concha horneada'), { target: { value: '40' } })
    await userEvent.click(boton())
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0][1].items[0].lastSeenProductionRunId).toBe('r-ultima')
  })

  it('más de 100 insumos: no deja registrar y lo dice (Codex r2 #5)', async () => {
    const muchos = Array.from({ length: 101 }, (_, i) => ({ ...BOLILLO, id: `c-${i}`, name: `Pieza ${i}` }))
    listRawMaterials.mockResolvedValue(pagina(muchos))
    abrir()
    await screen.findByLabelText('Cantidad de Pieza 0')
    for (const i of muchos) fireEvent.change(cantidadDe(i.name), { target: { value: '1' } })
    expect(boton()).toBeDisabled()
    expect(screen.getByText(p.tooMany)).toBeInTheDocument()
  })

  it('una cantidad inválida no deja registrar y dice por qué', async () => {
    abrir()
    fireEvent.change(await screen.findByLabelText('Cantidad de Concha horneada'), { target: { value: '1.2345' } })
    expect(boton()).toBeDisabled()
    expect(screen.getByText(p.invalidQuantity)).toBeInTheDocument()
  })

  it('sin insumos «Lo hacemos aquí»: explica cómo marcarlos', async () => {
    listRawMaterials.mockResolvedValue(pagina([]))
    abrir()
    expect(await screen.findByText(p.empty)).toBeInTheDocument()
  })

  it('sin red y sin lista todavía: dice «sin conexión», no «no tienes nada marcado»', async () => {
    onlineManager.setOnline(false)
    abrir()
    expect(await screen.findByText(p.listOffline)).toBeInTheDocument()
    expect(screen.queryByText(p.empty)).not.toBeInTheDocument()
  })
})

describe('Últimas producciones y «Deshacer» (founder, 7-dic)', () => {
  const corrida = (cambios: Record<string, unknown> = {}) => ({
    runId: 'r1',
    createdAt: '2026-12-07T16:32:00.000Z',
    createdByName: 'Ana López',
    undoneAt: null,
    undoneByName: null,
    items: [{ rawMaterialId: 'c-concha', name: 'Concha horneada', unit: 'PIECE', quantity: '40' }],
    ...cambios,
  })
  /** El historial ya cargado (la sección aparece desde el giro). */
  const historialCargado = async () => {
    const h = await screen.findByTestId('production-runs')
    await within(h).findByText('Concha horneada: 40 piezas')
    return h
  }

  it('confirma antes, deshace UNA vez y lo dice', async () => {
    listRuns.mockResolvedValue(pagina([corrida()]))
    undo.mockResolvedValue(ok({ runId: 'r1', alreadyUndone: false }))
    abrir()
    const historial = await historialCargado()
    expect(within(historial).getByText('Concha horneada: 40 piezas')).toBeInTheDocument()
    await userEvent.click(within(historial).getByRole('button', { name: p.runs.undo }))
    const confirmar = await screen.findByRole('alertdialog')
    expect(within(confirmar).getByText(/Se quitarán Concha horneada: 40 piezas/)).toBeInTheDocument()
    expect(within(confirmar).getByText(/puede quedar en negativo/)).toBeInTheDocument()
    await userEvent.click(within(confirmar).getByRole('button', { name: p.runs.confirmUndo }))
    await waitFor(() => expect(undo).toHaveBeenCalledWith('v1', 'r1'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.runs.undone })))
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('una deshecha dice quién y cuándo, y no ofrece «Deshacer»', async () => {
    listRuns.mockResolvedValue(pagina([corrida({ undoneAt: '2026-12-07T16:40:00.000Z', undoneByName: 'Luis Pérez' })]))
    abrir()
    const historial = await historialCargado()
    expect(within(historial).getByText('Deshecha por Luis Pérez · 7/12 10:32')).toBeInTheDocument()
    expect(within(historial).queryByRole('button', { name: p.runs.undo })).not.toBeInTheDocument()
  })

  it('si otra pestaña ya la deshizo: «ya estaba deshecha», sin error', async () => {
    listRuns.mockResolvedValue(pagina([corrida()]))
    undo.mockResolvedValue(ok({ runId: 'r1', alreadyUndone: true }))
    abrir()
    const historial = await historialCargado()
    await userEvent.click(within(historial).getByRole('button', { name: p.runs.undo }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: p.runs.confirmUndo }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: p.runs.alreadyUndone })))
  })

  it('QA en navegador: doble clic en «Sí, deshacer» manda UNA petición', async () => {
    listRuns.mockResolvedValue(pagina([corrida()]))
    let terminar: (v: unknown) => void = () => undefined
    undo.mockImplementation(() => new Promise(r => (terminar = r)))
    abrir()
    const historial = await historialCargado()
    await userEvent.click(within(historial).getByRole('button', { name: p.runs.undo }))
    const si = within(await screen.findByRole('alertdialog')).getByRole('button', { name: p.runs.confirmUndo })
    fireEvent.click(si)
    fireEvent.click(si)
    await waitFor(() => expect(undo).toHaveBeenCalled())
    terminar(ok({ runId: 'r1', alreadyUndone: false }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('Codex código r3 #6: si parte de la tanda ya había caducado, lo dice al terminar', async () => {
    listRuns.mockResolvedValue(pagina([corrida()]))
    undo.mockResolvedValue(
      ok({
        runId: 'r1',
        alreadyUndone: false,
        items: [{ rawMaterialId: 'c-concha', name: 'Concha horneada', unit: 'PIECE', quantity: '40', alreadyExpired: '10' }],
      }),
    )
    abrir()
    const historial = await historialCargado()
    await userEvent.click(within(historial).getByRole('button', { name: p.runs.undo }))
    const confirmar = await screen.findByRole('alertdialog')
    expect(within(confirmar).getByText(/lo que de esta tanda ya caducó no se vuelve a quitar/)).toBeInTheDocument()
    await userEvent.click(within(confirmar).getByRole('button', { name: p.runs.confirmUndo }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: p.runs.undone,
          description: 'De «Concha horneada», 10 piezas ya habían caducado y no se volvieron a quitar.',
        }),
      ),
    )
  })

  it('Codex código r3 #7: sin red no se queda en pausa con los botones apagados; falla y se puede cerrar', async () => {
    listRuns.mockResolvedValue(pagina([corrida()]))
    undo.mockRejectedValue({ message: 'Network Error' })
    abrir()
    const historial = await historialCargado()
    onlineManager.setOnline(false)
    await userEvent.click(within(historial).getByRole('button', { name: p.runs.undo }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: p.runs.confirmUndo }))
    await waitFor(() => expect(undo).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: p.runs.undoFailed })))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('Codex código r3 #8: deshacer una tanda de muchos insumos refresca las listas una vez, no una por insumo', async () => {
    const muchos = Array.from({ length: 30 }, (_, n) => ({ rawMaterialId: `c-${n}`, name: `Pieza ${n}`, unit: 'PIECE', quantity: '1' }))
    listRuns.mockResolvedValue(pagina([corrida({ items: muchos })]))
    undo.mockResolvedValue(ok({ runId: 'r1', alreadyUndone: false }))
    const { qc } = abrir()
    const historial = await screen.findByTestId('production-runs')
    await within(historial).findByText(/Pieza 0: 1 piezas/)
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    await userEvent.click(within(historial).getByRole('button', { name: p.runs.undo }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: p.runs.confirmUndo }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    const deLista = invalidar.mock.calls.filter(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(['rawMaterials', 'v1']))
    expect(deLista).toHaveLength(1)
  })

  it('un rechazo (piezas retenidas): dice el mensaje del SERVIDOR', async () => {
    listRuns.mockResolvedValue(pagina([corrida()]))
    undo.mockRejectedValue({
      response: { status: 409, data: { message: 'Las piezas … están retenidas.', code: 'PRODUCTION_BATCH_QUARANTINED' } },
    })
    abrir()
    const historial = await historialCargado()
    await userEvent.click(within(historial).getByRole('button', { name: p.runs.undo }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: p.runs.confirmUndo }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Las piezas … están retenidas.' })))
  })
})
