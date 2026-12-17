/** Left toolbar (Edit mode): select, add circle, connect, delete, fit. */
export default function ToolRail() {
  return (
    <nav id="tools" className="edit-only" aria-label="Tools">
        <button data-tool="select" className="on" data-tip="Select & move (V)" aria-label="Select tool"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M6 4l12.5 7.2-5.6 1.4L10 18.2z" /></svg></button>
        <button data-tool="add" data-tip="Add circle — click the canvas (N)" aria-label="Add circle tool"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 8.5v7M8.5 12h7" /></svg></button>
        <button data-tool="connect" data-tip="Connect circles (C)" aria-label="Connect tool"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="6" cy="17.5" r="3" /><circle cx="18" cy="6.5" r="3" /><path d="M8.3 15.3l7.4-6.6" /></svg></button>
        <hr />
        <button id="tDel" data-tip="Delete selected (Del)" aria-label="Delete selected"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 7h15M10 7V4.8h4V7M6.8 7l1 12.2h8.4l1-12.2M10.3 10.5v5.5M13.7 10.5v5.5" /></svg></button>
        <button id="tFit" data-tip="Fit map to screen (F)" aria-label="Fit map to screen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg></button>
      </nav>
  );
}
