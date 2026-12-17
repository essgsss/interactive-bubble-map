/** In-place label editor shown over a circle on double-click, and the “+” handle that adds a child to the selected circle. */
export default function LabelEditor() {
  return (
    <>
      <textarea id="ed" rows={2} hidden aria-label="Edit label"></textarea>
      <button id="addH" className="addh" hidden aria-label="Add a child topic here" title="Add a child topic">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </>
  );
}
