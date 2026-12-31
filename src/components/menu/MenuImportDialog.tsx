// src/components/menu/MenuImportDialog.tsx

import { useState, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { Separator } from '@/components/ui/separator'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import {
  validateCSV,
  transformCSVData,
  importMenu,
  downloadTemplate,
  exportCurrentMenu,
  previewCSV,
  parseRawCSV,
  remapData,
  SYSTEM_FIELDS,
  adivinarMapeo,
  columnasSinImportar,
  CONTADORES_DE_FAMILIA,
  tieneFamilias,
  resumenDeTipos,
  traeExistencias,
  type PrecioPorConfirmar,
  type FilasDeFamiliaRechazadas,
  type ImportResult,
  type ParsedCategory,
} from '@/services/menuImport.service'
import { Upload, Download, FileText, AlertCircle, CheckCircle2, XCircle, Loader2, AlertTriangle, FileDown } from 'lucide-react'
import { useQueryClient, useQuery } from '@tanstack/react-query'
import * as menuService from '@/services/menu.service'
import { describeMasterCatalogRowError, parseMasterCatalogError } from '@/features/master-catalog/errors'
import { useMasterCatalogError } from '@/features/master-catalog/use-master-catalog-error'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { motivoParaAviso } from '@/utils/apiError'
import { Currency } from '@/utils/currency'

interface MenuImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type ImportStep = 'select' | 'mapping' | 'upload' | 'preview' | 'import' | 'result'
type ImportStats = NonNullable<ImportResult['stats']>

/** Lo que el import hizo con las familias, y cada fila de familia que no entró con su motivo (el server manda hasta 50 y el total). */
export function ResumenDeFamilias({ stats }: { stats: ImportStats }) {
  const { t } = useTranslation('menuImport')
  const rechazadas = stats.filasDeFamiliaRechazadas
  const ocultas = rechazadas ? Math.max(0, rechazadas.total - rechazadas.ejemplos.length) : 0
  return (
    <div className="space-y-3 rounded-lg border border-input p-4" data-tour="menu-import-family-summary">
      <p className="font-semibold">{t('resumen.titulo')}</p>
      <ul className="space-y-1 text-sm">
        {CONTADORES_DE_FAMILIA.filter(k => (stats[k] ?? 0) > 0).map(k => (
          <li key={k}>{t(`resumen.${k}`, { count: stats[k] })}</li>
        ))}
      </ul>
      {rechazadas && rechazadas.total > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-destructive">{t('resumen.rechazadas', { count: rechazadas.total })}</p>
          <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
            {rechazadas.ejemplos.map((e, i) => (
              <li key={`${e.sku}-${i}`}>
                <p className="font-medium">{`${e.sku} · ${e.name}`}</p>
                <p className="text-muted-foreground">{e.motivo}</p>
              </li>
            ))}
          </ul>
          {ocultas > 0 && <p className="text-xs text-muted-foreground">{t('resumen.rechazadasOcultas', { count: ocultas })}</p>}
        </div>
      )}
    </div>
  )
}

/** Antes de importar: qué entra a la agenda y qué le falta, y los tipos que no existen (hz:b195e782:D1). */
export function AvisoDeTipos({ resumen }: { resumen: ReturnType<typeof resumenDeTipos> }) {
  const { t } = useTranslation('menuImport')
  const { seAgendan, citasSinDuracion, desconocidos } = resumen
  const lista = (['APPOINTMENTS_SERVICE', 'CLASS', 'EVENT'] as const)
    .filter(tipo => seAgendan[tipo] > 0)
    .map(tipo => t(`tipos.${tipo}`, { count: seAgendan[tipo] }))
    .join(', ')
  return (
    <>
      {desconocidos.total > 0 && (
        <Alert data-tour="menu-import-unknown-types">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            {t('tipos.desconocidos', {
              count: desconocidos.total,
              nombres: desconocidos.nombres.slice(0, 5).join(', ') + (desconocidos.nombres.length > 5 ? '…' : ''),
            })}
          </AlertDescription>
        </Alert>
      )}
      {lista && (
        <Alert data-tour="menu-import-bookable">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="space-y-1">
            <p className="font-medium">{t('tipos.agenda', { lista })}</p>
            {citasSinDuracion > 0 && <p>{t('tipos.sinDuracion', { count: citasSinDuracion })}</p>}
            <p className="text-muted-foreground">{t('tipos.noViaja')}</p>
          </AlertDescription>
        </Alert>
      )}
    </>
  )
}

