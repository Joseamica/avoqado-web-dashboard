import React, { useState, useCallback } from 'react'
import Cropper from 'react-easy-crop'
import { getDownloadURL, ref, uploadBytesResumable, deleteObject } from 'firebase/storage'
import { storage, buildStoragePath } from '@/firebase'
import { Button } from '../ui/button'
import { DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useForm } from 'react-hook-form'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../ui/form'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Input } from '../ui/input'
import { getCroppedImg } from '@/utils/cropImage'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import api from '@/api'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTranslation } from 'react-i18next'
import { BusinessType } from '@/types'
import { AddressAutocomplete, type PlaceDetails } from '@/components/address-autocomplete'
interface AddVenueDialogProps {
  onClose: () => void
  navigate: (path: string) => void
}

export function AddVenueDialog({ onClose, navigate }: AddVenueDialogProps) {
  const { t } = useTranslation('venues')
  const { t: tCommon } = useTranslation('common')
  const form = useForm({
    defaultValues: {
      name: '',
      type: '',
      logo: '',
      address: '',
      city: '',
      state: '',
      country: '',
      zipCode: '',
      latitude: null as number | null,
      longitude: null as number | null,
    },
  })
  const { venueId, venueSlug } = useCurrentVenue()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const [uploading, setUploading] = useState(false)
  // hz:25800c00:D2: lo escrito a mano cuenta, y no se sigue mientras Google contesta la sugerencia elegida (ver `onBuscando`).
  const [buscandoDireccion, setBuscandoDireccion] = useState(false)
  const [elegida, setElegida] = useState('')
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [fileRef, setFileRef] = useState<any>(null)
  const { mutate, isPending } = useMutation({
    mutationFn: async (data: any) => {
      const response = await api.post(`/api/v1/dashboard/venues`, data)
      return response.data
    },
    onSuccess: () => {
      toast({
        title: t('addDialog.toast.successTitle'),
        description: t('addDialog.toast.successDesc'),
      })
      queryClient.invalidateQueries({ queryKey: ['status'] }) // Refetch product data
      form.reset()
      navigate(`/venues/${venueId}/settings/local`)
      onClose()
    },
    onError: (error: any) => {
      toast({
        title: t('addDialog.toast.errorTitle'),
        description: error.response?.data?.message || error.message || t('addDialog.toast.errorDesc'),
        variant: 'destructive',
      })
    },
  })

  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null)
  const [imageForCrop, setImageForCrop] = useState<string | null>(null)

  const onCropComplete = useCallback((_, croppedAreaPixels) => {
    setCroppedAreaPixels(croppedAreaPixels)
  }, [])

  const handleFileUpload = (file: File) => {
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => setImageForCrop(reader.result as string)
    reader.readAsDataURL(file)
  }

  const handleCropConfirm = async () => {
    if (!imageForCrop || !croppedAreaPixels) return

    const croppedImage = await getCroppedImg(imageForCrop, croppedAreaPixels)
    const blob = await fetch(croppedImage).then(res => res.blob())

    const fileName = `cropped_${Date.now()}.jpg`
    const storageRef = ref(storage, buildStoragePath(`venues/${venueSlug}/logos/${fileName}`))
    const uploadTask = uploadBytesResumable(storageRef, blob)

    setUploading(true)

    uploadTask.on(
      'state_changed',
      snapshot => {
        const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100
        console.log(`Upload is ${progress}% done`)
      },
      error => {
        console.error('Error uploading file:', error)
        setUploading(false)
      },
      () => {
        getDownloadURL(uploadTask.snapshot.ref).then(downloadURL => {
          setImageUrl(downloadURL)
          setFileRef(storageRef)
          setUploading(false)
          setImageForCrop(null)
          form.setValue('logo', downloadURL, { shouldValidate: true }) // Agregar esta línea
        })
      },
    )
  }

  const handleFileRemove = () => {
    if (fileRef) {
      deleteObject(fileRef)
        .then(() => {
          setImageUrl(null)
          setFileRef(null)
        })
        .catch(error => {
          console.error('Error removing file:', error)
        })
    }
  }

  function onSubmit(formValues) {
    // FIXME: Add the logic to save the new venue
    // Si lo escrito ya no empieza con la dirección elegida, es otra: su ciudad, CP y coordenadas no son los suyos. Agregarle «, local 3» no la cambia.
    const otra = formValues.address.startsWith(elegida)
      ? {}
      : { city: '', state: '', country: '', zipCode: '', latitude: null, longitude: null }
    // Un '' lo rechaza el SERVIDOR (ciudad, país, CP, logo): lo que quedó en blanco no se manda.
    const conDato = Object.fromEntries(Object.entries({ ...formValues, ...otra }).filter(([, valor]) => valor !== ''))
    mutate({ ...conDato, userId: user?.id })
  }

  return (
    <>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('addDialog.title')}</DialogTitle>
          <DialogDescription>{t('addDialog.description')}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <div className="space-y-4">
              <FormField
                control={form.control}
                rules={{ required: t('addDialog.fields.requiredError') as string }}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('addDialog.fields.name')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('addDialog.fields.namePlaceholder')} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                rules={{ required: t('addDialog.fields.requiredError') as string }}
                name="address"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('addDialog.fields.address')}</FormLabel>
                    <FormControl>
                      <AddressAutocomplete
                        value={field.value}
                        onAddressSelect={(place: PlaceDetails) => {
                          setElegida(place.address)
                          form.setValue('address', place.address)
                          form.setValue('city', place.city)
                          form.setValue('state', place.state)
                          form.setValue('country', place.country)
                          form.setValue('zipCode', place.zipCode)
                          form.setValue('latitude', place.latitude)
                          form.setValue('longitude', place.longitude)
                        }}
                        onTextChange={field.onChange}
                        onBuscando={setBuscandoDireccion}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                rules={{ required: t('addDialog.fields.requiredError') as string }}
                name="type"
                render={({ field }) => (
                  <FormItem className="space-y-3">
                    <FormLabel>{t('addDialog.fields.type')}</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value || ''}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('addDialog.fields.typePlaceholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {Object.values(BusinessType).map(type => (
                          <SelectItem key={type} value={type}>
                            {t(`addDialog.fields.typeOptions.${type}`, { defaultValue: type.replace(/_/g, ' ') })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="logo"
                render={() => (
                  <FormItem>
                    <FormLabel>{t('addDialog.fields.logo')}</FormLabel>
                    <FormControl>
                      <div className="pb-4">
                        {imageUrl ? (
                          <div className="flex flex-col items-center space-y-2">
                            <img src={imageUrl} alt={t('venueMgmt.basicInfo.logoAlt')} className="object-cover rounded-md" />
                            <Button type="button" variant="outline" onClick={handleFileRemove} disabled={uploading}>
                              {t('addDialog.upload.remove')}
                            </Button>
                          </div>
                        ) : imageForCrop ? (
                          <div>
                            <div className="relative w-full h-64 bg-muted">
                              <Cropper
                                image={imageForCrop}
                                crop={crop}
                                zoom={zoom}
                                aspect={4 / 3}
                                onCropChange={setCrop}
                                onZoomChange={setZoom}
                                onCropComplete={onCropComplete}
                              />
                            </div>
                            <div className="flex justify-between mt-4">
                              <Button variant="outline" type="button" onClick={() => setImageForCrop(null)} disabled={uploading}>
                                {t('addDialog.upload.cancel')}
                              </Button>
                              <Button type="button" onClick={handleCropConfirm} disabled={uploading}>
                                {t('addDialog.upload.confirm')}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Input
                            type="file"
                            onChange={e => handleFileUpload(e.target.files?.[0])}
                            className="block w-full p-2 text-sm border rounded-md"
                            disabled={uploading}
                          />
                        )}
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={onClose} disabled={uploading}>
                {tCommon('cancel')}
              </Button>
              <Button type="submit" disabled={uploading || isPending || buscandoDireccion}>
                {isPending ? tCommon('saving') : tCommon('save')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </>
  )
}
