// Planes libres D3a: «Tu plan» que se ve (plan B2-B4, «D3a»; Codex d3 plan r1 #8–#10, r2 H7, r3 H7): el plan por su nombre, su acceso y
// su suscripción, y la tabla de planes. D3b: los botones de tarjeta y compra avisan `onAccion` y la página abre su ventana. La
// transferencia llega con D3c.
import { Check } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PlanComparison } from '@/components/billing/PlanComparison'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PLAN_TIERS, salesWhatsAppLink } from '@/config/plan-catalog'
import { PLAN_COMPARISON, nombreDeFila } from '@/config/plan-comparison'
import type { PlanQueAbreLaFuncion } from '@/hooks/use-tier-feature-access'
import { useToast } from '@/hooks/use-toast'
import { useNombresDelPlan } from '@/hooks/usePlanOffer'
import { fmtPesos } from '@/lib/fmtPesos'
import { esPrecioDeLista, sinIva } from '@/lib/sinIva'
import { textoDelAnual } from '@/lib/textoDelAnual'
import { cn } from '@/lib/utils'
import type { PasarAGratisConNombres, PlanState } from '@/services/features.service'
import type { FeatureGrid, FeatureGridOffer } from '@/services/hybridBilling.service'
import type { PlanPublico } from '@/services/planOffer.service'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { botonesQueSePintan, destinoDeElegir, type BotonDeTuPlan } from './botonesDeTuPlan'
import type { CambioDeLaTarjeta } from './CambioDeLaTarjeta'
import type { PlanAComprar } from './ComprarPlan'
import { EstadoDelPlanDeHoy, type EstadoDelPlanDeHoyProps } from './EstadoDelPlanDeHoy'
import { funcionesALaVista, loQueAgrega } from './funcionesDeLaTarjeta'
import type { DeudaDelPlan } from './PagarAhora'
import { originOf } from './planActions'
import type { PlanDeLaTarjeta } from './TarjetaDelPlan'

type Intervalo = 'MONTHLY' | 'YEARLY'
const TIPOS_DE_ACCESO = ['CORTESIA', 'PRUEBA', 'PREPAGO', 'PRORROGA']
const MANAGE = 'billing:subscriptions:manage'
/** Lo que traen todos los planes sin ser una función del editor: es lo que dice la tarjeta de Gratis. */
const LA_BASE = PLAN_COMPARISON.flatMap(c => c.rows.filter(fila => fila.values?.FREE === true))

/** Lo que pide un botón de dinero (D3b): la página abre su ventana. */
export type AccionDeTuPlan =
  | { tipo: 'COMPRAR'; plan: PlanAComprar }
  | { tipo: 'TARJETA'; plan: PlanDeLaTarjeta }
  | { tipo: 'CAMBIO'; cambio: CambioDeLaTarjeta }
  | { tipo: 'PAGAR_AHORA'; deuda: DeudaDelPlan }
  | { tipo: 'PASAR_A_GRATIS' }

/** Un texto del SERVIDOR sólo cuenta si es texto con algo: un valor que no cuadra no se pinta. */
const texto = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)

