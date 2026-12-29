import '@fontsource-variable/overpass';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { storeApp } from './install.ts';

createRoot(document.getElementById('root')!).render(<App />);
storeApp();
