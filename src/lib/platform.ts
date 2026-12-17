/* Platform adapter. When the app runs inside a Claude artifact, a few features
 * use Claude's page capabilities (downloads, shared storage). Everywhere else it
 * falls back to standard browser behaviour. Nothing here is required for the
 * editor itself to work. */
type AnyCap = any;
const w = window as any;
export const inClaude = () => !!(w.claude && typeof w.claude.use === 'function');
export function claudeUse(name: string, ms = 8000): Promise<AnyCap | null> {
  if (!inClaude()) return Promise.resolve(null);
  return Promise.race([
    Promise.resolve().then(() => w.claude.use(name)).catch(() => null),
    new Promise(r => setTimeout(() => r(null), ms)),
  ]) as Promise<AnyCap | null>;
}

export type DownloadResult = 'saved' | 'started' | 'declined' | 'busy' | 'failed';
export async function downloadFile(name: string, data: string | Blob, mime: string): Promise<DownloadResult> {
  const d = await claudeUse('downloads', 1500);
  if (d) {
    try { await d.save({ filename: name, data }); return 'saved'; }
    catch (err: any) {
      const c = err && err.code;
      if (c === 'declined') return 'declined';
      if (c === 'rate_limited') return 'busy';
      if (c === 'host_unavailable') return 'failed';
    }
  }
  try {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 8000);
    return 'started';
  } catch { return 'failed'; }
}
