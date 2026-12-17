/** Contextual properties panel for a selected circle, connection or reference layer. */
export default function PropertiesPanel() {
  return (
    <aside id="panel" className="float" hidden aria-label="Properties">
        <div id="pN">
          <div className="ph"><b id="pTitle">Circle</b><button className="x" data-close="" aria-label="Close properties">×</button></div>
          <label className="f" id="pLabelWrap">Title<textarea id="pLabel" rows={2}></textarea></label>
          <div id="pContent">
            <label className="f">Description<textarea id="pDesc" rows={4} placeholder="What should people know about this concept? Shown in Explore mode."></textarea></label>
            <div className="f">Photos <span id="pPhotoCount"></span>
              <div id="pPhotos"></div>
              <label className="btn upl" id="pPhotoAdd">
                <input type="file" id="pPhotoIn" hidden multiple accept="image/jpeg,image/png,image/webp,image/gif" />
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M20.5 16l-5-5-7.5 8" /></svg>
                Add photos
              </label>
              <input type="file" id="pReplaceIn" hidden accept="image/jpeg,image/png,image/webp,image/gif" />
            </div>
          </div>
          <div className="f">Colour <span id="pColState" className="cstate"></span>
            <div className="sw" id="pSw"></div>
            <button className="link" id="pColReset" hidden>Reset to level colour</button>
          </div>
          <label className="f">Size <output id="pSizeV"></output><input type="range" id="pSize" min="20" max="160" step="1" /></label>
          <div className="row">
            <button className="btn" id="pAddChild" title="Add a connected child circle">Add child</button>
            <button className="btn" id="pDup" title="Duplicate (Ctrl+D)">Duplicate</button>
            <button className="btn danger" id="pDel" title="Delete (Del)">Delete</button>
          </div>
          <p className="note" id="pNote"></p>
        </div>
        <div id="pE">
          <div className="ph"><b>Connection</b><button className="x" data-close="" aria-label="Close properties">×</button></div>
          <p className="note" id="eInfo"></p>
          <div className="seg" id="eSeg"><button data-t="hier">Hierarchical</button><button data-t="assoc">Associative</button></div>
          <p className="note">Hierarchical links decide what opens when a concept is clicked in Explore mode.</p>
          <div className="row"><button className="btn" id="eRev">Reverse direction</button><button className="btn danger" id="eDel">Delete</button></div>
        </div>
        <div id="pR">
          <div className="ph"><b>Reference layer</b><button className="x" data-close="" aria-label="Close properties">×</button></div>
          <p className="note" id="rName"></p>
          <label className="f">Opacity <output id="rOpV"></output><input type="range" id="rOp" min="10" max="100" /></label>
          <label className="f">Scale <output id="rScV"></output><input type="range" id="rSc" min="10" max="400" /></label>
          <label className="chk"><input type="checkbox" id="rLock" />Lock in place while tracing</label>
          <p className="note">This is a picture of the board, not editable content. Trace over it with new circles, then delete it.</p>
          <div className="row"><button className="btn danger" id="rDel">Delete reference</button></div>
        </div>
      </aside>
  );
}
