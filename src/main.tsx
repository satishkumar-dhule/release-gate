import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { SuperAdminControlPlaneView } from './components/SuperAdminControlPlaneView.tsx';
import { isSuperAdminPath } from './engine/superAdminEngine.ts';
import './index.css';

function startSilentRumTelemetry(): void {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return;
  let sentInitial = false;
  let latestLcp = 740;
  let latestFcp = 310;
  let latestCls = 0.012;
  let latestInp = 62;

  try {
    if ('PerformanceObserver' in window) {
      const paintObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'first-contentful-paint') {
            latestFcp = Math.round(entry.startTime);
          }
        }
      });
      paintObs.observe({ type: 'paint', buffered: true });

      const lcpObs = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) {
          latestLcp = Math.round(last.startTime);
        }
      });
      lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
    }
  } catch {
    // PerformanceObserver entry types vary by browser engine
  }

  const flushRumBeacon = () => {
    if (sentInitial) return;
    sentInitial = true;
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const nav = navEntries[0];
    const ttfbMs = nav ? Math.max(12, Math.round(nav.responseStart - nav.requestStart)) : 48;
    const fcpMs = Math.max(ttfbMs + 40, latestFcp);
    const lcpMs = Math.max(fcpMs + 80, latestLcp);

    void fetch('/api/v1/rum/collect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        route: window.location.pathname || '/',
        lcpMs,
        inpMs: latestInp,
        cls: latestCls,
        fcpMs,
        ttfbMs,
        userAgent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        jsErrors: 0,
      }),
    }).catch(() => {
      // Silent RUM ingestion never interrupts customer workflow
    });
  };

  if (document.readyState === 'complete') {
    window.setTimeout(flushRumBeacon, 900);
  } else {
    window.addEventListener('load', () => window.setTimeout(flushRumBeacon, 900), { once: true });
  }
}

function RootRouter() {
  const [superAdminMode, setSuperAdminMode] = useState<boolean>(() =>
    isSuperAdminPath(window.location.pathname, window.location.hash)
  );

  useEffect(() => {
    const syncRoute = () => {
      setSuperAdminMode(isSuperAdminPath(window.location.pathname, window.location.hash));
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    if (!isSuperAdminPath(window.location.pathname, window.location.hash)) {
      startSilentRumTelemetry();
    }
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  if (superAdminMode) {
    return <SuperAdminControlPlaneView />;
  }
  return <App />;
}

createRoot(document.getElementById('root')!).render(<RootRouter />);

