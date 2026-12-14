/**
 * OrgGoalConfigSection - Organization-level sales goal defaults
 *
 * Shows org-level goals with CRUD. Gated behind goals:org-manage permission.
 * Available to OWNER role (and any role granted goals:org-manage).
 */

import { useState, useMemo, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { GlassCard } from '@/components/ui/glass-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Plus, Pencil, Trash2, Building2, Loader2 } from 'lucide-react'
import { useOrgConfigGoals, useCreateOrgConfigGoal, useUpdateOrgConfigGoal, useDeleteOrgConfigGoal } from '@/hooks/useOrganizationConfig'
import { useAccess } from '@/hooks/use-access'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import { isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import { mensajeDelServidor4xx } from '@/utils/apiError'
import { Currency } from '@/utils/currency'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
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
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import type { OrgGoal } from '@/services/organizationConfig.service'

const orgGoalSchema = z.object({
  goal: z.number().min(1, 'La meta debe ser mayor a 0'),
  goalType: z.enum(['AMOUNT', 'QUANTITY'] as const),
  period: z.enum(['DAILY', 'WEEKLY', 'MONTHLY'] as const),
})

type OrgGoalFormData = z.infer<typeof orgGoalSchema>

export default function OrgGoalConfigSection() {
  const { t } = useTranslation(['playtelecom', 'common'])
  const { can } = useAccess()
  const { isOwner, orgId } = useCurrentOrganization()
  const { toast } = useToast()
  const { user } = useAuth()

  // In org context (/organizations/:orgId), useAccess depends on venueId which is null.
  // OWNER is already verified by OwnerProtectedRoute, so we allow if isOwner.
  const hasPermission = can('goals:org-manage') || isOwner
  // Las metas de la org valen para TODAS las tiendas: el servidor sólo deja cambiarlas al dueño de la ORGANIZACIÓN
  // (hz:f65dda20:D1). La dueña de una sola tienda también entra aquí, así que se pregunta lo mismo que el servidor.
  const soloLectura = !isOrganizationOwner(user, orgId)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingGoal, setEditingGoal] = useState<OrgGoal | null>(null)
  // La meta vale para TODAS las sucursales sin meta propia: borrarla pide confirmación (hz:e2ddd08c:D1).
  // Se guarda sólo CUÁL meta; su monto y periodo se leen de la lista viva (si alguien la cambia, la ventana dice lo que se borrará).
  const [goalToDeleteId, setGoalToDeleteId] = useState<string | null>(null)
  // Marca síncrona: un segundo clic o Enter antes de que React pinte `isPending` no manda otro borrado ni cierra la ventana.
  const borrandoRef = useRef(false)
  // El bote que abrió la ventana: al cerrarla el foco regresa ahí (la ventana no tiene Trigger de Radix).
  const boteRef = useRef<HTMLButtonElement | null>(null)
  // Tras un borrado su bote desaparece: el foco va a «Crear Meta».
  const crearRef = useRef<HTMLButtonElement | null>(null)
  const borradaRef = useRef(false)

  const { data: orgGoals, isLoading } = useOrgConfigGoals({ enabled: hasPermission })
  const createMutation = useCreateOrgConfigGoal()
  const updateMutation = useUpdateOrgConfigGoal()
  const deleteMutation = useDeleteOrgConfigGoal()

  const form = useForm<OrgGoalFormData>({
    resolver: zodResolver(orgGoalSchema),
    defaultValues: {
      goal: 15000,
      goalType: 'AMOUNT',
      period: 'MONTHLY',
    },
  })

  const watchGoalType = form.watch('goalType')

  const handleOpenCreate = useCallback(() => {
    setEditingGoal(null)
    form.reset({ goal: 15000, goalType: 'AMOUNT', period: 'MONTHLY' })
    setDialogOpen(true)
  }, [form])

  const handleOpenEdit = useCallback(
    (goal: OrgGoal) => {
      setEditingGoal(goal)
      form.reset({ goal: goal.goal, goalType: goal.goalType, period: goal.period })
      setDialogOpen(true)
    },
    [form],
  )

  const activeGoals = useMemo(() => (orgGoals ?? []).filter(g => g.active), [orgGoals])
  const goalToDelete = activeGoals.find(g => g.id === goalToDeleteId) ?? null

  const handleConfirmDelete = useCallback(async () => {
    // Sólo la meta que sigue en la lista: si otra pestaña ya la borró, la ventana se está cerrando y no se manda nada.
    const goalId = goalToDelete?.id
    if (!goalId || borrandoRef.current) return
    borrandoRef.current = true
    try {
      await deleteMutation.mutateAsync(goalId)
      toast({ title: t('playtelecom:supervisor.orgGoals.deleteSuccess') })
      borradaRef.current = true
      setGoalToDeleteId(actual => (actual === goalId ? null : actual))
    } catch (error) {
      toast({ title: mensajeDelServidor4xx(error) ?? t('playtelecom:supervisor.orgGoals.deleteError'), variant: 'destructive' })
    } finally {
      borrandoRef.current = false
    }
  }, [goalToDelete?.id, deleteMutation, toast, t])

  const onSubmit = async (data: OrgGoalFormData) => {
    try {
      if (editingGoal) {
        await updateMutation.mutateAsync({
          goalId: editingGoal.id,
          data: { goal: data.goal, goalType: data.goalType, period: data.period },
        })
      } else {
        await createMutation.mutateAsync({ goal: data.goal, goalType: data.goalType, period: data.period })
      }
      toast({ title: t('playtelecom:supervisor.orgGoals.success') })
      setDialogOpen(false)
    } catch (error) {
      toast({ title: mensajeDelServidor4xx(error) ?? t('playtelecom:supervisor.orgGoals.error'), variant: 'destructive' })
    }
  }

  const isMutating = createMutation.isPending || updateMutation.isPending

  if (!hasPermission) return null

  const formatGoalValue = (goal: OrgGoal) => {
    if (goal.goalType === 'QUANTITY') return t('playtelecom:supervisor.orgGoals.salesCount', { count: goal.goal })
    return Currency(goal.goal)
  }

  const periodLabel = (period: string) => t(`playtelecom:supervisor.goalDialog.periods.${period}`, { defaultValue: period })

  return (
    <>
      <GlassCard className="p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" />
            <h4 className="text-xs font-bold text-muted-foreground uppercase">{t('playtelecom:supervisor.orgGoals.title')}</h4>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] text-primary hover:text-primary/80 hover:bg-primary/10"
            ref={crearRef}
            onClick={handleOpenCreate}
            disabled={soloLectura}
          >
            <Plus className="w-3 h-3 mr-1" />
            {t('playtelecom:supervisor.goalDialog.createGoal')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mb-3">{t('playtelecom:supervisor.orgGoals.description')}</p>
        {soloLectura && (
          <p className="text-xs text-muted-foreground mb-3 rounded-lg border border-input bg-muted/40 px-3 py-2.5">
            {t('playtelecom:supervisor.orgGoals.soloDuenoOrg')}
          </p>
        )}

        {isLoading ? (
          <div className="space-y-2">
            {[1, 2].map(i => (
              <div key={i} className="h-12 bg-muted/30 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : activeGoals.length > 0 ? (
          <div className="space-y-2">
            {activeGoals.map(goal => (
              <div
                key={goal.id}
                className="flex items-center justify-between rounded-lg bg-background/50 px-3 py-2 border border-border/50"
              >
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className="text-[10px] border-primary/30 text-primary">
                    {t('playtelecom:supervisor.orgGoals.source.organization')}
                  </Badge>
                  <span className="text-sm font-bold">{formatGoalValue(goal)}</span>
                  <span className="text-xs text-muted-foreground">{periodLabel(goal.period)}</span>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => handleOpenEdit(goal)} disabled={soloLectura}>
                    <Pencil className="w-3 h-3" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 text-red-400 hover:text-red-300"
                    onClick={e => {
                      boteRef.current = e.currentTarget
                      setGoalToDeleteId(goal.id)
                    }}
                    disabled={soloLectura}
                    aria-label={`${t('playtelecom:supervisor.orgGoals.deleteConfirmAction')} ${formatGoalValue(goal)} ${periodLabel(goal.period)}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-4 text-muted-foreground">
            <p className="text-sm">{t('playtelecom:supervisor.orgGoals.empty')}</p>
            <p className="text-xs mt-1">{t('playtelecom:supervisor.orgGoals.emptyDescription')}</p>
          </div>
        )}
      </GlassCard>

      <AlertDialog
        open={!!goalToDelete}
        onOpenChange={open => !open && !borrandoRef.current && !deleteMutation.isPending && setGoalToDeleteId(null)}
      >
        <AlertDialogContent
          onCloseAutoFocus={e => {
            e.preventDefault()
            const destino = borradaRef.current || !boteRef.current?.isConnected ? crearRef.current : boteRef.current
            borradaRef.current = false
            destino?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t('playtelecom:supervisor.orgGoals.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {goalToDelete &&
                t('playtelecom:supervisor.orgGoals.deleteConfirmDescription', {
                  periodo: periodLabel(goalToDelete.period),
                  valor: formatGoalValue(goalToDelete),
                })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              {t('playtelecom:supervisor.goalDialog.cancel', { defaultValue: 'Cancelar' })}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={!goalToDelete || deleteMutation.isPending}
              onClick={e => {
                e.preventDefault() // se cierra sólo cuando el servidor confirma
                void handleConfirmDelete()
              }}
            >
              {deleteMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              {t('playtelecom:supervisor.orgGoals.deleteConfirmAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create/Edit Org Goal Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>
              {editingGoal ? t('playtelecom:supervisor.orgGoals.editTitle') : t('playtelecom:supervisor.orgGoals.createTitle')}
            </DialogTitle>
            <DialogDescription>{t('playtelecom:supervisor.orgGoals.description')}</DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              {/* Goal Type */}
              <FormField
                control={form.control}
                name="goalType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('playtelecom:supervisor.goalDialog.goalType', { defaultValue: 'Tipo de meta' })}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="AMOUNT">
                          {t('playtelecom:supervisor.goalDialog.goalTypes.AMOUNT', { defaultValue: 'Monto ($)' })}
                        </SelectItem>
                        <SelectItem value="QUANTITY">
                          {t('playtelecom:supervisor.goalDialog.goalTypes.QUANTITY', { defaultValue: 'Cantidad de ventas' })}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Goal Value */}
              <FormField
                control={form.control}
                name="goal"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {watchGoalType === 'QUANTITY'
                        ? t('playtelecom:supervisor.goalDialog.goalQuantity', { defaultValue: 'Meta de ventas (unidades)' })
                        : t('playtelecom:supervisor.goalDialog.goalAmount', { defaultValue: 'Meta de venta ($)' })}
                    </FormLabel>
                    <FormControl>
                      <div className="relative">
                        {watchGoalType !== 'QUANTITY' && (
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                        )}
                        <Input
                          type="number"
                          className={watchGoalType !== 'QUANTITY' ? 'pl-7' : ''}
                          placeholder={watchGoalType === 'QUANTITY' ? '50' : '15000'}
                          {...field}
                          onChange={e => {
                            const v = e.target.value
                            field.onChange(v === '' ? '' : parseFloat(v) || 0)
                          }}
                        />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Period */}
              <FormField
                control={form.control}
                name="period"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('playtelecom:supervisor.goalDialog.period', { defaultValue: 'Periodo' })}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="DAILY">
                          {t('playtelecom:supervisor.goalDialog.periods.DAILY', { defaultValue: 'Diario' })}
                        </SelectItem>
                        <SelectItem value="WEEKLY">
                          {t('playtelecom:supervisor.goalDialog.periods.WEEKLY', { defaultValue: 'Semanal' })}
                        </SelectItem>
                        <SelectItem value="MONTHLY">
                          {t('playtelecom:supervisor.goalDialog.periods.MONTHLY', { defaultValue: 'Mensual' })}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                  {t('playtelecom:supervisor.goalDialog.cancel', { defaultValue: 'Cancelar' })}
                </Button>
                <Button type="submit" disabled={isMutating}>
                  {isMutating ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                  {t('playtelecom:supervisor.goalDialog.save', { defaultValue: 'Guardar' })}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  )
}
