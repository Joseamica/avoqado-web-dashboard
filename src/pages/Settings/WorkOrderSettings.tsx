import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Loader2, PencilRuler } from 'lucide-react'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { PhoneInput } from '@/components/phone-input'
import { SatKeyPicker } from '@/components/SatKeyPicker'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useToast } from '@/hooks/use-toast'
import { useSaveWorkOrderSettings, useWorkOrderSettings } from '@/hooks/use-work-orders'
import { motivoDelError } from '@/lib/motivoDelError'
import { guardadoSinConfirmar } from '@/lib/sinRespuestaClara'
import { PaginaNoDisponible } from '@/pages/WorkOrders/components/PaginaNoDisponible'
import type { AjustesVista, Plantilla, TasaDeEncargo } from '@/types/workOrder'
import {
  borradorDe,
  conPlantilla,
  plantillaDe,
  revisar,
  tieneAlgoPropio,
  yaEstaGuardado,
  type AvisosDeCampo,
  type Borrador,
} from './components/workOrders/borrador'
import { CamposEditor } from './components/workOrders/CamposEditor'
import { EtapasEditor } from './components/workOrders/EtapasEditor'
import { useLeaveGuard } from './FloorPlan/editor/useLeaveGuard'

const TASAS: TasaDeEncargo[] = ['IVA_16', 'IVA_8', 'IVA_0', 'EXENTO']
type Consulta = ReturnType<typeof useWorkOrderSettings>

/**
 * Configuración › Encargos: qué es, el interruptor (apagada de fábrica), la plantilla de la que se parte y lo que trae cada cotización nueva.
 * Mientras el SERVIDOR no la ofrezca, esta dirección dice que la página no está disponible, sin nombrarla.
 */
