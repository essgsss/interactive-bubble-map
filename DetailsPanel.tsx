/** Explore mode: collapsible details for the selected concept (title, description, photos, captions). */
export default function DetailsPanel() {
  return (
    <>
      <aside id="details" className="float" hidden aria-label="Concept details" aria-live="polite">
        <div className="dh">
          <div>
            <p id="dKicker" className="kick"></p>
            <h2 id="dTitle"></h2>
          </div>
          <button className="x" id="dCollapse" aria-label="Collapse details panel" title="Collapse">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        </div>
        <div id="dBody">
          <p id="dDesc"></p>
          <div id="dPhotos"></div>
          <div id="dEmpty" hidden>
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M20.5 16l-5-5-7.5 8" /></svg>
            <p id="dEmptyText"></p>
          </div>
        </div>
      </aside>
      <button id="dOpen" className="float" hidden aria-label="Show concept details">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
        Details
      </button>
      <div id="lightbox" className="ov" hidden role="dialog" aria-modal="true" aria-label="Photo viewer">
        <button className="x lbx" id="lbX" aria-label="Close photo">×</button>
        <button className="lbn" id="lbPrev" aria-label="Previous photo">‹</button>
        <figure><img id="lbImg" alt="" /><figcaption id="lbCap"></figcaption></figure>
        <button className="lbn" id="lbNext" aria-label="Next photo">›</button>
      </div>
    </>
  );
}
