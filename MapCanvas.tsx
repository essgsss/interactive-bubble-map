/** The SVG canvas. Nodes, connections and reference layers are drawn into #R and #L by the map engine. */
export default function MapCanvas() {
  return (
    <svg id="cv" aria-label="Bubble map canvas" role="application">
        <defs id="defs"></defs>
        <g id="world"><g id="R"></g><g id="L"></g>
          <line id="cline" visibility="hidden" stroke="#f08a24" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <rect id="mq" visibility="hidden" fill="rgba(37,99,235,.07)" stroke="#2563eb" strokeWidth="1" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        </g>
      </svg>
  );
}
