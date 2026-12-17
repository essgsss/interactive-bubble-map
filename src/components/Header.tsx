/** Top toolbar: app name, editable title, Add Node, Connect, connection type, Undo/Redo, Import, Export, Edit/Explore toggle. */
export default function Header() {
  return (
    <header id="top">
      <div className="brand" aria-label="Interactive Bubble Map">
        <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="13" cy="15" r="9" fill="#2563eb" /><circle cx="24.5" cy="9" r="5" fill="#8b93a1" /><circle cx="24" cy="23.5" r="5.5" fill="#f08a24" /></svg>
        <span>Interactive Bubble Map</span>
      </div>
      <button className="btn owner-only" id="bHome" title="All your maps"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round"><rect x="4" y="4" width="7" height="7" rx="1.6" /><rect x="13" y="4" width="7" height="7" rx="1.6" /><rect x="4" y="13" width="7" height="7" rx="1.6" /><rect x="13" y="13" width="7" height="7" rx="1.6" /></svg><span className="t">My maps</span></button>
      <div className="div"></div>
      <input id="title" aria-label="Map title" spellCheck="false" autoComplete="off" />
      <div className="sp"></div>
      <div className="grp edit-only">
        <button className="btn pri" id="bAdd" title="Add a node (adds a child when one circle is selected)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" /></svg><span className="t">Add Node</span></button>
        <button className="btn" id="bConnect" aria-pressed="false" title="Connect two circles (C)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="6" cy="17.5" r="3" /><circle cx="18" cy="6.5" r="3" /><path d="M8.3 15.3l7.4-6.6" /></svg><span className="t">Connect</span></button>
        <div className="seg" id="linkSeg" role="group" aria-label="Connection type">
          <button data-t="hier" className="on" title="Hierarchical: parent → child"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 12h15" /><path d="M15 8l4 4-4 4" /></svg><span className="t">Hierarchical</span></button>
          <button data-t="assoc" title="Associative: related concepts"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 3"><path d="M3 12h18" /></svg><span className="t">Associative</span></button>
        </div>
      </div>
      <div className="grp edit-only">
        <button className="btn ic" id="bUndo" aria-label="Undo" title="Undo (Ctrl+Z)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg></button>
        <button className="btn ic" id="bRedo" aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg></button>
      </div>
      <div className="dd edit-only">
        <button className="btn" id="bColors" aria-haspopup="true" aria-expanded="false" title="Hierarchy colours"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-.9.7-1.5 1.7-1.5h2.1a3.9 3.9 0 0 0 3.9-3.9c0-4.2-3.8-7.3-8.5-7.3z" /><circle cx="7.6" cy="11.2" r="1.2" /><circle cx="10.4" cy="7.3" r="1.2" /><circle cx="15.2" cy="7.6" r="1.2" /></svg><span className="t">Colours</span></button>
        <div className="menu colmenu" id="colMenu" hidden role="dialog" aria-label="Hierarchy colours">
          <div className="cm-h"><b>Hierarchy colours</b><small>Circles use their level’s colour unless you give them their own. Deeper levels use the last colour.</small></div>
          <div id="cmLevels"></div>
          <button className="link" id="cmAdd">+ Add level</button>
          <div className="cm-sub">Palettes</div>
          <div id="cmPalettes"></div>
          <hr />
          <button className="cm-reset" id="cmReset">Reset to default colours</button>
        </div>
      </div>
      <div className="grp">
        <button className="btn edit-only" id="bImport" title="Import a Miro export, CSV or map file"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5" /><path d="M5 19.5h14" /></svg><span className="t">Import</span></button>
        <div className="dd">
          <button className="btn" id="bExport" aria-haspopup="true" aria-expanded="false" title="Export or download a copy (ZIP, PNG, SVG, JSON)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" /><path d="M5 19.5h14" /></svg><span className="t">Export</span></button>
          <div className="menu" id="exMenu" hidden>
            <button data-x="zip">Project (ZIP)<small>Everything, with photos — import it on any device</small></button>
            <hr />
            <button data-x="png">PNG image<small>High-resolution picture of the map</small></button>
            <button data-x="svg">SVG vector<small>Scalable graphic for slides and print</small></button>
            <button data-x="json">Map data (JSON)<small>Single file, photos embedded</small></button>
            <hr />
            <button data-x="copy">Copy map data<small>As JSON text, photos embedded</small></button>
          </div>
        </div>
      </div>
      <button className="btn share owner-only" id="bShare" title="Share map: create a web link that opens this map read-only in Explore mode"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5.5" r="2.6" /><circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="18.5" r="2.6" /><path d="M8.3 10.8l7.4-4M8.3 13.2l7.4 4" /></svg><span className="t">Share map</span></button>
      <span className="ro-badge" id="roBadge" hidden>Read-only</span>
      <div className="seg" id="modeSeg" role="group" aria-label="Mode">
        <button data-m="edit" className="on"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>Edit</button>
        <button data-m="explore"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><circle cx="12" cy="12" r="3.2" /><circle cx="12" cy="12" r="8.5" /></svg>Explore</button>
      </div>
    </header>
  );
}
