import { useEffect, useState } from 'react'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { getLast7Days, getToday } from '@/utils/datetime'
import { useReportesAvanzados } from '@/hooks/use-reportes-avanzados'

/**
 * El periodo de un reporte que en el plan Gratis sólo contesta el día de hoy (el Resumen de ventas y Formas de pago, que lee el mismo).
 * Con Reportes avanzados: los últimos 7 días y el que elija la persona. Sin ellos: hoy, aunque se haya guardado otro.
 *
 * «Hoy» sigue al reloj del negocio (D15.1): con el panel abierto al pasar el corte seguía pidiendo el día anterior y el SERVIDOR lo
 * rechazaba («El histórico requiere Pro») hasta recargar. Se revisa cada minuto y al volver a la pestaña.
 * `alFallar`: mientras no se sabe el plan se piden los 7 días; si el SERVIDOR contesta que no vienen en su plan, pasa a hoy (ver
 * `useReportesAvanzados`).
 * hz:117e7d39:D6: es el día de negocio (4:00 a. m. a 4:00 a. m.): a la 1:30 todavía es el de ayer.
 */
export function useRangoDeReporte(venueTimezone: string) {
  const { abierto, alFallar } = useReportesAvanzados()
  const [hoy, setHoy] = useState(() => getToday(venueTimezone, HORA_DE_CORTE))
  useEffect(() => {
    const revisar = () =>
      setHoy(prev => {
        const nuevo = getToday(venueTimezone, HORA_DE_CORTE)
        return nuevo.from.getTime() === prev.from.getTime() && nuevo.to.getTime() === prev.to.getTime() ? prev : nuevo
      })
    revisar()
    const id = window.setInterval(revisar, 60_000)
    window.addEventListener('focus', revisar)
    document.addEventListener('visibilitychange', revisar)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('focus', revisar)
      document.removeEventListener('visibilitychange', revisar)
    }
  }, [venueTimezone])

  const [elegido, setDateRange] = useState<{ from: Date; to: Date }>(() => getLast7Days(venueTimezone, HORA_DE_CORTE))
  return { hasAccess: abierto, alFallar, dateRange: abierto ? elegido : hoy, setDateRange }
}