/** Los modificadores a los que el archivo les cambia el precio, con el de hoy: los dice el SERVIDOR, que todavía no guardó nada (hz:2cf27d4c:D2). */
function PreciosPorConfirmar({ precios, deNuevo }: { precios: PrecioPorConfirmar[]; deNuevo: boolean }) {
  const { t } = useTranslation('menuImport')
  const aviso = useRef<HTMLDivElement>(null)
  // Sale arriba del botón que se acaba de tocar, y en un teléfono queda fuera de la vista.
  useEffect(() => aviso.current?.scrollIntoView({ block: 'center' }), [precios])
  return (
    <div ref={aviso}>
      <Alert data-tour="menu-import-price-changes">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="space-y-2">
          {precios.length > 0 && <p className="font-medium">{t('preview.precios', { count: precios.length })}</p>}
          {deNuevo && <p>{t(precios.length ? 'preview.preciosDeNuevo' : 'preview.preciosNinguno')}</p>}
          {/* Corta el sexto renglón a la mitad: así se ve que la lista baja. */}
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {precios.map(p => (
              <li key={p.id}>
                <p className="font-medium">{`${p.grupo} · ${p.extra}`}</p>
                <p className="text-muted-foreground">
                  {t('preview.precio', { count: p.productos, precio: Currency(p.precio), precioDelArchivo: Currency(p.precioDelArchivo) })}
                </p>
              </li>
            ))}
          </ul>
          {precios.length > 0 && <p className="text-muted-foreground">{t('preview.preciosDetalle')}</p>}
        </AlertDescription>
      </Alert>
    </div>
  )
}

