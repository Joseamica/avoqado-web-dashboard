import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, RefreshCw, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Progress } from '@/components/ui/progress'
import creditPackService from '@/services/creditPack.service'
import {
  crearFaltantes,
  crearFormato,
  descargarLibro,
  enTandas,
  importCustomerRows,
  leerExcel,
  MAX_RENGLONES,
  previewCustomerImport,
  type AvisoDelRenglon,
  type RenglonDelExcel,
  type RenglonRevisado,
} from '@/services/customerImport.service'
import { palabrasDelPaquete } from '@/pages/CreditPacks/palabrasDelPaquete'
import { getIntlLocale } from '@/utils/i18n-locale'

const POR_TANDA = 50
const POR_PAGINA = 50
const ERRORES_DEL_ARCHIVO = ['NO_ES_EXCEL', 'SIN_ENCABEZADOS', 'VACIO', 'DEMASIADAS']

type Grupo = RenglonRevisado['estado'] | 'SIN_PAQUETE' | 'IMPORTADA'
/** Primero lo que ella tiene que ver. */
const GRUPOS: Grupo[] = ['ERROR', 'POR_REVISAR', 'SIN_PAQUETE', 'LISTA', 'IMPORTADA', 'YA_ESTABA']

type Fila = { renglon: RenglonDelExcel; revisado: RenglonRevisado; aceptada: boolean; importada: boolean }

const porDecidir = (f: Fila) => !f.importada && (f.revisado.estado === 'ERROR' || f.revisado.estado === 'POR_REVISAR')
/** Un paquete que no se entrega (venció o sin clases) se ve aparte, aunque la persona sí entre o ya estuviera: nunca pasa por «ya estaba». */
const grupoDe = (f: Fila): Grupo =>
  f.revisado.sinPaquete && !porDecidir(f) ? 'SIN_PAQUETE' : f.importada ? 'IMPORTADA' : f.revisado.estado
const palabrasDe = (...renglones: Pick<RenglonRevisado, 'paquete'>[]) =>
  palabrasDelPaquete(renglones.flatMap(r => r.paquete?.productTypes ?? []))
/** No es lo mismo que entre la persona sin su paquete a que ya estuviera y no se toque. */
const textoSinPaquete = (t: TFunction, r: RenglonRevisado) =>
  t(`import.noPack.${r.sinPaquete}_${r.clienta === 'EXISTE' ? 'EXISTE' : 'NUEVA'}`, palabrasDe(r).unidad)
const seManda = (f: Fila) => !f.importada && (f.revisado.estado === 'LISTA' || (f.revisado.estado === 'POR_REVISAR' && f.aceptada))
const falta = (f: Fila) => !f.importada && f.revisado.estado !== 'YA_ESTABA'

/**
 * hz:c222f6db:D1 (founder, 22-dic: gratis, en todos los planes) · Importar clientas con su paquete vigente desde un Excel. El SERVIDOR decide qué pasa
 * con cada renglón; aquí se enseña, ella pone la palomita en lo dudoso y se guarda por tandas. Repetir una tanda es seguro: no duplica.
 */
