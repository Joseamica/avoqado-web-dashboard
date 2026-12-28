/**
 * El panel de autorizar horas extra, RENDERIZADO.
 *
 * 🔴 Existe por la misma lección que el Tooltip: un componente de overlay puede compilar y
 * reventar al montarse, y una llave de i18n sin traducción se pinta cruda. Sólo se ve
 * montándolo de verdad.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OvertimeApprovalDialog } from '@/pages/Attendance/OvertimeApprovalDialog'
import { attendanceService } from '@/services/attendance.service'

vi.mock('@/services/attendance.service', () => ({
  attendanceService: { getReport: vi.fn(), approveOvertime: vi.fn() },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatCalendarDate: (d: string) => `cal:${d}` }),
}))

const getReport = vi.mocked(attendanceService.getReport)
const approveOvertime = vi.mocked(attendanceService.approveOvertime)

const PERSONA = { staffVenueId: 'sv1', name: 'Ana Martínez' } as any

function diaDelReporte(over: Partial<any> = {}): any {
  return {
    staffId: 's1',
    staffVenueId: 'sv1',
    name: 'Ana Martínez',
    date: '2026-08-24',
    expectedStart: '09:00',
    expectedEnd: '17:00',
    clockInTime: null,
    clockOutTime: null,
    status: 'ON_TIME',
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    overtimeMinutes: 120,
    overtimeApprovedMinutes: null,
    ...over,
  }
}

function pintar(dias: any[], persona: any = PERSONA) {
  getReport.mockResolvedValue({ rows: dias, graceMinutes: 10, timezone: 'America/Mexico_City' } as any)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <OvertimeApprovalDialog venueId="venue-1" startDate="2026-08-24" endDate="2026-08-30" persona={persona} onClose={() => {}} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  approveOvertime.mockResolvedValue({} as any)
})

describe('OvertimeApprovalDialog', () => {
  it('se monta y lista los días con horas extra', async () => {
    pintar([diaDelReporte()])
    expect(await screen.findByText('cal:2026-08-24')).toBeInTheDocument()
    expect(screen.getByText(/payroll.overtime.approve.measured/)).toBeInTheDocument()
  })

  it('🔴 sólo muestra los días de ESA persona', async () => {
    pintar([diaDelReporte({ date: '2026-08-24' }), diaDelReporte({ date: '2026-08-25', staffVenueId: 'sv2', name: 'Beto' })])
    expect(await screen.findByText('cal:2026-08-24')).toBeInTheDocument()
    expect(screen.queryByText('cal:2026-08-25')).toBeNull()
  })

  it('los días SIN horas extra no aparecen', async () => {
    pintar([diaDelReporte({ overtimeMinutes: 0 })])
    expect(await screen.findByText('payroll.overtime.approve.empty')).toBeInTheDocument()
  })

  it('🔴 el campo viene prellenado con lo MEDIDO — obligar a teclearlo empuja a aprobar sin mirar', async () => {
    pintar([diaDelReporte({ overtimeMinutes: 120 })])
    const campo = (await screen.findByLabelText('payroll.overtime.approve.minutesLabel')) as HTMLInputElement
    expect(campo.value).toBe('120')
  })

  it('un día ya autorizado se prellena con lo AUTORIZADO, no con lo medido', async () => {
    pintar([diaDelReporte({ overtimeMinutes: 120, overtimeApprovedMinutes: 60 })])
    const campo = (await screen.findByLabelText('payroll.overtime.approve.minutesLabel')) as HTMLInputElement
    expect(campo.value).toBe('60')
  })

  it('autorizar manda los minutos y el día', async () => {
    pintar([diaDelReporte({ overtimeMinutes: 120 })])
    fireEvent.click(await screen.findByText('payroll.overtime.approve.action'))
    await waitFor(() =>
      expect(approveOvertime).toHaveBeenCalledWith('venue-1', 'sv1', {
        date: '2026-08-24',
        minutesApproved: 120,
      }),
    )
  })

  it('autorizar MENOS de lo medido se permite (parcial)', async () => {
    pintar([diaDelReporte({ overtimeMinutes: 120 })])
    const campo = await screen.findByLabelText('payroll.overtime.approve.minutesLabel')
    fireEvent.change(campo, { target: { value: '60' } })
    fireEvent.click(screen.getByText('payroll.overtime.approve.action'))
    await waitFor(() =>
      expect(approveOvertime).toHaveBeenCalledWith('venue-1', 'sv1', {
        date: '2026-08-24',
        minutesApproved: 60,
      }),
    )
  })

  it('🔴 autorizar MÁS de lo medido se rechaza sin hacer el viaje al servidor', async () => {
    pintar([diaDelReporte({ overtimeMinutes: 120 })])
    const campo = await screen.findByLabelText('payroll.overtime.approve.minutesLabel')
    fireEvent.change(campo, { target: { value: '999' } })
    fireEvent.click(screen.getByText('payroll.overtime.approve.action'))
    expect(approveOvertime).not.toHaveBeenCalled()
    expect(screen.getByText('payroll.overtime.approve.tooMuch')).toBeInTheDocument()
  })

  it('autorizar CERO (negar) sí se manda', async () => {
    pintar([diaDelReporte({ overtimeMinutes: 120 })])
    const campo = await screen.findByLabelText('payroll.overtime.approve.minutesLabel')
    fireEvent.change(campo, { target: { value: '0' } })
    fireEvent.click(screen.getByText('payroll.overtime.approve.action'))
    await waitFor(() =>
      expect(approveOvertime).toHaveBeenCalledWith('venue-1', 'sv1', {
        date: '2026-08-24',
        minutesApproved: 0,
      }),
    )
  })

  it('🔴 un error del reporte se DICE, no se ve como "no hay horas extra"', async () => {
    getReport.mockRejectedValue(new Error('boom'))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <OvertimeApprovalDialog venueId="venue-1" startDate="2026-08-24" endDate="2026-08-30" persona={PERSONA} onClose={() => {}} />
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('loadError.title')
    expect(screen.queryByText('payroll.overtime.approve.empty')).toBeNull()
  })

  // El campo decía 15 y «Cambiar» mandaba los 30 del reloj; vacío o a medio escribir, igual.
  it('🔴 «Cambiar» sin tocar el campo manda lo que se ve, no todo lo que marcó el reloj', async () => {
    pintar([diaDelReporte({ overtimeApprovedMinutes: 60, overtimeApprovedUpdatedAt: '2026-08-31T10:00:00.000Z' })])
    expect(await screen.findByLabelText('payroll.overtime.approve.minutesLabel')).toHaveValue(60)
    fireEvent.click(screen.getByText('payroll.overtime.approve.change'))
    await waitFor(() => expect(approveOvertime).toHaveBeenCalledTimes(1))
    expect(approveOvertime.mock.calls[0][2]).toMatchObject({ minutesApproved: 60 })
  })

  it('🔴 con el campo vacío no autoriza nada: pide los minutos', async () => {
    pintar([diaDelReporte()])
    fireEvent.change(await screen.findByLabelText('payroll.overtime.approve.minutesLabel'), { target: { value: '' } })
    fireEvent.click(screen.getByText('payroll.overtime.approve.action'))
    expect(await screen.findByText('payroll.overtime.approve.invalid')).toBeInTheDocument()
    expect(approveOvertime).not.toHaveBeenCalled()
  })

  // hz:0e225ce4:D3 · el aviso de un error se quedaba pegado: salía al reabrir y también a la siguiente persona.
  describe('el aviso de un error es de ESE intento', () => {
    const AUTORIZAR = 'payroll.overtime.approve.action'
    const CAMBIAR = 'payroll.overtime.approve.change'
    const CONFLICTO = 'payroll.overtime.approve.conflict'
    const SIN_RESPUESTA = 'payroll.overtime.approve.unconfirmed'
    const MINUTOS = 'payroll.overtime.approve.minutesLabel'
    const GUARDANDO = 'common:saving'
    const BETO = { staffVenueId: 'sv2', name: 'Beto' } as any
    const ANA = { overtimeApprovedUpdatedAt: null, overtimeFingerprint: 'h1' }
    const deAna = (over: Partial<any> = {}) => diaDelReporte({ ...ANA, ...over })
    const deBeto = diaDelReporte({ ...ANA, staffVenueId: 'sv2', name: 'Beto', date: '2026-08-25' })
    const autorizada = { overtimeApprovedMinutes: 120, overtimeApprovedUpdatedAt: '2026-08-31T10:00:00.000Z' }
    const http = (status: number) => Object.assign(new Error(String(status)), { response: { status } })
    const sinRespuesta = new Error('Network Error')
    const elServidorTiene = (...dias: any[]) =>
      getReport.mockResolvedValue({ rows: dias, graceMinutes: 10, timezone: 'America/Mexico_City' } as any)

    let cliente: QueryClient
    /** Como la usa la pantalla de Nómina: se cierra con su botón y se abre a quien toque. */
    function abrir(...dias: any[]) {
      elServidorTiene(...dias)
      const client = (cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } }))
      let poner!: (persona: any) => void
      function Pantalla() {
        const [persona, setPersona] = useState<any>(PERSONA)
        poner = setPersona
        return (
          <OvertimeApprovalDialog
            venueId="venue-1"
            startDate="2026-08-24"
            endDate="2026-08-30"
            persona={persona}
            onClose={() => setPersona(null)}
          />
        )
      }
      render(
        <QueryClientProvider client={client}>
          <Pantalla />
        </QueryClientProvider>,
      )
      return {
        cerrar: () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }),
        ver: (persona: any) => act(() => poner(persona)),
      }
    }

    /** Un PUT que se contesta cuando la prueba dice. */
    function pendiente() {
      let contestar!: { bien: () => void; mal: (e: unknown) => void }
      approveOvertime.mockImplementationOnce(() => new Promise((si, no) => (contestar = { bien: () => si({} as any), mal: no })) as any)
      return {
        contestar: async (error?: unknown) => {
          await waitFor(() => expect(contestar).toBeDefined())
          await act(async () => {
            if (error) contestar.mal(error)
            else contestar.bien()
            await new Promise(r => setTimeout(r, 30))
          })
        },
      }
    }

    it('🔴 no le sale a la siguiente persona ni al volver a abrir a la misma', async () => {
      approveOvertime.mockRejectedValue(http(409))
      const ventana = abrir(deAna(), deBeto)
      fireEvent.click(await screen.findByText(AUTORIZAR))
      expect(await screen.findByText(CONFLICTO)).toBeInTheDocument()

      ventana.cerrar()
      ventana.ver(BETO)
      expect(await screen.findByText('cal:2026-08-25')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()

      ventana.cerrar()
      ventana.ver(PERSONA)
      expect(await screen.findByText('cal:2026-08-24')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(screen.getByText(AUTORIZAR)).toBeEnabled()
    })

    it('🔴 cerrar y reabrir con el envío en camino no deja mandar otro; su aviso no espera a quien reabre', async () => {
      const envio = pendiente()
      const ventana = abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      ventana.cerrar()
      ventana.ver(PERSONA)
      const boton = await screen.findByText(GUARDANDO)
      expect(boton).toBeDisabled()
      fireEvent.click(boton)
      expect(approveOvertime).toHaveBeenCalledTimes(1)
      await envio.contestar(http(409))
      expect(screen.queryByRole('alert')).toBeNull()
      expect(screen.getByText(AUTORIZAR)).toBeEnabled()
    })

    it('🔴 con un envío en camino tampoco se autoriza a otra persona, y su error no le sale a ella', async () => {
      const envio = pendiente()
      const ventana = abrir(deAna(), deBeto)
      fireEvent.click(await screen.findByText(AUTORIZAR))
      ventana.cerrar()
      ventana.ver(BETO)
      expect(await screen.findByText(AUTORIZAR)).toBeDisabled()
      await envio.contestar(http(500))
      expect(screen.queryByRole('alert')).toBeNull()
      expect(screen.getByText(AUTORIZAR)).toBeEnabled()
    })

    it.each([
      ['se perdió la respuesta', sinRespuesta],
      ['un intermediario contestó 502', http(502)],
    ])('🔴 si no se sabe si quedó (%s) lo dice, y repetir manda EXACTAMENTE lo mismo aunque el reporte ya cambió', async (_c, error) => {
      const envio = pendiente()
      abrir(deAna())
      fireEvent.change(await screen.findByLabelText(MINUTOS), { target: { value: '15' } })
      fireEvent.click(screen.getByText(AUTORIZAR))
      elServidorTiene(deAna({ ...autorizada, overtimeApprovedMinutes: 15 }))
      await envio.contestar(error)
      expect(screen.getByRole('alert')).toHaveTextContent(SIN_RESPUESTA)

      approveOvertime.mockResolvedValueOnce({ minutesApproved: 15, updatedAt: autorizada.overtimeApprovedUpdatedAt } as any)
      fireEvent.click(await screen.findByText(CAMBIAR))
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
      expect(approveOvertime.mock.calls[1]).toEqual(approveOvertime.mock.calls[0])
      expect(approveOvertime.mock.calls[1][2]).toEqual({ date: '2026-08-24', minutesApproved: 15, expectedSourceFingerprint: 'h1' })
    })

    it('🔴 un 409 lo avisa y no deja firmar hasta cerrar y abrir, aunque otra persona haya autorizado los mismos minutos', async () => {
      const envio = pendiente()
      const ventana = abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      elServidorTiene(deAna(autorizada))
      await envio.contestar(http(409))
      expect(screen.getByRole('alert')).toHaveTextContent(CONFLICTO)
      expect(await screen.findByText(CAMBIAR)).toBeDisabled()

      ventana.cerrar()
      ventana.ver(PERSONA)
      expect(await screen.findByText(CAMBIAR)).toBeEnabled()
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('🔴 un día ya tecleado se firma con la jornada que se veía, aunque el reporte se refresque por otro día', async () => {
      const martes = deAna({ date: '2026-08-25' })
      const envio = pendiente()
      abrir(deAna(), martes)
      const campos = await screen.findAllByLabelText(MINUTOS)
      fireEvent.change(campos[1], { target: { value: '15' } })
      fireEvent.click(screen.getAllByText(AUTORIZAR)[0])
      elServidorTiene(deAna(), { ...martes, overtimeFingerprint: 'h2' }) // corrigieron la checada del martes
      await envio.contestar(http(500))
      fireEvent.click(screen.getAllByText(AUTORIZAR)[1])
      await waitFor(() => expect(approveOvertime).toHaveBeenCalledTimes(2))
      expect(approveOvertime.mock.calls[1][2]).toMatchObject({ date: '2026-08-25', expectedSourceFingerprint: 'h1' })
    })

    it('🔴 un reporte que no contesta no tapa la respuesta: el rechazo sale, y lo guardado se pinta con su revisión', async () => {
      const envio = pendiente()
      abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      getReport.mockReturnValue(new Promise(() => {}) as any)
      await envio.contestar(Object.assign(http(403), { response: { status: 403, data: { message: 'No puedes autorizar las tuyas' } } }))
      expect(screen.getByRole('alert')).toHaveTextContent('No puedes autorizar las tuyas')

      const REVISION = '2026-08-31T11:00:00.000Z'
      approveOvertime.mockResolvedValue({ minutesApproved: 120, updatedAt: REVISION } as any)
      fireEvent.click(screen.getByText(AUTORIZAR))
      fireEvent.click(await screen.findByText(CAMBIAR))
      await waitFor(() => expect(approveOvertime).toHaveBeenCalledTimes(3))
      expect(approveOvertime.mock.calls[2][2]).toMatchObject({ minutesApproved: 120, expectedUpdatedAt: REVISION })
    })

    it.each([
      ['corrigieron la checada', { overtimeMinutes: 10, overtimeFingerprint: 'h2' }],
      ['otra persona ya la negó', { overtimeApprovedMinutes: 0, overtimeApprovedUpdatedAt: '2026-08-31T12:00:00.000Z' }],
    ])('🔴 una respuesta que llega tarde no pinta como autorizado lo que ya cambió: %s', async (_c, ahora) => {
      let bien!: (v: unknown) => void
      approveOvertime.mockImplementationOnce(() => new Promise(si => (bien = si)) as any)
      abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      await waitFor(() => expect(bien).toBeDefined())
      elServidorTiene(deAna(ahora))
      await act(async () => {
        await cliente.refetchQueries()
      })
      getReport.mockReturnValue(new Promise(() => {}) as any) // la siguiente lectura no contesta: lo que se vea es lo que quedó pintado
      await act(async () => {
        bien({ minutesApproved: 120, updatedAt: '2026-08-31T10:00:00.000Z' })
        await new Promise(r => setTimeout(r, 30))
      })
      expect(screen.getByLabelText(MINUTOS)).toHaveValue('overtimeApprovedMinutes' in ahora ? 0 : 10)
    })
  })

  it('sin persona no se pide nada', () => {
    pintar([diaDelReporte()], null)
    expect(getReport).not.toHaveBeenCalled()
  })
})
