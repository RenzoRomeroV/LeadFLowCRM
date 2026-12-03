function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false
  return signature.every((b, i) => bytes[offset + i] === b)
}

const ascii = (s: string) => Array.from(s).map((c) => c.charCodeAt(0))

/**
 * Comprueba los primeros bytes (firma) contra el tipo MIME declarado: PNG
 * `89 50 4E 47`, JPEG `FF D8 FF`, WebP `RIFF....WEBP`. Un archivo que dice ser
 * imagen pero tiene otro contenido se rechaza.
 */
export function matchesImageSignature(mime: string, bytes: Uint8Array): boolean {
  switch (mime) {
    case 'image/png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])
    case 'image/jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff])
    case 'image/webp':
      return startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)
    default:
      return false
  }
}
