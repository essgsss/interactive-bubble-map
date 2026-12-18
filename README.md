# Interactive Bubble Map

A visual concept-mapping tool. A **home page** lists your maps, where you can create, open, rename, share and delete them. You build each map from circles and connections in **Edit** mode, adding descriptions, photos and hierarchy-level colours. You present them in **Explore** mode, which shows one concept at a time with its direct subtopics and a details panel. Maps move between devices as **project ZIP** files and can be shared as **read-only links**.

React + Vite + TypeScript. Runs entirely in the browser; sharing needs a small storage backend (see below).

---

## Quick start

You need Node.js 18 or newer.

```bash
npm install
npm run dev          # local development server
npm run build        # production build → dist/
npm run preview      # serve dist/ locally
```

`dist/` is a static website that you can upload to any host (Netlify, Vercel, GitHub Pages, S3, Nginx…). It uses relative paths, so it works from a domain root or from a sub-folder.

### Deploying
- **Netlify**: drag `dist/` onto app.netlify.com/drop, or connect the repository (build: `npm run build`, publish dir: `dist`).
- **Vercel**: import the repository; it detects Vite automatically.
- **GitHub Pages**: push to `main` and set Settings → Pages → Source to "GitHub Actions". The included workflow builds and publishes the site.
- **Any web server**: upload the contents of `dist/`.

A static deployment includes every feature except share links. The Share dialog explains this; see "Moving sharing to another host" below.

### The Claude-hosted version
`npm run build:claude` builds the copy published as a Claude artifact. It sets `VITE_SHARE_BASE_URL` (in `.env.claude`) to the artifact's address, so share links point there. The artifact declares these capabilities: `db` with the rule `{path: "shares", read: "view", write: "owner"}`, plus `assets`, `user` and `downloads`.

---

## Using the app

### Home page (your maps)
- **Create new map**: type a title and click Create new map. An empty map opens in the editor.
- Each map has a card with its title, a small preview, the last-edited date and the number of concepts. The cards offer **Open**, **Rename**, **Share** (opens the map with its Share dialog) and **Delete** (click twice to confirm; deleting a map also turns off its share link).
- **Import a project file** adds a map from a project ZIP or JSON, for example one exported on another device.
- Every map is saved automatically and independently. Refreshing while editing reopens the same map (the address ends in `#map-<id>`). **My maps** in the editor toolbar returns here.
- The first time it runs, this version moves a map saved by an earlier version, together with its share link, onto the home page.

### Edit mode
- **Selecting a circle shows a blue “+” at its edge**: tap or click it to add a connected child on that side, in the right level colour, ready to name. It works with touch and mouse, and hides while dragging and in Explore mode.
- **Add Node** adds a circle. When a circle is selected, it adds a child of that circle. **Connect** links two circles: Hierarchical (parent → child) or Associative.
- Select a circle to edit it in the panel:
  - **Title** and **Description**.
  - **Photos**: add one or several at a time (up to 24), **Replace**, **Remove**, and an optional **caption** for each.
  - **Colour**: give the circle its own colour, or **Reset to level colour**.
  - **Size**, **Duplicate**, **Delete**, **Add child**.
- **Colours** (palette button in the toolbar) sets hierarchy colours:
  - one colour per level (main concept, level 1, level 2, level 3, and up to 12 levels with Add level), each with a colour picker and a HEX field;
  - six preset palettes, and Reset to default colours.

  Circles follow their level's colour unless you gave them their own. Deeper levels use the last colour.
- Undo/redo covers every change, including photos and colours.
- Large photos are scaled down so the longest side is at most 2000 px.

### Explore mode
- Opens with **only the main topics** (concepts with no parent) and the map title. A map with a single main concept therefore starts with that one bubble.
- Clicking a topic moves it to the centre with only its immediate subtopics around it. Clicking a subtopic does the same, at any depth.
- **Back** returns to the previous level, **Main topics** to the first view. Once you are inside a topic, the path next to these buttons can be clicked to jump to an earlier level. Keyboard: Esc goes back, Home goes to the main topics, F fits the map to the screen.
- The **details panel** on the right shows the concept's title, description, photos and captions. You can collapse it to a tab. On narrow tablets it becomes a bottom sheet. The map never sits under it. Clicking a photo opens it full size.
- Explore never changes the map. Hidden concepts are only hidden from view.

### Saving
Each map saves automatically and independently in the browser (IndexedDB). Browser storage belongs to one browser on one device: use Export → Project (ZIP) and Import a project file to move a map.

