/* Read-only share links.
 *
 * How a link works
 *   URL:  <app address>#view-<shareId>-<key>
 *   - shareId (96-bit random) names the shared copy in the backend.
 *   - key (256-bit random) decrypts it. The key exists only in the link and in the
 *     owner's browser; the backend stores only ciphertext (AES-GCM).
 *   Recipients' pages can only READ. Every write (create, update, revoke) is refused
 *   by the backend unless it comes from the owner — enforced server-side, not by
 *   hiding buttons.
 *   Revoking deletes the shared copy and its photos, so the link stops working.
 *   A new link uses a new id, a new key and freshly uploaded photos; the old copy
 *   and photos are deleted.
 *
 * Backends
 *   ClaudeBackend  – runs inside a Claude artifact: `db` (rule: shares are
 *                    readable by viewers, writable only by the artifact's owner)
 *                    + `assets` for photos.
 *   Other hosts    – implement the ShareBackend interface (e.g. Cloudflare Worker,
 *                    Supabase) and return it from getShareBackend().
 */
import { claudeUse, inClaude } from './platform';

export interface ShareRecord { id: string; createdAt: number; updatedAt: number }
export interface ShareBackend {
  readonly name: string;
  /** Can this viewer create and manage links? Returns a reason when not. */
  ownerStatus(): Promise<{ ok: true } | { ok: false; reason: string }>;
  uploadPhoto(blob: Blob): Promise<string>;
  photoUrl(assetId: string): string;
  deletePhoto(assetId: string): Promise<void>;
  /** Store the sealed (encrypted) snapshot under shareId, replacing any previous one. */
  writeSnapshot(shareId: string, sealed: string, createdAt: number): Promise<void>;
  /** Read a sealed snapshot. null = no such link (never existed or revoked). */
  readSnapshot(shareId: string): Promise<string | null>;
  deleteSnapshot(shareId: string): Promise<void>;
  list(): Promise<ShareRecord[]>;
}

/* ---------- crypto (Web Crypto, AES-GCM 256) ---------- */
const hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as unknown as number[]); return btoa(s); };
const unb64 = (s: string) => { const bin = atob(s), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; };
export const newShareId = () => hex(crypto.getRandomValues(new Uint8Array(12)));
export const newShareKey = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const cryptoKey = (k: string) => crypto.subtle.importKey('raw', unhex(k), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function seal(obj: unknown, key: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(key), new TextEncoder().encode(JSON.stringify(obj))));
  return JSON.stringify({ v: 1, alg: 'AES-GCM', iv: b64(iv), data: b64(ct) });
}
export async function unseal(text: string, key: string): Promise<any> {
  const o = JSON.parse(text);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await cryptoKey(key), unb64(o.data));
  return JSON.parse(new TextDecoder().decode(pt));
}

export const VIEW_HASH = /^#view-([0-9a-f]{24})-([0-9a-f]{64})$/;
export function parseViewHash(h: string) { const m = h.match(VIEW_HASH); return m ? { id: m[1], key: m[2] } : null; }
export function shareUrl(id: string, key: string) {
  const base = (import.meta.env.VITE_SHARE_BASE_URL as string | undefined) || location.href.split('#')[0];
  return `${base}#view-${id}-${key}`;
}

/* ---------- Claude artifact backend ---------- */
const PART = 180_000; // characters per stored part (documents are capped at 256 KiB)
class ClaudeBackend implements ShareBackend {
  readonly name = 'claude';
  private db = () => claudeUse('db');
  private assets = () => claudeUse('assets');
  async ownerStatus() {
    const [db, user, assets] = await Promise.all([this.db(), claudeUse('user', 6000), this.assets()]);
    if (!db) return { ok: false as const, reason: 'Sign in to Claude to create share links.' };
    if (user && !(await user.isOwner())) return { ok: false as const, reason: 'Only the owner of this map can create or manage share links.' };
    if (!assets) return { ok: false as const, reason: 'Photo storage is not available here, so links cannot be created.' };
    return { ok: true as const };
  }
  async uploadPhoto(blob: Blob) {
    const a = await this.assets(); if (!a) throw new Error('Photo storage is not available.');
    const r = await a.upload(blob, { type: blob.type });
    return r.id as string;
  }
  photoUrl(id: string) { return '/_blob/' + id; }
  async deletePhoto(id: string) { const a = await this.assets(); if (a) { try { await a.delete(id); } catch { /* already gone */ } } }
  async writeSnapshot(id: string, sealed: string, createdAt: number) {
    const db = await this.db(); if (!db) throw new Error('Shared storage is not available.');
    const main = db.doc(`shares/${id}`);
    const prev = await main.get();
    const oldGen = prev.exists ? (prev.data() as any).gen : null;
    const gen = Math.random().toString(36).slice(2, 10);
    const parts = Math.max(1, Math.ceil(sealed.length / PART));
    for (let i = 0; i < parts; i++) await db.doc(`shares/${id}/parts/${gen}-${i}`).set({ d: sealed.slice(i * PART, (i + 1) * PART) });
    /* Switch readers to the new generation in one write, then remove the old parts. */
    await main.set({ v: 1, gen, parts, createdAt, updatedAt: Date.now() });
    if (oldGen && prev.exists) for (let i = 0; i < (prev.data() as any).parts; i++) { try { await db.doc(`shares/${id}/parts/${oldGen}-${i}`).delete(); } catch { /* ignore */ } }
  }
  async readSnapshot(id: string) {
    const db = await this.db(); if (!db) throw Object.assign(new Error('signed-out'), { code: 'signed_out' });
    let snap = await db.doc(`shares/${id}`).get();
    for (let i = 0; i < 3 && !snap.exists && snap.metadata && snap.metadata.fromCache; i++) { await new Promise(r => setTimeout(r, 1200)); snap = await db.doc(`shares/${id}`).get(); }
    if (!snap.exists) return null;
    const m = snap.data() as any;
    let text = '';
    for (let i = 0; i < m.parts; i++) {
      const p = await db.doc(`shares/${id}/parts/${m.gen}-${i}`).get();
      if (!p.exists) return null;
      text += (p.data() as any).d;
    }
    return text;
  }
  async deleteSnapshot(id: string) {
    const db = await this.db(); if (!db) throw new Error('Shared storage is not available.');
    const main = db.doc(`shares/${id}`), snap = await main.get();
    await main.delete(); // the link stops working here
    if (snap.exists) { const m = snap.data() as any; for (let i = 0; i < m.parts; i++) { try { await db.doc(`shares/${id}/parts/${m.gen}-${i}`).delete(); } catch { /* ignore */ } } }
  }
  async list() {
    const db = await this.db(); if (!db) return [];
    const q = await db.collection('shares').get();
    return q.docs.filter((d: any) => d.exists).map((d: any) => ({ id: d.id, createdAt: (d.data() as any).createdAt || 0, updatedAt: (d.data() as any).updatedAt || 0 }));
  }
}

/* ---------- selection ---------- */
let backend: ShareBackend | null | undefined;
/** The share backend for this deployment, or null when sharing is not configured. */
export function getShareBackend(): ShareBackend | null {
  if (backend === undefined) backend = inClaude() ? new ClaudeBackend() : null;
  return backend;
}
