export interface CeldaDto {
  payLevelId: string
  count: number
  amount: number
}
export interface NivelDto {
  id: string
  name: string
  sortOrder: number
  archivedAt: string | null
}
export interface AsignacionVigenteDto {
  staffId: string
  payLevelId: string
  payLevelName: string
  effectiveFrom: string
}
export interface TablaDto {
  id: string
  name: string
  productIds: string[]
  archivedFrom: string | null
  vigente: null | {
    id: string
    effectiveFrom: string
    revision: number
    countMode: 'BOOKED' | 'ATTENDED'
    maxCount: number
    cells: CeldaDto[]
    /** Fase 3 (D4): las reglas de clase de la versión, ANIDADAS aquí. Opcional: un server previo no las manda. */
    reglas?: { coverBonusHours: number | null; coverBonusAmount: number | null; lateCancelHours: number | null }
  }
}
export type MotivoExcepcion = 'SIN_COACH' | 'COACH_SIN_NIVEL' | 'SIN_TABLA' | 'SIN_MONTO_PARA_ESE_CONTEO' | 'GRUPO_POR_CONFIRMAR'
/**
 * Asistencia verificada (16-nov-2026): cómo llegaron los lugares de una clase. `corregidoA` = «Corregir conteo»: el pago usa
 * ese número y esto sigue diciendo lo registrado. Opcional en todo: un server previo no lo manda.
 */
export interface LlegadasDto {
  qr: number
  /** Llegó con su código del kiosco (opcional: un servidor previo no lo manda). */
  code?: number
  phone: number
  staff: number
  list: number
  pass: number
  sinMetodo: number
  aMano?: string[]
  corregidoA?: number | null
  /** Con la sesión de quién se tocó la lista de una app vieja. */
  desdeLaLista?: string[]
  /** D8 (16-nov): en el total de una persona, cuántas clases tuvieron «Corregir conteo». Opcional: un servidor previo no lo manda. */
  corregidas?: number
}
export interface ClaseValoradaDto {
  classSessionId: string
  venueId: string
  productName: string
  startsAt: string
  fechaLocal: string
  staffId: string | null
  staffName: string | null
  payLevelName: string | null
  countMode: 'BOOKED' | 'ATTENDED' | null
  conteoCalculado: number
  conteo: number
  tieneAjuste: boolean
  estado: 'OK' | 'EXCLUIDA' | 'EXCEPCION'
  motivo: MotivoExcepcion | null
  monto: string | null
  /** Fase 3 (D3d): la regla que movió el pago (el server ya la manda en el desglose). Opcional: un server previo no. */
  regla?: ReglaDeClase | null
  llegadas?: LlegadasDto | null
}
export interface ReportePeriodoDto {
  periodo: { start: string; end: string; periodicidad: 'MONTHLY' | 'SEMIMONTHLY'; id?: string | null; estado?: 'OPEN' | 'CLOSED' }
  parcial: boolean
  truncado: boolean
  venueIds: string[]
  /** `pagadas` (fase 2) es del periodo entero, no de la página que se ve (Codex R1-23). */
  /** Fase 3 (spec §11): `comisiones` y `propinas` netas, sumadas en la base; opcionales (un server previo no las manda). */
  tarjetas: {
    total: string
    clases: number
    personas: number
    excepciones: number
    excluidas: number
    pagadas?: number
    comisiones?: string
    propinas?: string
  }
  /** `staffName` de una persona borrada puede llegar vacío o con el literal del server «Persona dada de baja». `total` ya incluye comisiones y propinas. */
  personas: {
    items: Array<{
      staffId: string
      staffName: string
      payLevelName: string | null
      venueIds: string[]
      clases: number
      promedioLugares: number
      total: string
      ajustes?: string
      comisiones?: string
      propinas?: string
      pagadoEn?: string | null
      llegadas?: LlegadasDto | null
    }>
    total: number
    offset: number
    limit: number
  }
  huerfanas: number
}
export interface PaginaCursor<T> {
  items: T[]
  nextCursor: string | null
}
export interface PaginaOffset<T> {
  items: T[]
  total: number
}
/** Reserva de clase sin horario (spec §5.5): no cuenta para ningún pago. */
export interface ReservaHuerfanaDto {
  reservationId: string
  startsAt: string
  venueId: string
  productName: string | null
  guestName: string | null
}
/** La regla de clase que movió el pago (espejo de `ReglaDeClase`, Bloque D3a). `horas` puede ser 0: «menos de 1 h». */
export type ReglaDeClase = { tipo: 'SUPLENCIA'; horas: number; bono: string } | { tipo: 'CANCELACION_TARDIA'; horas: number }
export interface PagoDeClaseDto {
  // `FUERA_DEL_SOBRE` (fase 3, B11): sin ancla y su sede no estaba activa en pago al personal ese día.
  classSessionId: string
  estado: 'OK' | 'EXCLUIDA' | 'EXCEPCION' | 'NO_TERMINADA' | 'CANCELADA' | 'FUERA_DEL_SOBRE'
  motivo: MotivoExcepcion | null
  monto: string | null
  conteo: number | null
  conteoCalculado: number | null
  maxCount: number | null
  countMode: string | null
  staffName: string | null
  payLevelName: string | null
  ajuste: {
    payCountOverride: number | null
    payAmountOverride: string | null
    payExcluded: boolean
    reason: string | null
    at: string | null
  } | null
  anclada: boolean
  /** Fase 2: opcionales, el server de la fase 1 no los manda y el dashboard puede desplegarse antes. */
  periodoOrigen?: { id: string; start: string; end: string; estado: 'OPEN' | 'CLOSED' } | null
  lineas?: LineaContabilizadaDto[]
  /** Fase 2 (Bloque B): sin ancla, ya terminada y su fecha cae en un periodo CERRADO: se paga como diferencia. */
  llegoTarde?: boolean
  /** Fase 3 (spec §6.6, D3d), opcional: la regla que movió el pago, con sus horas de aviso; null si ninguna. */
  regla?: ReglaDeClase | null
  /** Fase 3 (B11), sólo en `FUERA_DEL_SOBRE`: lo que pagaría si su sede hubiera estado activa ese día (null si no se puede). */
  montoSiEntrara?: string | null
  /** Fase 3 (B11), sólo en `FUERA_DEL_SOBRE`: la sede y la fecha local de la clase. */
  sede?: { nombre: string; fecha: string } | null
  /** Asistencia verificada: cómo llegaron (opcional). */
  llegadas?: LlegadasDto | null
}
/**
 * Simulación de publicar una tabla o asignar un nivel (revisión final I-2): cuántas clases cambian y en qué periodo
 * ABIERTO (del más viejo al más nuevo, también los de 0). Opcionales: un server previo sólo manda `clasesQueCambian`.
 */
