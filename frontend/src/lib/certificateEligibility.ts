export interface CertificateConfigLike {
  mostrar_botao_certificado?: 's' | 'n' | string | null;
  certificado_requisito?: 'inicio' | 'percentual' | string | null;
  certificado_percentual?: number | string | null;
}

export interface CertificateEligibility {
  showButton: boolean;
  requirement: 'inicio' | 'percentual';
  requiredPercent: number;
  currentPercent: number;
  isEligible: boolean;
  remainingPercent: number;
}

/**
 * getCertificateEligibility
 * pt-BR: Centraliza a regra de exibição e liberação do certificado para o aluno,
 *        respeitando `mostrar_botao_certificado`, `certificado_requisito` e `certificado_percentual`.
 * en-US: Centralizes certificate button visibility and eligibility rules for students,
 *        respecting `mostrar_botao_certificado`, `certificado_requisito`, and `certificado_percentual`.
 */
export function getCertificateEligibility(
  courseConfig?: CertificateConfigLike | null,
  progressPercent?: number | string | null,
  isConcluded = false
): CertificateEligibility {
  const showButton = String(courseConfig?.mostrar_botao_certificado ?? 's').toLowerCase() !== 'n';
  const requirement: 'inicio' | 'percentual' =
    String(courseConfig?.certificado_requisito ?? 'percentual').toLowerCase() === 'inicio'
      ? 'inicio'
      : 'percentual';

  const rawPct = Number(courseConfig?.certificado_percentual ?? 100);
  const requiredPercent =
    Number.isFinite(rawPct) && rawPct > 0 ? Math.min(100, Math.max(0, rawPct)) : 100;

  const parsedCurrent = Number(progressPercent);
  const currentPercent = Number.isFinite(parsedCurrent)
    ? Math.min(100, Math.max(0, Math.round(parsedCurrent)))
    : 0;

  const isEligible =
    showButton &&
    (requirement === 'inicio' || Boolean(isConcluded) || currentPercent >= requiredPercent);

  const remainingPercent = Math.max(0, requiredPercent - currentPercent);

  return {
    showButton,
    requirement,
    requiredPercent,
    currentPercent,
    isEligible,
    remainingPercent,
  };
}