export function TuPlanLibre({
  plan,
  grid,
  escalera,
  planesPublicos,
  nombresDeFunciones,
  destacadas = [],
  pasarAGratis,
  can,
  onAccion,
  ...deHoy
}: {
  plan: PlanState
  grid: FeatureGrid
  escalera: PlanQueAbreLaFuncion[]
  planesPublicos: PlanPublico[]
  /** Los nombres de la oferta pública (`featureNames`), para lo que la cuadrícula no nombra. */
  nombresDeFunciones?: Record<string, { es?: string; en?: string; fr?: string }>
  /** Las funciones que se nombran primero, según el giro del negocio. */
  destacadas?: string[]
  /** «Pasar a Gratis y conservar funciones», con los nombres de los dos planes; sin él, no hay botón. */
  pasarAGratis?: PasarAGratisConNombres | null
  can: (permiso: string) => boolean
  onAccion: (accion: AccionDeTuPlan) => void
} & Pick<
  EstadoDelPlanDeHoyProps,
  'canCard' | 'busy' | 'onCancel' | 'onReactivate' | 'onUpdatePayment' | 'onPonerTarjeta' | 'abriendoTarjeta'
>) {
  const { t, i18n } = useTranslation('billing')
  const { formatDate, formatDateTime } = useVenueDateTime()
  const { toast } = useToast()
  const nombreDelTier = useNombresDelPlan(plan.cotizacion)
  const [intervalo, setIntervalo] = useState<Intervalo>('MONTHLY')
  const idioma = (['es', 'en', 'fr'] as const).find(code => i18n.language?.startsWith(code)) ?? 'es'
  const money = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(value)
  const fecha = (value: unknown) => (texto(value) ? formatDate(value as string) : null)

  // Nunca vacío: el de la v2, el del Básico híbrido de hoy (r1 #10) o el del tier. Con el Básico híbrido de antes (`planId: null`) manda
  // el Básico: `planName` puede ser el de una prueba de Pro ya terminada (Codex d3a r5 #1). Si ya no da acceso, no es su plan (está en
  // Gratis) y se avisa como en la página de hoy (PlanRow) (r4 #4).
  const basico = plan.planId == null ? plan.basicPlan : null
  const basicoSinAcceso = basico && !basico.active ? texto(basico.name) : null
  const nombre = basico
    ? ((basico.active ? texto(basico.name) : null) ?? nombreDelTier('FREE'))
    : (texto(plan.planName) ?? nombreDelTier(!plan.planTier || plan.planTier === 'GRATIS' ? 'FREE' : plan.planTier))
  // r6 #2: el Básico de antes sin acceso está en Gratis: su columna dice «Tu plan».
  const suPlan = texto(plan.planId) ?? (basicoSinAcceso ? (escalera.find(p => p.rango <= 0)?.id ?? null) : null)

  const local = plan.planLocal
  // El fin guardado es el primer instante SIN acceso: se dice el último día con él, el mismo que escribió quien dio la cortesía.
  const fin = Date.parse(texto(local?.hasta) ?? '')
  const ultimoDia = Number.isNaN(fin) ? null : fecha(new Date(fin - 1).toISOString())
  const acceso =
    local && texto(local.planName) && ultimoDia
      ? t(`tuPlan.acceso.${TIPOS_DE_ACCESO.includes(local.tipo) ? local.tipo : 'otro'}`, { plan: local.planName, date: ultimoDia })
      : null
  const ob = plan.obligacion
  // Sólo al día se promete el cobro: cobrando, fallido o en revisión, la fecha y el importe ya no son ciertos.
  const cobraEl = ob?.estado === 'AL_DIA' ? fecha(ob.seCobraEl) : null
  // Codex d3a r1 H8: con un plan local (cortesía, prueba) encima de una suscripción clásica o un contrato de antes, el SERVIDOR no manda
  // obligación, pero esa suscripción sigue cobrando por fuera. La clásica se dice aquí con lo que ya trae su origen; el contrato de
  // antes sale en «Tus contratos».
  const origen = originOf(plan)
  const porFuera = !!local && (origen.kind === 'CLASSIC' || origen.kind === 'CONTRACT')
  // Quien trae un plan de hoy conserva su fecha, su aviso y sus botones. No: el contrato de un plan nuevo (`planId`), ni una cortesía de
  // hoy con un acceso nuevo encima (`local`), que nombraría dos planes. Clásica y contrato siguen: cobran.
  const conElDeHoy = origen.kind !== 'NONE' && !origen.planId && !(origen.kind === 'COMP' && local)
  const clasica = !ob && porFuera && origen.kind === 'CLASSIC' && origen.tier ? origen : null
  const renuevaEl =
    clasica && !clasica.cancelAt && !clasica.faltaTarjeta && plan.state === 'active' ? fecha(clasica.currentPeriodEnd) : null
  // El importe de una suscripción es su precio, no lo que se cobrará ese día (con saldo a favor o pendiente se cobra otra cosa): se dice
  // como precio por mes o por año. El de un APUNTE sí es lo que se cobrará.
  const porPeriodo = ob?.intervalo === 'YEARLY' ? 'seRenuevaAlAno' : ob?.intervalo === 'MONTHLY' ? 'seRenuevaAlMes' : null
  const conImporte = ob?.tipo !== 'SUSCRIPCION' ? 'conImporte' : porPeriodo
  const suscripcion =
    ob && texto(ob.planName)
      ? cobraEl && conImporte && typeof ob.importeCents === 'number'
        ? t(`tuPlan.suscripcion.${conImporte}`, { plan: ob.planName, date: cobraEl, amount: money(ob.importeCents / 100) })
        : cobraEl
          ? t('tuPlan.suscripcion.conFecha', { plan: ob.planName, date: cobraEl })
          : t('tuPlan.suscripcion.sola', { plan: ob.planName })
      : clasica?.tier
        ? renuevaEl
          ? t('tuPlan.suscripcion.conFecha', { plan: nombreDelTier(clasica.tier), date: renuevaEl })
          : t('tuPlan.suscripcion.sola', { plan: nombreDelTier(clasica.tier) })
        : null
  // Codex d3a r3 #2: el día en que pasa a Gratis lo dice el SERVIDOR (toda la cadena de periodos con su gracia; null si algo lo renueva).
  const pasaAGratisEl = fecha(plan.pasaAGratisEl)
  const fallo = plan.cobroFallido && fecha(plan.cobroFallido.el) && fecha(plan.cobroFallido.hasta) ? plan.cobroFallido : null
  const mensaje = texto(plan.mensajeDelCobro)
  // Arriba también se dice el día en que pasa a Gratis, si ahí nada dice ya hasta cuándo. Un día que ya pasó no cuenta: en sus 3 días, el
  // renglón de su prueba sigue diciendo cuándo terminó.
  const ahora = Date.now()
  const yaDiceHastaCuando =
    !!(cobraEl || fallo || mensaje) ||
    (!!acceso && fin > ahora) ||
    (conElDeHoy && Date.parse(origen.cancelAt ?? origen.currentPeriodEnd ?? '') > ahora)

  // Con el plan ya pagado (suscripción), la tarjeta se cambia en «Métodos de pago», con su permiso: la ventana de aquí es sólo para
  // una tarjeta guardada que todavía no cobra (APUNTE).
  const tarjetaEnMetodos = ob?.tipo === 'SUSCRIPCION'
  const botones = botonesQueSePintan(plan.botones, can).filter(
    boton => boton !== 'CAMBIAR_TARJETA' || !tarjetaEnMetodos || can('billing:payment-methods:manage'),
  )
  const subeA = plan.subeA && texto(plan.subeA.planId) && texto(plan.subeA.planName) ? plan.subeA : null
  const enGratis = escalera.some(p => p.rango <= 0 && p.id === suPlan)
  const elegir = destinoDeElegir(plan, enGratis)
  // Su último cobro sigue abierto, o le queda uno de su plan anterior: qué hacer para poder elegir otro, con los botones de arriba.
  const avisarDelCobro = (planName: string) => {
    const caso =
      ob?.estado === 'COBRANDO'
        ? 'cobrando'
        : !botones.includes('PAGAR_AHORA')
          ? 'delPlanAnterior'
          : botones.includes('QUITAR_TARJETA')
            ? 'sinPagar'
            : 'sinPagarNiQuitar'
    const nombres = { pagar: t('tuPlan.d3b.botones.PAGAR_AHORA'), quitar: t('tuPlan.d3b.botones.QUITAR_TARJETA') }
    toast({ title: t(`tuPlan.d3b.elegir.${caso}`, { plan: planName, ...nombres }), duration: 10_000 })
  }

  // D3b: qué pide cada botón, con lo que mandó el SERVIDOR (B2-S2). Sin el dato que necesita, el botón no se pinta.
  const intervaloDe = (value: unknown): Intervalo => (value === 'YEARLY' ? 'YEARLY' : 'MONTHLY')
  const cobro = plan.cobroAlVencer
  const deLaTarjeta = plan.planDeLaTarjeta && texto(plan.planDeLaTarjeta.planId) ? plan.planDeLaTarjeta : null
  const gratisNombre = escalera.find(p => p.rango <= 0)?.nombre ?? nombreDelTier('FREE')
  // Con otro acceso encima que sigue después de los 3 días del cobro, sin la tarjeta no pasa a Gratis. Que haya `planLocal` no basta: en
  // esos días también es su propio plan, el que acaba de terminar (con la misma fecha).
  const quedaOtroAcceso = origen.kind === 'COMP' || Date.parse(local?.finDeGracia ?? '') > Date.parse(ob?.hasta ?? '')
  const accionDe = (boton: BotonDeTuPlan): AccionDeTuPlan | null => {
    switch (boton) {
      case 'PAGAR_CON_TARJETA':
        return deLaTarjeta ? { tipo: 'COMPRAR', plan: { ...deLaTarjeta, intervalo: intervaloDe(ob?.intervalo) } } : null
      case 'GUARDAR_TARJETA':
      case 'CAMBIAR_TARJETA':
        return deLaTarjeta ? { tipo: 'TARJETA', plan: { ...deLaTarjeta, intervalo: intervaloDe(cobro?.intervalo ?? ob?.intervalo) } } : null
      case 'QUITAR_TARJETA':
        return ob && texto(ob.id) && typeof ob.revision === 'number'
          ? {
              tipo: 'CAMBIO',
              cambio: {
                tipo: 'QUITAR',
                obligacionId: ob.id,
                revision: ob.revision,
                planName: ob.planName,
                ultimos4: cobro?.ultimos4 ?? null,
                sigueHasta: ob.sigueHasta ?? null,
                enLaGracia: ob.estado === 'FALLO' || ob.estado === 'REVISAR',
                pasaAGratis: !quedaOtroAcceso,
                gratis: gratisNombre,
              },
            }
          : null
      case 'PAGA_12_MESES': {
        const doce = plan.pagaDoce
        if (!doce || !texto(doce.planId)) return null
        if (doce.via === 'APUNTE')
          return cobro && texto(cobro.apunteId) && typeof doce.importeCents === 'number'
            ? {
                tipo: 'CAMBIO',
                cambio: {
                  tipo: 'ANUAL',
                  apunteId: cobro.apunteId,
                  revision: cobro.revision,
                  planName: doce.planName,
                  importeCents: doce.importeCents,
                  desde: cobro.seCobraEl ?? null,
                },
              }
            : null
        const anual = { planId: doce.planId, planName: doce.planName, intervalo: 'YEARLY' as const }
        return doce.via === 'GUARDAR' ? { tipo: 'TARJETA', plan: anual } : { tipo: 'COMPRAR', plan: anual }
      }
      case 'PAGAR_AHORA':
        return { tipo: 'PAGAR_AHORA', deuda: { planName: ob?.planName ?? nombre } }
      case 'SUBE_A':
        return subeA ? { tipo: 'COMPRAR', plan: { planId: subeA.planId, planName: subeA.planName, intervalo } } : null
      default:
        return null
    }
  }
  const etiquetaDe = (boton: BotonDeTuPlan) =>
    boton === 'SUBE_A' && subeA ? t('tuPlan.d3b.botones.SUBE_A', { plan: subeA.planName }) : t(`tuPlan.d3b.botones.${boton}`)

  const nombresPorCodigo = new Map(grid.entries.flatMap(e => (e.featureCode ? [[e.featureCode, e.names] as const] : [])))
  const nombreDeFuncion = (code: string) => {
    const deLaCuadricula = nombresPorCodigo.get(code)
    const deLaOferta = nombresDeFunciones?.[code]
    return (
      texto(deLaCuadricula?.[idioma]) ??
      texto(deLaOferta?.[idioma]) ??
      texto(deLaCuadricula?.es) ??
      texto(deLaOferta?.es) ??
      t(`hybrid.featureNames.${code}`, { defaultValue: code })
    )
  }
  const usuariosTexto = (usuarios: number | null | undefined) =>
    usuarios === null ? t('tuPlan.tabla.sinTope') : typeof usuarios === 'number' ? t('tuPlan.tabla.usuarios', { count: usuarios }) : null
  // Como la fila de hoy (PlanRow): sólo un precio de lista se anuncia «+ IVA»; lo demás, con IVA incluido.
  const precioTexto = (precio: number, ivaAparte = false, alAnio = intervalo === 'YEARLY') =>
    `${money(ivaAparte ? sinIva(precio) : precio)}${t(alAnio ? 'plan.perYear' : 'plan.perMonth')}`
  // Quien trae un plan de hoy ve en su columna lo que de verdad paga, con su periodicidad: su precio puede ser de antes o traer cupón.
  // Sin cupón, el de su suscripción va «+ IVA», como las demás columnas; su fila de hoy (`planPillPrice`) lo dice con IVA incluido.
  // El contrato de un plan nuevo lo trae en `suVersion`.
  const pagaHoy = !origen.planId && origen.tier && origen.price ? (origen.discount?.gross ?? origen.price.gross) : null
  const pagaHoyMasIva = origen.kind === 'CLASSIC' && !origen.discount
  const pagaHoyTexto = pagaHoy !== null ? precioTexto(pagaHoy, pagaHoyMasIva, origen.interval === 'year') : null
  /** El precio de una tarjeta: el número en grande, su periodo y cómo va el IVA. */
  const precioDe = (precio: number, ivaAparte = false, alAnio = intervalo === 'YEARLY') => ({
    monto: fmtPesos(ivaAparte ? sinIva(precio) : precio),
    cada: t(alAnio ? 'plan.perYear' : 'plan.perMonth'),
    iva: t(ivaAparte ? 'plan.plusIva' : 'plan.ivaIncluded'),
  })

  const ofertas = grid.planesDeLaOferta ?? {}
  const conAnual = escalera.some(p => p.rango > 0 && ofertas[`${p.id}:YEARLY`])
  const ofertaDe = (id: string): FeatureGridOffer | undefined => ofertas[intervalo === 'YEARLY' ? `${id}:YEARLY` : id]
  // «2 meses gratis» sólo si lo cumplen todos los planes a la venta, como en el alta (`PlanPicker`).
  const anuales = escalera.flatMap(p => {
    const [mes, anio] = [ofertas[p.id], ofertas[`${p.id}:YEARLY`]]
    return p.rango > 0 && mes && anio && !mes.fueraDeVenta ? [textoDelAnual(Math.round(mes.price * 100), Math.round(anio.price * 100))] : []
  })
  const dosMesesGratis = anuales.length > 0 && anuales.every(texto => texto?.tipo === 'dosMesesGratis')

  // Codex d3a r1 H7: «Tu versión» sólo si es otra; la de un plan que ya no se vende es la misma publicación (un renglón).
  const otraVersionDe = (oferta?: FeatureGridOffer) =>
    oferta?.suVersion && oferta.suVersion.publicationId !== oferta.publicationId ? oferta.suVersion : undefined
  // Lo que trae cada plan, para «Todo lo de…» y para la tabla completa: el suyo, con SU versión (es la que le cotiza la compra).
  const planesConFunciones = escalera.flatMap(({ id, nombre, rango }) => {
    const gratis = rango <= 0 ? planesPublicos.find(p => p.id === id) : undefined
    if (gratis) return [{ id, nombre, rango, features: gratis.features, usuarios: gratis.usuarios }]
    const oferta = ofertaDe(id) ?? ofertas[id]
    if (!oferta) return []
    const deEl = otraVersionDe(oferta) ?? oferta
    return [{ id, nombre, rango, features: deEl.includedFeatureCodes, usuarios: deEl.usuarios ?? null }]
  })
  // «Todo lo de Clásico 2025» no le dice nada a quien ya no lo puede contratar.
  const deQuienHereda = planesConFunciones.filter(p => !ofertas[p.id]?.fueraDeVenta)

  const renglonDeFuncion = (key: string, nombre: string, cambia = false) => (
    <li key={key} className="flex items-start gap-2">
      <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 break-words">
        {nombre}
        {cambia && (
          <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
            {t('tuPlan.tabla.cambia')}
          </Badge>
        )}
      </span>
    </li>
  )
  /** Las funciones de una tarjeta; con `otras` (su versión contra la de hoy), las que cambian van todas, primero y marcadas. */
  const funciones = (codes: string[], { hereda, otras, base }: { hereda?: string | null; otras?: string[]; base?: ReactNode } = {}) => {
    const cambian = otras ? codes.filter(code => !otras.includes(code)) : []
    const { visibles, resto } = funcionesALaVista(codes, [...new Set([...cambian, ...destacadas])], Math.max(5, cambian.length))
    return (
      <div className="space-y-2 text-sm">
        {hereda && <p className="font-medium">{t('plan.compare.plusFree', { plan: hereda })}</p>}
        <ul className="space-y-2">
          {base}
          {visibles.map(code => renglonDeFuncion(code, nombreDeFuncion(code), cambian.includes(code)))}
          {resto > 0 && <li className="pl-6 text-muted-foreground">{t('tuPlan.tabla.yMas', { count: resto })}</li>}
        </ul>
      </div>
    )
  }
  const contenido = ({
    testId,
    etiqueta,
    precio,
    usuarios,
    boton,
    lista,
  }: {
    testId: string
    etiqueta?: string
    precio: ReturnType<typeof precioDe>
    usuarios?: number | null
    boton?: ReactNode
    lista?: ReactNode
  }) => (
    <div className="space-y-4" data-testid={testId}>
      <div className="space-y-1">
        {etiqueta && <p className="text-sm font-medium">{etiqueta}</p>}
        <p>
          <span className="text-3xl font-semibold tracking-tight">{precio.monto}</span>
          <span className="text-sm text-muted-foreground">{precio.cada}</span>
        </p>
        {/* Un dato por renglón: juntos se parten a la mitad en una tarjeta angosta. */}
        <p className="text-sm text-muted-foreground">{precio.iva}</p>
        {usuariosTexto(usuarios) && <p className="text-sm text-muted-foreground">{usuariosTexto(usuarios)}</p>}
      </div>
      {boton}
      {lista}
    </div>
  )
  // En una fila, su tarjeta no lleva botón: el hueco deja las listas a la misma altura.
  const hueco = <div className="hidden h-9 @2xl:block" aria-hidden="true" />
  const lasSuyas = planesConFunciones.find(p => p.id === suPlan)?.features ?? []
  const elPopular = PLAN_TIERS.find(p => p.popular)?.id

  // Lo decide el SERVIDOR: aquí sólo se dice por qué hoy no se puede, qué hacer antes y hasta cuándo.
  const conservar = grid.purchasesEnabled ? pasarAGratis : null
  const porQueNo =
    conservar &&
    (!can(MANAGE)
      ? t('hybrid.permission')
      : conservar.como === 'ESPERAR'
        ? t(`tuPlan.conservar.espera.${conservar.motivo}`, {
            context:
              conservar.motivo === 'CUANDO_TERMINE' && conservar.eligeHasta
                ? 'hasta'
                : conservar.motivo === 'SE_VA_A_COBRAR' && conservar.prueba
                  ? 'prueba'
                  : undefined,
            plan: conservar.plan,
            termina: conservar.termina && formatDateTime(conservar.termina),
            hasta: conservar.eligeHasta && formatDateTime(conservar.eligeHasta),
            quitar: t('tuPlan.d3b.botones.QUITAR_TARJETA'),
          })
        : null)

  return (
    <div className="space-y-6">
      <section className="space-y-2 rounded-2xl border border-input p-5 sm:p-6" data-tour="tu-plan-encabezado">
        <h2 className="text-xl font-semibold">{t('tuPlan.titulo', { plan: nombre })}</h2>
        {basicoSinAcceso && <p className="text-sm text-muted-foreground">{t('plan.basic.inactive', { name: basicoSinAcceso })}</p>}
        {acceso && <p className="text-sm">{acceso}</p>}
        {suscripcion && <p className="text-sm">{suscripcion}</p>}
        {/* Sin acceso por falta de pago y con su plan ya fuera de la venta, la escalera no trae su columna: lo que paga se dice aquí. */}
        {pagaHoyTexto && origen.tier && !escalera.some(p => p.id === origen.tier) && (
          <p className="text-sm">
            {[nombreDelTier(origen.tier), pagaHoyTexto, t(pagaHoyMasIva ? 'plan.plusIva' : 'plan.ivaIncluded')].join(' · ')}
          </p>
        )}
        {conElDeHoy && (
          <EstadoDelPlanDeHoy
            {...deHoy}
            origin={origen}
            planState={plan}
            grandfathered={plan.grandfathered ?? false}
            canManage={can(MANAGE)}
          />
        )}
        {fallo ? (
          <p role="alert" className="text-sm text-destructive">
            {mensaje ?? t('tuPlan.cobroFallido', { el: fecha(fallo.el), hasta: fecha(fallo.hasta) })}
          </p>
        ) : (
          mensaje && <p className="text-sm text-muted-foreground">{mensaje}</p>
        )}
        {pasaAGratisEl && !yaDiceHastaCuando && (
          <p className="text-sm">{t('tuPlan.tabla.pasarAGratis', { date: pasaAGratisEl, plan: gratisNombre })}</p>
        )}
        {botones.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 pt-1 text-sm">
            {botones.map((boton, i) => {
              if (boton === 'HABLAR')
                return (
                  <Button key={boton} asChild size="sm" variant="outline">
                    <a
                      href={salesWhatsAppLink(t('tuPlan.hablarMensaje', { plan: nombre }))}
                      target="_blank"
                      rel="noreferrer"
                      data-tour="tu-plan-hablar"
                    >
                      {t('tuPlan.hablar')}
                    </a>
                  </Button>
                )
              if (boton === 'CAMBIAR_TARJETA' && tarjetaEnMetodos)
                return (
                  <Button key={boton} asChild size="sm" variant={i === 0 ? 'default' : 'outline'}>
                    <Link to="../payment-methods" relative="path" data-tour="tu-plan-cambiar-tarjeta">
                      {etiquetaDe(boton)}
                    </Link>
                  </Button>
                )
              const accion = accionDe(boton)
              // «Pagar con tarjeta» desde Gratis (sin plan que pagar) o «Sube a…» sin nombre: se elige en la tabla.
              if (!accion)
                return boton === 'PAGAR_CON_TARJETA' || boton === 'SUBE_A' ? (
                  <Button key={boton} asChild size="sm" variant={i === 0 ? 'default' : 'outline'}>
                    <a href="#tu-plan-tabla" data-tour="tu-plan-sube-a">
                      {boton === 'SUBE_A' ? t('tuPlan.subeASinNombre') : t('tuPlan.d3b.botones.ELIGE')}
                    </a>
                  </Button>
                ) : null
              return (
                <Button
                  key={boton}
                  size="sm"
                  variant={i === 0 ? 'default' : 'outline'}
                  onClick={() => onAccion(accion)}
                  data-tour={`tu-plan-${boton.toLowerCase().replace(/_/g, '-')}`}
                >
                  {etiquetaDe(boton)}
                </Button>
              )
            })}
          </div>
        )}
      </section>

      {/* `@container`: la rejilla responde a SU ancho; en Ajustes hay dos menús a la izquierda y la pantalla dice de más. */}
      <section id="tu-plan-tabla" tabIndex={-1} className="@container space-y-4" data-tour="tu-plan-tabla">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t('tuPlan.tabla.titulo')}</h2>
          {conAnual && (
            <div
              className="inline-flex rounded-full border border-input bg-muted/60 p-1 text-sm font-semibold"
              role="group"
              data-tour="tu-plan-intervalo"
            >
              {(['MONTHLY', 'YEARLY'] as const).map(value => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={intervalo === value}
                  onClick={() => setIntervalo(value)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 transition',
                    intervalo === value ? 'bg-foreground text-background' : 'text-muted-foreground',
                  )}
                >
                  {t(value === 'YEARLY' ? 'plan.billing.annual' : 'plan.billing.monthly')}
                  {value === 'YEARLY' && dosMesesGratis && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold',
                        intervalo === 'YEARLY'
                          ? 'bg-emerald-400 text-emerald-950'
                          : 'bg-emerald-400/15 text-emerald-600 dark:text-emerald-400',
                      )}
                    >
                      {t('plan.billing.save')}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className={cn('grid gap-4 @md:grid-cols-2', escalera.length === 5 ? '@2xl:grid-cols-3 @5xl:grid-cols-5' : '@2xl:grid-cols-4')}>
          {escalera.map(peldano => {
            const esSuyo = suPlan === peldano.id
            const gratis = peldano.rango <= 0 ? planesPublicos.find(p => p.id === peldano.id) : undefined
            const oferta = peldano.rango > 0 ? ofertaDe(peldano.id) : undefined
            const suVersion = otraVersionDe(oferta)
            const loQuePaga =
              origen.tier === peldano.id && pagaHoy !== null ? precioDe(pagaHoy, pagaHoyMasIva, origen.interval === 'year') : null
            const deEste = planesConFunciones.find(p => p.id === peldano.id)
            const agrega = deEste && loQueAgrega(deEste, deQuienHereda)
            // La tabla nunca ofrece lo que el SERVIDOR no (r3 H7): con la compra ofrecida, «Elegir» la abre (D3b). Va junto al precio: al pie
            // de la columna quedaba a tres pantallas.
            const seElige = !!oferta && !oferta.fueraDeVenta && !esSuyo
            // A quien ya trae todo lo de Pro (Premium, o un plan de campaña) no se le empuja a contratarlo.
            const destacado = seElige && peldano.id === elPopular && !!deEste?.features.some(c => !lasSuyas.includes(c))
            // Lo que ya paga al día (una suscripción, en este intervalo) el SERVIDOR no lo vuelve a vender (`PLAN_YA_CONTRATADO`): pasa
            // con una cortesía mayor encima. En Gratis con esa suscripción viva (se le devolvió el cobro) no: «Elegir» dice cómo recuperarlo.
            const yaLoPaga =
              elegir !== 'RESOLVER_COBRO' &&
              ob?.tipo === 'SUSCRIPCION' &&
              ob.estado === 'AL_DIA' &&
              ob.planId === peldano.id &&
              ob.intervalo === intervalo
            const botonElegir =
              seElige && yaLoPaga ? (
                <p className="flex min-h-9 items-center text-sm text-muted-foreground">{t('tuPlan.tabla.yaLoPagas')}</p>
              ) : seElige && (elegir === 'COMPRA' || elegir === 'RESOLVER_COBRO') && can(MANAGE) ? (
                <Button
                  variant={destacado ? 'default' : 'outline'}
                  className="w-full"
                  onClick={() =>
                    elegir === 'COMPRA'
                      ? onAccion({ tipo: 'COMPRAR', plan: { planId: peldano.id, planName: peldano.nombre, intervalo } })
                      : avisarDelCobro(peldano.nombre)
                  }
                  data-tour="tu-plan-elegir"
                >
                  {t('tuPlan.tabla.elegir')}
                </Button>
              ) : seElige && elegir === 'HABLAR' ? (
                <Button asChild variant={destacado ? 'default' : 'outline'} className="w-full">
                  <a
                    href={salesWhatsAppLink(t('tuPlan.elegirMensaje', { plan: peldano.nombre }))}
                    target="_blank"
                    rel="noreferrer"
                    data-tour="tu-plan-elegir"
                  >
                    {t('tuPlan.tabla.elegir')}
                  </a>
                </Button>
              ) : null
            return (
              <article
                key={peldano.id}
                id={`tu-plan-${peldano.id}`}
                tabIndex={-1}
                className={cn(
                  'flex flex-col gap-4 rounded-2xl border border-input bg-card p-5 @2xl:p-4 @4xl:p-5',
                  esSuyo && 'border-foreground ring-1 ring-foreground',
                )}
                data-tour="tu-plan-columna"
              >
                <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <h3 className="text-lg font-semibold">{peldano.nombre}</h3>
                  {esSuyo ? <Badge variant="secondary">{t('tuPlan.tabla.tuPlan')}</Badge> : destacado && <Badge>{t('plan.popular')}</Badge>}
                </div>
                {peldano.rango <= 0 ? (
                  <>
                    {contenido({
                      testId: 'tu-plan-gratis',
                      precio: { monto: fmtPesos(0), cada: '', iva: t('plan.forever') },
                      usuarios: gratis?.usuarios,
                      boton: hueco,
                      lista: funciones(gratis?.features ?? [], {
                        base: LA_BASE.map(fila => renglonDeFuncion(fila.key, nombreDeFila(fila, t, i18n.language))),
                      }),
                    })}
                    {/* Gratis no es una compra (r2 H7): sólo dice cuándo pasa a Gratis, el día que manda el SERVIDOR (también al Básico
                        híbrido de antes). Quitar la renovación llega con D3b. */}
                    {!esSuyo && pasaAGratisEl && (
                      <p className="text-sm text-muted-foreground">
                        {t('tuPlan.tabla.pasarAGratis', { date: pasaAGratisEl, plan: peldano.nombre })}
                      </p>
                    )}
                    {/* hz:e5b93316:D6: conservar funciones sueltas sí es una compra; su ventana es la de las funciones. */}
                    {conservar && (
                      <>
                        <Button
                          variant="outline"
                          className="h-auto w-full whitespace-normal"
                          disabled={!!porQueNo}
                          onClick={() => onAccion({ tipo: 'PASAR_A_GRATIS' })}
                          data-tour="tu-plan-conservar"
                        >
                          {t('tuPlan.conservar.boton', { gratis: conservar.gratis })}
                        </Button>
                        {porQueNo && <p className="text-sm text-muted-foreground">{porQueNo}</p>}
                      </>
                    )}
                  </>
                ) : !oferta ? (
                  loQuePaga ? (
                    contenido({ testId: 'tu-plan-version', precio: loQuePaga })
                  ) : (
                    <p className="text-sm text-muted-foreground">{t('plan.notOnSale')}</p>
                  )
                ) : (
                  <>
                    {suVersion ? (
                      <>
                        {contenido({
                          testId: 'tu-plan-version-suya',
                          etiqueta: t('tuPlan.tabla.tuVersion'),
                          precio: precioDe(suVersion.price),
                          usuarios: suVersion.usuarios,
                          // En la suya, no en la de hoy: es la que le cotiza la compra.
                          boton: botonElegir,
                          lista: funciones(suVersion.includedFeatureCodes, { otras: oferta.includedFeatureCodes }),
                        })}
                        <div className="border-t border-input pt-4">
                          {contenido({
                            testId: 'tu-plan-version-hoy',
                            etiqueta: t('tuPlan.tabla.hoy'),
                            precio: precioDe(oferta.price, esPrecioDeLista(oferta)),
                            usuarios: oferta.usuarios,
                            lista: funciones(oferta.includedFeatureCodes, { otras: suVersion.includedFeatureCodes }),
                          })}
                        </div>
                      </>
                    ) : (
                      contenido({
                        testId: 'tu-plan-version',
                        precio: loQuePaga ?? precioDe(oferta.price, esPrecioDeLista(oferta)),
                        usuarios: oferta.usuarios,
                        boton: botonElegir ?? (esSuyo && hueco),
                        lista: agrega && funciones(agrega.codes, { hereda: agrega.hereda }),
                      })
                    )}
                    {/* Un plan oculto no está retirado: se vende con su liga. */}
                    {oferta.fueraDeVenta && !oferta.oculto && (
                      <p className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
                        <span>{t('tuPlan.tabla.yaNoSeVende')}</span>
                        {/* §3.9: el suyo se sigue renovando igual aunque ya no se venda. */}
                        {esSuyo && <span>{t('tuPlan.tabla.seRenuevaIgual')}</span>}
                      </p>
                    )}
                  </>
                )}
              </article>
            )
          })}
        </div>
        <PlanComparison planes={planesConFunciones} selectedTier={suPlan ?? undefined} />
      </section>
    </div>
  )
}