export function MenuImportDialog({ open, onOpenChange }: MenuImportDialogProps) {
  const { t } = useTranslation('menuImport')
  const { venue, venueId } = useCurrentVenue()
  const veCostos = useVerCostos()
  const handleMasterCatalogError = useMasterCatalogError(venue?.organizationId)
  const { toast } = useToast()
  const queryClient = useQueryClient()

  // Fetch current menu data for export
  const { data: categories } = useQuery({
    queryKey: ['menuCategories', venueId],
    queryFn: () => menuService.getMenuCategories(venueId!),
    enabled: !!venueId && open,
  })

  const { data: products } = useQuery({
    queryKey: ['products', venueId],
    queryFn: () => menuService.getProducts(venueId!, { includeRecipe: false }),
    enabled: !!venueId && open,
  })

  const { data: modifierGroups } = useQuery({
    queryKey: ['modifierGroups', venueId],
    queryFn: () => menuService.getModifierGroups(venueId!),
    enabled: !!venueId && open,
  })

  // State
  const [step, setStep] = useState<ImportStep>('select')
  const [templateType, setTemplateType] = useState<'basic' | 'advanced'>('basic')
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge')
  const [file, setFile] = useState<File | null>(null)
  const [parsedData, setParsedData] = useState<ParsedCategory[]>([])
  const [validationErrors, setValidationErrors] = useState<string[]>([])
  const [isValidating, setIsValidating] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  
  // Mapping State
  const [rawHeaders, setRawHeaders] = useState<string[]>([])
  const [previewRows, setPreviewRows] = useState<any[]>([])
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({})
  const [resultado, setResultado] = useState<ImportStats | null>(null)
  const [tipos, setTipos] = useState<ReturnType<typeof resumenDeTipos> | null>(null)
  const [conExistencias, setConExistencias] = useState(false)

  // Los precios de modificadores que el SERVIDOR pide revisar antes de guardar; `veces`: cuántas ha preguntado por este archivo.
  const [porConfirmar, setPorConfirmar] = useState<{ precios: PrecioPorConfirmar[]; vista: string; veces: number } | null>(null)
  // La pregunta sale en el mismo botón que se acaba de tocar: un segundo apagado, o el toque de más la acepta sin que nadie la lea.
  const [recienPregunto, setRecienPregunto] = useState(false)
  const enPantalla = useRef(true)
  useEffect(() => {
    enPantalla.current = true
    return () => void (enPantalla.current = false)
  }, [])

  // El archivo de ahora. Leer uno tarda: si entretanto tocó «Atrás», eligió otro o cerró, esa lectura ya no cuenta. Entraba la del archivo
  // anterior con el nombre del nuevo a la vista (hz:2cf27d4c:D2, Codex r11 #1). Las columnas no se comparan: mientras lee no se pueden cambiar.
  // Cerrada no hay ninguno, desde ese momento y no hasta que se vacía (300 ms).
  const elegido = useRef(file)
  useEffect(() => {
    elegido.current = open ? file : null
  }, [open, file])
  const terminoDeLeer = (leido: File) => (!elegido.current || elegido.current === leido) && setIsValidating(false)

  // Reset state when dialog closes
  useEffect(() => {
    if (!open) {
      const reloj = setTimeout(() => {
        setStep('select')
        setTemplateType('basic')
        setImportMode('merge')
        setFile(null)
        setParsedData([])
        setValidationErrors([])
        setIsValidating(false)
        setIsImporting(false)
        setRawHeaders([])
        setPreviewRows([])
        setColumnMapping({})
        setResultado(null)
        setTipos(null)
        setConExistencias(false)
        setPorConfirmar(null)
      }, 300) // Wait for dialog close animation
      return () => clearTimeout(reloj) // abierta otra vez antes de eso: borraba el archivo recién elegido
    }
  }, [open])

  // Handle template download
  const handleDownloadTemplate = useCallback((type: 'basic' | 'advanced') => {
    downloadTemplate(type)
    toast({
      title: t(`download.${type}`),
    })
  }, [t, toast])

  // Handle export current menu
  const handleExportCurrentMenu = useCallback(
    async (type: 'basic' | 'advanced') => {
      if (!categories || !products || !modifierGroups) {
        toast({
          title: t('export.noData'),
          variant: 'destructive',
        })
        return
      }

      setIsExporting(true)
      try {
        await exportCurrentMenu(venueId, categories, products, modifierGroups, type, venue?.timezone, veCostos)
        toast({
          title: t(`export.success`),
          description: t(`export.${type}Desc`),
        })
      } catch {
        toast({
          title: t('export.error'),
          variant: 'destructive',
        })
      } finally {
        setIsExporting(false)
      }
    },
    [venueId, categories, products, modifierGroups, t, toast, venue?.timezone, veCostos],
  )

  const traducir = useCallback((clave: string, datos?: Record<string, unknown>) => t(clave, datos), [t])

  // Handle file selection
  const handleFileChange = useCallback(async (selectedFile: File) => {
    if (!selectedFile) return

    // Check if it's a CSV file
    if (!selectedFile.name.endsWith('.csv')) {
      toast({
        title: t('errors.invalidFormat'),
        variant: 'destructive',
      })
      return
    }

    setFile(selectedFile)
    setStep('select') // soltar otro encima mientras aparecían las columnas del anterior las dejaba a la vista
    setIsValidating(true)
    setValidationErrors([])

    try {
      // Parse CSV headers only
      const { headers, data } = await previewCSV(selectedFile, traducir)
      if (elegido.current !== selectedFile) return

      setRawHeaders(headers)
      setPreviewRows(data)

      // Auto-guess mapping (only known names; the rest is up to the person)
      const mapeo = adivinarMapeo(headers)
      // Sin «Ver costos» esa columna no entra: queda entre las que «no se importan», y la pantalla lo dice (hz:e255fb63:D1).
      if (!veCostos) delete mapeo.cost
      setColumnMapping(mapeo)
      setStep('mapping')

    } catch (error: any) {
      if (elegido.current !== selectedFile) return
      toast({
        title: t('errors.parseError'),
        description: motivoParaAviso(error),
        variant: 'destructive',
      })
      setFile(null)
    } finally {
      terminoDeLeer(selectedFile)
    }
  }, [t, toast, traducir, veCostos])

  // Process Mapping
  const handleMappingComplete = useCallback(async () => {
    if (!file) return

    setIsValidating(true)
    setPorConfirmar(null)
    try {
      // 1. Get all raw data
      const { data: rawData, filas } = await parseRawCSV(file, traducir)
      if (elegido.current !== file) return

      // 2. Remap data to our system fields
      const remappedData = remapData(rawData, columnMapping)

      // 3. Validate
      const validation = validateCSV(remappedData, traducir, filas)
      setValidationErrors(validation.errors)

      // 4. Transform
      if (validation.valid) {
        const categories = transformCSVData(remappedData)
        setParsedData(categories)
        setTipos(resumenDeTipos(remappedData))
        setConExistencias(traeExistencias(rawData))
        setStep('preview')
      } else {
        // Even if invalid, show errors in preview step
        setParsedData([])
        setStep('preview')
      }

    } catch (error: any) {
       if (elegido.current !== file) return
       toast({
        title: t('errors.parseError'),
        description: motivoParaAviso(error),
        variant: 'destructive',
      })
    } finally {
      terminoDeLeer(file)
    }
  }, [file, columnMapping, toast, t, traducir])


  // Handle drag and drop
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)

    const droppedFile = e.dataTransfer.files[0]
    if (droppedFile) {
      handleFileChange(droppedFile)
    }
  }, [handleFileChange])

  // Handle import
  const handleImport = useCallback(async () => {
    setIsImporting(true)

    try {
      const result = await importMenu(venueId, parsedData, importMode, importMode === 'merge' ? (porConfirmar?.vista ?? '') : undefined)

      if (result.success) {
        toast({
          title: t('success.title'),
          description: t('success.message', {
            categories: result.stats?.categories || 0,
            products: result.stats?.products || 0,
            modifierGroups: result.stats?.modifierGroups || 0,
          }),
        })

        // Invalidate ALL menu-related queries to refresh data across all pages
        queryClient.invalidateQueries({ queryKey: ['categories', venueId] }) // Categories page
        queryClient.invalidateQueries({ queryKey: ['menu-categories', venueId] }) // Product creation, menu pages
        queryClient.invalidateQueries({ queryKey: ['menuCategories', venueId] }) // Legacy
        queryClient.invalidateQueries({ queryKey: ['products', venueId] }) // Products page
        queryClient.invalidateQueries({ queryKey: ['modifierGroups', venueId] }) // Modifier groups
        queryClient.invalidateQueries({ queryKey: ['menus', venueId] }) // Menus page

        // Variantes (bloque 5): si tocó familias, se queda abierto con el resumen (las filas rechazadas no caben en un aviso).
        if (result.stats && tieneFamilias(result.stats)) {
          setResultado(result.stats)
          setStep('result')
        } else onOpenChange(false)
      } else {
        toast({
          title: t('errors.uploadError'),
          description: result.message,
          variant: 'destructive',
        })
      }
    } catch (error: any) {
      const respuesta = error?.response?.data
      if (respuesta?.code === 'MENU_IMPORT_PRICES_TO_CONFIRM') {
        // Se fue de la página con «Atrás» mientras esperaba: ya no hay ventana donde preguntarle (hz:2cf27d4c:D2).
        if (!enPantalla.current) {
          toast({ title: t('errors.sinConfirmar', { sucursal: venue?.name }), description: t('errors.sinConfirmarDetalle'), duration: Infinity, fijo: true })
          return
        }
        const { precios, vista } = respuesta.details
        setPorConfirmar(antes => ({ precios, vista, veces: (antes?.veces ?? 0) + 1 }))
        setRecienPregunto(true)
        setTimeout(() => setRecienPregunto(false), 1000)
        return
      }
      if (respuesta?.code === 'MENU_IMPORT_MODIFIERS_REJECTED') {
        const { total, ejemplos }: { total: number; ejemplos: string[] } = respuesta.details.modificadoresRechazados
        const ocultos = total - ejemplos.length
        setValidationErrors([
          t('errors.modifiersRejected'),
          ...ejemplos,
          ...(ocultos > 0 ? [t('resumen.rechazadasOcultas', { count: ocultos })] : []),
        ])
        return
      }
      // «Reemplazar» con alguna fila de familia mala: el server no reemplaza NADA y manda las filas con su motivo.
      const rechazadas: FilasDeFamiliaRechazadas | undefined =
        error?.response?.data?.code === 'MENU_IMPORT_FAMILY_ROWS_REJECTED' ? error.response.data.details?.filasDeFamiliaRechazadas : undefined
      if (rechazadas) {
        const ocultas = Math.max(0, rechazadas.total - (rechazadas.ejemplos?.length ?? 0))
        setValidationErrors([
          t('errors.familyRowsRejected'),
          ...(rechazadas.ejemplos ?? []).map(e => `${e.sku} · ${e.name}: ${e.motivo}`),
          ...(ocultas > 0 ? [t('resumen.rechazadasOcultas', { count: ocultas })] : []),
        ])
        setStep('preview')
        return
      }
      const catalogError = parseMasterCatalogError(error)
      if (catalogError) {
        handleMasterCatalogError(error)
        if (catalogError.rows.length > 0) {
          const rowErrors = catalogError.rows.map(row => describeMasterCatalogRowError(row, t))
          const hiddenCount = catalogError.totalRows ? Math.max(0, catalogError.totalRows - rowErrors.length) : 0
          if (catalogError.truncated && hiddenCount > 0) {
            rowErrors.push(
              t('masterCatalog:errors.additionalRows', {
                count: hiddenCount,
                defaultValue: `No se mostraron ${hiddenCount} filas adicionales.`,
              }),
            )
          }
          setValidationErrors(rowErrors)
          setStep('preview')
        }
        return
      }
      toast({
        title: t('errors.uploadError'),
        description: motivoParaAviso(error),
        variant: 'destructive',
      })
    } finally {
      setIsImporting(false)
    }
  }, [venueId, venue?.name, parsedData, porConfirmar, importMode, toast, t, onOpenChange, queryClient, handleMasterCatalogError])

  const sinAsignar = columnasSinImportar(rawHeaders, columnMapping)

  // Calculate stats
  const totalProducts = parsedData.reduce((sum, cat) => sum + cat.products.length, 0)
  const totalModifierGroups = parsedData.reduce(
    (sum, cat) => sum + cat.products.reduce((pSum, prod) => pSum + (prod.modifierGroups?.length || 0), 0),
    0,
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-background">
        <NoCerrarMientras guarda={isImporting} />
        <DialogHeader className="flex flex-row items-start justify-between space-y-0 pr-8">
          <div className="space-y-1.5 text-center sm:text-left">
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5" />
              {step === 'mapping' ? t('mapping.title', 'Map Columns') : t('title')}
            </DialogTitle>
            <DialogDescription>
               {step === 'mapping' 
                ? t('mapping.description', 'Confirm that the columns in your CSV match the required fields.') 
                : t('description')}
            </DialogDescription>
          </div>
          {step === 'select' && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2 shrink-0">
                  <Download className="h-4 w-4" />
                  {t('download.button')}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80" align="end">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h4 className="font-medium leading-none">{t('templates.title')}</h4>
                    <p className="text-sm text-muted-foreground">{t('templates.empty')}</p>
                  </div>
                  <RadioGroup value={templateType} onValueChange={(value: any) => setTemplateType(value)}>
                    <div className="flex items-start space-x-3 space-y-0">
                      <RadioGroupItem value="basic" id="popover-basic" />
                      <div className="grid gap-1.5 leading-none">
                        <Label htmlFor="popover-basic" className="cursor-pointer font-medium">
                          {t('templates.basic')}
                        </Label>
                        <p className="text-xs text-muted-foreground">{t('templates.basicDesc')}</p>
                      </div>
                    </div>
                    <div className="flex items-start space-x-3 space-y-0">
                      <RadioGroupItem value="advanced" id="popover-advanced" />
                      <div className="grid gap-1.5 leading-none">
                        <Label htmlFor="popover-advanced" className="cursor-pointer font-medium">
                          {t('templates.advanced')}
                        </Label>
                        <p className="text-xs text-muted-foreground">{t('templates.advancedDesc')}</p>
                      </div>
                    </div>
                  </RadioGroup>
                  <Button size="sm" className="w-full gap-2" onClick={() => handleDownloadTemplate(templateType)}>
                    <Download className="h-4 w-4" />
                    {t('download.button')}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          )}
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Step 1: Select Template Type */}
          {step === 'select' && (
            <>
              {/* Export Current Menu Section */}
              {categories && products && categories.length > 0 && products.length > 0 && (
                <>
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <FileDown className="h-4 w-4 text-primary" />
                      <Label className="text-base font-semibold">{t('export.title')}</Label>
                      <Badge variant="secondary" className="ml-auto">
                        {t('export.yourData')}
                      </Badge>
                    </div>
                    <Alert className="bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800">
                      <AlertCircle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <AlertDescription className="text-blue-800 dark:text-blue-300">
                        {t('export.description')}
                      </AlertDescription>
                    </Alert>
                    <div className="grid grid-cols-2 gap-3">
                      <Button
                        variant="outline"
                        className="gap-2 border-blue-300 dark:border-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950"
                        onClick={() => handleExportCurrentMenu('basic')}
                        disabled={isExporting}
                      >
                        {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                        {t('export.basicButton')}
                      </Button>
                      <Button
                        variant="outline"
                        className="gap-2 border-blue-300 dark:border-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950"
                        onClick={() => handleExportCurrentMenu('advanced')}
                        disabled={isExporting}
                      >
                        {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                        {t('export.advancedButton')}
                      </Button>
                    </div>
                  </div>

                  <div className="relative">
                    <Separator />
                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-2">
                      <span className="text-xs text-muted-foreground uppercase">{t('export.or')}</span>
                    </div>
                  </div>
                </>
              )}

              <div
                className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
                  isDragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/25'
                }`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >

                <input
                  type="file"
                  accept=".csv"
                  onChange={e => {
                    if (e.target.files?.[0]) handleFileChange(e.target.files[0])
                    e.target.value = '' // si no lo suelta, elegir otra vez el mismo ya corregido no hace nada
                  }}
                  className="hidden"
                  id="csv-upload"
                />
                <label htmlFor="csv-upload" className="cursor-pointer">
                  <FileText className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
                  <p className="text-sm font-medium mb-2">{t('upload.dropzone')}</p>
                  {isValidating && (
                    <div className="flex items-center justify-center gap-2 mt-4">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span className="text-sm text-muted-foreground">{t('validation.checking')}</span>
                    </div>
                  )}
                </label>
              </div>
            </>
          )}

          {/* Step: Mapping */}
          {step === 'mapping' && (
            <div className="space-y-4">
               <Alert className="bg-muted">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  <p>{t('mapping.info')}</p>
                  {sinAsignar.length > 0 && (
                    <p className="mt-1 break-words" data-tour="menu-import-unassigned">
                      {t('mapping.sinAsignar', { columnas: sinAsignar.join(', ') })}
                    </p>
                  )}
                </AlertDescription>
              </Alert>

              <div className="rounded-md border">
                <div className="grid grid-cols-[1fr_1.5fr] gap-4 bg-muted p-3 text-sm font-medium">
                   <div>{t('mapping.systemField', 'Avoqado Field')}</div>
                   <div>{t('mapping.csvColumn', 'CSV Column')}</div>
                </div>
                <div className="max-h-[50vh] overflow-y-auto">
                  {SYSTEM_FIELDS.filter(field => veCostos || field.key !== 'cost').map((field) => (
                    <div key={field.key} className="grid grid-cols-[1fr_1.5fr] gap-4 border-b p-4 last:border-0 items-start hover:bg-muted/5 transition-colors">
                      <div className="space-y-1 mt-1.5">
                        <div className="flex items-center gap-2">
                           <Label className={field.required ? 'font-bold' : 'font-normal'}>
                              {t(`mapping.fields.${field.key}.label`, field.label)}
                           </Label>
                           {field.required && <span className="text-red-500">*</span>}
                        </div>
                        <p className="text-xs text-muted-foreground">
                           {t(`mapping.fields.${field.key}.description`, field.description)}
                        </p>
                      </div>
                      
                      <div className="space-y-2">
                        <Select 
                          value={columnMapping[field.key] || 'ignore'} 
                          disabled={isValidating}
                          onValueChange={(val) => {
                            setColumnMapping(prev => {
                               const next = { ...prev }
                               if (val === 'ignore') {
                                 delete next[field.key]
                               } else {
                                 next[field.key] = val
                               }
                               return next
                            })
                          }}
                        >
                          <SelectTrigger className="h-9 w-full">
                            <SelectValue placeholder={t('mapping.select', 'Select column...')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ignore" className="text-muted-foreground italic">
                              {t('mapping.ignore', 'Don\'t import')}
                            </SelectItem>
                             {/* Una columna sin nombre (la coma de más que deja Excel) no se puede elegir: con el valor vacío, la pantalla tronaba. */}
                             {rawHeaders.filter(Boolean).map(header => (
                               <SelectItem key={header} value={header}>{header}</SelectItem>
                             ))}
                          </SelectContent>
                        </Select>

                        {/* Sample Values Preview */}
                        <div className="text-xs text-muted-foreground pl-1">
                           {columnMapping[field.key] ? (
                              <div className="space-y-1">
                                {previewRows.slice(0, 3).map((row, i) => (
                                   <div key={i} className="truncate text-muted-foreground/80" title={row[columnMapping[field.key]]}>
                                      {row[columnMapping[field.key]] || <span className="italic opacity-50">Empty</span>}
                                   </div>
                                ))}
                              </div>
                           ) : (
                             <span className="italic opacity-40 pl-1">{t('mapping.noMapping', 'No column selected')}</span>
                           )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 'result' && resultado && <ResumenDeFamilias stats={resultado} />}

          {/* Step 2: Preview & Validation */}
          {step === 'preview' && file && (
            <>
              {/* File info */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-4 bg-muted rounded-lg">
                <div className="flex items-center gap-3">
                  <FileText className="h-5 w-5" />
                  <div>
                    <p className="text-sm font-medium">{file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('upload.fileSize', { size: (file.size / 1024).toFixed(1) })}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isImporting}
                    onClick={() => {
                      setStep('mapping')
                    }}
                  >
                     {t('actions.backToMapping', 'Check Columns')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isImporting}
                    onClick={() => {
                      setFile(null)
                      setStep('select')
                    }}
                  >
                    {t('upload.changeFile')}
                  </Button>
                </div>
              </div>

              {/* Validation results */}
              {validationErrors.length > 0 ? (
                <Alert variant="destructive">
                  <XCircle className="h-4 w-4" />
                  <AlertDescription>
                    <p className="font-semibold mb-2">{t('validation.invalid')}</p>
                    <ul className="list-disc list-inside space-y-1 text-sm">
                      {validationErrors.slice(0, 5).map((error, index) => (
                        <li key={index}>{error}</li>
                      ))}
                      {validationErrors.length > 5 && (
                        <li className="text-muted-foreground">
                          {t('validation.errors', { count: validationErrors.length - 5 })}
                        </li>
                      )}
                    </ul>
                  </AlertDescription>
                </Alert>
              ) : (
                <Alert>
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                  <AlertDescription className="text-green-600 font-medium">{t('validation.valid')}</AlertDescription>
                </Alert>
              )}

              {/* Preview stats */}
              {validationErrors.length === 0 && (
                <>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="text-center p-4 border rounded-lg">
                      <p className="text-2xl font-bold">{parsedData.length}</p>
                      <p className="text-sm text-muted-foreground">{t('preview.categories', { count: parsedData.length })}</p>
                    </div>
                    <div className="text-center p-4 border rounded-lg">
                      <p className="text-2xl font-bold">{totalProducts}</p>
                      <p className="text-sm text-muted-foreground">{t('preview.products', { count: totalProducts })}</p>
                    </div>
                    <div className="text-center p-4 border rounded-lg">
                      <p className="text-2xl font-bold">{totalModifierGroups}</p>
                      <p className="text-sm text-muted-foreground">
                        {t('preview.modifiers', { count: totalModifierGroups })}
                      </p>
                    </div>
                  </div>

                  {tipos && <AvisoDeTipos resumen={tipos} />}
                  {conExistencias && (
                    <Alert data-tour="menu-import-stock-ignored">
                      <AlertCircle className="h-4 w-4" />
                      <AlertDescription>{t('preview.sinExistencias')}</AlertDescription>
                    </Alert>
                  )}

                  {/* Import mode selection */}
                  <div className="space-y-4">
                    <div className="flex flex-row items-center justify-between gap-4 rounded-lg border p-4 shadow-sm">
                      <div className="space-y-0.5">
                        <Label className="text-base font-semibold">{t('mode.replace')}</Label>
                        <p className="text-sm text-muted-foreground">
                          {importMode === 'replace' ? t('mode.replaceDesc') : t('mode.mergeDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={importMode === 'replace'}
                        disabled={isImporting}
                        onCheckedChange={checked => {
                          setImportMode(checked ? 'replace' : 'merge')
                          setPorConfirmar(null)
                        }}
                      />
                    </div>

                    {importMode === 'replace' && (
                      <Alert variant="destructive">
                        <AlertTriangle className="h-4 w-4" />
                        <AlertDescription>{t('mode.warning')}</AlertDescription>
                      </Alert>
                    )}
                  </div>

                  {porConfirmar && <PreciosPorConfirmar precios={porConfirmar.precios} deNuevo={porConfirmar.veces > 1} />}
                </>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          {step === 'mapping' ? (
             <>
               <Button variant="outline" onClick={() => {
                 setFile(null)
                 setStep('select')
                 setIsValidating(false)
               }}>
                 {t('actions.back', 'Back')}
               </Button>
               <Button onClick={handleMappingComplete} disabled={isValidating}>
                 {isValidating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                 {t('actions.next', 'Next')}
               </Button>
             </>
          ) : step === 'result' ? (
            <Button onClick={() => onOpenChange(false)} data-tour="menu-import-done">
              {t('resumen.cerrar')}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isImporting}>
                {t('actions.cancel')}
              </Button>

              {step === 'preview' && validationErrors.length === 0 && (
                <Button onClick={handleImport} disabled={isImporting || recienPregunto} className="gap-2">
                  {isImporting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isImporting
                    ? t('actions.importing')
                    : porConfirmar?.precios.length
                      ? t('actions.importPrecios', { count: porConfirmar.precios.length })
                      : t('actions.import')}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
