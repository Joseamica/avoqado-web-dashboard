import { Actualizando, AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga, reintentarCarga } from '@/lib/falloDeCarga'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { FileUp, Inbox, Landmark, Loader2, Plus, Scale, Sparkles, TriangleAlert } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { InfiniteScrollFooter } from '@/components/infinite-scroll-footer'
import { AccountingErrorState } from '@/components/accounting/AccountingErrorState'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useExpenses, useCreateExpense, useGenerateExpensePolicies, useImportExpenseXml, useMarkExpensePaid } from '@/hooks/useExpenses'
import { useLecturasViejas } from '@/lib/lecturaVieja'
import { expenseKeys, porQueNoEsDeducible, type ExpenseCategoria, type ExpenseDTO, type ExpenseMetodoPago } from '@/services/fiscal/expense.service'
import { hoyFiscal, mesFiscal } from '@/lib/diasDeNegocio'
import { Currency } from '@/utils/currency'
import { cn } from '@/lib/utils'

const SAMPLE: ExpenseDTO[] = [
  {
    id: 's1', proveedorRfc: 'CACO850101AB1', proveedorNombre: 'Café del Centro SA', tipoTercero: 'NACIONAL', comprobanteTipo: 'INGRESO',
    metodoPago: 'PUE', formaPago: '03', categoria: 'COSTO_MERCANCIA', fechaEmision: '2026-06-12', fechaPago: '2026-06-12',
    subtotalCents: 100000, descuentoCents: 0, ivaCents: 16000, iva16Cents: 16000, iva8Cents: 0, iepsCents: 0,
    isrRetenidoCents: 0, ivaRetenidoCents: 0, totalCents: 116000, deducible: true, ivaAcreditable: true,
    paymentStatus: 'PAID', paidCents: 116000, paidPeriod: '2026-06', posted: false, uuid: 'SAMPLE-UUID', serie: null, folio: 'A-101',
    source: 'MANUAL', status: 'REGISTERED', createdAt: '2026-06-12T12:00:00.000Z',
  },
]

const CATEGORIAS: ExpenseCategoria[] = ['COSTO_MERCANCIA', 'GASTO_GENERAL', 'ARRENDAMIENTO', 'COMBUSTIBLE', 'HONORARIOS', 'SERVICIOS', 'OTRO']

/** c_FormaPago del SAT, las más usadas primero. Sus nombres viven en `tenderTypes:form.satCodes`. */
const FORMAS_DE_PAGO = ['01', '03', '28', '04', '02', '05']

/** A qué tasa se compró. «No causa» es lo que no lleva IVA por ley (un donativo, la cuota del IEPS en gasolina). */
const PARTES = ['16', '8', '0', 'exento', 'noCausa'] as const
type Parte = (typeof PARTES)[number]
type TasaDeIva = Parte | 'varias'
/** Una factura en dólares pasada a pesos se desvía centavos entre sus partes y la compra: se confirma. Un peso o más es una compra que falta. */
const UN_PESO = 100

// Por texto y no `* 100`: con eso 40.785 da 4078.4999… y se va un centavo.
const peso = (s: string) => Math.round(Number(`${parseFloat(s) || 0}e2`)) || 0

function PayBadge({ status }: { status: ExpenseDTO['paymentStatus'] }) {
  const { t } = useTranslation('reports')
  const map = {
    PAID: 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
    PARTIALLY_PAID: 'border-amber-500/40 text-amber-600 dark:text-amber-400',
    UNPAID: 'border-input text-muted-foreground',
  } as const
  return (
    <Badge variant="outline" className={cn('h-5 px-1.5 text-[10px]', map[status])}>
      {t(`expenses.payStatus.${status}`)}
    </Badge>
  )
}

