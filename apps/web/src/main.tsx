// Ulazna točka web aplikacije.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './stil.css';

const korijen = document.getElementById('korijen');
if (korijen)
  createRoot(korijen).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
