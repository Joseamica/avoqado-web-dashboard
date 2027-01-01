/**
 * Customer picker + create/edit form used by the payment drawer.
 *
 * Two dialogs:
 *  - <AddCustomerSheet />   picker: search existing customers, pick one, or create new
 *  - <CustomerFormSheet />  create or edit form with a subset of customer fields
 *
 * Both live here because they're only used by the payment drawer today.
 * If more callers appear, extract to /components.
 */

import api from '@/api'
import { type ConContactoOculto, NombreRepetido, useContacto } from '@/components/ContactoOculto'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

// ==========================================================================
// Types
// ==========================================================================

export interface Customer extends ConContactoOculto {
  id: string
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  phone?: string | null
}

// ==========================================================================
// AddCustomerSheet — picker modal
// ==========================================================================

interface AddCustomerSheetProps {
  venueId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (customer: Customer) => void
  onCreateNew: () => void
  /** Se está asociando: el botón no se vuelve a tocar. */
  saving?: boolean
}

export function AddCustomerSheet({ venueId, open, onOpenChange, onConfirm, onCreateNew, saving }: AddCustomerSheetProps) {
  const { t } = useTranslation('payment')
  const { t: tCommon } = useTranslation('common')
  const { correo, telefono, nombre } = useContacto()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounce(search, 250)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setSearch('')
      setSelectedId(null)
    }
  }, [open])

  const { data, isLoading } = useQuery({
    queryKey: ['customers', venueId, debouncedSearch],
    queryFn: async () => {
      const res = await api.get(`/api/v1/dashboard/venues/${venueId}/customers`, {
        params: { pageSize: 50, ...(debouncedSearch && { search: debouncedSearch }) },
      })
      return res.data
    },
    enabled: open && !!venueId,
  })

  const customers: Customer[] = data?.data ?? data?.customers ?? []
  const selected = customers.find(c => c.id === selectedId) ?? null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col max-w-xl p-0 gap-0 [&>button]:hidden overflow-x-hidden">
        <NoCerrarMientras guarda={!!saving} sePuedeSalir tambienAlAbrir />
        {/* Header */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-border/60">
          <Button
            data-cierra-ventana=""
            variant="secondary"
            size="icon"
            className="rounded-full h-9 w-9"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </Button>
          <h2 className="flex-1 text-center text-lg font-semibold pr-9">{t('customer.add.title', { defaultValue: 'Añadir cliente' })}</h2>
        </div>

        {/* Search */}
        <div className="flex items-center gap-3 px-6 py-3 border-b border-border/60">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <Input
            placeholder={t('customer.add.searchPlaceholder', { defaultValue: 'Buscar clientes' })}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="border-0 shadow-none focus-visible:ring-0 px-0"
            autoFocus
          />
        </div>

        {/* List / Empty state */}
        <div className="min-h-[min(320px,40dvh)] max-h-[50vh] overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-20">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
            </div>
          ) : customers.length === 0 ? (
            <div className="flex items-center justify-center py-20 text-muted-foreground">
              {debouncedSearch
                ? t('customer.add.noResults', { defaultValue: 'No se encontraron clientes' })
                : t('customer.add.emptyDirectory', { defaultValue: 'Tu directorio está vacío' })}
            </div>
          ) : (
            <div className="divide-y divide-border/60">
              {customers.map(c => (
                <button
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left px-6 py-3 hover:bg-muted/40 transition-colors ${selectedId === c.id ? 'bg-muted/60' : ''}`}
                >
                  <p className="font-medium text-foreground">{nombre(c) || '—'}</p>
                  <p className="text-xs text-muted-foreground">{correo(c) || telefono(c)}</p>
                  <NombreRepetido de={c} />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center gap-3 px-6 py-4 border-t border-border/60">
          <Button data-cierra-ventana="" variant="secondary" className="rounded-full" onClick={() => onOpenChange(false)}>
            {tCommon('cancel', { defaultValue: 'Cancelar' })}
          </Button>
          <Button variant="secondary" className="rounded-full" onClick={onCreateNew}>
            {t('customer.add.createNew', { defaultValue: 'Crear nuevo cliente' })}
          </Button>
          <Button
            className="ml-auto rounded-full px-6 bg-foreground text-background hover:bg-foreground/90"
            disabled={!selected || saving}
            onClick={() => selected && onConfirm(selected)}
          >
            {saving ? tCommon('saving', { defaultValue: 'Guardando...' }) : t('customer.add.confirm', { defaultValue: 'Añadir cliente' })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ==========================================================================
// CustomerFormSheet — create or edit
// ==========================================================================

interface CustomerFormSheetProps {
  venueId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  customer?: Customer | null // null/undefined = create mode
  /** Si devuelve una promesa, se espera: en el alta, es asociarlo a la venta. Si falla, quien llama ya dio el aviso. */
  onSaved: (customer: Customer) => void | Promise<void>
  onRemoveFromTransaction?: () => void // only shown in edit mode
  /** D34: por qué no se puede quitar el cliente de la venta; va en lugar del botón (sólo en modo edición). */
  removeFromTransactionBlockedReason?: string | null
}

export function CustomerFormSheet({
  venueId,
  open,
  onOpenChange,
  customer,
  onSaved,
  onRemoveFromTransaction,
  removeFromTransactionBlockedReason,
}: CustomerFormSheetProps) {
  const { t } = useTranslation('payment')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const isEdit = !!customer?.id

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  // Alta en dos pasos (crear y asociar): el cliente que ya quedó creado cuando falló el segundo. El reintento sólo lo asocia, y sus
  // datos ya no se editan aquí: la cajera puede crear clientes pero no cambiarlos (`customers:update`).
  const [creado, setCreado] = useState<Customer | null>(null)
  // Cada apertura o cierre es otra vuelta: un alta que termina tarde (la cajera ya canceló) no se asocia ni se le pega a la hoja siguiente.
  const vuelta = useRef(0)

  useEffect(() => {
    vuelta.current += 1
    setCreado(null)
    if (open) {
      setFirstName(customer?.firstName ?? '')
      setLastName(customer?.lastName ?? '')
      setEmail(customer?.email ?? '')
      setPhone(customer?.phone ?? '')
    }
    // Salir del pago (Atrás del navegador) también termina la vuelta.
    return () => {
      vuelta.current += 1
    }
  }, [open, customer])

  const saveMutation = useMutation({
    // Alta o edición viaja con el envío: al llegar la respuesta, la hoja abierta ya puede ser otra.
    mutationFn: async (_envio: { vuelta: number; editando: boolean }): Promise<Customer> => {
      if (creado) return creado
      // Un dato vaciado se manda vacío para que el SERVIDOR diga por qué no se puede (omitirlo daba «Cliente actualizado» sin
      // cambiar nada). Lo que el cliente nunca tuvo no se manda: el SERVIDOR rechaza un nombre vacío.
      const payload: Record<string, string> = {}
      for (const [campo, escrito] of Object.entries({ firstName, lastName, email, phone })) {
        if (escrito.trim() || customer?.[campo as keyof Customer]) payload[campo] = escrito.trim()
      }

      // Server responses are { message, customer } — unwrap to the Customer.
      if (isEdit && customer) {
        const res = await api.put(`/api/v1/dashboard/venues/${venueId}/customers/${customer.id}`, payload)
        return (res.data?.customer ?? res.data) as Customer
      }
      const res = await api.post(`/api/v1/dashboard/venues/${venueId}/customers`, payload)
      return (res.data?.customer ?? res.data) as Customer
    },
    // `isPending` dura hasta que `onSaved` termina: mientras se asocia, otro toque no da de alta otra ficha.
    onSuccess: async (saved, { vuelta: suVuelta, editando }) => {
      queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
      if (editando || suVuelta === vuelta.current) {
        if (!editando) setCreado(saved)
        try {
          await onSaved(saved)
        } catch {
          return
        }
      }
      toast({
        title: editando
          ? t('customer.form.updated', { defaultValue: 'Cliente actualizado' })
          : t('customer.form.created', { defaultValue: 'Cliente creado' }),
      })
    },
    onError: (err: any) => {
      toast({
        title: t('customer.form.error', { defaultValue: 'No se pudo guardar el cliente' }),
        description: err?.response?.data?.message || err?.message,
        variant: 'destructive',
      })
    },
  })

  // Un dato oculto sale apagado, no viaja en la petición y cuenta como que sí lo tiene (hz:e255fb63:D1).
  const oculto = customer?.contactoOculto
  const canSave = (firstName.trim() || lastName.trim()) && (email.trim() || phone.trim() || oculto?.correo || oculto?.telefono)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col max-w-2xl p-0 gap-0 [&>button]:hidden overflow-x-hidden">
        <NoCerrarMientras guarda={saveMutation.isPending} sePuedeSalir tambienAlAbrir />
        {/* Header */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-border/60">
          <Button
            data-cierra-ventana=""
            variant="secondary"
            size="icon"
            className="rounded-full h-9 w-9"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </Button>
          <h2 className="flex-1 text-center text-lg font-semibold pr-9">
            {isEdit
              ? t('customer.form.editTitle', { defaultValue: 'Editar cliente' })
              : t('customer.form.createTitle', { defaultValue: 'Crear cliente' })}
          </h2>
        </div>

        {/* Form */}
        {/* Lo que se recorre es el `div`: mientras guarda, Chromium no recorre un `fieldset` con el contenido `inert` (hz:3558a552:D2). */}
        <div className="max-h-[60vh] overflow-y-auto">
          <fieldset disabled={!!creado || saveMutation.isPending} className="min-w-0 px-6 py-6 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('customer.form.firstName', { defaultValue: 'Nombre' })} value={firstName} onChange={setFirstName} autoFocus />
              <Field label={t('customer.form.lastName', { defaultValue: 'Apellidos' })} value={lastName} onChange={setLastName} />
            </div>
            <Field
              label={t('customer.form.email', { defaultValue: 'Correo electrónico' })}
              value={email}
              onChange={setEmail}
              type="email"
              placeholder={oculto?.correo ? tCommon('contactoOculto.correo') : 'cliente@ejemplo.com'}
              disabled={oculto?.correo}
              hint={oculto?.correo && tCommon('contactoOculto.correoAyuda')}
            />
            <Field
              label={t('customer.form.phone', { defaultValue: 'Teléfono' })}
              value={phone}
              onChange={setPhone}
              placeholder={oculto?.telefono ? tCommon('contactoOculto.telefono') : '+52 55 1234 5678'}
              disabled={oculto?.telefono}
              hint={
                oculto?.telefono
                  ? tCommon('contactoOculto.telefonoAyuda')
                  : t('customer.form.phoneHint', { defaultValue: 'Incluye código de país (10 a 15 dígitos)' })
              }
            />
            {creado && !saveMutation.isPending && (
              <p role="status" className="text-sm text-foreground">
                {t('customer.form.createdNotLinked')}
              </p>
            )}
          </fieldset>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center gap-3 px-6 py-4 border-t border-border/60">
          <Button data-cierra-ventana="" variant="secondary" className="rounded-full" onClick={() => onOpenChange(false)}>
            {tCommon('cancel', { defaultValue: 'Cancelar' })}
          </Button>
          {isEdit && onRemoveFromTransaction && (
            <Button variant="secondary" className="rounded-full" onClick={onRemoveFromTransaction}>
              {t('customer.form.removeFromTransaction', { defaultValue: 'Eliminar de la transacción' })}
            </Button>
          )}
          {isEdit && !onRemoveFromTransaction && removeFromTransactionBlockedReason && (
            <p className="text-xs text-muted-foreground max-w-xs">{removeFromTransactionBlockedReason}</p>
          )}
          <Button
            className="ml-auto rounded-full px-6 bg-foreground text-background hover:bg-foreground/90"
            disabled={!canSave || saveMutation.isPending}
            onClick={() => saveMutation.mutate({ vuelta: vuelta.current, editando: isEdit })}
          >
            {saveMutation.isPending
              ? tCommon('saving', { defaultValue: 'Guardando...' })
              : creado
                ? t('customer.form.linkToPayment')
                : tCommon('save', { defaultValue: 'Guardar' })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ==========================================================================
// Helpers
// ==========================================================================

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  hint,
  autoFocus,
  disabled,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  placeholder?: string
  hint?: string | false
  autoFocus?: boolean
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        autoFocus={autoFocus}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  )
}
