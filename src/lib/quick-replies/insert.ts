/**
 * What picking a text quick reply does in the inbox composer. With an
 * image, the image is staged with the text as its caption; a text longer
 * than Meta's caption cap stays in the text box so the agent sends it right
 * after the image.
 */
export function quickReplyInsertion(
  qr: { content_text?: string | null; media_url?: string | null },
  captionMax: number,
): { text: string; image: { mediaUrl: string; caption: string } | null } {
  const body = qr.content_text ?? ''
  if (!qr.media_url) return { text: body, image: null }
  if (body.length <= captionMax) return { text: '', image: { mediaUrl: qr.media_url, caption: body } }
  return { text: body, image: { mediaUrl: qr.media_url, caption: '' } }
}
