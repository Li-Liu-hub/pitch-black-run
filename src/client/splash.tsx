import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DailyResponse } from '../shared/api.ts';
import { Entrance } from './components/Entrance.tsx';

import { fetchDaily, RequestError } from './game-api.ts';

export function Splash() {
  const [daily, setDaily] = useState<DailyResponse | null>(null);
  const [message, setMessage] = useState('Loading daily challenge…');
  useEffect(() => {
    let active = true;
    void fetchDaily().then(
      (data) => {
        if (active) setDaily(data);
      },
      (error: unknown) => {
        if (active)
          setMessage(
            error instanceof RequestError && error.status === 403
              ? error.message
              : 'Could not load the daily challenge. Try again later.'
          );
      }
    );
    return () => {
      active = false;
    };
  }, []);
  return (
    <main className="entry-shell entry-inline">
      {daily ? (
        <Entrance
          daily={daily}
          onEnter={(event) => requestExpandedMode(event.nativeEvent, 'game')}
        />
      ) : (
        <div className="cabinet load-panel">
          <p role="status">{message}</p>
        </div>
      )}
    </main>
  );
}

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <Splash />
    </StrictMode>
  );
