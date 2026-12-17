/** Home page: create a new map and manage previous maps (open, rename, share, delete). */
export default function HomePage() {
  return (
    <section id="home" hidden aria-label="Your maps">
      <header className="hh">
        <div className="brand">
          <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="13" cy="15" r="9" fill="#2563eb" /><circle cx="24.5" cy="9" r="5" fill="#8b93a1" /><circle cx="24" cy="23.5" r="5.5" fill="#f08a24" /></svg>
          <span>Interactive Bubble Map</span>
        </div>
      </header>
      <div className="hm">
        <div className="hhead">
          <h1>Your maps</h1>
          <form id="newMapForm" className="newmap" autoComplete="off">
            <input id="newTitle" maxLength={140} placeholder="Name your new map" aria-label="New map title" />
            <button className="btn pri" type="submit"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" /></svg>Create new map</button>
          </form>
        </div>
        <p className="hsub">Maps save automatically in this browser. <button className="link" id="homeImport">Import a project file</button> to add a map from another device.<input type="file" id="homeFile" hidden accept=".zip,.json,application/zip,application/json" /></p>
        <div id="mapGrid" className="mgrid" aria-live="polite"></div>
        <div id="homeEmpty" className="hempty" hidden>
          <svg viewBox="0 0 32 32" width="44" height="44" aria-hidden="true"><circle cx="13" cy="15" r="9" fill="#dbe4f7" /><circle cx="24.5" cy="9" r="5" fill="#e6e9ef" /><circle cx="24" cy="23.5" r="5.5" fill="#fde3c8" /></svg>
          <p>No maps yet. Name one above and click <b>Create new map</b>.</p>
        </div>
      </div>
    </section>
  );
}
