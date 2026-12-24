/**
 * Asistencia a clases (hz:99e19f75:D4): por cada clase que ya empezó, cuántas personas estaban inscritas, llegaron, no se presentaron o se
 * quedaron sin marcar. Habla con `GET /api/v1/dashboard/reports/venues/:venueId/class-attendance`. El servidor impone el tope de página
 * (100), manda siempre el total y sus cifras son del periodo completo.
 */
import api from '@/api'
import { DIA_DE_NEGOCIO } from '@/lib/diasDeNegocio'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'

interface AttendanceCount {
  cupo: number
  inscritos: number
  llegaron: number
  noLlegaron: number
  /** De ellas, a cuántas les puso la falta el sistema: nadie marcó su llegada y pudieron haber ido. */
  noLlegaronPorSistema: number
  /** Ya empezó y nadie marcó si llegaron. */
  sinMarcar: number
}

export interface ClassAttendanceRow extends AttendanceCount {
  id: string
  empieza: string
  clase: string
  instructor: string | null
  cancelada: boolean
}

export interface ClassAttendanceReport {
  from: string
  to: string
  /** false = el negocio nunca ha tenido una clase. */
  conClases: boolean
  clases: Array<{ id: string; name: string }>
  instructores: Array<{ id: string; name: string }>
  resumen: AttendanceCount & { clases: number; canceladas: number }
  rows: ClassAttendanceRow[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

export interface ClassAttendanceFilters {
  from: string
  to: string
  page: number
  pageSize?: number
  productId?: string
  staffId?: string
}

export async function fetchClassAttendance(
  venueId: string,
  f: ClassAttendanceFilters,
  config?: ConfigDeLectura,
): Promise<ClassAttendanceReport> {
  const response = await api.get<{ success: boolean; data: ClassAttendanceReport }>(
    `/api/v1/dashboard/reports/venues/${venueId}/class-attendance`,
    { params: { ...f, ...DIA_DE_NEGOCIO }, ...config },
  )
  return response.data.data
}

/** Todo el periodo, para el Excel: página por página, porque el servidor no manda más de 100 por petición. */
export async function fetchAllClassAttendance(venueId: string, f: Omit<ClassAttendanceFilters, 'page' | 'pageSize'>) {
  // Por id: si una clase empieza entre dos páginas, la lista se recorre un lugar y la última de la anterior llega otra vez.
  const rows = new Map<string, ClassAttendanceRow>()
  let total = 0
  for (let page = 1, paginas = 1; page <= paginas; page++) {
    // Con plazo: si el servidor se queda mudo, el botón no gira para siempre.
    const r = await fetchClassAttendance(venueId, { ...f, page, pageSize: 100 }, { timeout: 30_000, _retry: true })
    for (const clase of r.rows) rows.set(clase.id, clase)
    if (page === 1) total = r.pagination.total
    paginas = r.pagination.totalPages
  }
  // Al revés, si en medio mueven una clase ya leída a otra hora, la siguiente se salta: mejor repetir que bajar un archivo al que le falta una.
  if (rows.size < total) throw new Error('La lista cambió mientras se exportaba')
  return [...rows.values()]
}

export const classAttendanceKeys = {
  report: (venueId: string, f: ClassAttendanceFilters) => ['class-attendance', venueId, f] as const,
}
