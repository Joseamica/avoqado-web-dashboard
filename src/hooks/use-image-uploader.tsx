import { useState, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage'
import { storage } from '@/firebase'
import { getCroppedImg } from '@/utils/cropImage'
import { useToast } from './use-toast'

/**
 * Custom hook to handle image upload, crop, and removal.
 *
 * @param {string} basePath - The Firebase Storage path where images will be uploaded.
 * @param {string} assignedFileName - A base name for the file you upload.
 * @param {object} config - Optional config for minimum/maximum dimensions, etc.
 */
export function useImageUploader(
  basePath: string,
  assignedFileName: string = 'producto',
  config?: {
    minWidth?: number
    minHeight?: number
    maxWidth?: number
    maxHeight?: number
  },
) {
  const { toast } = useToast()
  const { t } = useTranslation()

  // Extraemos los valores, con defaults si no se pasan
  const minWidth = config?.minWidth ?? 150
  const minHeight = config?.minHeight ?? 150
  // Tope de SALIDA, no de entrada: una foto mas grande se reduce, nunca se rechaza.
  // 2000 es el minimo que Square recomienda para una foto de producto, asi que es
  // el piso de calidad razonable para guardar.
  const maxWidth = config?.maxWidth ?? 2000
  const maxHeight = config?.maxHeight ?? 2000

  const [uploading, setUploading] = useState(false)
  const [imageUrl, setImageUrl] = useState<string | null>(null)

  // Para el recorte
  const [imageForCrop, setImageForCrop] = useState<string | null>(null)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null)
  const session = useRef(0)

  // Cerrar un formulario limpia sólo su captura; los archivos ya guardados siguen en Firebase.
  const resetImage = useCallback(() => {
    session.current += 1
    setUploading(false)
    setImageUrl(null)
    setImageForCrop(null)
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setCroppedAreaPixels(null)
  }, [])

  // Cuando se completa el recorte
  const cropSession = session.current
  const onCropComplete = useCallback(
    (_: any, croppedAreaPixelsValue: any) => {
      if (cropSession !== session.current) return
      setCroppedAreaPixels(croppedAreaPixelsValue)
    },
    [cropSession],
  )

  // Al seleccionar el archivo, leemos y lo mostramos para recortar
  const handleFileUpload = (file: File) => {
    if (!file) return
    const uploadSession = session.current
    const reader = new FileReader()
    reader.onload = () => {
      if (uploadSession === session.current) setImageForCrop(reader.result as string)
    }
    reader.readAsDataURL(file)
  }

  // Confirma el recorte -> valida y sube la imagen a Firebase
  const handleCropConfirm = async () => {
    if (!imageForCrop || !croppedAreaPixels) return
    const uploadSession = session.current

    // Check if storage is available
    if (!storage) {
      toast({
        title: t('imageUploader.uploadFailedTitle'),
        description: t('imageUploader.storageUnavailable'),
        variant: 'destructive',
      })
      console.error('Firebase Storage is not available')
      return
    }

    // Verificamos el tamaño mínimo. Los pixeles que no existen no se pueden inventar,
    // asi que este si es un rechazo legitimo.
    if (croppedAreaPixels.width < minWidth || croppedAreaPixels.height < minHeight) {
      toast({
        title: t('imageUploader.tooSmallTitle'),
        description: t('imageUploader.tooSmall', { minWidth, minHeight }),
        variant: 'destructive',
      })
      console.error(`El recorte es menor al minimo permitido: ${minWidth}x${minHeight}`)
      return
    }

    // NO hay rechazo por tamaño maximo. `croppedAreaPixels` viene en pixeles del ARCHIVO
    // ORIGINAL, asi que cualquier foto de celular (4032x3024) lo excedia sin que el usuario
    // hubiera hecho nada mal: el resultado era que no se podia subir NINGUNA foto normal.
    // El tope se aplica encogiendo la salida en getCroppedImg.

    setUploading(true) // desde el toque: recortar tarda, y un segundo «Confirmar» subía la foto dos veces
    try {
      const croppedImage = await getCroppedImg(imageForCrop, croppedAreaPixels, { maxWidth, maxHeight })
      if (uploadSession !== session.current) return
      const blob = await fetch(croppedImage).then(res => res.blob())
      if (uploadSession !== session.current) return

      // Creamos un nombre de archivo único
      const fileName = `${assignedFileName}-${Date.now()}.jpg`
      const storageRef = ref(storage, `${basePath}/${fileName}`)

      const uploadTask = uploadBytesResumable(storageRef, blob)
      const onUploadError = (error: unknown) => {
        if (uploadSession !== session.current) return
        // El fallo debe ser visible tanto al subir como al obtener la URL.
        console.error('Error uploading file:', error)
        setUploading(false)
        toast({
          title: t('imageUploader.uploadFailedTitle'),
          description: t('imageUploader.uploadFailed'),
          variant: 'destructive',
        })
      }

      uploadTask.on(
        'state_changed',
        snapshot => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100
          console.log(`Upload is ${progress}% done`)
        },
        onUploadError,
        async () => {
          if (uploadSession !== session.current) return
          try {
            const downloadURL = await getDownloadURL(uploadTask.snapshot.ref)
            if (uploadSession !== session.current) return
            setImageUrl(downloadURL)
            setUploading(false)
            setImageForCrop(null)
          } catch (error) {
            onUploadError(error)
          }
        },
      )
    } catch (error) {
      if (uploadSession !== session.current) return
      console.error('Error processing crop:', error)
      setUploading(false)
      toast({
        title: t('imageUploader.uploadFailedTitle'),
        description: t('imageUploader.uploadFailed'),
        variant: 'destructive',
      })
    }
  }

  // Initialize with existing image URL (for edit mode)
  const initializeWithExistingUrl = useCallback((url: string | null) => {
    setImageUrl(url)
  }, [])

  // «Eliminar» sólo quita la foto del formulario; el archivo se queda en Firebase. Borrarlo aquí dejaba una imagen rota si la persona
  // cancelaba después (hz:15ec4b14:D1), y otro producto puede usar la misma foto (una variante trae la del padre).
  // ponytail: quedan archivos sueltos que nadie usa (ya pasaba al sustituir la foto); si pesan, que los limpie el SERVIDOR.
  const handleFileRemove = useCallback(() => setImageUrl(null), [])

  return {
    // States
    uploading,
    imageUrl,
    imageForCrop,
    crop,
    zoom,
    croppedAreaPixels,

    // Setters
    setImageForCrop,
    setCrop,
    setZoom,
    setImageUrl,

    // Handlers
    onCropComplete,
    handleFileUpload,
    handleCropConfirm,
    handleFileRemove,
    resetImage,
    initializeWithExistingUrl,
  }
}
