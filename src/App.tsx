import { useEffect } from 'react';
import Header from './components/Header';
import MapCanvas from './components/MapCanvas';
import ToolRail from './components/ToolRail';
import ExploreNav from './components/ExploreNav';
import PropertiesPanel from './components/PropertiesPanel';
import LabelEditor from './components/LabelEditor';
import CanvasOverlays from './components/CanvasOverlays';
import ImportDialog from './components/ImportDialog';
import DetailsPanel from './components/DetailsPanel';
import ShareDialog from './components/ShareDialog';
import Gate from './components/Gate';
import HomePage from './components/HomePage';
import { startBubbleMap } from './engine/bubbleMap';

/**
 * The interface is rendered once by React; the map engine then takes over the
 * canvas and controls (it updates them directly, so React never re-renders them).
 */
export default function App() {
  useEffect(() => { startBubbleMap(); }, []);
  return (
    <>
      <Header />
      <main id="stage" data-tool="select">
        <MapCanvas />
        <ToolRail />
        <ExploreNav />
        <PropertiesPanel />
        <LabelEditor />
        <CanvasOverlays />
        <DetailsPanel />
      </main>
      <ImportDialog />
      <HomePage />
      <ShareDialog />
      <Gate />
    </>
  );
}
