/** Upper-left navigation in Explore mode: Back, Main topics and the path trail. */
export default function ExploreNav() {
  return (
    <nav id="xnav" className="float explore-only" aria-label="Map navigation">
        <button className="btn" id="xBack" title="Back to the previous level (Esc)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 6l-6 6 6 6" /></svg>Back</button>
        <button className="btn" id="xHome" title="Return to the main topics (Home)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><circle cx="4.8" cy="6" r="2" /><circle cx="19.2" cy="6" r="2" /><circle cx="5" cy="18" r="2" /><circle cx="19" cy="18" r="2" /></svg>Main topics</button>
        <div id="trail" aria-label="Navigation path"></div>
      </nav>
  );
}