export default function WorkOrderSettings() {
  const { t } = useTranslation('workOrders')
  const { venue, venueId } = useCurrentVenue()
  const query = useWorkOrderSettings(venueId ?? undefined)
  const { data } = query

  if (query.isLoading || !venueId) {
    return (
      <div className="flex justify-center py-16" role="status" aria-label={t('settings.loading')}>
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (data?.available !== true) return <PaginaNoDisponible query={query} detalle={t('unavailable.description')} />
  // `key`: lo que se está escribiendo no cruza a otra sucursal (cambiar de sucursal no desmonta la ruta).
  return <Formulario key={venueId} venueId={venueId} sucursal={venue?.name ?? ''} ajustes={data} query={query} />
}

function Formulario({ venueId, sucursal, ajustes, query }: { venueId: string; sucursal: string; ajustes: AjustesVista; query: Consulta }) {
  const { t } = useTranslation('workOrders')
  const { toast } = useToast()
  const { hasAccess: factura } = useTierFeatureAccess('CFDI')
  const guardar = useSaveWorkOrderSettings(venueId)

  // `base`: los ajustes de los que partió lo que se está escribiendo. Su versión es la que se manda: si alguien guardó después, el SERVIDOR lo
  // rechaza en vez de que lo nuestro lo deshaga.
  const [base, setBase] = useState(ajustes)
  const [borrador, setBorrador] = useState(() => borradorDe(ajustes))
  const [intentado, setIntentado] = useState(false)
  const [choco, setChoco] = useState(false)
  /** Con qué falló el último guardado. */
  const [fallo, setFallo] = useState<unknown>(null)
  // Aparte de `preguntar`: la ventana se sigue leyendo mientras se desvanece.
  const [plantillaPorPoner, setPlantillaPorPoner] = useState<Plantilla | null>(null)
  const [preguntar, setPreguntar] = useState(false)

  const original = useMemo(() => JSON.stringify(borradorDe(base)), [base])
  const cambio = JSON.stringify(borrador) !== original
  const empezarDe = (nuevos: AjustesVista) => {
    setBase(nuevos)
    setBorrador(borradorDe(nuevos))
    setIntentado(false)
    setChoco(false)
    setFallo(null)
  }
  // Sin nada escrito, sigue a lo que llegue; con algo escrito, lo respeta, salvo que ya sea lo guardado: se perdió la respuesta, pero entró.
  // Una versión anterior es una lectura que ya iba en camino al guardar.
  const seguir = cambio
    ? ajustes.version > base.version && yaEstaGuardado(borrador, ajustes)
    : ajustes !== base && ajustes.version >= base.version
  if (seguir) empezarDe(ajustes)
  const conflicto = !guardar.isPending && (choco || (cambio && ajustes.version > base.version))
  const lecturaCaida = query.isError || query.isPaused
  // Mientras se guarda no se le detiene: ya salió, y en qué quedó se le dice donde esté. Con el SERVIDOR mudo no podría irse.
  const salida = useLeaveGuard({ dirty: cambio && !guardar.isPending, saving: false })

  // `hasLive` y las piezas de cada etapa, de lo último que se leyó.
  const { errores, input } = revisar(borrador, { ...ajustes, version: base.version })
  const errorDe = (campo: string) => (errores[campo] && (intentado || !errores[campo].falta) ? errores[campo] : undefined)
  const avisos: AvisosDeCampo = {
    props: campo => ({
      id: `wo-${campo}`,
      ...(errorDe(campo) && { 'aria-invalid': true as const, 'aria-describedby': `wo-${campo}-error` }),
    }),
    texto: campo => {
      const error = errorDe(campo)
      return error ? (
        <p id={`wo-${campo}-error`} role="alert" className="text-sm text-destructive">
          {t(`settings.${error.texto}`, error.datos)}
        </p>
      ) : null
    },
  }

  const cambiar = (nuevo: Partial<Borrador>) => setBorrador(b => ({ ...b, ...nuevo }))
  const elegirPlantilla = (key: string) => {
    const plantilla = plantillaDe(ajustes, key as Plantilla['key'])
    if (!plantilla) return
    if (!tieneAlgoPropio(borrador, plantillaDe(ajustes, borrador.preset))) return setBorrador(b => conPlantilla(b, plantilla))
    setPlantillaPorPoner(plantilla)
    setPreguntar(true)
  }
  /** Las que se quedarían en etapas que la plantilla quita. */
  const piezasSueltas = (plantilla: Plantilla) => {
    const quedan = conPlantilla(borrador, plantilla).stages.map(s => s.id)
    return ajustes.stages.reduce((suma, etapa) => (quedan.includes(etapa.id) ? suma : suma + etapa.pieces), 0)
  }

  // Si ya se fue (otra pantalla, u otra sucursal), aquí no hay dónde decirle en qué quedó.
  const enPantalla = useRef(true)
  useEffect(() => {
    enPantalla.current = true
    return () => {
      enPantalla.current = false
    }
  }, [])
  // Dos toques en el mismo instante llegan antes de que `isPending` apague el botón.
  const guardando = useRef(false)
  const enviar = async () => {
    if (guardando.current) return
    setIntentado(true)
    const [primero] = Object.keys(errores)
    if (primero) return document.getElementById(`wo-${primero}`)?.focus()
    guardando.current = true
    setFallo(null)
    try {
      const respuesta = await guardar.mutateAsync(input)
      if (respuesta?.available === true) empezarDe(respuesta)
      toast({ title: enPantalla.current ? t('settings.saved') : t('settings.left.saved', { venue: sucursal }) })
    } catch (e) {
      const loCambiaron = (e as { response?: { data?: { code?: string } } }).response?.data?.code === 'WORK_ORDER_SETTINGS_CHANGED'
      // En la barra y no flotante, que taparía «Guardar».
      if (enPantalla.current) return loCambiaron ? setChoco(true) : setFallo(e)
      toast({
        variant: 'destructive',
        title: t(guardadoSinConfirmar(e) ? 'settings.left.unconfirmed' : 'settings.left.notSaved', { venue: sucursal }),
        description: loCambiaron ? t('settings.left.conflictHint') : motivoDelError(e, t('settings.left.checkHint')),
        duration: 10_000, // llega cuando ya está en otra cosa
      })
    } finally {
      guardando.current = false
    }
  }
  const recargar = async () => {
    const { data, isError } = await query.refetch()
    if (!isError && data?.available === true) empezarDe(data)
  }

  const seccion = (titulo: string, descripcion: string, contenido: ReactNode) => (
    <section className="rounded-2xl border border-input bg-card p-4 md:p-6">
      <h2 className="text-base font-semibold">{titulo}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{descripcion}</p>
      <div className="mt-5 flex flex-col gap-5">{contenido}</div>
    </section>
  )
  const campo = (nombre: string, etiqueta: string, ayuda: string, control: ReactNode) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`wo-${nombre}`}>{etiqueta}</Label>
      {control}
      {avisos.texto(nombre)}
      <p className="text-sm text-muted-foreground">{ayuda}</p>
    </div>
  )
  const numero = (nombre: 'depositPercent' | 'markupPercent' | 'validityDays', etiqueta: string, ayuda: string, tour: string) =>
    campo(
      nombre,
      etiqueta,
      ayuda,
      <Input
        inputMode={nombre === 'validityDays' ? 'numeric' : 'decimal'}
        autoComplete="off"
        className="max-w-48"
        value={borrador[nombre] ?? ''}
        onChange={e => cambiar({ [nombre]: e.target.value })}
        data-tour={tour}
        {...avisos.props(nombre)}
      />,
    )
  const parrafo = (nombre: 'terms' | 'howToPay', tour: string) =>
    campo(
      nombre,
      t(`settings.customer.${nombre}`),
      t(`settings.customer.${nombre}Hint`),
      <Textarea
        rows={4}
        value={borrador[nombre]}
        onChange={e => cambiar({ [nombre]: e.target.value })}
        data-tour={tour}
        {...avisos.props(nombre)}
      />,
    )

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6" data-tour="work-orders-settings-page">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <PencilRuler className="h-6 w-6" aria-hidden="true" /> {t('settings.title')}
        </h1>
        <p className="mt-1 max-w-xl text-sm text-muted-foreground">{t('settings.description')}</p>
      </div>

      <fieldset disabled={guardar.isPending} className="flex min-w-0 flex-col gap-6">
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-input bg-card p-4 md:p-6">
          <div>
            <Label htmlFor="wo-enabled" className="text-base">
              {t('settings.enabled.label')}
            </Label>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(`settings.enabled.${borrador.enabled ? 'on' : ajustes.hasLive ? 'offWithLive' : 'off'}`)}
            </p>
          </div>
          <Switch
            id="wo-enabled"
            checked={borrador.enabled}
            onCheckedChange={enabled => cambiar({ enabled })}
            data-tour="work-orders-enabled"
          />
        </div>

        {seccion(
          t('settings.template.title'),
          t('settings.template.description'),
          <>
            <RadioGroup
              aria-label={t('settings.template.title')}
              className="grid gap-3 sm:grid-cols-2"
              value={borrador.preset}
              onValueChange={elegirPlantilla}
              data-tour="work-orders-template"
            >
              {ajustes.presets.map(p => (
                <div key={p.key} className="flex items-start gap-2">
                  <RadioGroupItem
                    id={`wo-preset-${p.key}`}
                    value={p.key}
                    className="mt-0.5"
                    aria-label={t(`settings.template.options.${p.key}`)}
                  />
                  <Label htmlFor={`wo-preset-${p.key}`} className="flex cursor-pointer flex-col items-start gap-1 font-normal">
                    <span className="font-medium">{t(`settings.template.options.${p.key}`)}</span>
                    <span className="leading-snug text-muted-foreground">{p.stages.join(' · ')}</span>
                  </Label>
                </div>
              ))}
            </RadioGroup>
            {campo(
              'itemNoun',
              t('settings.itemNoun.label'),
              t('settings.itemNoun.hint'),
              <Input
                autoComplete="off"
                className="max-w-xs"
                value={borrador.itemNoun}
                onChange={e => cambiar({ itemNoun: e.target.value })}
                data-tour="work-orders-item-noun"
                {...avisos.props('itemNoun')}
              />,
            )}
          </>,
        )}

        {seccion(
          t('settings.stages.title'),
          t('settings.stages.description'),
          <EtapasEditor etapas={borrador.stages} guardadas={ajustes.stages} onChange={stages => cambiar({ stages })} avisos={avisos} />,
        )}

        {seccion(
          t('settings.fields.title'),
          t('settings.fields.description'),
          <CamposEditor datos={borrador.fields} onChange={fields => cambiar({ fields })} avisos={avisos} />,
        )}

        {seccion(
          t('settings.quote.title'),
          t('settings.quote.description'),
          <>
            {numero('depositPercent', t('settings.quote.deposit'), t('settings.quote.depositHint'), 'work-orders-deposit')}
            {borrador.markupPercent !== null &&
              numero('markupPercent', t('settings.quote.markup'), t('settings.quote.markupHint'), 'work-orders-markup')}
            {numero('validityDays', t('settings.quote.validity'), t('settings.quote.validityHint'), 'work-orders-validity')}
            <div className="flex flex-col gap-3">
              <Label id="wo-tax">{t('settings.quote.tax')}</Label>
              <RadioGroup
                aria-labelledby="wo-tax"
                className="flex flex-wrap gap-x-6 gap-y-3"
                value={borrador.ivaTratamiento}
                onValueChange={v => cambiar({ ivaTratamiento: v as TasaDeEncargo })}
                data-tour="work-orders-tax"
              >
                {TASAS.map(tasa => (
                  <div key={tasa} className="flex items-center gap-2">
                    <RadioGroupItem id={`wo-${tasa}`} value={tasa} />
                    <Label htmlFor={`wo-${tasa}`} className="cursor-pointer font-normal">
                      {t(`settings.quote.taxOptions.${tasa}`)}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </div>
          </>,
        )}

        {seccion(
          t('settings.customer.title'),
          t('settings.customer.description'),
          <>
            {parrafo('terms', 'work-orders-terms')}
            {parrafo('howToPay', 'work-orders-how-to-pay')}
            {campo(
              'contactPhone',
              t('settings.customer.phone'),
              t('settings.customer.phoneHint'),
              <PhoneInput
                id="wo-contactPhone"
                className="max-w-sm"
                value={borrador.contactPhone}
                onChange={contactPhone => cambiar({ contactPhone })}
                invalid={!!errorDe('contactPhone')}
                aria-describedby={avisos.props('contactPhone')['aria-describedby']}
              />,
            )}
          </>,
        )}

        {factura &&
          seccion(
            t('settings.invoice.title'),
            t('settings.invoice.description'),
            <>
              {(['product', 'unit'] as const).map(tipo => {
                const llave = tipo === 'product' ? 'satProductKey' : 'satUnitKey'
                return (
                  <div key={tipo} className="flex flex-col gap-1.5" data-tour={`work-orders-sat-${tipo}`}>
                    <Label htmlFor={`wo-${llave}`}>{t(`cfdi:satKeys.${tipo}Key`)}</Label>
                    <SatKeyPicker
                      type={tipo}
                      venueId={venueId}
                      value={borrador[llave]}
                      onChange={clave => cambiar({ [llave]: clave })}
                      {...avisos.props(llave)}
                    />
                    {avisos.texto(llave)}
                  </div>
                )
              })}
            </>,
          )}
      </fieldset>

      {/* Lo que explica por qué no se puede guardar va aquí, junto al botón: la página es larga y arriba o al final no se ve. */}
      <div
        className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col gap-3 border-t border-input bg-background px-4 py-3 md:-mx-6 md:-mb-6 md:px-6"
        data-tour="work-orders-settings-bar"
        data-pie-pegado
      >
        {fallo !== null && !conflicto && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            {/* Sin respuesta pudo guardarse: el título no dice que no. */}
            <AlertTitle className="line-clamp-none">
              {t(guardadoSinConfirmar(fallo) ? 'settings.unconfirmed' : 'settings.saveError')}
            </AlertTitle>
            <AlertDescription>{motivoDelError(fallo, t('settings.unconfirmedHint'))}</AlertDescription>
          </Alert>
        )}
        {lecturaCaida && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              <p>{t('settings.staleRead')}</p>
              <BotonReintentar query={query} className="mt-2" />
            </AlertDescription>
          </Alert>
        )}
        {conflicto && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle className="line-clamp-none">{t('settings.conflict')}</AlertTitle>
            <AlertDescription>
              <p>{t('settings.conflictHint')}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => void recargar()}
                disabled={query.isFetching}
                data-tour="work-orders-settings-reload"
              >
                {t('settings.reload')}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex items-center justify-end gap-3">
          {cambio && !guardar.isPending && <p className="text-sm text-muted-foreground">{t('settings.unsaved')}</p>}
          <Button
            type="button"
            onClick={() => void enviar()}
            disabled={!cambio || guardar.isPending || conflicto || lecturaCaida}
            data-tour="work-orders-settings-save"
          >
            {guardar.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            {t(guardar.isPending ? 'settings.saving' : 'settings.save')}
          </Button>
        </div>
      </div>

      <AlertDialog open={preguntar} onOpenChange={setPreguntar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.template.confirmTitle', { name: plantillaPorPoner && t(`settings.template.options.${plantillaPorPoner.key}`) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {plantillaPorPoner && piezasSueltas(plantillaPorPoner) > 0 && (
                <span className="mb-2 block">{t('settings.template.confirmPieces', { count: piezasSueltas(plantillaPorPoner) })}</span>
              )}
              {t('settings.template.confirmDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('settings.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => plantillaPorPoner && setBorrador(b => conPlantilla(b, plantillaPorPoner))}>
              {t('settings.template.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Sin onOpenChange: «Salir sin guardar» también cierra la ventana, y con stay() cancelaría la navegación que leave() acaba de dejar pasar. */}
      <AlertDialog open={salida.asking}>
        <AlertDialogContent onEscapeKeyDown={salida.stay}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('quote.leave.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('quote.leave.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={salida.stay}>{t('quote.leave.stay')}</AlertDialogCancel>
            <AlertDialogAction onClick={salida.leave} data-tour="work-orders-settings-leave-confirm">
              {t('quote.leave.go')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
