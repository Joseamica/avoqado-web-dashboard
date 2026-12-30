import api from '@/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { KeyRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { motivoPinInvalido, soloDigitosDePin } from '@/utils/pin'

/** Nombre, correo, teléfono y PIN propios. Lo usan «Mi cuenta» y «Tu cuenta está activa» (quien no entra al panel: hz:e255fb63:D1). */
export function EditarMisDatos({ venueId }: { venueId: string | null }) {
  const { t } = useTranslation(['account', 'common'])
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const currentPin = [...(user?.venues ?? []), ...(user?.sinPanel ?? [])].find(v => v.id === venueId)?.pin || ''

  const guardado = {
    email: user?.email || '',
    firstName: user?.firstName || '',
    lastName: user?.lastName || '',
    phone: user?.phone || '',
    pin: currentPin,
  }
  const profileForm = useForm({ defaultValues: guardado })

  const editProfile = useMutation({
    mutationFn: async (formValues: any) => {
      const payload: any = { id: user?.id }
      if (formValues.firstName) payload.firstName = formValues.firstName
      if (formValues.lastName) payload.lastName = formValues.lastName
      if (formValues.email) payload.email = formValues.email
      if (formValues.phone) payload.phone = formValues.phone
      // Sólo se manda el PIN si la persona lo cambió: quien trae un PIN viejo de 8 números debe poder cambiar su teléfono.
      if (formValues.pin !== undefined && formValues.pin !== currentPin) payload.pin = formValues.pin || null
      const response = await api.patch(`/api/v1/dashboard/${venueId}/account`, payload)
      return response.data
    },
    onSuccess: (data: { emailChangePending?: string | null }) => {
      if (data?.emailChangePending) {
        // El correo NO cambió todavía: cambia al abrir el enlace que le llegó al correo nuevo.
        toast({
          title: t('toast.emailPending.title'),
          description: t('toast.emailPending.description', { email: data.emailChangePending }),
        })
        profileForm.setValue('email', user?.email || '')
      } else {
        toast({ title: t('toast.success.title'), description: t('toast.success.description') })
      }
      queryClient.invalidateQueries({ queryKey: ['user'] })
      queryClient.invalidateQueries({ queryKey: ['status'] })
    },
    onError: (error: any) => {
      toast({
        title: t('common:error'),
        description: error.response?.data?.message || t('toast.error.description'),
        variant: 'destructive',
      })
    },
  })

  return (
    <Card className="border-input">
      <CardHeader>
        <CardTitle>{t('editProfile.title')}</CardTitle>
        <CardDescription>{t('editProfile.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...profileForm}>
          <form
            onSubmit={profileForm.handleSubmit(v => {
              const motivo = v.pin !== currentPin && v.pin ? motivoPinInvalido(v.pin) : null
              if (motivo) return profileForm.setError('pin', { type: 'validate', message: motivo })
              editProfile.mutate(v)
            })}
            className="space-y-6"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <FormField
                control={profileForm.control}
                name="firstName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('editProfile.firstName')}</FormLabel>
                    <FormControl>
                      <Input {...field} disabled={editProfile.isPending} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={profileForm.control}
                name="lastName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('editProfile.lastName')}</FormLabel>
                    <FormControl>
                      <Input {...field} disabled={editProfile.isPending} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={profileForm.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('editProfile.email')}</FormLabel>
                  <FormControl>
                    <Input {...field} type="email" disabled={editProfile.isPending} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={profileForm.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('editProfile.phone')}</FormLabel>
                  <FormControl>
                    <Input {...field} type="tel" disabled={editProfile.isPending} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={profileForm.control}
              name="pin"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4" />
                    {t('editProfile.pin', { defaultValue: 'PIN de acceso TPV' })}
                  </FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      onChange={e => field.onChange(soloDigitosDePin(e.target.value))}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      placeholder={t('editProfile.pinPlaceholder', { defaultValue: '4-10 dígitos' })}
                      disabled={editProfile.isPending}
                    />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    {t('editProfile.pinHelp', {
                      defaultValue: 'Este PIN te permite iniciar sesión rápidamente en las terminales de cobro (TPV).',
                    })}
                  </p>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="flex gap-4">
              <Button type="submit" disabled={editProfile.isPending}>
                {editProfile.isPending ? t('common:saving') : t('common:save')}
              </Button>
              <Button type="button" variant="outline" onClick={() => profileForm.reset(guardado)} disabled={editProfile.isPending}>
                {t('common:cancel')}
              </Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}
