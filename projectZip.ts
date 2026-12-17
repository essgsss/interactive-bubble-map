/* Portable project files.
 *
 * ZIP layout (formatVersion 2):
 *   manifest.json      format id, version, export time, counts
 *   project.json       complete map: title, settings, nodes, connections, reference layers
 *   assets/<id>.<ext>  every photo, as the original image file
 *   references/<id>.<ext>  reference-layer images (imported boards)
 *   README.txt         what the files are
 *
 * Nodes keep their ids. Each node lists its photos by id + caption + file path, so
 * photos stay attached to the right concept wherever the project is opened.
 * Parent/child structure is stored as hierarchical connections (the source of
 * truth) and, for readability, as parentId/childIds on each node.
 */
import JSZip from 'jszip';
import { extFor, sniffImageType } from './images';

export const FORMAT = 'interactive-bubble-map-project';
export const FORMAT_VERSION = 2;

type Img = { id: string; caption: string };
type N = { id: string; label: string; x: number; y: number; r: number; color: string; colorOverride: boolean; description: string; images: Img[] };
type E = { id: string; from: string; to: string; type: 'hier' | 'assoc' };
type Ref = { id: string; name: string; x: number; y: number; w: number; h: number; base: number; opacity: number; locked: boolean };
export type ProjectMap = { title: string; nodes: N[]; edges: E[]; refs: Ref[]; settings: { levelColors: string[] } };

/** Builds the project.json object. `fileFor` decides each photo's/reference's path. */
export function projectData(m: ProjectMap, fileFor: (kind: 'photo' | 'ref', id: string) => string | undefined) {
  const parent = new Map<string, string>(), kids = new Map<string, string[]>();
  m.edges.forEach(e => {
    if (e.type !== 'hier') return;
    if (!parent.has(e.to)) parent.set(e.to, e.from);
    if (!kids.has(e.from)) kids.set(e.from, []);
    kids.get(e.from)!.push(e.to);
  });
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION, title: m.title,
    settings: { levelColors: [...m.settings.levelColors] },
    nodes: m.nodes.map(n => ({
      id: n.id, label: n.label, description: n.description,
      parentId: parent.get(n.id) ?? null, childIds: kids.get(n.id) ?? [],
      x: n.x, y: n.y, r: n.r, color: n.color, colorOverride: n.colorOverride,
      images: n.images.map(im => ({ id: im.id, caption: im.caption, file: fileFor('photo', im.id) })),
    })),
    edges: m.edges.map(e => ({ id: e.id, from: e.from, to: e.to, type: e.type })),
    refs: m.refs.map(r => ({ ...r, file: fileFor('ref', r.id) })),
  };
}