export interface SimulacionVigenciaDto {
  clasesQueCambian: number
  porPeriodo?: Array<{ start: string; end: string; clases: number }>
  /** Periodos abiertos más viejos que también cambian y no se contaron (tope del server). */
  periodosSinContar?: number
}
export interface AjusteClaseInput {
  payCountOverride: number | null
  payAmountOverride: number | null
  payExcluded: boolean
  reason: string
  /** Una por apertura del modal (full-testing C14): un reintento del interceptor no duplica el ajuste. Opcional en el server. */
  clientKey?: string
}

// ── Fase 2: cerrar y pagar ──
export type Bloqueo =
  | { codigo: 'NO_HA_TERMINADO'; hasta: string }
  | { codigo: 'CLASES_EN_CURSO'; n: number }
  | { codigo: 'EXCEPCIONES'; n: number }
  | { codigo: 'SIN_PERMISO' }
  | { codigo: 'YA_CERRADO' }
  /** B11: sedes del alcance activas (ventana sin fin) que perdieron el plan. `otrasConPlan`: desactivarlas libera el cierre. */
  | { codigo: 'SEDE_ACTIVA_SIN_PLAN'; venueIds: string[]; otrasConPlan: boolean }
/** B12: una sede del cierre (en el orden de `periodo.venueIds`): lo que entra, lo que NO entra en este cierre y sus pendientes. */
export interface SedeDelCierreDto {
  venueId: string
  nombre: string
  estado: EstadoSedeDto
  /** Lo que el cierre congela de esta sede, neto (las comisiones incluyen sus anulaciones). */
  entra: CuentaDto
  /** completa − real: puede incluir sobrantes de periodos cerrados antes. Se dice «no entra en este cierre». */
  fuera: CuentaDto
  pendientes: MontoDto
}
export interface PreviewCierreDto {
  periodo: { id: string | null; start: string; end: string; venueIds: string[] }
  puedeCerrar: boolean
  bloqueos: Bloqueo[]
  clases: number
  excluidas: number
  personas: number
  totalServicios: string
  totalAjustes: string
  total: string
  huerfanas: number
  huella: string
  /** Las sedes de `periodo.venueIds` donde hay clases pagables o ajustes, en el mismo orden (opcional: server previo). */
  sedesConDinero?: string[]
  /** Fase 3 (spec §6.5, §11), opcionales: cuántas comisiones y propinas se congelan, y los reversos por anulación. */
  comisiones?: number
  propinas?: number
  reversos?: number
  /** Comisiones + propinas + reversos (`total = totalServicios + totalVentas + totalAjustes`). */
  totalVentas?: string
  /** Cobros con propina sin persona: no entran al recibo, no bloquean el cierre (spec §6.3). */
  propinasSinDueno?: { n: number; total: string }
  /** Resolución 16: cobros o devoluciones cuya comisión no se pudo calcular. Aviso: no bloquea ni entra en la huella. */
  comisionesPorRevisar?: number
  /** B12 (fuera de la huella; vacío en uno cerrado o sin permiso). */
  porSede?: SedeDelCierreDto[]
  /** B12: devoluciones de las sedes del alcance que este cierre NO descuenta, por destino (fuera de la huella). */
  pendientes?: Pick<DevolucionesPendientesDto, 'n' | 'total' | 'porDestino'>
}
export interface ResultadoCierreDto {
  periodId: string
  start: string
  end: string
  venueIds: string[]
  personas: number
  total: string
  huella: string
  yaCerrado: boolean
}
export interface PeriodoListadoDto {
  id: string | null
  start: string
  end: string
  estado: 'OPEN' | 'CLOSED'
  personas: number
  pagadas: number
  total: string
}
export interface ListaPeriodosDto {
  periodicidad: 'MONTHLY' | 'SEMIMONTHLY'
  puedeCambiarPeriodicidad: boolean
  items: PeriodoListadoDto[]
  antesDe: string | null
}
/** Fase 3 (B5): comisiones y propinas son renglones del recibo; las propinas vienen agrupadas por día (sin hora). */
export type TipoRenglon = 'CLASE' | 'DIFERENCIA' | 'AJUSTE' | 'COMISION' | 'PROPINA'
export interface RenglonReciboDto {
  tipo: TipoRenglon
  fecha: string
  hora: string | null
  sede: string
  concepto: string
  lugares: number | null
  monto: string
}
export interface ReciboDto {
  persona: string
  periodo: { id: string | null; start: string; end: string; estado: 'OPEN' | 'CLOSED' }
  /** UNA página (Codex R2-R1-20). */
  renglones: RenglonReciboDto[]
  /** Del recibo ENTERO (lo suma la base): nunca se suma lo cargado. */
  total: string
  cantidad: number
  siguiente: string | null
  pagadoEn: string | null
  parcial: boolean
  /** Fase 3: total por tipo del recibo ENTERO (lo suma la base); un tipo sin renglones no viene. Opcional: server previo. */
  totalesPorTipo?: Partial<Record<TipoRenglon, string>>
  /** Asistencia verificada: llegadas por método del recibo ENTERO (sólo clases de «Sólo quien llegó»). Opcional. */
  llegadas?: LlegadasDto | null
  /** B12/B13: devoluciones de esta persona que se descontarán solas en OTRO cierre. null en uno cerrado y en las páginas 2+. */
  pendientes?: DevolucionesPendientesDto | null
}
/** Lo que registraría «marcar pagado» (Codex bloque A #6): de TODOS los pendientes, o del de esa persona. */
export interface PreviewPagadoDto {
  periodo: { start: string; end: string; estado: 'OPEN' | 'CLOSED' }
  /** Recibos pendientes que se marcarían y su total (string con 2 decimales): del periodo entero, no de la página. */
  cantidad: number
  total: string
  /** Sólo los primeros 100, para enseñarlos; nunca para sumar. */
  recibos: Array<{ staffId: string; nombre: string; total: string }>
  /** Se manda como `huellaEsperada` al confirmar, con el MISMO `staffId` (o sin él). */
  huella: string
}
export interface AjusteManualInput {
  sede: string
  staffId: string
  amount: number
  reason: string
  fecha?: string
  clientKey: string
}
/** Lo que se mandaría al guardar el ajuste (B13: `GET /adjustments/preview` lo valida igual que el POST). */
export interface AjustePreviewQuery {
  sede: string
  staffId: string
  amount: number
  reason: string
  fecha?: string
}
/** B13: el ajuste tal como se guardaría y, aparte (fuera de su huella), las devoluciones pendientes de esa persona. */
export interface AjustePreviewDto {
  periodo: { start: string; end: string; estado?: 'OPEN' | 'CLOSED' }
  staffId: string
  persona: string
  sede: string
  sedeNombre: string
  amount: string
  reason: string
  huella: string
  avisoPendientes: DevolucionesPendientesDto
}
export interface AjusteManualDto {
  id: string
  periodId: string
  periodo: { start: string; end: string }
  staffId: string
  sede: string
  amount: string
  reason: string
  yaExistia: boolean
}
export interface LineaContabilizadaDto {
  concepto: 'SERVICE' | 'RECONCILE'
  staffId: string
  staffName: string
  monto: string
  periodo: { start: string; end: string }
  pagadoEn: string | null
}

