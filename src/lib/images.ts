/** Decodes any image Chrome can read, scales it down and re-encodes it as JPEG (the on-device model takes JPEG/PNG). */
export interface ImageData64 {
  mimeType: 'image/jpeg';
  base64: string;
  width: number;
  height: number;
}

export async function toJpeg(file: Blob, maxSide = 1024, quality = 0.85): Promise<ImageData64> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { mimeType: 'image/jpeg', base64: btoa(binary), width, height };
}