function dataUrlToBlob(u: string): Blob {
  const [head, body] = u.split(',', 2);
  const mime = (head.match(/^data:([^;,]+)/) || [])[1] || 'application/octet-stream';
  if (/;base64/i.test(head)) {
    const bin = atob(body), a = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return new Blob([a], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}
export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
}

export async function exportProjectZip(m: ProjectMap, photo: (id: string) => Blob | undefined, refImg: (id: string) => string | undefined) {
  const zip = new JSZip(), files: string[] = [], missing: string[] = [];
  const paths = new Map<string, string>();
  const photoIds = new Set<string>();
  m.nodes.forEach(n => n.images.forEach(im => photoIds.add(im.id)));
  for (const id of photoIds) {
    const b = photo(id);
    if (!b) { missing.push(id); continue; }
    const path = `assets/${id}.${extFor(b.type)}`;
    zip.file(path, b, { compression: 'STORE' }); paths.set('photo:' + id, path); files.push(path);
  }
  for (const r of m.refs) {
    const u = refImg(r.id);
    if (!u) { missing.push(r.id); continue; }
    const b = dataUrlToBlob(u), path = `references/${r.id}.${extFor(b.type)}`;
    zip.file(path, b, { compression: 'STORE' }); paths.set('ref:' + r.id, path); files.push(path);
  }
  const project = projectData(m, (k, id) => paths.get(k + ':' + id));
  zip.file('project.json', JSON.stringify(project, null, 2));
  zip.file('manifest.json', JSON.stringify({
    format: FORMAT, formatVersion: FORMAT_VERSION, app: 'Interactive Bubble Map', exportedAt: new Date().toISOString(), title: m.title,
    counts: { nodes: m.nodes.length, connections: m.edges.length, photos: photoIds.size - missing.filter(id => photoIds.has(id)).length, references: m.refs.length },
    files: ['project.json', ...files],
  }, null, 2));
  zip.file('README.txt', `Interactive Bubble Map project: ${m.title}\n\nOpen the app, choose Import, and select this ZIP file to restore the complete editable map\n(concepts, connections, colours, descriptions, photos and captions).\n\nproject.json  – the map data\nassets/       – photos attached to concepts\nreferences/   – imported reference boards\n`);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { blob, missing };
}

export type ImportedProject = { project: any; photos: Map<string, Blob>; refs: Map<string, string>; warnings: string[] };

/** Reads and checks a project ZIP. Throws for files that cannot be a project; collects
 *  warnings for individual problems (missing or damaged photos, unknown files). */
export async function importProjectZip(file: Blob): Promise<ImportedProject> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(file); }
  catch { throw new Error('This ZIP file could not be opened — it may be damaged or incomplete.'); }
  const warnings: string[] = [];
  const pj = zip.file('project.json');
  if (!pj) throw new Error('This ZIP is not an Interactive Bubble Map project: project.json is missing.');
  let project: any;
  try { project = JSON.parse(await pj.async('string')); }
  catch { throw new Error('project.json inside the ZIP is damaged and cannot be read.'); }
  if (!project || !Array.isArray(project.nodes)) throw new Error('project.json does not contain a map.');
  const mf = zip.file('manifest.json');
  if (!mf) warnings.push('manifest.json is missing — the project was loaded from project.json alone.');
  else {
    try {
      const m = JSON.parse(await mf.async('string'));
      if (m.format && m.format !== FORMAT) warnings.push(`manifest.json names an unknown format (“${String(m.format).slice(0, 60)}”).`);
      if (+m.formatVersion > FORMAT_VERSION) warnings.push('This project was made with a newer version of the app; some settings may not be restored.');
    } catch { warnings.push('manifest.json is damaged and was ignored.'); }
  }
  const used = new Set(['project.json', 'manifest.json', 'README.txt']);
  const find = (given: unknown, folder: string, id: string) => {
    if (typeof given === 'string' && zip.file(given)) return given;
    const hit = Object.keys(zip.files).find(p => p.startsWith(folder + '/') && p.slice(folder.length + 1).replace(/\.[^.]+$/, '') === id);
    return hit || null;
  };
  const read = async (path: string) => {
    const bytes = await zip.file(path)!.async('uint8array');
    const type = sniffImageType(bytes);
    return type && type !== 'image/svg+xml' ? new Blob([bytes], { type }) : type === 'image/svg+xml' ? new Blob([bytes], { type }) : null;
  };
  const photos = new Map<string, Blob>();
  for (const n of project.nodes) {
    if (!n || !Array.isArray(n.images)) continue;
    const keep: any[] = [];
    for (const im of n.images) {
      if (!im || typeof im.id !== 'string') continue;
      const path = find(im.file, 'assets', im.id);
      if (!path) { warnings.push(`Photo missing for “${String(n.label ?? n.id).slice(0, 60)}”${im.caption ? ` (caption: “${String(im.caption).slice(0, 40)}”)` : ''} — removed.`); continue; }
      used.add(path);
      const b = await read(path);
      if (!b || b.type === 'image/svg+xml') { warnings.push(`${path} is not a supported image file — removed from “${String(n.label ?? n.id).slice(0, 60)}”.`); continue; }
      photos.set(im.id, b); keep.push(im);
    }
    n.images = keep;
  }
  const refs = new Map<string, string>();
  const keepRefs: any[] = [];
  for (const r of Array.isArray(project.refs) ? project.refs : []) {
    if (!r || typeof r.id !== 'string') continue;
    const path = find(r.file, 'references', r.id);
    if (!path) { warnings.push(`Reference image “${String(r.name || r.id).slice(0, 60)}” is missing — removed.`); continue; }
    used.add(path);
    const b = await read(path);
    if (!b) { warnings.push(`${path} is not a supported image — reference removed.`); continue; }
    refs.set(r.id, await blobToDataUrl(b)); keepRefs.push(r);
  }
  project.refs = keepRefs;
  const extra = Object.keys(zip.files).filter(p => !zip.files[p].dir && !used.has(p) && !/(^|\/)(\.DS_Store|__MACOSX\/.*|Thumbs\.db)$/.test(p) && !p.startsWith('__MACOSX/'));
  if (extra.length) warnings.push(`${extra.length} unrecognised file${extra.length > 1 ? 's were' : ' was'} ignored: ${extra.slice(0, 4).join(', ')}${extra.length > 4 ? '…' : ''}`);
  /* Older or hand-made projects may only carry parentId: rebuild hierarchical links from it. */
  if (!Array.isArray(project.edges)) {
    project.edges = project.nodes.filter((n: any) => n && n.parentId).map((n: any, i: number) => ({ id: 'e' + i, from: n.parentId, to: n.id, type: 'hier' }));
  }
  return { project, photos, refs, warnings };
}

export { dataUrlToBlob };
