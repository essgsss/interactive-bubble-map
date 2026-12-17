/** Import dialog for Miro exports (PDF, SVG, PNG, JPG), CSV and Bubble Map JSON files. */
export default function ImportDialog() {
  return (
    <div id="imp" className="ov" hidden>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="impT">
        <div className="ph"><h2 id="impT">Import</h2><button className="x" id="impX" aria-label="Close">×</button></div>
        <p className="sub">Open a saved project, bring in a Miro board export, or a CSV list of concepts.</p>
        <div id="impMain">
          <label className="drop" id="drop">
            <input type="file" id="file" hidden accept=".zip,.json,.csv,.svg,.png,.jpg,.jpeg,.webp,.pdf,application/zip,application/x-zip-compressed,application/json,text/csv,image/svg+xml,image/png,image/jpeg,application/pdf" />
            <b>Drop a file here, or click to choose</b>
            <span>Project ZIP · PDF · SVG · PNG · JPG · CSV · JSON</span>
          </label>
          <ul className="fmt">
            <li><b>Project ZIP</b><span>A complete project exported from this app — concepts, connections, colours, descriptions, photos and captions. It replaces the current map; Undo brings the old one back.</span></li>
            <li><b>CSV</b><span>Every row becomes an editable circle. Columns named <i>label</i>, <i>parent</i>, <i>colour</i>, <i>size</i>, <i>x</i> and <i>y</i> are used when present; parents become hierarchical links.</span></li>
            <li><b>SVG</b><span>Shown as a reference layer. Circles, text labels and straight lines inside it can then be converted into editable nodes — other shapes stay picture-only.</span></li>
            <li><b>PNG · JPG · PDF</b><span>Shown as a reference layer on the canvas. These are pictures: nothing is converted, so trace the map over them with new circles.</span></li>
            <li><b>JSON</b><span>Map data exported from this app (also older versions). It replaces the current map; Undo brings the old one back.</span></li>
          </ul>
          <div className="foot">Live Miro API sync is not part of this prototype. <span className="sp"></span><button className="link" id="impSample">Restore sample map</button>·<button className="link" id="impBlank">Start blank map</button></div>
        </div>
        <div id="impStatus" hidden></div>
        <div id="impSvg" hidden>
          <p id="svgMsg"></p>
          <div className="row"><button className="btn pri" id="svgConv">Convert to editable nodes</button><button className="btn" id="svgKeep">Keep as reference only</button></div>
        </div>
      </div>
    </div>
  );
}
