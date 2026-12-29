import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import es from '@/locales/es/floorPlan.json'

const mockPut = vi.fn()
const mockCan = vi.fn()
vi.mock('@/api', () => ({ default: { put: (...a: unknown[]) => mockPut(...a) } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: mockCan }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key.split('.').reduce<any>((o, k) => o?.[k], es) ?? key,
  }),
}))

import { TableTimeColorsSetting } from './TableTimeColorsSetting'

const URL = '/api/v1/dashboard/venues/v1/floor-plan/time-colors'
const stored = { enabled: true, orangeMinutes: 45, redMinutes: 90, revision: 4 }
const NO_GUARDADO = 'No se pudo confirmar si se guardó. Recarga la página para verlo.'

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const view = render(
    <QueryClientProvider client={qc}>
      <TableTimeColorsSetting venueId="v1" stored={stored} />
    </QueryClientProvider>,
  )
  return { qc, ...view }
}
const orange = () => screen.getByLabelText('Naranja después de') as HTMLInputElement
const red = () => screen.getByLabelText('Rojo después de') as HTMLInputElement
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
const type = (el: HTMLInputElement, v: string) => fireEvent.change(el, { target: { value: v } })

describe('TableTimeColorsSetting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCan.mockImplementation((p: string) => p === 'tables:configure')
    mockPut.mockImplementation(async (_u: string, body: any) => ({
      data: { success: true, data: { ...body, revision: body.revision + 1 } },
    }))
  })

  it('muestra 45 y 90 y los textos fijos', () => {
    setup()
    expect(orange().value).toBe('45')
    expect(red().value).toBe('90')
    expect(screen.getByText('Colores por tiempo')).toBeInTheDocument()
    expect(screen.getByText(/se pone naranja y luego roja/)).toBeInTheDocument()
  })

  it('rojo <= naranja: error en pantalla y no llama a put', () => {
    setup()
    type(red(), '40')
    save()
    expect(screen.getByText('El rojo debe ser mayor que el naranja')).toBeInTheDocument()
    expect(mockPut).not.toHaveBeenCalled()
  })

  it.each([
    ['0', '90'],
    ['721', '900'],
    ['30.5', '90'],
    ['', '90'],
    ['30', '1441'],
    ['30', '60.5'],
  ])('minutos fuera de rango o no enteros (%s, %s): muestra los límites y no llama a put', (o, r) => {
    setup()
    type(orange(), o)
    type(red(), r)
    save()
    expect(screen.getByText(es.timeColors.limits)).toBeInTheDocument()
    expect(screen.queryByText('El rojo debe ser mayor que el naranja')).toBeNull()
    expect(mockPut).not.toHaveBeenCalled()
  })

  it('«Guardado» se quita en cuanto se edita un campo', async () => {
    setup()
    save()
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
    type(orange(), '31')
    expect(screen.queryByText('Guardado')).toBeNull()
  })

  it('guarda los tres valores con la revisión leída y repetible:false', async () => {
    setup()
    type(orange(), '30')
    type(red(), '60')
    save()
    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith(URL, { enabled: true, orangeMinutes: 30, redMinutes: 60, revision: 4 }, { repetible: false }),
    )
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
  })

  it('apagar manda enabled:false con los minutos guardados', async () => {
    setup()
    fireEvent.click(screen.getByRole('switch'))
    save()
    await waitFor(() =>
      expect(mockPut).toHaveBeenCalledWith(URL, { enabled: false, orangeMinutes: 45, redMinutes: 90, revision: 4 }, { repetible: false }),
    )
  })

  it('409 dice que alguien más cambió los colores', async () => {
    mockPut.mockRejectedValue({ response: { status: 409 } })
    setup()
    save()
    expect(await screen.findByText('Alguien más cambió los colores. Recarga la página.')).toBeInTheDocument()
  })

  // La segunda es como llega desde que el panel averigua solo si se guardó (hz:dffff673:D9).
  it.each([
    new Error('Network Error'),
    { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } } },
  ])('error de red: no confirma y nunca dice Guardado', async error => {
    mockPut.mockRejectedValue(error)
    setup()
    save()
    expect(await screen.findByText(NO_GUARDADO)).toBeInTheDocument()
    expect(screen.queryByText('Guardado')).toBeNull()
  })

  it('200 sin data o 404: «No se pudo guardar…» y no Guardado', async () => {
    mockPut.mockResolvedValueOnce({ data: { success: true } })
    setup()
    save()
    expect(await screen.findByText('No se pudo guardar. Intenta de nuevo.')).toBeInTheDocument()
    mockPut.mockRejectedValueOnce({ response: { status: 404 } })
    save()
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('No se pudo guardar. Intenta de nuevo.')).toBeInTheDocument()
    expect(screen.queryByText('Guardado')).toBeNull()
  })

  it('publicar el plano (escribir su llave) no borra la tarjeta', () => {
    const { qc } = setup()
    qc.setQueryData(['floor-plan', 'v1'], { areas: [] })
    expect(orange().value).toBe('45')
  })

  it('sin tables:configure todo queda deshabilitado', () => {
    mockCan.mockReturnValue(false)
    setup()
    expect(orange()).toBeDisabled()
    expect(red()).toBeDisabled()
    expect(screen.getByRole('switch')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })
  it('Codex código r1 #2: si llega otra revisión mientras edita, guarda con la revisión de su borrador (el servidor dará 409)', async () => {
    const { qc, rerender } = setup()
    type(orange(), '30')
    rerender(
      <QueryClientProvider client={qc}>
        <TableTimeColorsSetting venueId="v1" stored={{ ...stored, revision: 5 }} />
      </QueryClientProvider>,
    )
    expect(orange().value).toBe('30')
    save()
    await waitFor(() => expect(mockPut).toHaveBeenCalled())
    expect(mockPut.mock.calls[0][1]).toMatchObject({ orangeMinutes: 30, revision: 4 })
  })

  it('Codex código r1 #1: una lectura vieja que termina después de «Guardado» no regresa los minutos anteriores', async () => {
    const { qc } = setup()
    const key = ['floor-plan-time-colors', 'v1']
    void qc.fetchQuery({ queryKey: key, queryFn: () => new Promise(res => setTimeout(() => res(stored), 80)) }).catch(() => {})
    type(orange(), '30')
    type(red(), '60')
    save()
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
    await new Promise(r => setTimeout(r, 150))
    expect(qc.getQueryData(key)).toMatchObject({ orangeMinutes: 30, redMinutes: 60, revision: 5 })
  })

  it('tras guardar sin cambiar nada, el siguiente guardado usa la revisión nueva', async () => {
    setup()
    save()
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
    save()
    await waitFor(() => expect(mockPut).toHaveBeenCalledTimes(2))
    expect(mockPut.mock.calls[1][1]).toMatchObject({ revision: 5 })
  })
  it('Codex código r2: tras «Guardado» vuelve a leer del servidor (si otro guardó después, se ve lo vigente)', async () => {
    const { qc } = setup()
    const spy = vi.spyOn(qc, 'invalidateQueries')
    save()
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['floor-plan-time-colors', 'v1'] }))
  })
  it('doble clic en «Guardar» manda un solo guardado (QA en la D3 con red lenta: el segundo daba un 409 falso)', async () => {
    setup()
    const b = screen.getByRole('button', { name: 'Guardar' })
    fireEvent.click(b)
    fireEvent.click(b)
    expect(await screen.findByText('Guardado')).toBeInTheDocument()
    expect(mockPut).toHaveBeenCalledTimes(1)
  })
})
