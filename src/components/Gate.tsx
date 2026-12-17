/** Full-screen message for shared links (loading, revoked, invalid) and read-only visitors. */
export default function Gate() {
  return (
    <div id="gate" hidden role="alert" aria-live="assertive">
      <div className="gcard">
        <svg viewBox="0 0 32 32" width="40" height="40" aria-hidden="true"><circle cx="13" cy="15" r="9" fill="#2563eb" /><circle cx="24.5" cy="9" r="5" fill="#8b93a1" /><circle cx="24" cy="23.5" r="5.5" fill="#f08a24" /></svg>
        <div id="gSpin" className="spin"></div>
        <h2 id="gT">Opening shared map…</h2>
        <p id="gP"></p>
      </div>
    </div>
  );
}
