/* Photo preparation: large photos are scaled down (longest side ≤ 2000 px) so
 * projects stay small enough to save, share and export. Small PNG/JPEG/WebP/GIF
 * files are kept exactly as uploaded. */
const MAX_SIDE = 2000;
const KEEP_BYTES = 1.5 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function decode(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('This image could not be opened.')); };
    img.src = url;
  });
}

export async function preparePhoto(file: Blob & { name?: string }): Promise<Blob> {
  const type = (file.type || '').toLowerCase();
  if (!PHOTO_TYPES.includes(type)) throw new Error(`“${file.name || 'file'}” is not a supported photo. Use JPG, PNG, WebP or GIF.`);
  let img: HTMLImageElement;
  try { img = await decode(file); } catch { throw new Error(`“${file.name || 'file'}” could not be opened — it may be damaged or not a real image.`); }
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) throw new Error(`“${file.name || 'file'}” could not be read.`);
  if (Math.max(w, h) <= MAX_SIDE && file.size <= KEEP_BYTES) return file.slice(0, file.size, type);
  if (type === 'image/gif') return file.slice(0, file.size, type);
  const s = Math.min(1, MAX_SIDE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Photo could not be processed.'))), 'image/jpeg', 0.86));
}

export const extFor = (type: string) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' } as Record<string, string>)[type] || 'bin';
export const typeForExt = (ext: string) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' } as Record<string, string>)[ext.toLowerCase()] || '';
export function sniffImageType(bytes: Uint8Array): string {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  const head = new TextDecoder().decode(b.slice(0, 256)).trimStart();
  if (head.startsWith('<svg') || head.startsWith('<?xml')) return 'image/svg+xml';
  return '';
}
