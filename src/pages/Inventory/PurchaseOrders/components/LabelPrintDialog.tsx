import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { LABEL_TYPES, LabelGenerationConfig, PurchaseOrder, purchaseOrderService } from '@/services/purchaseOrder.service'
import { useMutation } from '@tanstack/react-query'
import { Download, Loader2, Plus, Printer, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

interface LabelPrintDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  purchaseOrder: PurchaseOrder
  venueId: string
}

type SelectionMode = 'order' | 'category'

/** Todos los renglones con lo que se pidió. Llega en texto (Decimal); un renglón en 0 (lo que falta se cerró sin que llegara nada)
 *  no lleva etiqueta (hz:5e629f81:D1). */
const precarga = (order: PurchaseOrder): Record<string, number> =>
  Object.fromEntries(order.items.filter(i => Number(i.quantityOrdered) > 0).map(i => [i.id, Number(i.quantityOrdered)]))
// Qué se precarga: cambia sólo si cambian los renglones o lo pedido (no con una nota guardada, Codex r5 #3).
const firmaDeLoPedido = (order: PurchaseOrder) => order.items.map(i => `${i.id}:${Number(i.quantityOrdered)}`).join('|')

export function LabelPrintDialog({ open, onOpenChange, purchaseOrder, venueId }: LabelPrintDialogProps) {
  const { t } = useTranslation('purchaseOrders')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()

  // Step state
  const [step, setStep] = useState<'config' | 'success'>('config')

  // Configuration state
  const [labelType, setLabelType] = useState('avery-5160')
  const [barcodeFormat, setBarcodeFormat] = useState<'SKU' | 'GTIN'>('SKU')
  const [details, setDetails] = useState({
    sku: true,
    gtin: false,
    variantName: false,
    price: true,
    itemName: true,
    unitAbbr: true,
  })

  // Selection state
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('order')
  const [selectedItems, setSelectedItems] = useState(() => precarga(purchaseOrder))
  // El diálogo vive montado en la ficha: la selección sale de la orden VIGENTE al abrirse (pudo cerrarse lo que faltaba desde que
  // se montó, Codex r3 #7) y otra vez si lo pedido cambia con el diálogo abierto (r4 #6; otro cambio de la orden respeta lo que se
  // eligió a mano, r5 #3). Ajuste durante el render, como `useLlaveDeLaVentana`.
  const firma = firmaDeLoPedido(purchaseOrder)
  const [visto, setVisto] = useState({ open, firma })
  if (open !== visto.open || (open && firma !== visto.firma)) {
    setVisto({ open, firma })
    if (open) setSelectedItems(precarga(purchaseOrder))
  }

  // Calculate total labels
  const totalLabels = useMemo(() => {
    return Object.values(selectedItems).reduce((sum, qty) => sum + qty, 0)
  }, [selectedItems])

  // Generate labels mutation
  const generateLabelsMutation = useMutation({
    mutationFn: (config: LabelGenerationConfig) => purchaseOrderService.generateLabels(venueId, purchaseOrder.id, config),
    onSuccess: response => {
      // Download PDF
      const url = URL.createObjectURL(response.blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `etiquetas-${purchaseOrder.orderNumber}-${Date.now()}.pdf`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      toast({
        description: t('labels.successMessage', { count: response.totalLabels }),
      })

      setStep('success')
    },
    onError: error => {
      console.error('Error generating labels:', error)
      toast({
        variant: 'destructive',
        description: t('labels.errorMessage'),
      })
    },
  })

  const handleCreateLabels = () => {
    const config: LabelGenerationConfig = {
      labelType,
      barcodeFormat,
      details,
      items: Object.entries(selectedItems)
        .filter(([_, quantity]) => quantity > 0)
        .map(([itemId, quantity]) => ({
          itemId,
          quantity: Number(quantity),
        })),
    }

    generateLabelsMutation.mutate(config)
  }

  const handleToggleItem = (itemId: string) => {
    setSelectedItems(prev => {
      const item = purchaseOrder.items.find(i => i.id === itemId)
      if (!item) return prev

      if (prev[itemId]) {
        const { [itemId]: _, ...rest } = prev
        return rest
      } else {
        return {
          ...prev,
          [itemId]: Number(item.quantityOrdered),
        }
      }
    })
  }

  const handleQuantityChange = (itemId: string, quantity: number) => {
    setSelectedItems(prev => ({
      ...prev,
      [itemId]: Math.max(0, quantity),
    }))
  }

  const handleReset = () => {
    setStep('config')
    setLabelType('avery-5160')
    setBarcodeFormat('SKU')
    setDetails({
      sku: true,
      gtin: false,
      variantName: false,
      price: true,
      itemName: true,
      unitAbbr: true,
    })
  }

  const handleClose = () => {
    handleReset()
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('labels.dialogTitle')}</DialogTitle>
          <DialogDescription>{t('labels.dialogDescription')}</DialogDescription>
        </DialogHeader>

        {step === 'config' ? (
          <div className="space-y-6">
            {/* Label Configuration - Two Column Layout */}
            <div className="grid grid-cols-2 gap-6">
              {/* Left Column: Label Type */}
              <div>
                <Label className="text-sm font-medium">{t('labels.labelType')}</Label>
                <ScrollArea className="h-[400px] pr-2 mt-2">
                  <div className="space-y-2">
                    {LABEL_TYPES.map(template => (
                      <div
                        key={template.value}
                        onClick={() => setLabelType(template.value)}
                        className={cn(
                          'relative p-3 rounded-lg border-2 cursor-pointer transition-all',
                          labelType === template.value
                            ? 'border-primary bg-primary/5'
                            : 'border-border hover:border-primary/50 hover:bg-muted/50',
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={cn(
                              'mt-0.5 h-4 w-4 rounded-full border-2 flex items-center justify-center transition-all shrink-0',
                              labelType === template.value ? 'border-primary bg-primary' : 'border-muted-foreground/30',
                            )}
                          >
                            {labelType === template.value && <div className="h-2 w-2 rounded-full bg-primary-foreground" />}
                          </div>
                          <p className="text-sm flex-1 leading-tight">{template.label}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </div>

              {/* Right Column: Barcode Format & Details */}
              <div className="space-y-6">
                {/* Barcode Format */}
                <div className="space-y-4">
                  <Label className="text-sm font-medium">{t('labels.barcodeFormat')}</Label>
                  <div className="flex gap-2">
                    <div
                      onClick={() => setBarcodeFormat('SKU')}
                      className={cn(
                        'flex-1 p-3 rounded-lg border-2 cursor-pointer transition-all text-center',
                        barcodeFormat === 'SKU' ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50 hover:bg-muted/50',
                      )}
                    >
                      <span className="text-sm font-medium">SKU</span>
                    </div>
                    <div
                      onClick={() => setBarcodeFormat('GTIN')}
                      className={cn(
                        'flex-1 p-3 rounded-lg border-2 cursor-pointer transition-all text-center',
                        barcodeFormat === 'GTIN'
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:border-primary/50 hover:bg-muted/50',
                      )}
                    >
                      <span className="text-sm font-medium">GTIN</span>
                    </div>
                  </div>
                </div>

                {/* Label Details */}
                <div className="space-y-4">
                  <Label className="text-sm font-medium">{t('labels.labelDetails')}</Label>
                  <div className="space-y-2">
                    {[
                      { key: 'sku', label: 'SKU' },
                      { key: 'gtin', label: 'GTIN' },
                      { key: 'itemName', label: t('labels.details.itemName') },
                      { key: 'variantName', label: t('labels.details.variantName') },
                      { key: 'price', label: t('labels.details.price') },
                      { key: 'unitAbbr', label: t('labels.details.unitAbbr') },
                    ].map(({ key, label }) => (
                      // `label`: picar el cuadrito también cuenta, no sólo su texto.
                      <label
                        key={key}
                        className="flex items-center gap-3 p-2 rounded-md hover:bg-muted/50 cursor-pointer transition-colors"
                      >
                        <Checkbox
                          checked={details[key as keyof typeof details]}
                          onCheckedChange={si => setDetails(antes => ({ ...antes, [key]: si === true }))}
                          className="cursor-pointer"
                        />
                        <span className="text-sm flex-1">{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Item Selection with Tabs */}
            <div>
              <Label className="text-sm font-medium">{t('labels.selectItems')}</Label>
              <Tabs value={selectionMode} onValueChange={value => setSelectionMode(value as SelectionMode)} className="mt-2">
                <div className="border-b border-border">
                  <nav className="flex items-center gap-6">
                    <button
                      onClick={() => setSelectionMode('category')}
                      className={`relative pb-3 text-sm font-medium transition-colors ${
                        selectionMode === 'category' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t('labels.selectionMode.category')}
                      {selectionMode === 'category' && (
                        <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />
                      )}
                    </button>
                    <button
                      onClick={() => setSelectionMode('order')}
                      className={`relative pb-3 text-sm font-medium transition-colors ${
                        selectionMode === 'order' ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t('labels.selectionMode.order')}
                      {selectionMode === 'order' && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary rounded-full" />}
                    </button>
                  </nav>
                </div>

                <TabsContent value="order" className="mt-6 space-y-3">
                  <div className="rounded-lg border border-border overflow-hidden">
                    {purchaseOrder.items.map((item, index) => (
                      <div
                        key={item.id}
                        className={cn(
                          'flex items-center gap-4 p-3',
                          index !== purchaseOrder.items.length - 1 && 'border-b border-border',
                          'hover:bg-muted/30 transition-colors',
                        )}
                      >
                        <div className="flex-1 min-w-0">
                          {/* Insumo de cocina o mercancía de reventa: mostrar
                              "Unknown" hacía que el usuario seleccionara renglones
                              sin nombre y el backend le tirara error al generar. */}
                          <p className="font-medium text-sm truncate">{item.rawMaterial?.name || item.product?.name || 'Sin nombre'}</p>
                          <p className="text-xs text-muted-foreground">SKU: {item.rawMaterial?.sku || item.product?.sku || 'N/A'}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min="0"
                            max={item.quantityOrdered}
                            value={selectedItems[item.id] || 0}
                            onChange={e => handleQuantityChange(item.id, parseInt(e.target.value) || 0)}
                            className="w-16 h-8 text-center text-sm [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <Button variant="ghost" size="icon" onClick={() => handleToggleItem(item.id)} className="h-8 w-8 cursor-pointer">
                            {selectedItems[item.id] ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between px-1">
                    <p className="text-sm text-muted-foreground">
                      {t('labels.totalLabels')}: <span className="font-medium text-foreground">{totalLabels}</span>
                    </p>
                  </div>
                </TabsContent>

                <TabsContent value="category" className="mt-6">
                  <div className="text-center py-12 text-muted-foreground">
                    <p className="text-sm">{t('labels.categorySelectionNotImplemented')}</p>
                  </div>
                </TabsContent>
              </Tabs>
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={handleClose} disabled={generateLabelsMutation.isPending}>
                {tCommon('cancel')}
              </Button>
              <Button onClick={handleCreateLabels} disabled={totalLabels === 0 || generateLabelsMutation.isPending}>
                {generateLabelsMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('labels.createLabels')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-6 py-8">
            <div className="text-center">
              <div className="flex justify-center mb-4">
                <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center">
                  <Download className="h-6 w-6 text-green-600" />
                </div>
              </div>
              <h3 className="text-lg font-semibold mb-2">{t('labels.successTitle')}</h3>
              <p className="text-muted-foreground">{t('labels.successDescription', { count: totalLabels })}</p>
            </div>

            <div className="flex justify-center gap-2">
              <Button variant="outline" onClick={handleClose}>
                {tCommon('close')}
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="mr-2 h-4 w-4" />
                {t('labels.printNow')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