// ── Fase 2, Bloque B: diferencias pendientes y liquidar ──
/** Espejo de `FilaDiferencia` del server: una persona de una clase de un periodo cerrado. Montos como texto con 2 decimales. */
export interface FilaDiferenciaDto {
  classSessionId: string
  venueId: string
  productName: string
  startsAt: string
  fechaLocal: string
  fechaValoracion: string
  periodoOrigenId: string | null
  /** null: la clase está en excepción y no hay a quién atribuirla (sin coach y sin líneas). */
  persona: string | null
  personaNombre: string | null
  coachActual: string | null
  estadoClase: 'OK' | 'EXCLUIDA' | 'EXCEPCION'
  motivo: MotivoExcepcion | null
  corresponde: string | null
  congelado: string
  conciliado: string
  /** null: la clase está en excepción y no se liquida hasta resolverla. */
  pendiente: string | null
  payLevelId: string | null
  payLevelName: string | null
  tableVersionId: string | null
  countMode: string | null
  conteo: number
  /** Por qué existe la diferencia de esta persona (opcional: un server previo no lo manda y no se pinta nada). */
  causa?: CausaDiferencia | null
  /** El conteo con el que se congeló la clase (para «Conteo corregido: 8 → 10»). */
  conteoCongelado?: number | null
  /** Quién da la clase hoy (para «Ya no da esta clase (ahora: Ana)»). */
  coachActualNombre?: string | null
}
export type CausaDiferencia = 'CONTEO' | 'COACH_SALE' | 'COACH_ENTRA' | 'CANCELADA' | 'EXCLUIDA' | 'TARDIA' | 'MONTO' | 'REINCLUIDA'
export interface PaginaDiferenciasDto {
  items: FilaDiferenciaDto[]
  nextCursor: string | null
  parcial: boolean
}
export interface PreviewLiquidacionDto {
  periodoOrigen: { id: string; start: string; end: string } | null
  /** `venueIds`: sólo las sedes del destino que quien lee puede ver. */
  destino: { start: string; end: string; venueIds: string[] }
  /** La sede de la clase ya está en el periodo destino; si no, se liquida con «Sumar la sede y liquidar». */
  sedeEnDestino: boolean
  filas: FilaDiferenciaDto[]
  total: string
  /** Alguna persona está en excepción: no se liquida hasta resolverla. */
  bloqueada: boolean
  huella: string
}
export interface LiquidarInput {
  periodoOrigenId: string
  huellaEsperada: string
  solicitudId: string
  destinoFecha?: string
  ampliarAlcance?: boolean
}
export interface ResultadoLiquidacionDto {
  lineas: Array<{ staffId: string; amount: string }>
  yaLiquidada: boolean
}

