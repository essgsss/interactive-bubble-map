/** Legend, hint bar, zoom controls and toast notifications. */
export default function CanvasOverlays() {
  return (
    <>
    <div id="legend" className="float">
        <span id="lgLevels" className="lgl"><span><i style={{background: '#2563eb'}}></i>Main</span><span><i style={{background: '#8b93a1'}}></i>Secondary</span><span><i style={{background: '#f08a24'}}></i>Supporting</span></span>
        <span><svg width="26" height="8"><path d="M1 4h20" stroke="#aeb6c3" strokeWidth="2" /><path d="M19 1l5 3-5 3z" fill="#aeb6c3" /></svg>Parent → child</span>
        <span><svg width="24" height="8"><path d="M1 4h22" stroke="#aeb6c3" strokeWidth="1.6" strokeDasharray="4 3" /></svg>Association</span>
      </div>
      <div id="hint" className="float" aria-live="polite"></div>
      <div id="zoom" className="float">
        <button id="zOut" aria-label="Zoom out">−</button>
        <button id="zPct" title="Reset to 100%">100%</button>
        <button id="zIn" aria-label="Zoom in">+</button>
        <button id="zFit" aria-label="Fit to screen" title="Fit to screen (F)"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{verticalAlign: '-3px'}}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg></button>
      </div>
      <div id="toast" role="status" aria-live="polite"></div>
    </>
  );
}
