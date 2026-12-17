/* Map storage.
 *
 * The app talks to maps only through MapRepository. Today it is backed by the
 * browser (IndexedDB, see storage.ts); to move to cloud storage with accounts
 * (for example Supabase: a `maps` table with row-level security on owner_id, and a
 * storage bucket for photos), implement MapRepository with the same methods and
 * return it from getMapRepository(). Nothing else in the app needs to change.
 *
 * Each map is stored independently:
 *   'maps:index'  → MapMeta[]   (title, dates, a small preview for the home page)
 *   'map:<id>'    → the map data (concepts, connections, settings…)
 * Photos live in the shared asset store, keyed by their own unique ids.
 */
import { kvGet, kvSet, kvDel } from './storage';

/** A tiny drawing of the map for the home page: circles [x, y, r, colour] and links [from, to] by index. */
export type MapPreview = { n: [number, number, number, string][]; e: [number, number][] };
export interface MapMeta { id: string; title: string; createdAt: number; updatedAt: number; nodeCount: number; preview: MapPreview }

export interface MapRepository {
  list(): Promise<MapMeta[]>;
  load(id: string): Promise<any | null>;
  /** Creates or replaces a map and its index entry. */
  save(meta: MapMeta, map: unknown): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  remove(id: string): Promise<void>;
}

class LocalMapRepository implements MapRepository {
  private index: MapMeta[] | null = null;
  private async idx() {
    if (!this.index) { const v = await kvGet<MapMeta[]>('maps:index'); this.index = Array.isArray(v) ? v : []; }
    return this.index;
  }
  async list() { return [...(await this.idx())].sort((a, b) => b.updatedAt - a.updatedAt); }
  async load(id: string) { const v: any = await kvGet('map:' + id); return v && v.map ? v.map : null; }
  async save(meta: MapMeta, map: unknown) {
    await kvSet('map:' + meta.id, { v: 2, savedAt: Date.now(), map });
    const ix = await this.idx(), i = ix.findIndex(m => m.id === meta.id);
    if (i >= 0) ix[i] = meta; else ix.push(meta);
    await kvSet('maps:index', ix);
  }
  async rename(id: string, title: string) {
    const ix = await this.idx(), m = ix.find(x => x.id === id); if (!m) return;
    const data: any = await kvGet('map:' + id);
    if (data && data.map) { data.map.title = title; await kvSet('map:' + id, data); }
    m.title = title; m.updatedAt = Date.now(); await kvSet('maps:index', ix);
  }
  async remove(id: string) {
    const ix = await this.idx(); this.index = ix.filter(m => m.id !== id);
    await kvSet('maps:index', this.index); await kvDel('map:' + id);
  }
}

let repo: MapRepository | null = null;
export function getMapRepository(): MapRepository { return repo || (repo = new LocalMapRepository()); }
export const newMapId = () => 'm' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
