import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, WifiOff } from 'lucide-react'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { SearchCombobox, type SearchComboboxItem } from '@/components/search-combobox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'
import { useAddAdjustment, useAdjustmentPreview, useStaffPayAccess, useStaffPayReport } from '@/hooks/useStaffPay'
import { teamService } from '@/services/team.service'
import { Currency } from '@/utils/currency'
import { correoParaMostrar } from '@/utils/correoDeRelleno'
import { useVenueDateTime } from '@/utils/datetime'
import { cn } from '@/lib/utils'
import { useNombreSede } from '../useNombreSede'
import { hoyEnSede } from '../hoyEnSede'
import { useNombrePeriodo } from '../useNombrePeriodo'
import { useAccionDelModal } from '../accionDelModal'
import { useFocoDeVuelta } from '../foco'
import { A_MEDIO_ESCRIBIR, MONTO_MAXIMO, MONTO_VALIDO, desdeDelAjuste, mensajeLegible } from '../rangos'
import { conSigno, monto as montoTotal } from '../conSigno'
import { cuandoSeDescuenta, hayPendientes, lineaDePendiente } from '../pendientes'
import {
  ajusteYaGuardado,
  anotarBorrador,
  borradorEnDuda,
  claveDelBorrador,
  mismoBorrador,
  soltarBorrador,
  soltarClave,
  type BorradorDeAjuste,
} from '../llaveDelAjuste'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Sedes del periodo destino. Sin ellas (desde un periodo cerrado) se leen del periodo abierto de la fecha destino. */
  sedes?: string[]
  /** Un día dentro del periodo abierto destino. Sin ella, HOY en la sede, fijado al abrir (nunca el reloj del server). */
  fecha?: string
  /** «octubre 2026»: a qué periodo va, dicho antes de guardar. */
  etiqueta?: string
}

const MIN_MOTIVO = 3
type Persona = { staffId: string; nombre: string; email?: string }

/**
 * Bono o descuento a mano para una persona, en un periodo ABIERTO. El monto se escribe positivo y el signo lo pone la
 * elección; antes de guardar dice a quién, cuánto y a qué periodo va. Una clave por apertura: un doble clic no crea dos; y
 * si la respuesta se pierde, la clave sigue al BORRADOR (`llaveDelAjuste`): volver a capturarlo, aun en otro modal, no crea dos.
 */