/** «¿Con qué lo pagaste?», sin ninguna puesta: una de fábrica se guardaría sin leerla y sacaría el dinero de la cuenta equivocada. */
function FormaDePago({ id, value, onChange, categoria, totalCents }: { id: string; value: string; onChange: (v: string) => void; categoria: ExpenseCategoria; totalCents: number }) {
  const { t } = useTranslation('reports')
  const porQue = porQueNoEsDeducible(value, categoria, totalCents)
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t('expenses.formaPago.label')}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-11"><SelectValue placeholder={t('expenses.formaPago.placeholder')} /></SelectTrigger>
        <SelectContent>
          {FORMAS_DE_PAGO.map(f => (
            <SelectItem key={f} value={f}>{t(`tenderTypes:form.satCodes.${f}`)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {porQue && (
        <p role="status" className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t(`expenses.formaPago.${porQue}`)}
        </p>
      )}
    </div>
  )
}

function ExpensesInner() {
  const { t } = useTranslation('reports')
  const { venue, fullBasePath } = useCurrentVenue()
  const { can } = useAccess()
  const { hasAccess } = useTierFeatureAccess('CFDI')
  const canManage = can('accounting:manage')
  const [period, setPeriod] = useState(() => mesFiscal(venue?.timezone))
  const [modalOpen, setModalOpen] = useState(false)

  const query = useExpenses({ period }, { enabled: hasAccess })
  const listaVieja = useLecturasViejas(expenseKeys.all)
  const generateMutation = useGenerateExpensePolicies()
  const markPaidMutation = useMarkExpensePaid()
  const importMutation = useImportExpenseXml()
  const fileRef = useRef<HTMLInputElement>(null)
  const [payTarget, setPayTarget] = useState<ExpenseDTO | null>(null)
  const paginas = query.data?.pages
  const data = paginas?.[paginas.length - 1] // el resumen más reciente: cada página trae el de todo el periodo

  const onPickXml = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // permite re-subir el mismo archivo
    if (!file) return
    const xml = await file.text()
    importMutation.mutate(xml)
  }
  // Si alguien cambió el RFC a media lista, no se mezclan facturas de dos.
  const expenses = hasAccess ? paginas?.filter(p => p.rfc === data?.rfc).flatMap(p => p.expenses) ?? [] : SAMPLE
  const summary = hasAccess ? data?.summary : { count: 1, totalCents: 116000, ivaCents: 16000, deducibleCents: 100000 }
  const needsFiscalSetup = hasAccess && data?.needsFiscalSetup
  // Se acabaron las páginas y faltan: entró una factura más nueva mientras se bajaba. «Cargar más» vuelve a leer la lista.
  const faltan = !query.hasNextPage && expenses.length < (summary?.count ?? 0)
  // Sin leer los gastos no hay tarjetas en $0. Sin acceso la consulta nunca corre y se ve la muestra.
  const sinLeer = hasAccess && data === undefined

  return (
    <div className="p-4 space-y-5 bg-background">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{t('expenses.title')}</h1>
          <p className="text-sm text-muted-foreground">
            {data?.rfc
              ? t('subtitleSuffix', { base: t('expenses.subtitle'), suffix: t('chartOfAccounts.rfcLabel', { rfc: data.rfc }) })
              : t('expenses.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
          <div className="space-y-1">
            <label htmlFor="exp-period" className="block text-[10px] text-muted-foreground">{t('trialBalance.period')}</label>
            <Input id="exp-period" type="month" value={period} onChange={e => setPeriod(e.target.value)} className="h-10 w-40" />
          </div>
          {!needsFiscalSetup && canManage && hasAccess && (
            <>
              <input ref={fileRef} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={onPickXml} />
              <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={importMutation.isPending}>
                {importMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                {t('expenses.importXml')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => generateMutation.mutate(period)} disabled={generateMutation.isPending}>
                {generateMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {t('expenses.generate')}
              </Button>
              <Button size="sm" onClick={() => setModalOpen(true)}>
                <Plus className="w-4 h-4" />
                {t('expenses.new')}
              </Button>
            </>
          )}
        </div>
      </header>

      <Actualizando query={listaVieja} />
      {!sinLeer && <AvisoDeCarga query={query} hayDatos />}

      {/* Resumen */}
      {!needsFiscalSetup && !sinLeer && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SummaryCard label={t('expenses.summary.count')} value={String(summary?.count ?? 0)} />
          <SummaryCard label={t('expenses.summary.total')} value={Currency(summary?.totalCents ?? 0, true)} />
          <SummaryCard label={t('expenses.summary.iva')} value={Currency(summary?.ivaCents ?? 0, true)} />
          <SummaryCard label={t('expenses.summary.deducible')} value={Currency(summary?.deducibleCents ?? 0, true)} />
        </div>
      )}

      {sinLeer && !falloDeCarga(query) ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : sinLeer ? (
        <AccountingErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : needsFiscalSetup ? (
        <Card className="border-input">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Landmark className="w-8 h-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">{t('chartOfAccounts.needsFiscalSetupTitle')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('chartOfAccounts.needsFiscalSetupBody')}</p>
            <Link to={`${fullBasePath}/cfdi/configuracion`}>
              <Button size="sm" variant="outline">{t('chartOfAccounts.goToFiscalConfig')}</Button>
            </Link>
          </CardContent>
        </Card>
      ) : expenses.length === 0 && !faltan ? (
        <Card className="border-input">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Inbox className="w-8 h-8 text-emerald-500" />
            <p className="text-sm font-medium text-foreground">{t('expenses.emptyTitle')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('expenses.emptyBody')}</p>
            {canManage && (
              <Button size="sm" onClick={() => setModalOpen(true)}>
                <Plus className="w-4 h-4" />
                {t('expenses.new')}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="border-input">
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-input text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-normal">{t('expenses.col.proveedor')}</th>
                  <th className="px-3 py-2 font-normal">{t('expenses.col.fecha')}</th>
                  <th className="px-3 py-2 text-right font-normal">{t('expenses.col.iva')}</th>
                  <th className="px-3 py-2 text-right font-normal">{t('expenses.col.total')}</th>
                  <th className="px-3 py-2 font-normal">{t('expenses.col.metodo')}</th>
                  <th className="px-3 py-2 font-normal">{t('expenses.col.pago')}</th>
                  <th className="px-3 py-2 font-normal">{t('expenses.col.poliza')}</th>
                  {canManage && <th className="px-3 py-2 font-normal"></th>}
                </tr>
              </thead>
              <tbody>
                {expenses.map(e => (
                  <tr key={e.id} className="border-b border-input/40">
                    <td className="px-3 py-2">
                      <div className="font-medium text-foreground">{e.proveedorNombre}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{e.proveedorRfc}</div>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{e.fechaEmision}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{Currency(e.ivaCents, true)}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums text-foreground">{Currency(e.totalCents, true)}</td>
                    <td className="px-3 py-2"><span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{e.metodoPago}</span></td>
                    <td className="px-3 py-2">
                      <PayBadge status={e.paymentStatus} />
                      {e.paymentStatus === 'PAID' && e.formaPago && (
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {t(`tenderTypes:form.satCodes.${e.formaPago}`, { defaultValue: e.formaPago })}
                        </div>
                      )}
                      {!e.deducible && <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">{t('expenses.noDeducible')}</div>}
                    </td>
                    <td className="px-3 py-2">
                      {e.posted ? (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400">{t('expenses.posted')}</span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">{t('expenses.notPosted')}</span>
                      )}
                    </td>
                    {canManage && (
                      <td className="px-3 py-2 text-right">
                        {e.paymentStatus !== 'PAID' && e.id !== 's1' && (
                          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setPayTarget(e)}>
                            {t('expenses.markPaid')}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
          {hasAccess && (
            <InfiniteScrollFooter
              loadedCount={expenses.length}
              totalCount={summary?.count}
              hasMore={!query.isPaused && (query.hasNextPage || faltan)}
              isFetching={query.isFetching} // pedir otra página cancelaría la relectura de lo que se acaba de pagar
              // Si una página falló o hay que releer, sólo a mano: sola lo haría sin parar.
              onLoadMore={() => (query.isError || faltan ? reintentarCarga(query) : void query.fetchNextPage({ cancelRefetch: false }))}
              softCap={query.isError || faltan ? 0 : undefined}
              hardCap={Infinity} // aquí no hay Exportar: se puede llegar hasta la última
            />
          )}
        </Card>
      )}

      <Card className="border-input">
        <CardContent className="py-3 space-y-1 text-xs text-muted-foreground">
          <p>{t('expenses.disclosureCashBasis')}</p>
          <p>{t('expenses.disclosurePost')}</p>
        </CardContent>
      </Card>

      {modalOpen && <NewExpenseModal onClose={() => setModalOpen(false)} />}
      {payTarget && (
        <MarkPaidDialog
          expense={payTarget}
          pending={markPaidMutation.isPending}
          onClose={() => setPayTarget(null)}
          onConfirm={(fechaPago, formaPago) =>
            markPaidMutation.mutate(
              { expenseId: payTarget.id, fechaPago, formaPago },
              { onSuccess: () => setPayTarget(null) },
            )
          }
        />
      )}
    </div>
  )
}

/** Dialog mínimo para marcar un gasto como pagado (define la fecha de pago = mes en que el IVA acredita). */
function MarkPaidDialog({ expense, pending, onClose, onConfirm }: { expense: ExpenseDTO; pending: boolean; onClose: () => void; onConfirm: (fechaPago: string, formaPago: string) => void }) {
  const { t } = useTranslation('reports')
  const [formaPago, setFormaPago] = useState('')
  const { venue } = useCurrentVenue()
  const [fechaPago, setFechaPago] = useState(() => hoyFiscal(venue?.timezone))
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <NoCerrarMientras guarda={pending} />
        <DialogHeader>
          <DialogTitle>{t('expenses.markPaidTitle')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t(expense.deducible && expense.ivaAcreditable ? 'expenses.markPaidBody' : 'expenses.markPaidBodySinIva', { name: expense.proveedorNombre })}</p>
          <div className="space-y-1">
            <Label htmlFor="pay-date">{t('expenses.markPaidDate')}</Label>
            <Input id="pay-date" type="date" value={fechaPago} onChange={e => setFechaPago(e.target.value)} className="h-11" />
          </div>
          <FormaDePago id="pay-forma" value={formaPago} onChange={setFormaPago} categoria={expense.categoria} totalCents={expense.totalCents} />
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={pending}>{t('expenses.markPaidCancel')}</Button>
          <Button size="sm" onClick={() => onConfirm(fechaPago, formaPago)} disabled={!fechaPago || !formaPago || pending}>
            {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {t('expenses.markPaidConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card className="border-input">
      <CardContent className="py-3">
        <p className="text-[11px] text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-base font-semibold tabular-nums text-foreground">{value}</p>
      </CardContent>
    </Card>
  )
}

/** Modal para registrar un gasto / CFDI recibido, con cuadre del comprobante en vivo. */
function NewExpenseModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('reports')
  const createMutation = useCreateExpense()

  const { venue } = useCurrentVenue()
  const [proveedorRfc, setProveedorRfc] = useState('')
  const [proveedorNombre, setProveedorNombre] = useState('')
  const [fechaEmision, setFechaEmision] = useState(() => hoyFiscal(venue?.timezone))
  const [categoria, setCategoria] = useState<ExpenseCategoria>('GASTO_GENERAL')
  const [metodoPago, setMetodoPago] = useState<ExpenseMetodoPago>('PUE')
  const [subtotal, setSubtotal] = useState('')
  const [tasa, setTasa] = useState<TasaDeIva>('16')
  const [partes, setPartes] = useState<Record<Parte, string>>({ '16': '', '8': '', '0': '', exento: '', noCausa: '' })
  const [baseGasolina, setBaseGasolina] = useState('')
  const [ivaEscrito, setIvaEscrito] = useState<string | null>(null)
  const [iva8Escrito, setIva8Escrito] = useState('')
  const [ivaConfirmado, setIvaConfirmado] = useState('')
  const [descuento, setDescuento] = useState('')
  const [ieps, setIeps] = useState('')
  const [ivaRet, setIvaRet] = useState('')
  const [isrRet, setIsrRet] = useState('')
  const [folio, setFolio] = useState('')
  const [uuid, setUuid] = useState('')
  const [paid, setPaid] = useState(true)
  const [formaPago, setFormaPago] = useState('')
  const yaPagado = metodoPago === 'PUE' && paid

  const guardando = createMutation.isPending

  // El IEPS también forma parte de la base del IVA.
  const comprado = Math.max(0, peso(subtotal) - peso(descuento) + peso(ieps))
  const sinIva = tasa === '0' || tasa === 'exento' || tasa === 'noCausa'
  // En gasolina una parte del IEPS no causa IVA: la base no es toda la compra y viene en la factura.
  const gasolina = categoria === 'COMBUSTIBLE' && (tasa === '16' || tasa === '8')
  const base = (parte: Parte) => {
    if (tasa === 'varias') return peso(partes[parte])
    if (gasolina && parte === 'noCausa') return Math.max(0, comprado - peso(baseGasolina))
    if (tasa !== parte) return 0
    return gasolina ? peso(baseGasolina) : comprado
  }
  const porRepartir = comprado - PARTES.reduce((suma, parte) => suma + base(parte), 0)
  const malRepartido = Math.abs(porRepartir) >= UN_PESO

  // Cada tasa se redondea por separado, como en la factura.
  const [toca16, toca8] = [Math.round(base('16') * 0.16), Math.round(base('8') * 0.08)]
  const ivaQueToca = toca16 + toca8
  // Con compras a las dos tasas, cuánto IVA fue a cada una sólo lo dice la factura: se copia, no se rellena.
  const lasDosTasas = base('16') > 0 && base('8') > 0
  const faltaIva8 = lasDosTasas && !iva8Escrito
  // Lo que ya copió sigue a la vista aunque luego corrija sus compras; lo que no se ve no cuenta.
  const diceIva8 = tasa === 'varias' && (lasDosTasas || !!iva8Escrito)
  // Sale de lo que escribió: con más de dos decimales, la compra ya redondeada puede dar otro centavo. Con los seis de la factura se quita el
  // error de la resta (1770.1562499999998 por 1770.15625).
  const num = (s: string) => parseFloat(s) || 0
  const sugiere = (parte: '16' | '8') => {
    if (tasa !== 'varias' && tasa !== parte) return 0
    const compra = tasa === 'varias' ? num(partes[parte]) : gasolina ? num(baseGasolina) : Math.max(0, num(subtotal) - num(descuento) + num(ieps))
    return Math.round(Number(compra.toFixed(6)) * Number(parte))
  }
  const ivaSugerido = sugiere('16') + (diceIva8 && iva8Escrito ? peso(iva8Escrito) : sugiere('8'))
  const iva = sinIva ? '0.00' : (ivaEscrito ?? (ivaSugerido ? (ivaSugerido / 100).toFixed(2) : ''))
  const iva8 = diceIva8 ? peso(iva8Escrito) : base('8') > 0 ? peso(iva) : 0
  const iva16 = peso(iva) - iva8
  const ivaSinCompra = iva16 < 0 || (iva16 > 0 && !base('16')) || (iva8 > 0 && !base('8'))
  // El total y cada tasa: un centavo en cada una pueden ser dos en el total, y al revés.
  const diferencias = [peso(iva) - ivaQueToca, iva8 - toca8, iva16 - toca16]
  const ivaNoCuadra = !malRepartido && !faltaIva8 && (ivaSinCompra || diferencias.some(d => Math.abs(d) > 1))
  // Un gasto guardado no se corrige: si algo no cuadra con la factura, lo confirma. Vale para estos importes; si cambian, se vuelve a pedir.
  const porConfirmar = ivaNoCuadra || (porRepartir !== 0 && !malRepartido && !faltaIva8)
  const loQueConfirma = [comprado, peso(iva), iva8, ...PARTES.map(base)].join()
  const asiVieneEnLaFactura = ivaConfirmado === loQueConfirma

  const totalCents = peso(subtotal) - peso(descuento) + peso(iva) + peso(ieps) - peso(ivaRet) - peso(isrRet)
  const canSubmit =
    !!proveedorRfc.trim() &&
    !!proveedorNombre.trim() &&
    !!fechaEmision &&
    peso(subtotal) > 0 &&
    totalCents > 0 &&
    (!yaPagado || !!formaPago) &&
    (!gasolina || peso(baseGasolina) > 0) &&
    !malRepartido &&
    !faltaIva8 &&
    !ivaSinCompra &&
    (!porConfirmar || asiVieneEnLaFactura) &&
    !guardando

  const submit = () => {
    if (!canSubmit) return
    createMutation.mutate(
      {
        proveedorRfc: proveedorRfc.trim().toUpperCase(),
        proveedorNombre: proveedorNombre.trim(),
        fechaEmision,
        categoria,
        metodoPago,
        subtotalCents: peso(subtotal),
        ivaCents: peso(iva),
        ...(diceIva8 && { iva8Cents: iva8 }),
        ...(porConfirmar && { ivaComoEnLaFactura: true }),
        iva16BaseCents: base('16'),
        iva8BaseCents: base('8'),
        iva0BaseCents: base('0'),
        exentoBaseCents: base('exento'),
        noObjetoBaseCents: base('noCausa'),
        descuentoCents: peso(descuento),
        iepsCents: peso(ieps),
        ivaRetenidoCents: peso(ivaRet),
        isrRetenidoCents: peso(isrRet),
        totalCents,
        paid: yaPagado,
        formaPago: yaPagado ? formaPago : null,
        folio: folio.trim() || null,
        uuid: uuid.trim() || null,
      },
      { onSuccess: onClose },
    )
  }

  const money = (label: string, value: string, set: (v: string) => void, disabled = false) => (
    <label key={label} className="block space-y-1">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <Input
        type="number"
        inputMode="decimal"
        value={value}
        onChange={e => set(e.target.value)}
        placeholder="0.00"
        className="h-11 text-right"
        disabled={disabled}
      />
    </label>
  )

  return (
    <FullScreenModal
      open
      onClose={onClose}
      title={t('expenses.modal.title')}
      contentClassName="bg-muted/30"
      actions={
        <Button size="sm" onClick={submit} disabled={!canSubmit}>
          {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          {t('expenses.modal.save')}
        </Button>
      }
    >
      <NoCerrarMientras guarda={guardando} />
      {/* `inert`: una lista de Radix se abre con el ratón aunque el fieldset esté apagado (radix-ui/primitives#2417). */}
      <fieldset disabled={guardando} {...(guardando ? { inert: '' } : {})} className="mx-auto min-w-0 max-w-2xl space-y-4 p-4">
        {/* Proveedor */}
        <div className="rounded-2xl border border-input bg-card p-4 space-y-3">
          <h3 className="text-sm font-semibold text-foreground">{t('expenses.modal.supplier')}</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-2 sm:col-span-1">
              <Label>{t('expenses.modal.rfc')}</Label>
              <Input value={proveedorRfc} onChange={e => setProveedorRfc(e.target.value.toUpperCase())} placeholder="XAXX010101000" className="h-11 font-mono" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>{t('expenses.modal.name')}</Label>
              <Input value={proveedorNombre} onChange={e => setProveedorNombre(e.target.value)} placeholder={t('expenses.modal.namePh')} className="h-11" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>{t('expenses.modal.date')}</Label>
              <Input type="date" value={fechaEmision} onChange={e => setFechaEmision(e.target.value)} className="h-11" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="exp-categoria">{t('expenses.modal.categoria')}</Label>
              <Select value={categoria} onValueChange={v => setCategoria(v as ExpenseCategoria)}>
                <SelectTrigger id="exp-categoria" className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIAS.map(c => (
                    <SelectItem key={c} value={c}>{t(`expenses.categoria.${c}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t('expenses.modal.metodoPago')}</Label>
              <Select value={metodoPago} onValueChange={v => setMetodoPago(v as ExpenseMetodoPago)}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PUE">{t('expenses.metodo.PUE')}</SelectItem>
                  <SelectItem value="PPD">{t('expenses.metodo.PPD')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* Importes */}
        <div className="rounded-2xl border border-input bg-card p-4 space-y-3">
          <h3 className="text-sm font-semibold text-foreground">{t('expenses.modal.amounts')}</h3>
          <div className="space-y-2">
            <Label htmlFor="exp-tasa">{t('expenses.modal.tasa')}</Label>
            <Select value={tasa} onValueChange={v => setTasa(v as TasaDeIva)}>
              <SelectTrigger id="exp-tasa" className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[...PARTES, 'varias'].map(x => (
                  <SelectItem key={x} value={x}>{t(`expenses.modal.tasas.${x}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {money(t('expenses.modal.subtotal'), subtotal, setSubtotal)}
            {money(t('expenses.modal.descuento'), descuento, setDescuento)}
            {money(t('expenses.modal.iva'), iva, setIvaEscrito, sinIva)}
            {money(t('expenses.modal.ieps'), ieps, setIeps)}
            {money(t('expenses.modal.ivaRet'), ivaRet, setIvaRet)}
            {money(t('expenses.modal.isrRet'), isrRet, setIsrRet)}
          </div>
          {tasa === 'varias' && (
            <div className="space-y-2 rounded-lg border border-input p-3">
              <p className="text-xs text-muted-foreground">{t('expenses.modal.variasHint')}</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {PARTES.map(p => money(t(`expenses.modal.compra.${p}`), partes[p], v => setPartes(x => ({ ...x, [p]: v }))))}
                {diceIva8 && money(t('expenses.modal.iva8'), iva8Escrito, setIva8Escrito)}
              </div>
              {porRepartir > 0 && (
                <p className="text-xs text-muted-foreground">{t('expenses.modal.faltaRepartir', { importe: Currency(porRepartir, true) })}</p>
              )}
              {faltaIva8 && porRepartir <= 0 && <p className="text-xs text-muted-foreground">{t('expenses.modal.faltaIva8')}</p>}
            </div>
          )}
          {gasolina && (
            <div className="space-y-2 rounded-lg border border-input p-3">
              <p className="text-xs text-muted-foreground">{t('expenses.modal.ivaGasolina')}</p>
              {money(t('expenses.modal.baseGasolina'), baseGasolina, setBaseGasolina)}
            </div>
          )}
          {porRepartir < 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">{t('expenses.modal.repartioDeMas', { importe: Currency(-porRepartir, true) })}</p>
          )}
          {porConfirmar && (
            <div className="space-y-2">
              {ivaNoCuadra && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {tasa === 'varias' && (lasDosTasas || ivaSinCompra)
                    ? t('expenses.modal.ivaNoCuadraDos', { al16: Currency(toca16, true), al8: Currency(toca8, true) })
                    : t(tasa === 'varias' ? 'expenses.modal.ivaNoCuadraVarias' : 'expenses.modal.ivaNoCuadra', { tasa, importe: Currency(ivaQueToca, true) })}
                </p>
              )}
              {!ivaSinCompra && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={asiVieneEnLaFactura}
                    onChange={e => setIvaConfirmado(e.target.checked ? loQueConfirma : '')}
                    className="h-4 w-4 rounded border-input"
                  />
                  {t('expenses.modal.asiViene')}
                </label>
              )}
            </div>
          )}
          <div className="flex items-center justify-between rounded-lg border border-input bg-muted/40 p-3">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Scale className="h-4 w-4 text-muted-foreground" />
              {t('expenses.modal.total')}
            </span>
            <span className="text-lg font-semibold tabular-nums text-foreground">{Currency(totalCents, true)}</span>
          </div>
        </div>

        {/* Fiscal / pago */}
        <div className="rounded-2xl border border-input bg-card p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t('expenses.modal.folio')}</Label>
              <Input value={folio} onChange={e => setFolio(e.target.value)} placeholder="A-123" className="h-11" />
            </div>
            <div className="space-y-2">
              <Label>{t('expenses.modal.uuid')}</Label>
              <Input value={uuid} onChange={e => setUuid(e.target.value)} placeholder="UUID (folio fiscal)" className="h-11 font-mono text-xs" />
            </div>
          </div>
          {metodoPago === 'PUE' && (
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)} className="h-4 w-4 rounded border-input" />
              {t('expenses.modal.paid')}
            </label>
          )}
          {yaPagado && <FormaDePago id="exp-forma" value={formaPago} onChange={setFormaPago} categoria={categoria} totalCents={totalCents} />}
          <p className="text-xs text-muted-foreground">{t('expenses.modal.hint')}</p>
        </div>
      </fieldset>
    </FullScreenModal>
  )
}

/**
 * Buzón de CFDIs / Gastos (Capa B fiscal) — CFDIs recibidos de proveedores → IVA acreditable + DIOT
 * + costos/gastos reales. Gated PREMIUM (FeatureGate CFDI). Captura manual; carga XML = siguiente slice.
 */
export default function Expenses() {
  return (
    <FeatureGate feature="CFDI">
      <ExpensesInner />
    </FeatureGate>
  )
}
