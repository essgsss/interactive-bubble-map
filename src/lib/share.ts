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
/* ---------- Supabase backend (static-host friendly) ---------- */
type SupaSession = { access_token:string; refresh_token:string; expires_at?:number; user:{id:string} };
const SUPA_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/,'');
const SUPA_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const SESSION_KEY = 'ibm:supabase-session:v2:' + (SUPA_URL || 'unconfigured');
class SupabaseBackend implements ShareBackend {
  readonly name = 'supabase';
  private session:SupaSession|null=null;
  private async auth(force=false):Promise<SupaSession>{
    if(!SUPA_URL||!SUPA_KEY) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
    if(!this.session){try{this.session=JSON.parse(localStorage.getItem(SESSION_KEY)||'null')}catch{}}
    if(this.session && !force && (this.session.expires_at||0)>Math.floor(Date.now()/1000)+60)return this.session;
    const endpoint=this.session?.refresh_token?'/auth/v1/token?grant_type=refresh_token':'/auth/v1/signup';
    const body=this.session?.refresh_token?{refresh_token:this.session.refresh_token}:{data:{}};
    const res=await fetch(SUPA_URL+endpoint,{method:'POST',headers:{apikey:SUPA_KEY,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data.access_token||!data.user?.id)throw new Error(data.msg||data.message||data.error_description||'Could not start an anonymous owner session. Enable Anonymous Sign-Ins in Supabase Auth.');
    this.session={...data,expires_at:data.expires_at||Math.floor(Date.now()/1000)+(data.expires_in||3600)};
    localStorage.setItem(SESSION_KEY,JSON.stringify(this.session));return this.session;
  }
  private async request(path:string,init:RequestInit={},owner=true){
    const session=owner?await this.auth():null;
    const headers=new Headers(init.headers||{});
    headers.set('apikey',SUPA_KEY!);headers.set('Authorization','Bearer '+(session?.access_token||SUPA_KEY!));
    if(init.body && !(init.body instanceof Blob))headers.set('Content-Type','application/json');
    const res=await fetch(SUPA_URL+path,{...init,headers});
    if(!res.ok){const d=await res.json().catch(()=>({}));throw new Error(d.message||d.msg||d.error_description||('Supabase request failed ('+res.status+')'))}
    if(res.status===204)return null;
    return res.json();
  }
  async ownerStatus(){try{await this.auth();return{ok:true as const}}catch(e:any){return{ok:false as const,reason:e.message||'Supabase sharing is not configured.'}}}
  async uploadPhoto(blob:Blob){
    const s=await this.auth(),id=s.user.id+'/'+crypto.randomUUID();
    const res=await fetch(SUPA_URL+'/storage/v1/object/ibm-share-photos/'+id,{method:'POST',headers:{apikey:SUPA_KEY!,Authorization:'Bearer '+s.access_token,'Content-Type':blob.type||'application/octet-stream','x-upsert':'false'},body:blob});
    if(!res.ok)throw new Error('Photo upload failed ('+res.status+'). Check the Supabase storage policies.');
    return id;
  }
  photoUrl(id:string){return SUPA_URL+'/storage/v1/object/public/ibm-share-photos/'+id.split('/').map(encodeURIComponent).join('/')}
  async deletePhoto(id:string){const session=await this.auth();const res=await fetch(SUPA_URL+'/storage/v1/object/ibm-share-photos/'+id.split('/').map(encodeURIComponent).join('/'),{method:'DELETE',headers:{apikey:SUPA_KEY!,Authorization:'Bearer '+session.access_token}});if(!res.ok&&res.status!==404)throw new Error('Photo deletion failed ('+res.status+').')}
  async writeSnapshot(id:string,sealed:string,createdAt:number){
    await this.request('/rest/v1/shares?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({id,owner_id:(await this.auth()).user.id,sealed,created_at:createdAt,updated_at:Date.now()})});
  }
  async readSnapshot(id:string){
    const rows=await this.request('/rest/v1/rpc/get_shared_snapshot',{method:'POST',body:JSON.stringify({p_id:id})},false);
    return typeof rows==='string'?rows:rows?.[0]?.sealed??null;
  }
  async deleteSnapshot(id:string){await this.request('/rest/v1/shares?id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Prefer:'return=minimal'}})}
  async list(){
    const rows=await this.request('/rest/v1/shares?select=id,created_at,updated_at&order=created_at.desc');
    return (rows||[]).map((r:any)=>({id:r.id,createdAt:Number(r.created_at)||0,updatedAt:Number(r.updated_at)||0}));
  }
}

/** The share backend for this deployment, or null when sharing is not configured. */
export function getShareBackend(): ShareBackend | null {
  if (backend === undefined) backend = inClaude() ? new ClaudeBackend() : (SUPA_URL && SUPA_KEY ? new SupabaseBackend() : null);
  return backend;
}
