const LADO_MAYOR = 2000

/**
 * La foto, dibujada otra vez: es lo que se sube, nunca la original. Una foto de celular trae el lugar donde se tomó y el cliente recibe el archivo;
 * muchos negocios trabajan en su casa. De paso queda derecha y ligera. Si no se puede, truena: quien llama lo dice y no sube nada.
 */
export async function redibujarFoto(archivo: File): Promise<File> {
  const mapa = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
  try {
    const escala = Math.min(1, LADO_MAYOR / Math.max(mapa.width, mapa.height))
    const lienzo = document.createElement('canvas')
    lienzo.width = Math.max(1, Math.round(mapa.width * escala))
    lienzo.height = Math.max(1, Math.round(mapa.height * escala))
    const contexto = lienzo.getContext('2d')!
    // Un PNG transparente saldría en negro como JPG.
    contexto.fillStyle = '#fff'
    contexto.fillRect(0, 0, lienzo.width, lienzo.height)
    contexto.drawImage(mapa, 0, 0, lienzo.width, lienzo.height)
    const blob = await new Promise<Blob | null>(listo => lienzo.toBlob(listo, 'image/jpeg', 0.85))
    if (!blob) throw new Error('El navegador no pudo redibujar la foto')
    return new File([blob], 'foto.jpg', { type: 'image/jpeg' })
  } finally {
    mapa.close()
  }
}
