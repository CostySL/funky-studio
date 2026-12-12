import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Countdown, RecDot, RegionPicker } from './views/RecordingOverlays';
import './styles.css';
import { applySavedThemeEarly } from './theme';

applySavedThemeEarly();

// The recorder opens small see-through windows from this same page; the hash says which one.
const hash = window.location.hash.replace('#', '');
const overlay = hash === 'rec-region' ? <RegionPicker /> : hash === 'rec-countdown' ? <Countdown /> : hash === 'rec-dot' ? <RecDot /> : null;
if (overlay) document.documentElement.classList.add('overlay-page');

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {overlay ?? <App />}
  </React.StrictMode>,
);
