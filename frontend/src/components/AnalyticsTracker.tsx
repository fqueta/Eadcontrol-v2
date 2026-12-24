import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAnalytics } from '@/hooks/useAnalytics';

export const AnalyticsTracker = () => {
  const location = useLocation();
  const { trackEvent } = useAnalytics();
  const enteredAtRef = useRef<number>(Date.now());
  const activePathRef = useRef<string>(location.pathname);

  useEffect(() => {
    const currentPath = location.pathname;
    enteredAtRef.current = Date.now();
    activePathRef.current = currentPath;

    trackEvent('view', {
      event_name: 'page_view',
      url: window.location.href,
      page_path: currentPath,
      page_title: document.title,
    });

    const flushEngagement = () => {
      const durationSec = Math.round((Date.now() - enteredAtRef.current) / 1000);
      if (durationSec >= 5 && durationSec <= 1800) {
        trackEvent('engagement', {
          event_name: 'page_engagement',
          page_path: activePathRef.current,
          metadata: { duration_sec: durationSec },
        });
        enteredAtRef.current = Date.now();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushEngagement();
      } else if (document.visibilityState === 'visible') {
        enteredAtRef.current = Date.now();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushEngagement();
    };
  }, [location.pathname, location.search, trackEvent]);

  return null;
};
