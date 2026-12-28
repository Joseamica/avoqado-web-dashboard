import api from '@/api'
import { Button } from '@/components/ui/button'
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
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { PhoneInput } from '@/components/phone-input'
import { ColorPicker } from '@/components/ui/color-picker'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'

import { useToast } from '@/hooks/use-toast'
import { useAccess } from '@/hooks/use-access'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { consultaDeLaSucursal } from '@/lib/consultaDeLaSucursal'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import { ArrowLeft, ZoomIn, ZoomOut, RotateCcw, RotateCw } from 'lucide-react'
import { useCallback, useEffect, useState, useRef } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { guardadoSinConfirmar } from '@/lib/sinRespuestaClara'
import { useTranslation } from 'react-i18next'
import { useVenueEditActions } from '../VenueEditLayout'
import Cropper from 'react-easy-crop'
import { storage, buildStoragePath } from '@/firebase'
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage'
import { getCroppedImgWithRotation, analyzeImageContrast } from '@/utils/cropImage'

const esquemaDelFormulario = (puedeCambiarElCorreo: boolean, correoGuardado = '') =>
  z.object({
    // hz:a3cf9914:D31 (Codex r6 #3): opcional, como en el alta de la sucursal: una sucursal sin teléfono guarda su sitio o su portada.
    phone: z.string(),
    // hz:a3cf9914:D31: sin «venues:manage» el correo va apagado y no se manda: no se le pide uno válido que no puede escribir.
    // Codex r8 #2: el que ya estaba guardado (el alta lo deja opcional) no frena; uno nuevo sí se revisa.
    email: puedeCambiarElCorreo
      ? z.string().refine(v => v === correoGuardado || z.string().email().safeParse(v).success, { message: 'Debe ser un email válido.' })
      : z.string(),
    website: z.string().nullable().optional(),
    // El logo y la portada no son del formulario: cada uno se guarda solo con su botón (parada tras Codex r19, `direccion.md`).
    primaryColor: z.string().nullable().optional(),
    secondaryColor: z.string().nullable().optional(),
    latitude: z.number().nullable().optional(),
    longitude: z.number().nullable().optional(),
  })

type ContactImagesFormValues = z.infer<ReturnType<typeof esquemaDelFormulario>>

/** Lo que el formulario lee de la sucursal (hz:a3cf9914:D31). */
const valoresLeidos = (venue: any): ContactImagesFormValues => ({
  phone: venue?.phone || '',
  email: venue?.email || '',
  website: venue?.website || '',
  primaryColor: venue?.primaryColor || '',
  secondaryColor: venue?.secondaryColor || '',
  // Codex r13 #2: una coordenada 0 es una coordenada, no «vacía».
  latitude: venue?.latitude != null && venue.latitude !== '' ? Number(venue.latitude) : null,
  longitude: venue?.longitude != null && venue.longitude !== '' ? Number(venue.longitude) : null,
})

/** Codex r19 #3: el SERVIDOR guarda 8 decimales (`Decimal(11,8)`); con más, la ficha se quedaba con un valor que nunca se guarda. */
const redondearCoordenada = (texto: string) => Number(parseFloat(texto).toFixed(8))

/**
 * Parada tras Codex r19 (`direccion.md`, regla del mercado): cada imagen se guarda sola, con su propio botón, como la marca en Square
 * (ventana y botón propios) y como el logo en develop; «Guardar» ya no la manda. Manda sólo su campo; mientras va, su botón está apagado
 * y un segundo toque no sale. Lo que se ve es lo del SERVIDOR: la imagen recién guardada hasta que llega la relectura, y nada más
 * (Codex r21: adivinar qué quedó tras un error, o retocar la copia de la sucursal, abría otros bordes). Sin red, falla y lo dice.
 */
type ResultadoDeImagen = 'ok' | 'rechazado' | 'sin-respuesta'

function useGuardarImagen(
  venueId: string | undefined,
  campo: 'logo' | 'heroImageUrl',
  avisos: { guardada: () => void; quitada: () => void; error: (error: any) => void },
) {
  const queryClient = useQueryClient()
  const enCamino = useRef(false)
  const [guardada, setGuardada] = useState<{ valor: string | null; desde: number } | null>(null)
  const clave = ['get-venue-data', venueId]
  const mutacion = useMutation({
    networkMode: 'always', // Codex r20 #2: sin red no queda en espera para mandarse al volver
    mutationFn: async (valor: string | null) => {
      // Una lectura vieja que siga en camino no regresa la imagen anterior (onSettled relee).
      await queryClient.cancelQueries({ queryKey: clave })
      await api.put(`/api/v1/dashboard/venues/${venueId}`, { [campo]: valor })
      return valor
    },
    onSuccess: valor => {
      setGuardada({ valor, desde: Date.now() })
      if (valor) avisos.guardada()
      else avisos.quitada()
    },
    onError: error => avisos.error(error),
    onSettled: () => {
      enCamino.current = false
      queryClient.invalidateQueries({ queryKey: clave })
    },
  })
  /** `alTerminar`: «rechazado» si el SERVIDOR contestó con un error (no se guardó; se puede reintentar con lo mismo); «sin-respuesta» si no se
   * sabe (la pantalla relee lo que quedó). */
  const guardar = (valor: string | null, alTerminar?: (resultado: ResultadoDeImagen) => void) => {
    if (enCamino.current) return // doble toque: el botón todavía no se apaga en el mismo instante
    enCamino.current = true
    mutacion.mutate(valor, {
      onSuccess: () => alTerminar?.('ok'),
      onError: (error: any) => alTerminar?.(guardadoSinConfirmar(error) ? 'sin-respuesta' : 'rechazado'),
    })
  }
  /** La que se ve: la recién guardada, hasta que llega una lectura del SERVIDOR posterior al guardado. */
  const visible = (delServidor: string | null, leidaEn: number) => (guardada && leidaEn <= guardada.desde ? guardada.valor : delServidor) // Codex r22 #3: el empate no cuenta como posterior
  return { guardar, visible, ocupado: mutacion.isPending }
}