**Moving to cloud storage (e.g. Supabase).** The app reads and writes maps only through the `MapRepository` interface in `src/lib/mapStore.ts`. Its methods are `list`, `load`, `save`, `rename` and `remove`. To move to Supabase:
1. Create a `maps` table (`id`, `owner_id`, `title`, `data jsonb`, `preview jsonb`, `node_count`, `created_at`, `updated_at`).
2. Add row-level security so that `owner_id = auth.uid()`.
3. Add a storage bucket for photos.
4. Implement the interface against those, and return it from `getMapRepository()`.

Supabase Auth then provides user accounts.

---

## Export and import a project

**Export → Project (ZIP)** writes:

```
manifest.json          format id, version, export date, counts
project.json           the complete map (below)
assets/<photoId>.jpg   every photo, as the original image file
references/<id>.png    imported reference boards
README.txt
```

`project.json` holds:
- the title, and `settings.levelColors`;
- `edges` (all connections; hierarchical edges define parent and child);
- `refs`;
- `nodes`, each with:
  - `id`, `label`, `description`;
  - `parentId` and `childIds`;
  - `x`, `y` and `r` (size);
  - `color` and `colorOverride`;
  - `images: [{id, caption, file}]`.

Photos are linked to their concept by ID inside the node, so they stay attached however the map is rearranged.

**Import → choose the ZIP** restores everything as an editable project. It replaces the current map; Undo brings the old one back.
- If the ZIP is damaged, or isn't a project, a clear error is shown.
- If individual photos are missing or corrupt, the rest is imported and each problem is listed.

Other imports still work: CSV, SVG, PNG/JPG/PDF as reference layers, and JSON. **Map data (JSON)** export now embeds the photos too.

---

## Share links (read-only)

Each map has its own link. Click **Share** in the editor, or on a map's home-page card, then **Create read-only link** → **Copy link**.

- **What recipients see:** the map opens in Explore mode showing only its main topics, and they can navigate, read descriptions and view photos. They have no editing controls, cannot enter Edit mode, and nothing is saved in their browser.
- **Updates:** recipients see a snapshot. After editing, the dialog says "You have changes that aren't shared yet"; click **Update shared map** to publish them.
- **Turn off link:** the link stops working, and its shared copy and photos are deleted.
- **New link:** turns the current link off and creates a different one (new ID, new key, photos uploaded again).
- **Other active links:** links created from another browser are listed, and you can turn them off there.

**How access is enforced**
- **Server-side rule:** the shared copy lives in the backend under a rule that lets anyone read but only the owner write. Recipients' attempts to write are refused by the server.
- **Encryption:** the copy is encrypted (AES-GCM, 256-bit). The key is in the link (`#view-<id>-<key>`) and nowhere in the backend, so someone browsing the storage without the link sees only unreadable data.
- **Photos:** uploaded separately, under random 32-character IDs that appear only inside the encrypted copy.
- **No accounts or secrets:** recipients need no account with the app (inside Claude they need to be signed in to Claude), and no credentials are in the page.

**Treat the link like a key.** Anyone who has it can view the map, so use New link or Turn off link if it spreads too far.

### Enable Supabase read-only sharing

This repository includes a Supabase adapter for the existing Share dialog. It does not migrate the owner's working maps out of IndexedDB; it publishes encrypted snapshots and shared photos so recipients can open a read-only link on any device.

1. In Supabase → Authentication → Providers / Sign In, enable **Anonymous Sign-Ins**. The owner browser receives an anonymous Supabase identity; recipients do not sign in.
2. In Supabase → SQL Editor, run `supabase/migrations/20261218000100_read_only_sharing.sql`.
3. In your hosting provider's environment variables, set:
   - `VITE_SUPABASE_URL` to your project URL.
   - `VITE_SUPABASE_ANON_KEY` to your publishable key (or legacy anon key).
4. Redeploy the site. Do not put a service-role key in any `VITE_` variable.
5. Open a map, choose Share → Create share link, and test the copied URL in a private browser window. Confirm the recipient can explore but cannot edit. Then test Update shared map and Turn off link.

The migration creates a public-read RPC for encrypted snapshots, owner-only table writes through authenticated RLS, and a public photo bucket with uploads/deletes restricted to the anonymous owner identity. Keep the share URL private: possession of the URL is what grants read access.

### Moving sharing to another host
All sharing goes through the `ShareBackend` interface in `src/lib/share.ts`. Implement it for your platform and return it from `getShareBackend()`. The interface's methods:
- `ownerStatus`;
- `uploadPhoto`, `photoUrl`, `deletePhoto`;
- `writeSnapshot`, `readSnapshot`, `deleteSnapshot`;
- `list`.

For example, a Cloudflare Worker with KV/R2, or Supabase storage with an Edge Function. Keep the same rule: public read by ID, owner-only write (for example with an owner token checked on the server). Set `VITE_SHARE_BASE_URL` if the app's public address differs from where it runs.

---

## Storage, backend and environment variables (current version)

