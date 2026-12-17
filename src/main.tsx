import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import './styles/app.css';
import App from './App';

// StrictMode is intentionally not used: the map engine attaches its event
// listeners once, and StrictMode's double-mount in development would duplicate them.
createRoot(document.getElementById('root')!).render(<App />);
