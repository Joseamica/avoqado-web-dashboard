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
      <OvertimeApprovalDialog
        venueId="venue-1"
        startDate="2026-08-24"
        endDate="2026-08-30"
        persona={persona}
        onClose={() => {}}
      />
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
    pintar([
      diaDelReporte({ date: '2026-08-24' }),
      diaDelReporte({ date: '2026-08-25', staffVenueId: 'sv2', name: 'Beto' }),
    ])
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
        <OvertimeApprovalDialog
          venueId="venue-1"
          startDate="2026-08-24"
          endDate="2026-08-30"
          persona={PERSONA}
          onClose={() => {}}
        />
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
    const FALLO = 'payroll.overtime.approve.failed'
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

    /** Como la usa la pantalla de Nómina: se cierra con su botón y se abre a quien toque. */
    function abrir(...dias: any[]) {
      elServidorTiene(...dias)
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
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
      approveOvertime.mockImplementationOnce(
        () => new Promise((si, no) => (contestar = { bien: () => si({} as any), mal: no })) as any,
      )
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

    it('🔴 cerrar y reabrir con el envío en camino no deja mandar otro', async () => {
      const envio = pendiente()
      const ventana = abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      ventana.cerrar()
      ventana.ver(PERSONA)
      const boton = await screen.findByText(GUARDANDO)
      expect(boton).toBeDisabled()
      fireEvent.click(boton)
      expect(approveOvertime).toHaveBeenCalledTimes(1)
      // Y si ese envío falla, su aviso sí le toca: es de esta persona.
      await envio.contestar(http(500))
      expect(screen.getByRole('alert')).toHaveTextContent(FALLO)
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
      ['el reenvío de la red contestó 409', http(409)],
      ['un intermediario contestó 502', http(502)],
    ])('🔴 si SÍ quedó autorizada (%s), enseña lo autorizado y no un error', async (_caso, error) => {
      const envio = pendiente()
      abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      elServidorTiene(deAna(autorizada))
      await envio.contestar(error)
      expect(screen.getByText(/payroll.overtime.approve.current/)).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(screen.getByText(CAMBIAR)).toBeEnabled()
    })

    it('🔴 no dice que falló mientras no sepa si quedó', async () => {
      const envio = pendiente()
      abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      let leer!: (r: any) => void
      getReport.mockReturnValue(new Promise(r => (leer = r)) as any)
      await envio.contestar(sinRespuesta)
      expect(screen.queryByRole('alert')).toBeNull()
      expect(screen.getByText(GUARDANDO)).toBeDisabled()
      await act(async () => {
        leer({ rows: [deAna()] })
        await new Promise(r => setTimeout(r, 30))
      })
      expect(screen.getByRole('alert')).toHaveTextContent(FALLO)
      expect(screen.getByText(AUTORIZAR)).toBeEnabled()
    })

    it.each([
      ['otra persona autorizó lo mismo, sobre una jornada ya cambiada', http(409), { ...autorizada, overtimeFingerprint: 'h2' }],
      ['otra persona autorizó otros minutos', http(409), { ...autorizada, overtimeApprovedMinutes: 60 }],
      ['se cambió la checada mientras el envío fallaba', http(500), { overtimeFingerprint: 'h2', overtimeMinutes: 180 }],
    ])('🔴 %s: lo avisa y no deja firmar hasta cerrar y abrir', async (_caso, error, ahora) => {
      const envio = pendiente()
      const ventana = abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      elServidorTiene(deAna(ahora))
      await envio.contestar(error)
      expect(screen.getByRole('alert')).toHaveTextContent(CONFLICTO)
      const boton = screen.getByText(/approve\.(action|change)$/)
      expect(boton).toBeDisabled()

      ventana.cerrar()
      ventana.ver(PERSONA)
      expect(await screen.findByText(/approve\.(action|change)$/)).toBeEnabled()
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('🔴 un rechazo claro (403) se dice aunque otra persona haya autorizado lo mismo', async () => {
      const envio = pendiente()
      abrir(deAna())
      fireEvent.click(await screen.findByText(AUTORIZAR))
      elServidorTiene(deAna(autorizada))
      await envio.contestar(http(403))
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('sin persona no se pide nada', () => {
    pintar([diaDelReporte()], null)
    expect(getReport).not.toHaveBeenCalled()
  })
})
