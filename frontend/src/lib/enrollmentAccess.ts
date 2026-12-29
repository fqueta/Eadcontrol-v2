/**
 * enrollmentAccess
 * pt-BR: Helpers de validade de acesso de matrícula no fuso local (expira às 23:59 da data).
 * en-US: Enrollment access validity helpers in local timezone (expires at 23:59 of the date).
 */

export type AccessValidityStatus = 'lifetime' | 'active' | 'expiring_soon' | 'expired';

export interface AccessValidityState {
  status: AccessValidityStatus;
  formattedDate: string | null;
  isoDate: string | null;
  daysRemaining: number | null;
}

export interface AccessExpiredErrorInfo {
  isExpired: boolean;
  validadeAcesso?: string | null;
  message?: string;
}

export function extractIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function parseAccessDate(raw?: string | null): Date | null {
  const iso = extractIsoDate(raw);
  if (!iso) return null;
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, 23, 59, 59, 999);
}

export function formatIsoDateBR(isoDate?: string | null): string | null {
  const iso = extractIsoDate(isoDate);
  if (!iso) return null;
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

export function getAccessValidityState(raw?: string | null, nowDate: Date = new Date()): AccessValidityState {
  const isoDate = extractIsoDate(raw);
  if (!isoDate) {
    return {
      status: 'lifetime',
      formattedDate: null,
      isoDate: null,
      daysRemaining: null,
    };
  }

  const endOfDay = parseAccessDate(isoDate);
  const formattedDate = formatIsoDateBR(isoDate);
  if (!endOfDay) {
    return {
      status: 'lifetime',
      formattedDate: null,
      isoDate: null,
      daysRemaining: null,
    };
  }

  if (endOfDay.getTime() < nowDate.getTime()) {
    const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    const startOfTarget = new Date(endOfDay.getFullYear(), endOfDay.getMonth(), endOfDay.getDate());
    const diffDays = Math.round((startOfTarget.getTime() - startOfToday.getTime()) / (24 * 60 * 60 * 1000));
    return {
      status: 'expired',
      formattedDate,
      isoDate,
      daysRemaining: diffDays,
    };
  }

  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const startOfTarget = new Date(endOfDay.getFullYear(), endOfDay.getMonth(), endOfDay.getDate());
  const daysRemaining = Math.round((startOfTarget.getTime() - startOfToday.getTime()) / (24 * 60 * 60 * 1000));

  return {
    status: daysRemaining <= 30 ? 'expiring_soon' : 'active',
    formattedDate,
    isoDate,
    daysRemaining,
  };
}

export function extractAccessExpiredError(err: any): AccessExpiredErrorInfo {
  const status = Number(err?.status ?? err?.response?.status ?? 0);
  const body = err?.body ?? err?.data ?? err?.response?.data ?? {};
  const code = String(body?.code ?? '').trim();

  if (status === 403 && code === 'access_expired') {
    return {
      isExpired: true,
      validadeAcesso: body?.validade_acesso ?? null,
      message: body?.message ?? undefined,
    };
  }

  return { isExpired: false };
}
