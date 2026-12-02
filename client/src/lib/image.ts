/** Shrink an image in the browser so uploads stay small (portraits don't need 12 megapixels). */
export async function resizeImage(file: Blob, max = 512, quality = 0.86): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', quality));
  if (out && out.type === 'image/webp') return out;
  return (await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality))) ?? file;
}

export const imageUrl = (id: string) => `/api/images/${id}`;
