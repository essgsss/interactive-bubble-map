/** Share Map: create, copy, update, regenerate and revoke a read-only Explore link. */
export default function ShareDialog() {
  return (
    <div id="share" className="ov" hidden>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="shT">
        <div className="ph"><h2 id="shT">Share map</h2><button className="x" id="shX" aria-label="Close">×</button></div>
        <p className="shpill" id="shPill" hidden></p>
        <p className="sub">A web link to this map. People open it in their browser — Chrome, Safari, Edge or Firefox — and explore it right away: no download, no file. They can’t edit anything.</p>
        <div id="shBusy" className="shbusy" hidden><div className="spin"></div><span id="shBusyT"></span></div>
        <div id="shNo" hidden><p className="shmsg" id="shNoT"></p></div>
        <div id="shOff" hidden>
          <ul className="shpts">
            <li>Opens straight into Explore mode, starting with the main topics.</li>
            <li>Read-only for recipients: editing is refused by the server, not just hidden.</li>
            <li>You decide when recipients see changes: click “Update shared map”.</li>
            <li>You can turn the link off at any time.</li>
          </ul>
          <p className="shmsg" id="shRevoked" hidden>The previous link has been turned off and no longer opens the map.</p>
          <div className="row"><button className="btn pri" id="shCreate">Create share link</button></div>
        </div>
        <div id="shOn" hidden>
          <label className="f">Read-only link
            <div className="shurl"><input id="shUrl" readOnly aria-label="Share link" /><button className="btn pri" id="shCopy">Copy link</button></div>
          </label>
          <p className="shstate" id="shState"></p>
          <div className="row"><button className="btn" id="shUpdate">Update shared map</button><button className="btn" id="shOpen">Open as recipient</button></div>
          <div className="shfoot">
            <button className="btn" id="shNew" title="Turn off this link and create a different one">New link</button>
            <button className="btn danger" id="shRevoke">Turn off link</button>
          </div>
          <p className="note" id="shWho"></p>
          <p className="note">The link works like a key: whoever has it can view the map. If it reaches the wrong people, use “New link” or “Turn off link”.</p>
        </div>
        <div id="shOthers" hidden>
          <div className="cm-sub">Other active links for this app</div>
          <p className="note">Created from another browser or device. You can turn them off here; copying them is only possible where they were created.</p>
          <ul id="shOtherList"></ul>
        </div>
        <p className="shmsg err" id="shErr" hidden></p>
      </div>
    </div>
  );
}