function ContactImagesSkeleton() {
  return (
    <div className="container mx-auto pt-6 pb-20 px-3 md:px-4 grow overflow-auto">
      <div className="max-w-2xl">
        <Skeleton className="h-7 w-48 mb-2" />
        <Skeleton className="h-0.5 w-full mb-6" />

        <div className="space-y-4">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function ContactImages() {
  const { t } = useTranslation(['venue', 'common'])
  const { t: tCommon } = useTranslation('common')
  const { venueId, venueSlug } = useCurrentVenue()
  const { can } = useAccess()
  // hz:a3cf9914:D31 (hz:b82ca1b7:D3): por permiso, como su ruta. Teléfono, sitio, logo, portada y colores son «Editar datos de la
  // sucursal»; el correo es de ADMIN o DUEÑO (ahí llegan los avisos del plan, con la liga al portal de Stripe).
  const canEdit = can('venues:edit-info')
  const canManage = can('venues:manage')
  const { setActions } = useVenueEditActions()

  const { toast } = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const venueQuery = useQuery(consultaDeLaSucursal(venueId))
  const { data: venue, isLoading } = venueQuery

  const form = useForm<ContactImagesFormValues>({
    resolver: zodResolver(esquemaDelFormulario(canManage, venue?.email || '')),
    defaultValues: {
      phone: '',
      email: '',
      website: '',
      primaryColor: '',
      secondaryColor: '',
      latitude: null,
      longitude: null,
    },
  })

  // Lo último que la ficha tomó del SERVIDOR (sin imágenes), y desde cuándo toca ponerla como el SERVIDOR tras un «Guardar» que salió bien.
  const ultimaLectura = useRef<string | null>(null)
  const reiniciarDespuesDe = useRef<number | null>(null)
  const leidaEn = venueQuery.dataUpdatedAt
  useEffect(() => {
    if (!venue) return
    // Como en develop, la lectura pone la ficha al día. Una lectura que sólo trae otra imagen (se guardan aparte) no toca lo que la persona
    // está escribiendo (Codex r20 #3). Tras «Guardar», la primera lectura posterior, cualquiera (también la de una imagen), pone la ficha
    // como el SERVIDOR aunque traiga los mismos datos: un dato que no se guardó regresa (Codex r20 #3 y r22 #2).
    const leido = valoresLeidos(venue)
    const llave = JSON.stringify(leido)
    // Con empate cuenta: si fuera una lectura vieja, la de `invalidateQueries` (que trae otra llave) la corrige enseguida.
    const tocaReiniciar = reiniciarDespuesDe.current !== null && leidaEn >= reiniciarDespuesDe.current
    if (llave === ultimaLectura.current && !tocaReiniciar) return
    if (tocaReiniciar) reiniciarDespuesDe.current = null
    ultimaLectura.current = llave
    form.reset(leido)
  }, [venue, leidaEn, form])

  const errorDeImagen = (error: any) =>
    toast({
      title: t('edit.toast.imageSaveErrorTitle', { defaultValue: 'No se pudo guardar la imagen' }),
      description:
        error?.response?.data?.message || t('edit.toast.imageSaveErrorDesc', { defaultValue: 'Revisa cómo quedó y vuelve a intentarlo.' }),
      variant: 'destructive',
    })
  const guardarLogo = useGuardarImagen(venueId, 'logo', {
    guardada: () =>
      toast({
        title: t('edit.toast.logoSavedTitle', { defaultValue: 'Logo guardado' }),
        description: t('edit.toast.logoSavedDesc', { defaultValue: 'El logo de tu sucursal ya quedó guardado.' }),
      }),
    quitada: () =>
      toast({
        title: t('edit.toast.logoRemovedTitle', { defaultValue: 'Logo eliminado' }),
        description: t('edit.toast.logoRemovedDesc', { defaultValue: 'El logo se ha eliminado exitosamente' }),
      }),
    error: errorDeImagen,
  })
  const guardarPortada = useGuardarImagen(venueId, 'heroImageUrl', {
    guardada: () =>
      toast({
        title: t('edit.toast.heroSavedTitle', { defaultValue: 'Portada guardada' }),
        description: t('edit.toast.heroSavedDesc', { defaultValue: 'La portada de tu sucursal ya quedó guardada.' }),
      }),
    quitada: () =>
      toast({
        title: t('edit.toast.heroRemovedTitle', { defaultValue: 'Portada quitada' }),
        description: t('edit.toast.heroRemovedDesc', { defaultValue: 'Se quitó la portada de tu sucursal.' }),
      }),
    error: errorDeImagen,
  })

  // Logo upload + crop with rotation
  const [uploading, setUploading] = useState(false)
  // El logo y la portada que se ven son los de la sucursal: se guardan solos (parada tras Codex r19).
  const imageUrl: string | null = guardarLogo.visible(venue?.logo || null, venueQuery.dataUpdatedAt) || null
  const portada: string = guardarPortada.visible(venue?.heroImageUrl || null, venueQuery.dataUpdatedAt) || ''
  // `subida`: la liga que Firebase ya dio, para reintentar sin volver a subir el archivo (Codex r23 #2).
  const [portadaPendiente, setPortadaPendiente] = useState<{ archivo: File; vista: string; subida?: string } | null>(null)
  // Quitar no se deshace (el SERVIDOR borra el archivo viejo): se confirma en una ventana que dice qué se quita.
  const [porQuitar, setPorQuitar] = useState<'logo' | 'portada' | null>(null)
  const [ligaPegada, setLigaPegada] = useState('')
  const [ligaInvalida, setLigaInvalida] = useState(false)
  // Phase 11: separate uploading flag for the hero photo so its button reflects
  // its own progress without colliding with the logo cropper's upload state.
  const [heroUploading, setHeroUploading] = useState(false)
  const heroFileInputRef = useRef<HTMLInputElement>(null)
  const handleHeroPickFile = () => heroFileInputRef.current?.click()
  const handleHeroFileChange = (e: any) => {
    const file: File | undefined = e?.target?.files?.[0]
    e.target.value = '' // allow picking the same file again later
    if (!file || !venueId) return
    if (!file.type.startsWith('image/')) {
      toast({ title: 'Archivo no soportado', description: 'Selecciona una imagen JPG, PNG o WebP.', variant: 'destructive' })
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      toast({ title: 'Imagen muy grande', description: 'Máximo 8 MB. Comprime la imagen y vuelve a intentar.', variant: 'destructive' })
      return
    }
    // Como Square, Shopify y Toast (`mercado-imagenes.md`): primero se ve y después se guarda con su botón; «Cancelar» la descarta.
    const reader = new FileReader()
    reader.onload = () => setPortadaPendiente({ archivo: file, vista: reader.result as string })
    reader.readAsDataURL(file)
  }
  // Al guardarse la portada (por archivo o por liga), se van la vista previa y la liga pegada (Codex r23 #1); si el SERVIDOR la rechazó, se
  // quedan para reintentar (Codex r22 #1).
  const limpiarLiga = () => {
    setLigaPegada('')
    setLigaInvalida(false) // Codex r24 #2: el aviso se va con el texto
  }
  // Guardar el archivo: si no lo rechazó el SERVIDOR, se cierra la vista previa (sin respuesta, queda lo que relee).
  const terminarPortada = (resultado: ResultadoDeImagen) => {
    setHeroUploading(false)
    if (resultado === 'rechazado') return
    setPortadaPendiente(null)
    limpiarLiga()
  }
  // Guardar la liga: si quedó, también se va la vista previa de un archivo elegido antes (Codex r23 #1); si no se sabe, la liga se limpia y el
  // archivo, que nunca se mandó, se queda (Codex r24 #1).
  const terminarLiga = (resultado: ResultadoDeImagen) => {
    if (resultado === 'rechazado') return
    limpiarLiga()
    if (resultado === 'ok') setPortadaPendiente(null)
  }
  const handleGuardarPortada = () => {
    if (!portadaPendiente || !venueId) return
    if (portadaPendiente.subida) {
      setHeroUploading(true)
      guardarPortada.guardar(portadaPendiente.subida, terminarPortada)
      return
    }
    const file = portadaPendiente.archivo
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
    const fileName = `hero_${Date.now()}.${ext}`
    const storageRef = ref(storage, buildStoragePath(`venues/${venueSlug}/hero/${fileName}`))
    const uploadTask = uploadBytesResumable(storageRef, file)
    setHeroUploading(true)
    uploadTask.on(
      'state_changed',
      () => {},
      error => {
        console.error('Error uploading hero:', error)
        setHeroUploading(false)
        toast({ title: 'Error al subir', description: 'No se pudo subir la imagen. Intenta de nuevo.', variant: 'destructive' })
      },
      () => {
        getDownloadURL(uploadTask.snapshot.ref)
          // Sin respuesta, se cierra y queda la que tiene el SERVIDOR al releer (Codex r20 #1 y r21 #1).
          .then(downloadURL => {
            setPortadaPendiente(p => p && { ...p, subida: downloadURL })
            guardarPortada.guardar(downloadURL, terminarPortada)
          })
          // Codex r11 #2: si la liga no llega, la pantalla no se queda en «Guardando…».
          .catch(error => {
            console.error('Error getting hero URL:', error)
            setHeroUploading(false)
            toast({ title: 'Error al subir', description: 'No se pudo subir la imagen. Intenta de nuevo.', variant: 'destructive' })
          })
      },
    )
  }
  const handleHeroRemove = () => setPorQuitar('portada')
  const handleUsarLiga = () => {
    const liga = ligaPegada.trim()
    if (!z.string().url().safeParse(liga).success) {
      setLigaInvalida(true)
      return
    }
    setLigaInvalida(false)
    guardarPortada.guardar(liga, terminarLiga)
  }
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null)
  const [imageForCrop, setImageForCrop] = useState<string | null>(null)

  // Zoom constraints - allow zooming out significantly (0.1x) to fit any image
  const MIN_ZOOM = 0.1
  const MAX_ZOOM = 3

  const onCropComplete = useCallback((_: any, area: any) => setCroppedAreaPixels(area), [])

  const handleRotateLeft = () => setRotation(prev => (prev - 90) % 360)
  const handleRotateRight = () => setRotation(prev => (prev + 90) % 360)
  const handleZoomIn = () => setZoom(prev => Math.min(prev + 0.1, MAX_ZOOM))
  const handleZoomOut = () => setZoom(prev => Math.max(prev - 0.1, MIN_ZOOM))
  const handleResetTransform = () => {
    setZoom(1)
    setRotation(0)
    setCrop({ x: 0, y: 0 })
  }

  // El logo recortado que Firebase ya recibió, para reintentar sin volver a subirlo si el recorte no cambió (Codex r23 #2).
  const logoSubido = useRef<{ url: string; clave: string } | null>(null)
  const handleFileUpload = (file: File | undefined | null) => {
    if (!file) return
    logoSubido.current = null // otro archivo: se sube el suyo (Codex r24 #3)
    const reader = new FileReader()
    reader.onload = () => setImageForCrop(reader.result as string)
    reader.readAsDataURL(file)
  }

  const saveVenue = useMutation({
    mutationFn: async (data: ContactImagesFormValues) => {
      // hz:a3cf9914:D31 (parada tras Codex r14, `direccion.md`): «Guardar» manda la ficha como en develop, pero sólo lo que la persona
      // puede editar: los datos con «Editar datos de la sucursal» y el correo con venues:manage. Así un GERENTE nunca manda un dato que
      // no puede cambiar (r1 #3), y lo demás se comporta como hoy en producción.
      // El logo y la portada no viajan: cada uno se guarda solo (parada tras Codex r19).
      const venueData: Record<string, unknown> = {}
      if (canEdit) {
        venueData.phone = data.phone
        if (data.website !== undefined && data.website !== null) venueData.website = data.website
        if (data.primaryColor !== undefined && data.primaryColor !== null) venueData.primaryColor = data.primaryColor
        if (data.secondaryColor !== undefined && data.secondaryColor !== null) venueData.secondaryColor = data.secondaryColor
        if (data.latitude !== null && data.latitude !== undefined) venueData.latitude = data.latitude
        if (data.longitude !== null && data.longitude !== undefined) venueData.longitude = data.longitude
      }
      if (canManage) venueData.email = data.email

      await api.put(`/api/v1/dashboard/venues/${venueId}`, venueData)
      return venueData
    },
    onSuccess: () => {
      toast({
        title: t('edit.toast.updateSuccess'),
        description: t('edit.toast.updateSuccessDesc'),
      })
      // La siguiente lectura (sea ésta u otra) pone la ficha como el SERVIDOR (efecto de arriba).
      reiniciarDespuesDe.current = Date.now()
      queryClient.invalidateQueries({ queryKey: ['get-venue-data', venueId] })
    },
    onError: (error: any) => {
      const errorMessage = error?.response?.data?.message || t('edit.toast.updateError')
      toast({
        title: t('edit.toast.updateErrorTitle'),
        description: errorMessage,
        variant: 'destructive',
      })
      console.error('Error updating venue:', error)
    },
  })

  // Cada imagen espera sólo a su propio guardado (parada tras Codex r19).
  const logoOcupado = uploading || guardarLogo.ocupado
  const portadaOcupada = heroUploading || guardarPortada.ocupado

  // Use refs to avoid infinite loops
  const formRef = useRef(form)
  const saveVenueRef = useRef(saveVenue)
  formRef.current = form
  saveVenueRef.current = saveVenue

  const terminarLogo = (resultado: ResultadoDeImagen) => {
    setUploading(false)
    if (resultado === 'rechazado') return // el recorte se queda para reintentar
    logoSubido.current = null
    setImageForCrop(null)
    setRotation(0)
    setZoom(1)
  }
  const handleCropConfirm = async () => {
    if (!imageForCrop || !croppedAreaPixels || !venueId) return
    setUploading(true) // Codex r9 #1: apagado desde el primer toque, no hasta que empieza la subida
    const clave = `${imageForCrop.length}:${imageForCrop.slice(-64)}:${JSON.stringify(croppedAreaPixels)}:${rotation}`
    if (logoSubido.current?.clave === clave) {
      guardarLogo.guardar(logoSubido.current.url, terminarLogo)
      return
    }
    try {
      const croppedImage = await getCroppedImgWithRotation(imageForCrop, croppedAreaPixels, rotation)

      // Warn if image is almost entirely white or black (e.g. transparent PNG → white bg)
      const contrast = await analyzeImageContrast(croppedImage)
      if (contrast === 'too-white') {
        toast({
          title: 'Logo casi invisible',
          description:
            'La imagen es casi toda blanca. Si tu logo tiene fondo transparente, usa una versión con texto oscuro para que se vea en los tickets.',
          variant: 'destructive',
        })
      } else if (contrast === 'too-dark') {
        toast({
          title: 'Logo muy oscuro',
          description: 'La imagen es casi toda negra. Verifica que el logo se vea correctamente antes de usarlo en tickets.',
          variant: 'destructive',
        })
      }

      const blob = await fetch(croppedImage).then(r => r.blob())

      const fileName = `cropped_${Date.now()}.jpg`
      const storageRef = ref(storage, buildStoragePath(`venues/${venueSlug}/logos/${fileName}`))
      const uploadTask = uploadBytesResumable(storageRef, blob)
      uploadTask.on(
        'state_changed',
        () => {},
        error => {
          console.error('Error uploading file:', error)
          setUploading(false)
        },
        () => {
          getDownloadURL(uploadTask.snapshot.ref)
            .then(downloadURL => {
              // Se guarda en cuanto se confirma el recorte. Si el SERVIDOR lo rechazó, el recorte se queda para reintentar; si no, se cierra y
              // queda lo del SERVIDOR al releer.
              logoSubido.current = { url: downloadURL, clave }
              guardarLogo.guardar(downloadURL, terminarLogo)
            })
            // Codex r11 #2: si la liga no llega, la pantalla no se queda en «Subiendo…» (ni «Guardar» apagado).
            .catch(error => {
              console.error('Error getting logo URL:', error)
              setUploading(false)
              toast({ title: 'Error', description: 'No se pudo procesar la imagen', variant: 'destructive' })
            })
        },
      )
    } catch (error) {
      console.error('Error processing image:', error)
      toast({
        title: 'Error',
        description: 'No se pudo procesar la imagen',
        variant: 'destructive',
      })
      setUploading(false)
    }
  }

  const handleFileRemove = () => setPorQuitar('logo')
  const confirmarQuitar = () => {
    if (!canEdit) return setPorQuitar(null) // Codex r20 #4: le quitaron el permiso con la ventana abierta
    if (porQuitar === 'logo') guardarLogo.guardar(null)
    if (porQuitar === 'portada') guardarPortada.guardar(null)
    setPorQuitar(null)
  }

  const handleSave = useCallback(() => {
    const onSubmit = (formValues: ContactImagesFormValues) => {
      saveVenueRef.current.mutate(formValues)
    }
    formRef.current.handleSubmit(onSubmit)()
  }, [])

  const handleCancel = useCallback(() => {
    formRef.current.reset()
  }, [])

  useEffect(() => {
    setActions({
      onSave: handleSave,
      onCancel: handleCancel,
      isDirty: form.formState.isDirty,
      isLoading: saveVenue.isPending,
      canEdit: canEdit || canManage,
    })
  }, [form.formState.isDirty, saveVenue.isPending, canEdit, canManage, handleSave, handleCancel, setActions])

  if (isLoading) return <ContactImagesSkeleton />

  // Sólo un 404 dice que no existe. Si la lectura no llegó, el formulario no se ofrece: guardaría sobre datos que no se leyeron.
  if (detalleNoCargo(venueQuery)) {
    return (
      <div className="container mx-auto max-w-3xl pt-6 pb-20 px-4 md:px-6 lg:px-8">
        <AvisoDeCarga query={venueQuery} hayDatos={false} />
      </div>
    )
  }

  if (!venue) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-foreground mb-2">{t('edit.notFound')}</h2>
          <p className="text-muted-foreground mb-4">{t('edit.notFoundDesc')}</p>
          <Button onClick={() => navigate(-1)}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            {t('common:goBack')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="container mx-auto pt-6 pb-20 px-4 md:px-6 lg:px-8 grow overflow-auto">
      <div className="max-w-3xl mx-auto">
        <AvisoDeCarga query={venueQuery} hayDatos deUnRegistro />
        <Form {...form}>
          {!canEdit && (
            <div className="mb-6 rounded-md border border-border bg-muted/40 text-muted-foreground text-sm px-4 py-3">
              {canManage ? t('edit.needDataPermissionContact') : t('edit.readOnly')}
            </div>
          )}
          <form
            onSubmit={form.handleSubmit(formValues => {
              saveVenueRef.current.mutate(formValues)
            })}
            className="space-y-8"
          >
            <fieldset disabled={!canEdit && !canManage} className={!canEdit && !canManage ? 'opacity-80' : undefined}>
              <div className="space-y-1 mb-6">
                <h3 className="text-lg font-semibold">{t('edit.sections.contact')}</h3>
                <p className="text-sm text-muted-foreground">{t('edit.subtitles.contact')}</p>
              </div>
              <Separator className="mb-6" />

              <div className="space-y-6">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('edit.labels.email', { defaultValue: 'Email' })}</FormLabel>
                      <FormControl>
                        <Input
                          type="email"
                          placeholder={t('edit.placeholders.email', { defaultValue: 'email@ejemplo.com' })}
                          {...field}
                          disabled={!canManage}
                          data-tour="venue-contact-email"
                        />
                      </FormControl>
                      {canEdit && !canManage && <FormDescription>{t('edit.emailOnlyAdmins')}</FormDescription>}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* hz:a3cf9914:D31 (Codex r2 #4): el correo es de venues:manage; lo demás, de «Editar datos de la sucursal». Un ADMIN al que le
                    quitaron la casilla sigue cambiando el correo. */}
                <fieldset disabled={!canEdit} className="min-w-0 space-y-6">
                  <FormField
                    control={form.control}
                    name="phone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('edit.labels.phone', { defaultValue: 'Teléfono' })}</FormLabel>
                        <FormControl>
                          {/* PhoneInput emits E.164 (`+526648442154`) so the backend
                            always receives a canonical, dialable format — fixes
                            the legacy bug where users could save raw 10-digit
                            numbers with no country prefix. */}
                          <PhoneInput
                            value={field.value || ''}
                            onChange={field.onChange}
                            placeholder={t('edit.placeholders.phone', { defaultValue: '664 844 2154' })}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="website"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('edit.labels.website', { defaultValue: 'Sitio web' })}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder={t('edit.placeholders.website', { defaultValue: 'https://tusitio.com' })}
                            {...field}
                            value={field.value || ''}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Phase 8 + 11: hero cover photo for the public booking page.
                    Upload button uses Firebase Storage (same path pattern as the
                    logo cropper); the URL field stays available so admins with
                    a CDN can still paste their own hosted asset. */}
                  <FormItem>
                    <FormLabel>{t('edit.labels.heroImageUrl', { defaultValue: 'Foto de portada (booking)' })}</FormLabel>

                    {portadaPendiente ? (
                      <div className="mt-2 space-y-2">
                        <div className="rounded-lg overflow-hidden bg-muted">
                          <img src={portadaPendiente.vista} alt="" className="w-full max-h-56 object-cover" />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {t('edit.helpers.heroPending', { defaultValue: 'Así se verá. Todavía no se guarda.' })}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setPortadaPendiente(null)}
                            disabled={portadaOcupada}
                          >
                            {t('addDialog.upload.cancel', { defaultValue: 'Cancelar' })}
                          </Button>
                          <Button type="button" size="sm" onClick={handleGuardarPortada} disabled={portadaOcupada || !canEdit}>
                            {portadaOcupada
                              ? t('edit.actions.saving', { defaultValue: 'Guardando…' })
                              : t('edit.actions.saveHero', { defaultValue: 'Guardar portada' })}
                          </Button>
                        </div>
                      </div>
                    ) : portada ? (
                      <div className="mt-2 space-y-2">
                        <div className="rounded-lg overflow-hidden bg-muted">
                          <img
                            src={portada}
                            alt=""
                            className="w-full max-h-56 object-cover"
                            onError={e => {
                              ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleHeroPickFile}
                            disabled={portadaOcupada || !canEdit}
                          >
                            {portadaOcupada
                              ? t('edit.actions.saving', { defaultValue: 'Guardando…' })
                              : t('edit.actions.replacePhoto', { defaultValue: 'Reemplazar foto' })}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleHeroRemove}
                            disabled={portadaOcupada || !canEdit}
                          >
                            {tCommon('remove', { defaultValue: 'Quitar' })}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleHeroPickFile}
                          disabled={portadaOcupada || !canEdit}
                        >
                          {portadaOcupada
                            ? t('edit.actions.saving', { defaultValue: 'Guardando…' })
                            : t('edit.actions.uploadPhoto', { defaultValue: 'Subir foto' })}
                        </Button>
                      </div>
                    )}

                    <input
                      ref={heroFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handleHeroFileChange}
                    />

                    <details className="mt-3">
                      <summary className="text-xs text-muted-foreground cursor-pointer">
                        {t('edit.helpers.heroImageUrlAdvanced', { defaultValue: 'Pegar URL en lugar de subir' })}
                      </summary>
                      <div className="mt-2 flex gap-2">
                        <Input
                          type="url"
                          placeholder="https://cdn.tu-marca.com/hero.jpg"
                          value={ligaPegada}
                          onChange={e => {
                            setLigaPegada(e.target.value)
                            setLigaInvalida(false)
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault() // Enter no manda «Guardar» del formulario
                              handleUsarLiga()
                            }
                          }}
                          disabled={portadaOcupada}
                        />
                        <Button type="button" variant="outline" onClick={handleUsarLiga} disabled={portadaOcupada || !ligaPegada.trim()}>
                          {t('edit.actions.saveUrl', { defaultValue: 'Guardar esta liga' })}
                        </Button>
                      </div>
                      {ligaInvalida && (
                        <p className="text-sm font-medium text-destructive mt-1">
                          {t('edit.errors.heroUrlInvalid', { defaultValue: 'Debe ser una liga válida (https://…)' })}
                        </p>
                      )}
                    </details>

                    <p className="text-xs text-muted-foreground mt-2">
                      {t('edit.helpers.heroImageUrl', {
                        defaultValue: '16:9 recomendado, mín. 1200px de ancho. Aparece como hero en book.avoqado.io.',
                      })}
                    </p>
                  </FormItem>

                  <FormField
                    control={form.control}
                    name="primaryColor"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('edit.labels.primaryColor', { defaultValue: 'Color Primario' })}</FormLabel>
                        <FormControl>
                          <ColorPicker
                            placeholder={t('edit.placeholders.primaryColor', { defaultValue: '#FF5733' })}
                            value={field.value || ''}
                            onChange={field.onChange}
                          />
                        </FormControl>
                        <BookingBrandPreview control={form.control} heroImageUrl={portada} venueName={venue?.name ?? 'Tu venue'} />
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="secondaryColor"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('edit.labels.secondaryColor', { defaultValue: 'Color Secundario' })}</FormLabel>
                        <FormControl>
                          <ColorPicker
                            placeholder={t('edit.placeholders.secondaryColor', { defaultValue: '#33C4FF' })}
                            value={field.value || ''}
                            onChange={field.onChange}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="latitude"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('edit.labels.latitude', { defaultValue: 'Latitud' })}</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="any"
                              placeholder={t('edit.placeholders.latitude', { defaultValue: '19.432608' })}
                              {...field}
                              value={field.value ?? ''}
                              onChange={e => field.onChange(e.target.value ? redondearCoordenada(e.target.value) : null)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="longitude"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('edit.labels.longitude', { defaultValue: 'Longitud' })}</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="any"
                              placeholder={t('edit.placeholders.longitude', { defaultValue: '-99.133209' })}
                              {...field}
                              value={field.value ?? ''}
                              onChange={e => field.onChange(e.target.value ? redondearCoordenada(e.target.value) : null)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  {canEdit ? (
                    <FormItem>
                      <FormLabel>{t('edit.labels.logo', { defaultValue: 'Logo' })}</FormLabel>
                      <FormControl>
                        <div className="pb-4">
                          {imageUrl ? (
                            <div className="flex flex-col items-center space-y-2">
                              <img
                                src={imageUrl}
                                alt={t('edit.logoAlt', { defaultValue: 'Logo' })}
                                className="max-w-xs max-h-48 object-cover rounded-md"
                              />
                              <Button type="button" variant="outline" onClick={handleFileRemove} disabled={logoOcupado}>
                                {logoOcupado
                                  ? t('edit.actions.saving', { defaultValue: 'Guardando…' })
                                  : tCommon('remove', { defaultValue: 'Quitar' })}
                              </Button>
                            </div>
                          ) : imageForCrop ? (
                            <div className="space-y-4">
                              {/* Crop area */}
                              <div className="relative w-full h-80 bg-muted rounded-lg overflow-hidden">
                                <Cropper
                                  image={imageForCrop}
                                  crop={crop}
                                  zoom={zoom}
                                  rotation={rotation}
                                  aspect={4 / 3}
                                  minZoom={MIN_ZOOM}
                                  maxZoom={MAX_ZOOM}
                                  onCropChange={setCrop}
                                  onZoomChange={setZoom}
                                  onRotationChange={setRotation}
                                  onCropComplete={onCropComplete}
                                  objectFit="contain"
                                  restrictPosition={false}
                                  showGrid={true}
                                />
                              </div>

                              {/* Controls */}
                              <div className="space-y-4 p-4 bg-muted/50 rounded-lg">
                                {/* Zoom slider */}
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-sm font-medium">{t('edit.cropper.zoom', { defaultValue: 'Zoom' })}</span>
                                    <span className="text-xs text-muted-foreground">{Math.round(zoom * 100)}%</span>
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="icon"
                                      className="h-8 w-8"
                                      onClick={handleZoomOut}
                                      disabled={zoom <= MIN_ZOOM}
                                    >
                                      <ZoomOut className="h-4 w-4" />
                                    </Button>
                                    <Slider
                                      value={[zoom]}
                                      min={MIN_ZOOM}
                                      max={MAX_ZOOM}
                                      step={0.01}
                                      onValueChange={([value]) => setZoom(value)}
                                      className="flex-1"
                                    />
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="icon"
                                      className="h-8 w-8"
                                      onClick={handleZoomIn}
                                      disabled={zoom >= MAX_ZOOM}
                                    >
                                      <ZoomIn className="h-4 w-4" />
                                    </Button>
                                  </div>
                                </div>

                                {/* Rotation controls */}
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-sm font-medium">{t('edit.cropper.rotation', { defaultValue: 'Rotación' })}</span>
                                    <span className="text-xs text-muted-foreground">{rotation}°</span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={handleRotateLeft}
                                      className="flex items-center gap-1"
                                    >
                                      <RotateCcw className="h-4 w-4" />
                                      -90°
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={handleRotateRight}
                                      className="flex items-center gap-1"
                                    >
                                      <RotateCw className="h-4 w-4" />
                                      +90°
                                    </Button>
                                    <Button type="button" variant="ghost" size="sm" onClick={handleResetTransform} className="ml-auto">
                                      {t('edit.cropper.reset', { defaultValue: 'Restablecer' })}
                                    </Button>
                                  </div>
                                </div>

                                {/* Info text */}
                                <p className="text-xs text-muted-foreground text-center">
                                  {t('edit.cropper.instructions', {
                                    defaultValue: 'Arrastra para mover la imagen. Usa la rueda del mouse o el slider para hacer zoom.',
                                  })}
                                </p>
                              </div>

                              {/* Action buttons */}
                              <div className="flex justify-between">
                                <Button
                                  variant="outline"
                                  type="button"
                                  onClick={() => {
                                    logoSubido.current = null
                                    setImageForCrop(null)
                                    setRotation(0)
                                    setZoom(1)
                                  }}
                                  disabled={uploading}
                                >
                                  {t('addDialog.upload.cancel', { defaultValue: 'Cancelar' })}
                                </Button>
                                <Button type="button" onClick={handleCropConfirm} disabled={logoOcupado}>
                                  {uploading
                                    ? t('edit.actions.saving', { defaultValue: 'Guardando…' })
                                    : t('edit.actions.saveLogo', { defaultValue: 'Guardar logo' })}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Input
                              type="file"
                              onChange={e => handleFileUpload(e.target.files?.[0])}
                              className="block w-full p-2 text-sm border rounded-md"
                              disabled={logoOcupado}
                            />
                          )}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  ) : (
                    <FormItem>
                      <FormLabel>{t('edit.labels.logo', { defaultValue: 'Logo' })}</FormLabel>
                      <div className="flex items-center gap-3">
                        {venue.logo ? (
                          <img
                            src={venue.logo}
                            alt={t('edit.logoAlt', { defaultValue: 'Logo' })}
                            className="h-16 w-16 object-cover rounded"
                          />
                        ) : (
                          <span className="text-sm text-muted-foreground">{t('edit.noLogo')}</span>
                        )}
                      </div>
                    </FormItem>
                  )}
                </fieldset>
              </div>
            </fieldset>
          </form>
        </Form>
        <AlertDialog open={porQuitar !== null} onOpenChange={abierta => !abierta && setPorQuitar(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {porQuitar === 'logo'
                  ? t('edit.removeLogo.title', { defaultValue: '¿Eliminar el logo?' })
                  : t('edit.removeHero.title', { defaultValue: '¿Eliminar la portada?' })}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {porQuitar === 'logo'
                  ? t('edit.removeLogo.desc', {
                      defaultValue: 'Se quitará el logo de tu sucursal. Para volver a ponerlo tendrás que subirlo otra vez.',
                    })
                  : t('edit.removeHero.desc', {
                      defaultValue: 'Se quitará la portada de tu sucursal. Para volver a ponerla tendrás que subirla otra vez.',
                    })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('addDialog.upload.cancel', { defaultValue: 'Cancelar' })}</AlertDialogCancel>
              <AlertDialogAction onClick={confirmarQuitar} disabled={!canEdit}>
                {porQuitar === 'logo'
                  ? t('edit.removeLogo.confirm', { defaultValue: 'Eliminar logo' })
                  : t('edit.removeHero.confirm', { defaultValue: 'Eliminar portada' })}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  )
}

/**
 * Phase 12: live preview of how the chosen brand color + hero photo will
 * render on book.avoqado.io. Re-renders as the admin types/picks values via
 * useWatch so they don't have to save + visit the public site to verify.
 *
 * The mini mockup is a faithful approximation of the widget's landing CTAs
 * and a class session row — same proportions and spacing so the preview
 * matches what the customer will actually see, without iframe-ing the live
 * widget (which would need data + venue to exist).
 */
function BookingBrandPreview({ control, heroImageUrl, venueName }: { control: any; heroImageUrl: string; venueName: string }) {
  const primaryColor = useWatch({ control, name: 'primaryColor' }) as string | undefined
  const accent = (primaryColor && primaryColor.trim()) || '#6366F1'
  const isHexish = /^#?([0-9a-fA-F]{3,8})$/.test(accent)

  return (
    <div className="mt-3 rounded-xl border border-border bg-muted/40 overflow-hidden">
      <div className="px-3 py-2 border-b border-border bg-muted/60 flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground tracking-wide uppercase">Vista previa en book.avoqado.io</span>
        <span className="text-[10px] font-mono text-muted-foreground/80">{isHexish ? accent : 'usando default'}</span>
      </div>

      <div className="p-4 space-y-3">
        {/* Hero strip */}
        <div
          className="relative w-full h-24 rounded-lg overflow-hidden flex items-end p-3"
          style={{
            backgroundImage: heroImageUrl
              ? `linear-gradient(180deg, rgba(0,0,0,0) 50%, rgba(0,0,0,0.6) 100%), url('${heroImageUrl}')`
              : `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 65%, #000))`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          <span className="font-semibold text-sm" style={{ color: '#ffffff', textShadow: '0 1px 4px rgba(0,0,0,0.4)' }}>
            {venueName}
          </span>
        </div>

        {/* Sample class row */}
        <div className="flex items-center gap-3 rounded-lg bg-background border border-border p-3">
          <div
            className="w-9 h-9 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0"
            style={{ background: accent, color: '#ffffff' }}
          >
            09:00
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-foreground truncate">Yoga Vinyasa</div>
            <div className="text-[11px] text-muted-foreground truncate">María G. · 60 min</div>
          </div>
          <span
            className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
            style={{
              background: `color-mix(in srgb, ${accent} 14%, transparent)`,
              color: accent,
            }}
          >
            8 disponibles
          </span>
        </div>

        {/* Sample CTA */}
        <button
          type="button"
          tabIndex={-1}
          className="w-full text-center py-2.5 text-sm font-semibold rounded-md cursor-default"
          style={{ background: accent, color: '#ffffff' }}
        >
          Reservar lugar
        </button>
      </div>
    </div>
  )
}
