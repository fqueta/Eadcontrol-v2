import { useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { getApiUrl } from '@/lib/qlib';
import axios from 'axios';

const VISITOR_KEY = 'ead_visitor_id';
const SESSION_KEY = 'ead_session_id';
const SESSION_LAST_KEY = 'ead_session_last_at';
const SESSION_REF_KEY = 'ead_session_referrer';
const SESSION_UTM_KEY = 'ead_session_utms';
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function getVisitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = generateId('v');
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return generateId('v');
  }
}

function getSessionId(): string {
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem(SESSION_LAST_KEY) || 0);
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id || (last > 0 && now - last > SESSION_TIMEOUT_MS)) {
      id = generateId('s');
      sessionStorage.setItem(SESSION_KEY, id);
      // Nova sessão: recarrega referrer externo
      try {
        if (document.referrer && !document.referrer.includes(window.location.host)) {
          sessionStorage.setItem(SESSION_REF_KEY, document.referrer);
        } else {
          sessionStorage.removeItem(SESSION_REF_KEY);
        }
      } catch {
        // ignore
      }
    }
    sessionStorage.setItem(SESSION_LAST_KEY, String(now));
    return id;
  } catch {
    return generateId('s');
  }
}

function getSessionReferrer(): string | undefined {
  try {
    const stored = sessionStorage.getItem(SESSION_REF_KEY);
    if (stored) return stored;
    if (document.referrer && !document.referrer.includes(window.location.host)) {
      sessionStorage.setItem(SESSION_REF_KEY, document.referrer);
      return document.referrer;
    }
  } catch {
    // ignore
  }
  return undefined;
}

interface SessionUtms {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
}

function getSessionUtms(): SessionUtms {
  try {
    const params = new URLSearchParams(window.location.search);
    const current: SessionUtms = {};
    const keys: (keyof SessionUtms)[] = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
    ];
    let hasNew = false;
    keys.forEach((k) => {
      const val = params.get(k);
      if (val && val.trim() !== '') {
        current[k] = val.trim();
        hasNew = true;
      }
    });
    if (hasNew) {
      sessionStorage.setItem(SESSION_UTM_KEY, JSON.stringify(current));
      return current;
    }
    const stored = sessionStorage.getItem(SESSION_UTM_KEY);
    if (stored) {
      return JSON.parse(stored) as SessionUtms;
    }
  } catch {
    // ignore
  }
  return {};
}

export const useAnalytics = () => {
  const { user } = useAuth();

  const trackEvent = useCallback(async (
    eventType: 'view' | 'whatsapp_contact' | 'engagement' | 'conversion',
    data: {
      event_name?: string;
      url?: string;
      page_path?: string;
      page_title?: string;
      referrer?: string;
      resource_type?: string;
      resource_id?: number;
      metadata?: any;
      phone?: string;
    } = {}
  ) => {
    try {
      const utms = getSessionUtms();
      const payload = {
        event_type: eventType,
        event_name: data.event_name ?? (eventType === 'view' ? 'page_view' : eventType),
        url: data.url || window.location.href,
        page_path: data.page_path || window.location.pathname,
        page_title: data.page_title || document.title,
        referrer: data.referrer ?? getSessionReferrer(),
        visitor_id: getVisitorId(),
        session_id: getSessionId(),
        utm_source: utms.utm_source,
        utm_medium: utms.utm_medium,
        utm_campaign: utms.utm_campaign,
        utm_term: utms.utm_term,
        utm_content: utms.utm_content,
        user_id: user?.id ? String(user.id) : undefined,
        resource_type: data.resource_type,
        resource_id: data.resource_id,
        metadata: data.metadata,
        phone: data.phone,
      };

      const token = localStorage.getItem('auth_token');
      const apiUrl = getApiUrl();

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token && token !== 'null' && token !== 'undefined') {
        headers.Authorization = `Bearer ${token}`;
      }

      await axios.post(`${apiUrl}/tracking`, payload, { headers });
    } catch (error) {
      console.error('Failed to track event:', error);
    }
  }, [user]);

  return { trackEvent };
};