// ── Fase 3: activación, propinas, sedes y devoluciones pendientes (spec §7.1, §10) ──
export interface AccesoDto {
  /** El plan (función SERVICE_PAY) lo incluye. */
  enabled: boolean
  /** El dueño ya activó pago al personal (`staffPayStartDate`). */
  activado: boolean
  /** Fecha civil desde la que se suman comisiones y propinas; null sin activar. */
  startDate: string | null
  propinasEncendidas: boolean
  /** La periodicidad guardada (E1d); opcional: un server previo no la manda. */
  periodicidad?: 'MONTHLY' | 'SEMIMONTHLY'
  /** true: ya no se puede cambiar (queda fija al activar). */
  periodicidadFija?: boolean
  /** Inicio que el servidor guardará al activar con la periodicidad guardada (E1d); opcional: un server previo no lo manda. */
  inicioAlActivar?: string | null
  /**
   * E6a-fix2 C2: tiene «Cerrar periodos y registrar pagos» en TODAS las sedes que exigen las acciones de organización (activar,
   * propinas); la MISMA regla que el 403 del servidor. Opcional: un servidor previo no lo manda ⇒ se trata como `true` (hoy).
   */
  puedeAdministrarOrganizacion?: boolean
  /**
   * E6a-fix3 C2: tiene «Configurar pago al personal» (`staffpay:manage`) en TODAS las sedes de la organización con el plan: lo que
   * exigen crear, renombrar o archivar niveles y asignar nivel. Misma regla que su 403. Opcional: servidor previo ⇒ `true`.
   */
  puedeConfigurarOrganizacion?: boolean
}
/** Pesos con 2 decimales, NETO. */
export interface MontoDto {
  n: number
  total: string
}
export interface CuentaDto {
  clases: MontoDto & { pendientesDeValoracion: number }
  comisiones: MontoDto
  propinas: MontoDto
}
export type EstadoSedeDto = 'ACTIVA' | 'SIN_ACTIVAR' | 'ACTIVA_SIN_PLAN' | 'SIN_PLAN'
export interface SedeEnPagoAlPersonalDto {
  venueId: string
  nombre: string
  zona: string
  tienePlan: boolean
  estado: EstadoSedeDto
  desde: string | null
  hasta: string | null
  /** Mínimo EFECTIVO para activar hoy; null si hoy no se puede. */
  minimo: string | null
  puedeActivar: boolean
  puedeDesactivar: boolean
  fueraEstePeriodo: CuentaDto
}
export interface EstadoSedesDto {
  activado: boolean
  startDate: string | null
  periodo: { start: string; end: string } | null
  sedes: SedeEnPagoAlPersonalDto[]
}
/** Vista previa de activar o desactivar UNA sede (B11, diseño r5.4): todo neto, «después de confirmar». `maximo` = hoy de la sede. */
export type VistaPreviaParticipacionDto = { fecha: string; minimo: string; maximo: string; zona: string } & (
  | { accion: 'activar'; entran: CuentaDto; quedanFuera: CuentaDto }
  | { accion: 'desactivar'; dejanDeEntrar: CuentaDto; permanecen: CuentaDto }
)
/** `ventana: null` al desactivar = se borró la activación (hasta = desde − 1). */
export interface ResultadoVentanaDto {
  ventana: { venueId: string; desde: string; hasta: string | null } | null
  minimo: string
  minimoEfectivo: string
}
export type DestinoDto =
  { tipo: 'AL_CERRAR'; periodo: { start: string; end: string } } | { tipo: 'PERIODO_POSTERIOR_A'; origen: { start: string; end: string } }
export interface PendienteDto {
  fuente: 'TIP' | 'COMMISSION'
  sourceId: string
  venueId: string
  sede: string
  staffId: string
  persona: string
  fecha: string
  monto: string
  seDescuenta: DestinoDto
}
export interface DevolucionesPendientesDto {
  n: number
  total: string
  porDestino: Array<{ seDescuenta: DestinoDto; n: number; total: string; porSede: Array<{ venueId: string; n: number; total: string }> }>
  items: PendienteDto[]
  truncado: boolean
}
