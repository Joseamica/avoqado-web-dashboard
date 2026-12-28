import { useEffect, useMemo, useState } from 'react'
import { diasEnteros, fechaDelNegocio } from '@/components/fechasDelSelector'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'

/**
 * El periodo con que abren Historial de ventas y Transacciones: los últimos 12 meses en días de negocio (de las 4:00 a las 3:59:59.999,
 * hz:117e7d39:D6), hasta el final de HOY. Avanza solo cuando empieza otro día de negocio: con la pantalla abierta desde ayer, el periodo
 * terminaba ayer y las ventas de hoy no salían hasta recargar (hz:15ec4b14:D3).
 */
export function useUltimos12Meses(zona: string): { from: Date; to: Date } {
  const fechaDeHoy = () => fechaDelNegocio(new Date(), zona, HORA_DE_CORTE).toISODate()
  const [, avisarDiaNuevo] = useState(fechaDeHoy)
  const hoy = fechaDeHoy()
  useEffect(() => {
    // El mismo texto no vuelve a pintar: sólo se nota al cambiar de día.
    const reloj = setInterval(() => avisarDiaNuevo(fechaDelNegocio(new Date(), zona, HORA_DE_CORTE).toISODate()), 60_000)
    return () => clearInterval(reloj)
  }, [zona])
  return useMemo(() => {
    const dia = fechaDelNegocio(new Date(), zona, HORA_DE_CORTE)
    return diasEnteros(dia.minus({ days: 365 }), dia, HORA_DE_CORTE)
    // `hoy` no se lee aquí: es lo que dice cuándo recalcular.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zona, hoy])
}