export function AjusteManualModal({ open, onOpenChange, sedes, fecha, etiqueta }: Props) {
  const { t } = useTranslation('staffPay')
  const { toast } = useToast()
  const { venueId } = useCurrentVenue()
  const { formatCalendarDate, venueTimezone } = useVenueDateTime()
  const nombreSede = useNombreSede()
  const agregar = useAddAdjustment()
  // El padre monta el modal sólo cuando está abierto: una clave por apertura.
  const [clientKey] = useState(() => crypto.randomUUID())
  // 🔴 Codex bloque A #1: el destino se fija AL ABRIR y viaja con la clave. Si el server usara el día en que recibe, un
  // reintento tras medianoche de cambio de periodo daría CLAVE_REUTILIZADA y la recaptura duplicaría el bono.
  const [fechaDestino] = useState(() => fecha ?? hoyEnSede(venueTimezone))
  // Sin `sedes` (desde un periodo cerrado) el modal no sabe a qué periodo va ni dónde cabe el ajuste: lo lee del periodo
  // abierto que contiene la fecha destino —la MISMA que se manda—, así el nombre no la contradice y se ofrecen todas sus
  // sedes, no las del periodo cerrado (QA defecto 7).
  const destinoLeido = useStaffPayReport({ offset: 0, limit: 1, fecha: fechaDestino }, open && !sedes)
  const leido = destinoLeido.data
  const nombrePeriodo = useNombrePeriodo()
  const sedesDestino = useMemo(() => sedes ?? leido?.venueIds ?? [], [sedes, leido])
  // La sede que se está viendo siempre es una opción (al inicio del mes puede no tener dinero todavía).
  const listaSedes = useMemo(() => (venueId && !sedesDestino.includes(venueId) ? [venueId, ...sedesDestino] : sedesDestino), [sedesDestino, venueId])
  const [sede, setSedeElegida] = useState(venueId ?? sedes?.[0] ?? '')
  const [busqueda, setBusqueda] = useState('')
  const buscar = useDebounce(busqueda.trim(), 300)
  // La lista sale de la SEDE ELEGIDA y con búsqueda en el servidor (Codex R1-22): desde PN también se encuentra a quien
  // sólo trabaja en BSF, y a la persona 101. Sin «Cargar más»: la pista dice cuántas hay y pide escribir el nombre.
  const equipo = useQuery({
    queryKey: ['team', sede, 'buscar', buscar],
    queryFn: () => teamService.getTeamMembers(sede, 1, 50, buscar || undefined),
    enabled: open && !!sede,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  // Lo elegido se guarda AL elegir (con su nombre y correo): si la búsqueda cambia y ya no la trae, sigue elegida.
  const [persona, setPersona] = useState<Persona | null>(null)
  // El correo como descripción distingue a dos personas con el mismo nombre.
  const opciones = useMemo<SearchComboboxItem[]>(
    () =>
      (equipo.data?.data ?? []).map((p: { staffId: string; firstName: string; lastName: string; email?: string }) => ({
        id: p.staffId,
        label: `${p.firstName} ${p.lastName}`.trim(),
        description: correoParaMostrar(p.email) || undefined,
      })),
    [equipo.data],
  )
  const hayMas = equipo.data?.meta?.hasNextPage ?? false
  const totalEquipo = equipo.data?.meta?.totalCount ?? opciones.length

  const [tipo, setTipo] = useState<'bono' | 'descuento'>('bono')
  // El monto como se escribe: se valida igual que el server (> 0, ≤ $1,000,000, máximo 2 decimales) ANTES de la vista
  // previa. Antes 10.005 decía «Se suman $10.01» y 1e12 «$1,000,000,000,000.00», con «Guardar» encendido (full-testing A12).
  const [montoTexto, setMontoTexto] = useState('')
  const montoValido = MONTO_VALIDO.test(montoTexto) && Number(montoTexto) > 0 && Number(montoTexto) <= MONTO_MAXIMO
  const monto = montoValido ? Number(montoTexto) : undefined
  // El aviso no parpadea mientras se teclea «0» o «0.»: sale al dejar el campo o con un valor que ya no está a medias.
  const [montoTocado, setMontoTocado] = useState(false)
  const avisoMonto = montoTexto !== '' && !montoValido && (montoTocado || !A_MEDIO_ESCRIBIR.test(montoTexto))
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  // Candado síncrono (full-testing C6): el estado no alcanza a cerrarse entre dos clics seguidos.
  const enVuelo = useRef(false)
  // El borrador que se mandó y si su duda nació con ESTE envío: cancelar en pausa (C5) sólo deshace lo que este envío anotó.
  const mandado = useRef<{ borrador: BorradorDeAjuste; nuevo: boolean } | null>(null)
  // Un 400 del server (validación o fecha fuera de rango), dicho en línea y legible; se borra al cambiar algo.
  const [errorServer, setErrorServer] = useState<string | null>(null)
  // C-n2: el último borrador EN DUDA que se vio en este modal (con el nombre de la persona), y lo que el servidor dijo que YA se
  // guardó con esa clave (409 CLAVE_REUTILIZADA). Con eso dicho, este modal ya no guarda: otro ajuste se agrega en uno nuevo.
  const [dudaVista, setDudaVista] = useState<{ borrador: BorradorDeAjuste; nombre: string } | null>(null)
  const [yaGuardado, setYaGuardado] = useState<string | null>(null)
  // El server sólo acepta ajustes de los últimos 12 meses (hasta el fin del periodo de hoy) y nunca antes del inicio de pago al
  // personal (409 ANTES_DEL_INICIO; E6a-fix2 K4): se dice antes de guardar, con el porqué que aplique.
  const { data: acceso } = useStaffPayAccess()
  const rango = desdeDelAjuste(hoyEnSede(venueTimezone), acceso?.startDate)
  const fueraDeRango = fechaDestino < rango.desde
  const listo = !!persona && !!sede && monto !== undefined && motivo.trim().length >= MIN_MOTIVO && !fueraDeRango
  // Lo que se manda, con el signo ya puesto: su huella decide si es el mismo ajuste que quedó en duda (D1).
  const borrador = useMemo<BorradorDeAjuste | null>(
    () => (listo ? { sede, staffId: persona!.staffId, amount: tipo === 'descuento' ? -monto! : monto!, reason: motivo.trim() } : null),
    [listo, sede, persona, tipo, monto, motivo],
  )
  const enDuda = !!borrador && !guardando && borradorEnDuda(borrador)
  useEffect(() => {
    if (enDuda && borrador && persona && !(dudaVista && mismoBorrador(dudaVista.borrador, borrador))) setDudaVista({ borrador, nombre: persona.nombre })
  }, [enDuda, borrador, persona, dudaVista])
  // C-n2: el dueño cambia el monto o la persona de un borrador que quedó en duda. El cambio viaja con la clave de ESA duda (si el
  // anterior sí se guardó, el servidor lo dice y no se crea otro), y se avisa antes de guardar.
  const dudaPrevia = dudaVista && borradorEnDuda(dudaVista.borrador) ? dudaVista : null
  const cambiaLaDuda = !!dudaPrevia && !guardando && !yaGuardado && !(borrador && mismoBorrador(borrador, dudaPrevia.borrador))
  // B13: con el formulario completo, la vista previa trae las devoluciones pendientes de esa persona (se descontarán solas en
  // un cierre). Sólo AVISA: si falla o tarda, el ajuste se guarda igual. La de otra persona (cambió la elección) no se pinta.
  const vistaPrevia = useAdjustmentPreview(borrador ? { ...borrador, fecha: fechaDestino } : null, open)
  const avisoPendientes = listo && vistaPrevia.data?.staffId === persona?.staffId ? vistaPrevia.data?.avisoPendientes : undefined
  // Sin red la vista previa espera a la red (G2): el aviso de devoluciones no puede salir, y se dice en vez de callarlo.
  const pendientesEnPausa = listo && vistaPrevia.isPaused && vistaPrevia.data?.staffId !== persona?.staffId

  const elegirPersona = (item: SearchComboboxItem) => {
    setErrorServer(null)
    setPersona({ staffId: item.id, nombre: item.label, email: item.description })
    setBusqueda('')
  }
  const cambiarSede = (v: string) => {
    setSedeElegida(v)
    setPersona(null)
  }

  const guardar = async () => {
    if (!borrador || guardando || yaGuardado || enVuelo.current) return
    enVuelo.current = true
    setGuardando(true)
    setErrorServer(null)
    // 🔴 D1: la clave se anota ANTES de tocar la red. Si este mismo borrador quedó en duda (aun en otro modal), viaja con SU
    // clave: el servidor devuelve el que ya guardó en vez de crear otro. Un cambio sobre un borrador en duda viaja con la clave
    // de esa duda (C-n2).
    const clave = claveDelBorrador(borrador, dudaPrevia ? claveDelBorrador(dudaPrevia.borrador, clientKey) : clientKey)
    mandado.current = { borrador, nuevo: !borradorEnDuda(borrador) }
    anotarBorrador(borrador, clave)
    try {
      const r = await agregar.mutateAsync({ ...borrador, fecha: fechaDestino, clientKey: clave })
      soltarClave(clave)
      const rango = { start: formatCalendarDate(r.periodo.start), end: formatCalendarDate(r.periodo.end) }
      toast({ title: t(r.yaExistia ? 'manualAdjust.alreadySaved' : 'manualAdjust.saved', rango) })
      onOpenChange(false)
    } catch (err) {
      const status = (err as { response?: { status?: number } } | null)?.response?.status
      if (status === undefined || status >= 500) {
        // En duda (sin respuesta o 5xx): el modal NO se cierra, el borrador conserva su clave y el aviso en línea lo dice; el
        // hook ya relee el periodo. Un 5xx que sí trae mensaje del servidor lo dice, además, en un aviso.
        const mensaje = status === undefined ? null : mensajeLegible(err)
        if (mensaje) toast({ title: mensaje, variant: 'destructive' })
      } else if ((err as { response?: { data?: { code?: string } } }).response?.data?.code === 'CLAVE_REUTILIZADA') {
        // C-n2: la clave ya se gastó en un ajuste que SÍ se guardó (la respuesta se había perdido). Se dice cuál —sin invitar a
        // capturarlo otra vez—, la duda se acaba para todo borrador con esa clave y el hook relee el periodo.
        soltarClave(clave)
        const g = ajusteYaGuardado(err)
        setYaGuardado(
          g
            ? t('manualAdjust.keyReusedSaved', {
                monto: conSigno(g.amount),
                persona: g.persona,
                motivo: g.reason,
                start: formatCalendarDate(g.start),
                end: formatCalendarDate(g.end),
              })
            : (mensajeLegible(err) ?? t('manualAdjust.keyReused')),
        )
      } else {
        // Con desenlace (4xx): no se guardó; ese borrador deja de estar en duda. Un 400 (monto, motivo, FECHA_FUERA_DE_RANGO…)
        // se dice junto al formulario; lo demás, en un aviso.
        soltarBorrador(borrador)
        if (status === 400) setErrorServer(mensajeLegible(err) ?? t('errors.generic'))
        else toast({ title: mensajeLegible(err) ?? t('errors.generic'), variant: 'destructive' })
      }
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
  }

  const pildora = (v: 'bono' | 'descuento') =>
    cn(
      'cursor-pointer rounded-full border px-4 py-1.5 text-sm transition-colors',
      tipo === v ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted',
    )
  // Sin etiqueta, el nombre del periodo leído para la fecha destino; mientras llega (o si falla), la fecha exacta.
  const foco = useFocoDeVuelta()
  const accion = useAccionDelModal(
    <Button className="cursor-pointer" disabled={!listo || guardando || !!yaGuardado} onClick={guardar} data-tour="staffpay-adjust-save">
      {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {t('manualAdjust.save')}
    </Button>,
  )
  const pendientes = hayPendientes(avisoPendientes) ? avisoPendientes : null
  const destino =
    etiqueta ??
    (leido ? nombrePeriodo(leido.periodo, leido.periodo.periodicidad) : t('manualAdjust.periodWithDate', { fecha: formatCalendarDate(fechaDestino) }))

  // Cerrar en pausa sin red (C5): el envío todavía no salió; se cancela de verdad (no se guarda al volver la red) y, si la duda
  // nació con este envío, el borrador sale de ella (nunca llegó al servidor). Una duda de antes (respuesta perdida) se conserva.
  const cerrar = () => {
    if (agregar.isPaused) {
      agregar.cancelarEnPausa()
      if (mandado.current?.nuevo) soltarBorrador(mandado.current.borrador)
      enVuelo.current = false
    }
    onOpenChange(false)
  }

  return (
    <FullScreenModal
      open={open}
      onClose={cerrar}
      title={t('manualAdjust.title')}
      contentClassName="bg-muted/30"
      actions={accion.actions}
      onOpenAutoFocus={foco.onOpenAutoFocusPantallaCompleta}
      onCloseAutoFocus={foco.onCloseAutoFocus}
    >
      <NoCerrarMientras guarda={guardando} sePuedeSalir={agregar.isPaused} />
      <div className="mx-auto max-w-xl space-y-4 p-6">
        <section className="space-y-5 rounded-2xl border border-border/50 bg-card p-6">
          {listaSedes.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="staffpay-ajuste-sede">{t('manualAdjust.venue')}</Label>
              <Select value={sede} onValueChange={cambiarSede}>
                <SelectTrigger id="staffpay-ajuste-sede" className="h-12 cursor-pointer text-base" data-tour="staffpay-adjust-venue">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {listaSedes.map(s => (
                    <SelectItem key={s} value={s} className="cursor-pointer">
                      {nombreSede(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="staffpay-ajuste-persona">{t('manualAdjust.person')}</Label>
            <div data-tour="staffpay-adjust-person">
              <SearchCombobox
                inputId="staffpay-ajuste-persona"
                listLabel={t('manualAdjust.peopleList')}
                placeholder={t('manualAdjust.search')}
                items={opciones}
                isLoading={equipo.isFetching}
                value={busqueda}
                onChange={setBusqueda}
                onSelect={elegirPersona}
              />
            </div>
            {persona && (
              <p className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span>{t('manualAdjust.selected', { persona: persona.email ? `${persona.nombre} (${correoParaMostrar(persona.email)})` : persona.nombre })}</span>
              </p>
            )}
            {equipo.isError ? (
              <p role="alert" className="flex items-center gap-2 text-xs text-destructive">
                {t('manualAdjust.teamError')}
                <Button variant="link" size="sm" className="h-auto cursor-pointer p-0 text-xs" onClick={() => equipo.refetch()}>
                  {t('period.retry')}
                </Button>
              </p>
            ) : equipo.data && opciones.length === 0 ? (
              <p className="text-xs text-muted-foreground">{buscar ? t('manualAdjust.noMatches', { busqueda: buscar }) : t('manualAdjust.noTeam')}</p>
            ) : hayMas ? (
              <p className="text-xs text-muted-foreground">{t('manualAdjust.moreResults', { n: opciones.length, total: totalEquipo })}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('manualAdjust.kind')}</p>
            <div className="flex gap-2" role="group" aria-label={t('manualAdjust.kind')}>
              <button type="button" aria-pressed={tipo === 'bono'} className={pildora('bono')} onClick={() => setTipo('bono')} data-tour="staffpay-adjust-bonus">
                {t('manualAdjust.bonus')}
              </button>
              <button
                type="button"
                aria-pressed={tipo === 'descuento'}
                className={pildora('descuento')}
                onClick={() => setTipo('descuento')}
                data-tour="staffpay-adjust-deduction"
              >
                {t('manualAdjust.deduction')}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="staffpay-ajuste-monto">{t('manualAdjust.amount')}</Label>
            <Input
              id="staffpay-ajuste-monto"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              className="h-12 text-base"
              placeholder="0.00"
              value={montoTexto}
              onChange={e => {
                setErrorServer(null)
                setMontoTexto(e.target.value)
                // Volvió a quedar a medias: el aviso espera al siguiente blur.
                if (A_MEDIO_ESCRIBIR.test(e.target.value)) setMontoTocado(false)
              }}
              onBlur={() => setMontoTocado(true)}
              aria-invalid={avisoMonto}
              data-tour="staffpay-adjust-amount"
            />
            {avisoMonto && <p className="text-xs text-destructive">{t('manualAdjust.amountInvalid')}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="staffpay-ajuste-motivo">{t('manualAdjust.reason')}</Label>
            <Input
              id="staffpay-ajuste-motivo"
              className="h-12 text-base"
              maxLength={300}
              value={motivo}
              onChange={e => {
                setErrorServer(null)
                setMotivo(e.target.value)
              }}
              placeholder={t('manualAdjust.reasonPlaceholder')}
              data-tour="staffpay-adjust-reason"
            />
            <p className="text-xs text-muted-foreground">{t('manualAdjust.reasonHint', { min: MIN_MOTIVO })}</p>
          </div>
        </section>
        {agregar.isPaused && (
          <div role="status" className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-card p-4 text-sm" data-tour="staffpay-adjust-offline">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{t('offline.willSendAdjustment')}</span>
          </div>
        )}
        {enDuda && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-card p-4 text-sm" data-tour="staffpay-adjust-uncertain">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{t('manualAdjust.uncertain')}</span>
          </div>
        )}
        {cambiaLaDuda && dudaPrevia && (
          <div role="note" className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-card p-4 text-sm" data-tour="staffpay-adjust-uncertain-edited">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{t('manualAdjust.uncertainEdited', { monto: conSigno(dudaPrevia.borrador.amount), persona: dudaPrevia.nombre })}</span>
          </div>
        )}
        {yaGuardado && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-input bg-card p-4 text-sm" data-tour="staffpay-adjust-already-saved">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>{yaGuardado}</span>
          </div>
        )}
        {(fueraDeRango || errorServer) && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-card p-4 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {errorServer ?? t(rango.porInicio ? 'manualAdjust.beforeStart' : 'manualAdjust.outOfRange', { desde: formatCalendarDate(rango.desde) })}
            </span>
          </div>
        )}
        {/* Tras el 409 CLAVE_REUTILIZADA (G3) este cambio ya no se guarda: su resumen («Se suman $12.00…») se va y queda sólo lo que
            el servidor dijo que SÍ se guardó. */}
        {!yaGuardado && (
          <section className="rounded-2xl border border-border/50 bg-card p-6 text-sm" aria-live="polite">
            {persona && monto !== undefined && monto > 0 ? (
              <p className="font-medium">
                {t(tipo === 'descuento' ? 'manualAdjust.summaryDeduction' : 'manualAdjust.summaryBonus', {
                  monto: Currency(monto),
                  persona: persona.nombre,
                  periodo: destino,
                })}
              </p>
            ) : (
              <p className="text-muted-foreground">{t('manualAdjust.summaryEmpty')}</p>
            )}
            <p className="mt-1 text-muted-foreground">{t('manualAdjust.goesTo')}</p>
            {pendientesEnPausa && (
              <p className="mt-3 flex items-start gap-2 text-muted-foreground" data-tour="staffpay-adjust-pending-offline">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{t('offline.willCalculatePending')}</span>
              </p>
            )}
            {pendientes && persona && (
              <div role="note" className="mt-3 space-y-1 rounded-lg border border-amber-500/40 p-3 text-amber-800 dark:text-amber-300" data-tour="staffpay-adjust-pending">
                {pendientes.porDestino.length === 1 ? (
                  <p>
                    {t('manualAdjust.pendingOne', {
                      persona: persona.nombre,
                      monto: montoTotal(pendientes.total),
                      cuando: cuandoSeDescuenta(t, pendientes.porDestino[0].seDescuenta, nombrePeriodo),
                    })}
                  </p>
                ) : (
                  <>
                    <p>{t('manualAdjust.pendingMany', { persona: persona.nombre, monto: montoTotal(pendientes.total) })}</p>
                    <ul className="list-disc space-y-0.5 pl-5">
                      {pendientes.porDestino.map((d, i) => (
                        <li key={i}>{lineaDePendiente(t, d, nombrePeriodo)}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </section>
        )}
      </div>
      {accion.abajo}
    </FullScreenModal>
  )
}
