import React, { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import DataTable from '@/components/data-table'
import { type ColumnDef } from '@tanstack/react-table'
import { DollarSign, Plus, Pencil, Trash2, CheckCircle, Clock, XCircle } from 'lucide-react'
import { paymentProviderAPI, type ProviderCostStructure } from '@/services/paymentProvider.service'
import { useTranslation } from 'react-i18next'
import { ProviderCostStructureDialog } from './components/ProviderCostStructureDialog'
import { useToast } from '@/hooks/use-toast'
import { alGuardar, estadosDeVersiones, useFechaDeVigencia } from './components/merchant-accounts/vigencia'
import { includesNormalized } from '@/lib/utils'

const CostStructures: React.FC = () => {
  const { t } = useTranslation('superadmin')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const fechaDeVigencia = useFechaDeVigencia()
  const listQuery = useQuery({
    queryKey: ['provider-cost-structures'],
    queryFn: () => paymentProviderAPI.getProviderCostStructures({ includeScheduled: true }),
  })
  const { data: costStructures = [], isLoading, dataUpdatedAt } = listQuery
  const estados = useMemo(
    () => estadosDeVersiones(costStructures, cs => cs.merchantAccountId, dataUpdatedAt),
    [costStructures, dataUpdatedAt],
  )
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedProviderId, setSelectedProviderId] = useState<string>('all')
  const [selectedMerchantId, setSelectedMerchantId] = useState<string>('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedCostStructure, setSelectedCostStructure] = useState<ProviderCostStructure | null>(null)

  // Extract unique providers from cost structures
  const uniqueProviders = useMemo(() => {
    const providersMap = new Map<string, { id: string; name: string }>()
    costStructures.forEach(cs => {
      if (cs.merchantAccount?.provider) {
        providersMap.set(cs.merchantAccount.provider.id, {
          id: cs.merchantAccount.provider.id,
          name: cs.merchantAccount.provider.name,
        })
      }
    })
    return Array.from(providersMap.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [costStructures])

  // Extract unique merchant accounts (filtered by selected provider if one is selected)
  const uniqueMerchants = useMemo(() => {
    const merchantsMap = new Map<string, { id: string; name: string }>()
    costStructures.forEach(cs => {
      if (cs.merchantAccount) {
        // If a provider is selected, only show merchants from that provider
        if (selectedProviderId !== 'all' && cs.merchantAccount.provider?.id !== selectedProviderId) {
          return
        }
        merchantsMap.set(cs.merchantAccount.id, {
          id: cs.merchantAccount.id,
          name: cs.merchantAccount.displayName || cs.merchantAccount.alias || cs.merchantAccount.id,
        })
      }
    })
    return Array.from(merchantsMap.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [costStructures, selectedProviderId])

  // Reset merchant filter when provider changes
  const handleProviderChange = (value: string) => {
    setSelectedProviderId(value)
    setSelectedMerchantId('all') // Reset merchant filter when provider changes
  }

  // El SERVIDOR dice por qué no se pudo («Ya hay un costo que empieza en esa fecha…»); el texto general, sólo si no contestó.
  const avisoDeError = (general: string) => (error: any) => {
    toast({ title: t('costStructures.toasts.error'), description: error?.response?.data?.message || t(general), variant: 'destructive' })
  }

  // Create mutation
  const createMutation = useMutation({
    mutationFn: paymentProviderAPI.createProviderCostStructure,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['provider-cost-structures'] })
      toast({ title: t('costStructures.toasts.success'), description: t('costStructures.toasts.createSuccess') })
    },
    onError: avisoDeError('costStructures.toasts.createError'),
  })

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => paymentProviderAPI.updateProviderCostStructure(id, data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['provider-cost-structures'] })
      toast({ title: t('costStructures.toasts.success'), description: t('costStructures.toasts.updateSuccess') })
    },
    onError: avisoDeError('costStructures.toasts.updateError'),
  })

  // Deactivate mutation
  const deactivateMutation = useMutation({
    mutationFn: paymentProviderAPI.deactivateProviderCostStructure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['provider-cost-structures'] })
      toast({ title: t('costStructures.toasts.success'), description: t('costStructures.toasts.deactivateSuccess') })
    },
    onError: avisoDeError('costStructures.toasts.deactivateError'),
  })

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: paymentProviderAPI.deleteProviderCostStructure,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['provider-cost-structures'] })
      toast({ title: t('costStructures.toasts.success'), description: t('costStructures.toasts.deleteSuccess') })
    },
    onError: avisoDeError('costStructures.toasts.deleteError'),
  })

  const handleSave = async (data: any) => {
    const { nueva, datos } = selectedCostStructure
      ? alGuardar(selectedCostStructure, data, estados.get(selectedCostStructure.id) === 'rige')
      : { nueva: true, datos: data }
    if (selectedCostStructure && !nueva) {
      await updateMutation.mutateAsync({ id: selectedCostStructure.id, data: datos })
    } else {
      await createMutation.mutateAsync(datos)
    }
  }

  const handleEdit = (costStructure: ProviderCostStructure) => {
    setSelectedCostStructure(costStructure)
    setDialogOpen(true)
  }

  const handleAdd = () => {
    setSelectedCostStructure(null)
    setDialogOpen(true)
  }

  const handleDeactivate = async (id: string) => {
    if (confirm(t('costStructures.confirmations.deactivate'))) {
      await deactivateMutation.mutateAsync(id)
    }
  }

  const handleDelete = async (id: string) => {
    if (confirm(t('costStructures.confirmations.delete'))) {
      await deleteMutation.mutateAsync(id)
    }
  }

  // Filter cost structures based on search, provider, and merchant filters
  const filteredCostStructures = useMemo(() => {
    return costStructures.filter(cs => {
      // Provider filter
      if (selectedProviderId !== 'all' && cs.merchantAccount?.provider?.id !== selectedProviderId) {
        return false
      }

      // Merchant account filter
      if (selectedMerchantId !== 'all' && cs.merchantAccount?.id !== selectedMerchantId) {
        return false
      }

      // Search filter
      if (searchTerm) {
        return (
          includesNormalized(cs.merchantAccount?.provider?.name ?? '', searchTerm) ||
          includesNormalized(cs.merchantAccount?.alias ?? '', searchTerm) ||
          includesNormalized(cs.merchantAccount?.displayName ?? '', searchTerm) ||
          includesNormalized(cs.proposalReference ?? '', searchTerm)
        )
      }

      return true
    })
  }, [costStructures, selectedProviderId, selectedMerchantId, searchTerm])

  const columns: ColumnDef<ProviderCostStructure>[] = [
    {
      accessorKey: 'merchantAccount.provider.name',
      header: t('costStructures.columns.providerAccount'),
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.merchantAccount.provider.name}</div>
          <div className="text-sm text-muted-foreground">
            {row.original.merchantAccount.displayName || row.original.merchantAccount.alias}
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'effectiveFrom',
      header: t('costStructures.columns.effectiveFrom'),
      cell: ({ row }) => fechaDeVigencia(row.original.effectiveFrom),
    },
    {
      accessorKey: 'debitRate',
      header: t('costStructures.columns.debit'),
      cell: ({ row }) => `${(Number(row.original.debitRate) * 100).toFixed(2)}%`,
    },
    {
      accessorKey: 'creditRate',
      header: t('costStructures.columns.credit'),
      cell: ({ row }) => `${(Number(row.original.creditRate) * 100).toFixed(2)}%`,
    },
    {
      accessorKey: 'amexRate',
      header: t('costStructures.columns.amex'),
      cell: ({ row }) => `${(Number(row.original.amexRate) * 100).toFixed(2)}%`,
    },
    {
      accessorKey: 'internationalRate',
      header: t('costStructures.columns.international'),
      cell: ({ row }) => `${(Number(row.original.internationalRate) * 100).toFixed(2)}%`,
    },
    {
      accessorKey: 'includesTax',
      header: 'IVA',
      cell: ({ row }) => {
        const flag = (row.original as any).includesTax
        if (flag === false) return <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">+16%</span>
        if (flag === true) return <span className="text-xs text-muted-foreground">incluido</span>
        return <span className="text-xs text-muted-foreground">—</span>
      },
    },
    {
      accessorKey: 'active',
      header: t('costStructures.columns.status'),
      cell: ({ row }) => {
        const estado = estados.get(row.original.id)
        if (estado === 'programada') {
          return (
            <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
              <Clock className="w-3 h-3 mr-1" />
              {t('costStructures.status.scheduled')}
            </Badge>
          )
        }
        return estado === 'rige' ? (
          <Badge className="bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200">
            <CheckCircle className="w-3 h-3 mr-1" />
            {t('costStructures.status.active')}
          </Badge>
        ) : (
          <Badge className="bg-muted text-muted-foreground">
            <XCircle className="w-3 h-3 mr-1" />
            {t('costStructures.status.inactive')}
          </Badge>
        )
      },
    },
    {
      id: 'actions',
      header: t('costStructures.columns.actions'),
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => handleEdit(row.original)}>
            <Pencil className="w-4 h-4" />
          </Button>
          {row.original.active && (
            <Button variant="ghost" size="sm" onClick={() => handleDeactivate(row.original.id)}>
              <XCircle className="w-4 h-4 text-orange-600" />
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => handleDelete(row.original.id)}>
            <Trash2 className="w-4 h-4 text-destructive" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground">{t('costStructures.title')}</h1>
          <p className="text-muted-foreground">{t('costStructures.subtitle')}</p>
        </div>
        <Button onClick={handleAdd}>
          <Plus className="w-4 h-4 mr-2" />
          {t('costStructures.addButton')}
        </Button>
      </div>

      {/* Dialog */}
      <ProviderCostStructureDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        costStructure={selectedCostStructure}
        onSave={handleSave}
      />

      {/* Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('costStructures.stats.totalStructures')}</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{costStructures.length}</div>
            <p className="text-xs text-muted-foreground">
              {costStructures.filter(cs => estados.get(cs.id) === 'rige').length} {t('costStructures.stats.active')}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Cost Structures Table */}
      <Card>
        <CardHeader>
          <CardTitle>{t('costStructures.table.title')}</CardTitle>
          <CardDescription>{t('costStructures.table.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center space-x-4 mb-6">
            <div className="flex-1">
              <Input
                placeholder={t('costStructures.table.searchPlaceholder')}
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>
            <Select value={selectedProviderId} onValueChange={handleProviderChange}>
              <SelectTrigger className="w-[250px]">
                <SelectValue placeholder={t('costStructures.filters.allProviders')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('costStructures.filters.allProviders')}</SelectItem>
                {uniqueProviders.map(provider => (
                  <SelectItem key={provider.id} value={provider.id}>
                    {provider.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={selectedMerchantId} onValueChange={setSelectedMerchantId}>
              <SelectTrigger className="w-[250px]">
                <SelectValue placeholder={t('costStructures.filters.allMerchants')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('costStructures.filters.allMerchants')}</SelectItem>
                {uniqueMerchants.map(merchant => (
                  <SelectItem key={merchant.id} value={merchant.id}>
                    {merchant.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">{t('common.loading')}</div>
          ) : (
            <DataTable
              query={listQuery}
              columns={columns}
              data={filteredCostStructures}
              pagination={{ pageIndex: 0, pageSize: 20 }}
              setPagination={() => {}}
              rowCount={filteredCostStructures.length}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default CostStructures