export default function ImportCustomersDialog({ venueId, open, onClose }: { venueId: string; open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation('customers')
  const queryClient = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const ocupadoRef = useRef(false)

  const [filas, setFilas] = useState<Fila[]>([])
  const [grupo, setGrupo] = useState<Grupo>('LISTA')
  const [visibles, setVisibles] = useState(POR_PAGINA)
  const [ocupado, setOcupado] = useState<'REVISANDO' | 'GUARDANDO' | null>(null)
  const [avance, setAvance] = useState({ van: 0, total: 0 })
  const [cortado, setCortado] = useState(false)
  const [cambiaron, setCambiaron] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [sinUsar, setSinUsar] = useState<string[]>([])
  const [preguntarSalida, setPreguntarSalida] = useState(false)

  const cuantas = useMemo(() => {
    const n = { ERROR: 0, POR_REVISAR: 0, SIN_PAQUETE: 0, LISTA: 0, IMPORTADA: 0, YA_ESTABA: 0 } as Record<Grupo, number>
    for (const f of filas) n[grupoDe(f)] += 1
    return n
  }, [filas])
  const delGrupo = useMemo(() => filas.filter(f => grupoDe(f) === grupo), [filas, grupo])
  const importados = useMemo(() => filas.filter(f => f.importada).length, [filas])
  const porMandar = useMemo(() => filas.filter(seManda).length, [filas])
  const pendientes = useMemo(() => filas.filter(falta), [filas])
  // Lo que está por mandarse sólo «falta» si se cortó a la mitad; un paquete que no entra falta siempre.
  const faltan = useMemo(() => filas.filter(f => f.revisado.sinPaquete || (falta(f) && (cortado || !seManda(f)))), [filas, cortado])
  /** También quien ya estaba y se quedó sin paquete: pudieron corregir los días de ese paquete. */
  const otraVez = useMemo(() => filas.filter(f => falta(f) || (f.revisado.sinPaquete && !f.importada)), [filas])
  /** «Aceptar las 12 con nota»: sólo las que no traen otro aviso, para que nada se acepte sin leerse. */
  const porAviso = useMemo(() => {
    const n = new Map<AvisoDelRenglon, RenglonRevisado[]>()
    for (const { revisado, aceptada, importada } of filas)
      if (!importada && !aceptada && revisado.estado === 'POR_REVISAR' && revisado.avisos.length === 1)
        n.set(revisado.avisos[0].codigo, [...(n.get(revisado.avisos[0].codigo) ?? []), revisado])
    return [...n].filter(([, renglones]) => renglones.length > 1)
  }, [filas])

  const irA = (nuevo: Grupo) => {
    setGrupo(nuevo)
    setVisibles(POR_PAGINA)
  }
  const abrirElPrimero = (lista: Fila[]) => irA(GRUPOS.find(g => lista.some(f => grupoDe(f) === g)) ?? 'LISTA')

  /** Una acción a la vez: el segundo clic de un doble clic llega antes de que React apague el botón. */
  const unaALaVez = async (que: 'REVISANDO' | 'GUARDANDO', accion: () => Promise<void>) => {
    if (ocupadoRef.current) return
    ocupadoRef.current = true
    setOcupado(que)
    setError(null)
    try {
      await accion()
    } finally {
      ocupadoRef.current = false
      setOcupado(null)
    }
  }

  const explicar = (e: unknown) => {
    const respuesta = (e as { response?: { status?: number; data?: { message?: string } } })?.response
    const codigo = (e as Error)?.message
    if (ERRORES_DEL_ARCHIVO.includes(codigo))
      setError(t(`import.fileErrors.${codigo}`, { max: MAX_RENGLONES.toLocaleString(getIntlLocale(i18n.language)) }))
    else if (respuesta?.status === 413) setError(t('import.tooBig'))
    else setError(respuesta?.data?.message ?? t('import.previewFailed'))
  }

  const revisar = (
    leer: () => Promise<RenglonDelExcel[]>,
    yaImportadas: Fila[] = [],
    seguiaIgual: (r: RenglonRevisado) => boolean = () => false,
  ) =>
    unaALaVez('REVISANDO', async () => {
      try {
        const renglones = await leer()
        const revisados = await previewCustomerImport(venueId, renglones)
        const lista = [
          ...yaImportadas,
          ...renglones.map((renglon, i) => ({ renglon, revisado: revisados[i], aceptada: seguiaIgual(revisados[i]), importada: false })),
        ].sort((a, b) => a.renglon.fila - b.renglon.fila)
        setFilas(lista)
        setCambiaron(0)
        setCortado(false)
        abrirElPrimero(lista)
      } catch (e) {
        explicar(e)
      }
    })

  const alElegirArchivo = (file?: File) => {
    // El mismo archivo, ya corregido, se puede volver a elegir.
    if (inputRef.current) inputRef.current.value = ''
    if (!file) return
    void revisar(async () => {
      const { rows, unknownHeaders } = await leerExcel(file)
      setSinUsar(unknownHeaders)
      return rows
    })
  }

  const guardar = () =>
    unaALaVez('GUARDANDO', async () => {
      let lista = filas
      const porEnviar = lista.filter(seManda)
      const hechas = cortado ? avance.van : 0
      const total = hechas + porEnviar.length
      let van = hechas
      let cambios = 0
      setAvance({ van, total })
      setCortado(false)
      setCambiaron(0)
      try {
        for (const tanda of enTandas(
          porEnviar.map(f => ({ ...f, persona: f.revisado.persona })),
          POR_TANDA,
        )) {
          const resultados = await importCustomerRows(
            venueId,
            tanda.map(({ renglon, revisado }) => ({
              ...renglon,
              huella: revisado.huella,
              aceptados: revisado.avisos.map(a => a.codigo),
            })),
          )
          const porFila = new Map(resultados.map(r => [r.fila, r]))
          lista = lista.map(f => {
            const r = porFila.get(f.renglon.fila)
            if (!r) return f
            // «Ya estaba» aquí es que entró después de revisarlo: casi siempre, la tanda cuya respuesta se perdió.
            if (r.resultado === 'IMPORTADA' || r.resultado === 'YA_ESTABA') return { ...f, importada: true }
            if (r.resultado === 'CAMBIO' && r.ahora) return { ...f, aceptada: false, revisado: r.ahora }
            return { ...f, revisado: { ...f.revisado, estado: 'ERROR', avisos: [], error: r.error } }
          })
          cambios += resultados.filter(r => r.resultado === 'CAMBIO').length
          van += tanda.length
          setFilas(lista)
          setAvance({ van, total })
        }
        setCambiaron(cambios)
        abrirElPrimero(lista)
      } catch {
        // No se sabe si esa tanda llegó. Se repite igual: lo que ya entró contesta «ya estaba».
        setCortado(true)
      } finally {
        void queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
        void queryClient.invalidateQueries({ queryKey: ['credit-pack-purchases', venueId] })
      }
    })

  const aceptar = (fila: number, aceptada: boolean) => setFilas(antes => antes.map(f => (f.renglon.fila === fila ? { ...f, aceptada } : f)))
  const aceptarTodas = (codigo: AvisoDelRenglon) =>
    setFilas(antes =>
      antes.map(f =>
        f.revisado.estado === 'POR_REVISAR' && f.revisado.avisos.length === 1 && f.revisado.avisos[0].codigo === codigo
          ? { ...f, aceptada: true }
          : f,
      ),
    )

  const bajar = async (libro: ReturnType<typeof crearFormato>, nombre: string) => {
    try {
      await descargarLibro(await libro, nombre)
    } catch {
      setError(t('import.downloadFailed'))
    }
  }
  const descargarFormato = async () => {
    const paquetes = await creditPackService.getCreditPacks(venueId).catch(() => [])
    await bajar(crearFormato(paquetes.map(p => p.name)), t('import.templateFile'))
  }
  const descargarFaltantes = () =>
    bajar(
      crearFaltantes(
        faltan.map(({ renglon, revisado }) => ({
          renglon,
          motivo:
            [revisado.error, revisado.sinPaquete && textoSinPaquete(t, revisado), ...revisado.avisos.map(a => a.texto)]
              .filter(Boolean)
              .join(' · ') || t('import.notSaved'),
        })),
      ),
      t('import.missingFile'),
    )

  const dia = (llave: string) =>
    new Intl.DateTimeFormat(getIntlLocale(i18n.language), { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(
      new Date(llave),
    )
  const describir = (r: RenglonRevisado) => {
    const { paquete: p, sinPaquete, estado } = r
    if (!p) return estado === 'LISTA' || estado === 'POR_REVISAR' ? t('import.onlyCustomer') : ''
    const partes = [p.nombre]
    if (!p.ilimitado) partes.push(t('import.left', { left: p.quedan, total: p.de }))
    partes.push(t('import.boughtOn', { date: dia(p.compradoEl) }))
    if (sinPaquete) partes.push(textoSinPaquete(t, r))
    else
      partes.push(
        p.venceEl
          ? t('import.expiresOn', { date: dia(p.venceEl) })
          : p.desdeLaPrimera
            ? t('import.fromFirstClass', palabrasDe(r).reserva)
            : t('import.neverExpires'),
      )
    return partes.join(' · ')
  }

  /** Al revisar otra vez, la palomita se queda sólo si se ve exactamente lo mismo que ella aceptó. */
  const conSuPalomita = (r: RenglonRevisado) =>
    filas.some(
      f =>
        f.aceptada &&
        f.renglon.fila === r.fila &&
        f.revisado.huella === r.huella &&
        String(f.revisado.avisos.map(a => a.texto)) === String(r.avisos.map(a => a.texto)),
    )

  const guardando = ocupado === 'GUARDANDO'
  /** Cerrar tira las palomitas y lo que falta tras un corte: se pregunta antes. */
  const cerrar = () => {
    if (guardando) return
    if (cortado || filas.some(f => f.aceptada && !f.importada)) setPreguntarSalida(true)
    else onClose()
  }
  const hayLista = filas.length > 0

  return (
    <FullScreenModal
      open={open}
      onClose={cerrar}
      closeDisabled={guardando}
      title={t('import.title')}
      contentClassName="bg-muted/30"
      actions={
        hayLista &&
        (porMandar === 0 && !ocupado && (importados > 0 || pendientes.length === 0) ? (
          <Button onClick={onClose}>{t('import.finish')}</Button>
        ) : (
          <Button onClick={guardar} disabled={!!ocupado || porMandar === 0} data-tour="customers-import-submit">
            {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {cortado ? t('import.resume') : t('import.submit', { count: porMandar })}
          </Button>
        ))
      }
    >
      <AlertDialog open={preguntarSalida} onOpenChange={setPreguntarSalida}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('import.leaveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('import.leaveBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('import.stay')}</AlertDialogCancel>
            <AlertDialogAction onClick={onClose}>{t('import.leave')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          aria-label={t('import.upload')}
          className="sr-only"
          tabIndex={-1}
          disabled={!!ocupado}
          onChange={e => alElegirArchivo(e.target.files?.[0])}
        />

        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!hayLista ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <section className="space-y-3 rounded-2xl border border-input bg-card p-6">
              <FileSpreadsheet className="h-6 w-6 text-muted-foreground" />
              <h3 className="font-semibold">{t('import.step1')}</h3>
              <p className="text-sm text-muted-foreground">{t('import.step1Help')}</p>
              <Button variant="outline" onClick={descargarFormato} data-tour="customers-import-template">
                <Download className="mr-2 h-4 w-4" />
                {t('import.downloadTemplate')}
              </Button>
            </section>
            <section className="space-y-3 rounded-2xl border border-input bg-card p-6">
              <Upload className="h-6 w-6 text-muted-foreground" />
              <h3 className="font-semibold">{t('import.step2')}</h3>
              <p className="text-sm text-muted-foreground">{t('import.step2Help')}</p>
              <Button onClick={() => inputRef.current?.click()} disabled={!!ocupado} data-tour="customers-import-upload">
                {ocupado ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                {ocupado ? t('import.reviewing') : t('import.chooseFile')}
              </Button>
            </section>
            <p className="text-sm text-muted-foreground sm:col-span-2">{t('import.noCharge')}</p>
          </div>
        ) : (
          <>
            {(guardando || cortado) && (
              <section className="space-y-2 rounded-2xl border border-input bg-card p-4" aria-live="polite">
                <p className="text-sm font-medium">
                  {t(cortado ? 'import.cut' : 'import.saving', { done: avance.van, total: avance.total })}
                </p>
                <Progress value={avance.total ? (avance.van / avance.total) * 100 : 0} />
              </section>
            )}
            {!guardando && importados > 0 && (
              <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-input bg-card p-4" aria-live="polite">
                <CheckCircle2 className="h-5 w-5 text-primary" />
                <p className="font-medium">{t('import.done', { count: importados })}</p>
              </section>
            )}
            {cambiaron > 0 && !guardando && (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{t('import.changed', { count: cambiaron })}</AlertDescription>
              </Alert>
            )}
            {sinUsar.length > 0 && (
              <p className="text-sm text-muted-foreground">{t('import.unusedColumns', { columns: sinUsar.join(', ') })}</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {GRUPOS.filter(g => cuantas[g] > 0).map(g => (
                <Button
                  key={g}
                  size="sm"
                  variant={g === grupo ? 'default' : 'outline'}
                  aria-pressed={g === grupo}
                  className="rounded-full"
                  onClick={() => irA(g)}
                >
                  {t(`import.groups.${g}`)} · {cuantas[g]}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {grupo === 'POR_REVISAR' &&
                porAviso.map(([codigo, renglones]) => (
                  <Button key={codigo} size="sm" variant="secondary" disabled={!!ocupado} onClick={() => aceptarTodas(codigo)}>
                    {t(`import.acceptAll.${codigo}`, { count: renglones.length, ...palabrasDe(...renglones).reserva })}
                  </Button>
                ))}
              {faltan.length > 0 && !guardando && (
                <Button size="sm" variant="ghost" onClick={descargarFaltantes}>
                  <Download className="mr-2 h-4 w-4" />
                  {t('import.downloadMissing', { count: faltan.length })}
                </Button>
              )}
              {otraVez.length > 0 && !guardando && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!ocupado}
                  onClick={() =>
                    revisar(
                      async () => otraVez.map(f => f.renglon),
                      filas.filter(f => !otraVez.includes(f)),
                      conSuPalomita,
                    )
                  }
                >
                  <RefreshCw className="mr-2 h-4 w-4" />
                  {t('import.reviewAgain')}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={!!ocupado} onClick={() => inputRef.current?.click()}>
                <Upload className="mr-2 h-4 w-4" />
                {t('import.otherFile')}
              </Button>
            </div>

            <ul className="divide-y divide-border rounded-2xl border border-input bg-card">
              {delGrupo.slice(0, visibles).map(({ renglon, revisado, aceptada }) => (
                <li key={renglon.fila} className="flex items-start gap-3 p-4">
                  {grupo === 'POR_REVISAR' && (
                    <Checkbox
                      className="mt-1 cursor-pointer"
                      checked={aceptada}
                      disabled={!!ocupado}
                      aria-label={t('import.accept', { name: revisado.nombre })}
                      onCheckedChange={v => aceptar(renglon.fila, v === true)}
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-medium">{revisado.nombre || t('import.noName')}</p>
                    <p className="text-sm text-muted-foreground">{describir(revisado)}</p>
                    {revisado.error && <p className="text-sm text-destructive">{revisado.error}</p>}
                    {revisado.avisos.map(a => (
                      <p key={a.codigo} className="flex items-start gap-1.5 text-sm">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{a.texto}</span>
                      </p>
                    ))}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{t('import.row', { row: renglon.fila })}</span>
                </li>
              ))}
            </ul>
            {delGrupo.length > visibles && (
              <Button variant="outline" className="w-full" onClick={() => setVisibles(v => v + POR_PAGINA)}>
                {t('import.showMore', { count: delGrupo.length - visibles })}
              </Button>
            )}
          </>
        )}
      </div>
    </FullScreenModal>
  )
}