| What | Where it lives today |
|---|---|
| Your maps (title, concepts, connections, colours, descriptions, captions) | **Browser IndexedDB** (database `interactive-bubble-map`, store `kv`: `maps:index` plus one `map:<id>` record per map) |
| Photos and reference images | **Browser IndexedDB** (store `assets`, keyed by image id) |
| Share-link state for each map (link id + key) | Browser IndexedDB (`share:<mapId>`) |
| localStorage | Only a fallback if IndexedDB is blocked, and for moving maps from older versions |
| Shared (read-only) maps | **A real backend only when the app runs inside Claude**: Claude's artifact storage (`db`, with a server rule allowing only the owner to write) and `assets` for photos. Outside Claude there is **no backend**, so the Share map dialog says sharing is unavailable. |
| Supabase | **Not connected yet.** The code is structured for it (see below). |

So a copy you deploy yourself (Vercel, Netlify…) keeps every map in each visitor’s own browser and cannot create share links until a backend is added.

**Environment variables** (see `.env.example`):
- `VITE_SHARE_BASE_URL` (optional): the public address used in share links. Only the Claude-hosted build sets it, via `.env.claude` and `npm run build:claude`. Leave it unset on Vercel.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`: **not used yet**. Add them when you connect Supabase. Never put a Supabase *service role* key in a `VITE_` variable: those variables are included in the website code that visitors download.

## Moving to GitHub, Supabase and Vercel

1. **GitHub:** create a repository and push this folder (`git init`, `git add .`, `git commit`, `git push`). `node_modules/` and `dist/` are already in `.gitignore`.
2. **Vercel:** in Vercel, choose New Project and import the repository. Vercel detects Vite automatically: build command `npm run build`, output folder `dist`, install command `npm install`. Use Node 18 or newer. No rewrites are needed, because the app uses hash addresses (`#map-…`, `#view-…`). The deployed site works fully, apart from share links.
3. **Supabase** (code to be written; the app is already structured so this touches two files):
   - **Maps:** create a `maps` table (`id text primary key`, `owner_id uuid references auth.users`, `title text`, `data jsonb`, `preview jsonb`, `node_count int`, `created_at`, `updated_at`). Enable row-level security with the policy `owner_id = auth.uid()` for every operation. Implement `MapRepository` in `src/lib/mapStore.ts` with `@supabase/supabase-js`, and return it from `getMapRepository()`.
   - **Photos:** create a Storage bucket, private and owner-only. Store photos there instead of in the browser's `assets` store (`src/lib/storage.ts`).
   - **Share links:** implement the `ShareBackend` interface in `src/lib/share.ts`, and return it from `getShareBackend()`. Use a `shares` table (`id`, `owner_id`, `map_id`, `sealed text`, `created_at`, `updated_at`). Anyone may read one row **by id**; only its owner may insert, update or delete it. Expose a read-by-id RPC or Edge Function so that the whole table can't be listed. Shared photos go in a public bucket under random names.
   - **Accounts:** add Supabase Auth (email or Google sign-in) before the home page.
   - Then set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel.

## Project structure

```
src/
  components/HomePage.tsx    home page (create map, previous maps)
  App.tsx                    puts the interface together, starts the engine
  components/                Header, ToolRail, ExploreNav, MapCanvas, PropertiesPanel, DetailsPanel,
                             LabelEditor, CanvasOverlays, ImportDialog, ShareDialog, Gate
  engine/bubbleMap.ts        map engine: data model, drawing, editing, Explore, colours, import/export
  lib/storage.ts             IndexedDB (key-value + photo store)
  lib/mapStore.ts            MapRepository: list/load/save/rename/remove maps (swap for Supabase)
  lib/images.ts              photo checks and downscaling
  lib/projectZip.ts          project ZIP format (export/import/validation)
  lib/share.ts               share links: encryption, ShareBackend interface, Claude backend
  lib/platform.ts            downloads and Claude capability access (optional)
  styles/app.css
```

React renders the interface once, then the engine updates the canvas and controls directly. That keeps dragging and animations smooth. TypeScript runs with `noImplicitAny` and `strictNullChecks` off for the engine's DOM code.

## Known limitations
- **Browser storage:** if a browser blocks IndexedDB (some private modes), photos can't be stored there. The map still saves, and the app recommends the ZIP export.
- **Sharing on a static host:** needs a backend, which the Claude-hosted version has built in.
- **Shared links inside Claude:**
  - Recipients must be signed in to Claude.
  - The artifact must stay shared publicly, or with the recipients.
  - Photos uploaded to an artifact may be refused to some viewers outside your organisation. The map still opens, and those photos show "Photo unavailable".
- **Share history:** a link can be copied only from the browser that created it. Other browsers can still turn it off.
- **Reference layers:** imported boards are editing aids and are not included in share links.
