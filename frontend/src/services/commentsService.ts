// pt-BR: Serviço de comentários integrando com rotas do backend.
// en-US: Comments service integrating with backend routes.

import { GenericApiService } from './GenericApiService';

export type CommentStatus = 'pending' | 'approved' | 'rejected';
// pt-BR: Status com suporte a "all" para retornar todos os estados.
// en-US: Status supporting "all" to return all states.
export type CommentStatusWithAll = CommentStatus | 'all';

export interface CreateCommentPayload {
  // pt-BR: Tipo do alvo do comentário ('course' ou 'activity')
  // en-US: Comment target type ('course' or 'activity')
  target_type: 'course' | 'activity';
  // pt-BR: ID do alvo do comentário
  // en-US: Target entity ID
  target_id: number | string;
  // pt-BR: Texto do comentário
  // en-US: Comment body text
  body: string;
  // pt-BR: Avaliação opcional (1-5)
  // en-US: Optional rating (1-5)
  rating?: number | null;
  // pt-BR: Comentário pai para respostas
  // en-US: Parent comment id for replies
  parent_id?: number | null;
  // pt-BR: Metadados adicionais
  // en-US: Additional metadata
  meta?: Record<string, any> | null;
}

class CommentsService extends GenericApiService {
  /**
   * listForCourse
   * pt-BR: Lista comentários aprovados de um curso (sem duplicar prefixo de versão).
   * en-US: Lists approved comments for a course (avoids duplicating API version prefix).
   */
  listForCourse(courseId: number | string) {
    return this.customGet(`/courses/${courseId}/comments`);
  }

  /**
   * listForActivity
   * pt-BR: Lista comentários aprovados de uma atividade (sem duplicar prefixo de versão).
   * en-US: Lists approved comments for an activity (avoids duplicating API version prefix).
   */
  listForActivity(activityId: number | string) {
    return this.customGet(`/activities/${activityId}/comments`);
  }

  /**
   * createComment
   * pt-BR: Cria novo comentário (status inicial: pending) no endpoint correto.
   * en-US: Creates a new comment (initial status: pending) on the correct endpoint.
   */
  createComment(payload: CreateCommentPayload) {
    return this.customPost(`/comments`, payload);
  }

  /**
   * adminList
   * pt-BR: Lista comentários para moderação (admin) com paginação/filtros.
   * en-US: Lists comments for moderation (admin) with pagination/filters.
   */
  adminList(status?: CommentStatus, page?: number, perPage?: number, userId?: string | number, commentableType?: string, commentableId?: string | number) {
    const params = new URLSearchParams();
    if (status) params.set('status', String(status));
    if (page && page > 0) params.set('page', String(page));
    if (perPage && perPage > 0) params.set('per_page', String(perPage));
    if (userId) params.set('user_id', String(userId));
    if (commentableType) params.set('commentable_type', commentableType);
    if (commentableId) params.set('commentable_id', String(commentableId));
    const qs = params.toString();
    return this.customGet(`/admin/comments${qs ? `?${qs}` : ''}`);
  }

  /**
   * replies
   * pt-BR: Lista respostas de um comentário pai com paginação e filtro de status.
   *        Endpoint: GET `/comments/{id}/replies`.
   * en-US: Lists replies for a parent comment with pagination and status filter.
   *        Endpoint: GET `/comments/{id}/replies`.
   */
  replies(parentId: number | string, status?: CommentStatusWithAll, page?: number, perPage?: number) {
    const params = new URLSearchParams();
    if (status) params.set('status', String(status));
    if (page && page > 0) params.set('page', String(page));
    if (perPage && perPage > 0) params.set('per_page', String(perPage));
    const qs = params.toString();
    return this.customGet(`/comments/${parentId}/replies${qs ? `?${qs}` : ''}`);
  }

  /**
   * adminApprove
   * pt-BR: Aprova comentário.
   * en-US: Approves comment.
   */
  adminApprove(id: number | string) {
    return this.customPost(`/admin/comments/${id}/approve`, {});
  }

  /**
   * adminReject
   * pt-BR: Rejeita comentário.
   * en-US: Rejects comment.
   */
  adminReject(id: number | string) {
    return this.customPost(`/admin/comments/${id}/reject`, {});
  }

  /**
   * adminDelete
   * pt-BR: Exclui comentário.
   * en-US: Deletes comment.
   */
  adminDelete(id: number | string) {
    return this.customDelete(`/admin/comments/${id}`);
  }

  /**
   * adminReply
   * pt-BR: Publica uma resposta do moderador para um comentário.
   * en-US: Posts a moderator reply to a comment.
   */
  adminReply(id: number | string, body: string) {
    return this.customPost(`/admin/comments/${id}/reply`, { body });
  }

  /**
   * getModerationSettings
   * pt-BR: Obtém configurações de moderação automática/IA e provedores disponíveis.
   */
  getModerationSettings() {
    return this.customGet(`/admin/comments/moderation-settings`);
  }

  /**
   * saveModerationSettings
   * pt-BR: Salva configurações de moderação automática/IA.
   */
  saveModerationSettings(payload: {
    enabled: boolean;
    mode: 'auto_approve_safe' | 'auto_approve_and_reply' | 'auto_approve_all';
    provider?: string;
    model?: string;
    auto_reply_praise?: boolean;
    auto_reply_questions?: boolean;
    custom_instructions?: string;
  }) {
    return this.customPut(`/admin/comments/moderation-settings`, payload);
  }

  /**
   * aiTriagePending
   * pt-BR: Executa triagem automática (IA ou heurística) nos comentários pendentes.
   */
  aiTriagePending(limit: number = 20) {
    return this.customPost(`/admin/comments/ai-triage-pending`, { limit });
  }

  /**
   * bulkApprovePending
   * pt-BR: Aprova todos os comentários pendentes (ou IDs específicos) em lote.
   */
  bulkApprovePending(ids?: Array<number | string>) {
    return this.customPost(`/admin/comments/bulk-approve-pending`, ids && ids.length > 0 ? { ids } : {});
  }
}

// pt-BR: Instancia com endpoint base vazio para evitar duplicar prefixos.
// en-US: Instantiate with empty base endpoint to avoid duplicating prefixes.
const commentsService = new CommentsService('');
export default commentsService;