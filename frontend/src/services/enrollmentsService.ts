import { PaginatedResponse, ApiResponse, ApiDeleteResponse } from '@/types/index';
import { BaseApiService } from './BaseApiService';
import {
  EnrollmentRecord,
  CreateEnrollmentInput,
  UpdateEnrollmentInput,
  EnrollmentsListParams,
  BulkAccessValidityPayload,
  BulkAccessValidityResponse,
} from '@/types/enrollments';

/**
 * EnrollmentsService
 * pt-BR: Serviço para gerenciar matrículas (`/matriculas`).
 * en-US: Service to manage enrollments (`/matriculas`).
 */
class EnrollmentsService extends BaseApiService {
  /**
   * listEnrollments
   * pt-BR: Lista matrículas com paginação e filtros.
   * en-US: Lists enrollments with pagination and filters.
   */
  async listEnrollments(params?: EnrollmentsListParams): Promise<PaginatedResponse<EnrollmentRecord>> {
    /**
     * listEnrollments
     * pt-BR: Garante que o endpoint de listagem inclua `situacao=mat` por padrão,
     *        mesclando com quaisquer filtros/paginação fornecidos.
     * en-US: Ensures the listing endpoint includes `situacao=mat` by default,
     *        merging with any provided filters/pagination.
     */
    // Default to 'mat' only when no specific filter (situacao, situacao_id, funnel_id) is provided
    const hasSpecificFilter = Boolean(
      params && (
        params.situacao !== undefined ||
        (params as any).situacao_id !== undefined ||
        (params as any).funnel_id !== undefined
      )
    );
    const defaultParams = hasSpecificFilter ? {} : { situacao: 'mat' };
    const mergedParams: any = { ...defaultParams, ...(params || {}) };
    if (mergedParams.situacao === undefined || mergedParams.situacao === '' || mergedParams.situacao === 'all') {
      delete mergedParams.situacao;
    }
    const response = await this.get<any>('/matriculas', mergedParams);
    return this.normalizePaginatedResponse<EnrollmentRecord>(response);
  }

  /**
   * getEnrollment
   * pt-BR: Obtém matrícula por ID.
   * en-US: Fetch enrollment by ID.
   */
  async getEnrollment(id: string): Promise<EnrollmentRecord> {
    return this.get<EnrollmentRecord>(`/matriculas/${id}`);
  }

  /**
   * createEnrollment
   * pt-BR: Cria nova matrícula.
   * en-US: Creates a new enrollment.
   */
  async createEnrollment(payload: CreateEnrollmentInput): Promise<EnrollmentRecord> {
    const response = await this.post<any>('/matriculas', payload);
    return response?.data || response;
  }

  /**
   * updateEnrollment
   * pt-BR: Atualiza matrícula existente.
   * en-US: Updates an existing enrollment.
   */
  async updateEnrollment(id: string, payload: UpdateEnrollmentInput): Promise<EnrollmentRecord> {
    return this.put<EnrollmentRecord>(`/matriculas/${id}`, payload);
  }

  /**
   * deleteEnrollment
   * pt-BR: Exclui matrícula.
   * en-US: Deletes an enrollment.
   */
  async deleteEnrollment(id: string): Promise<ApiDeleteResponse> {
    return super.delete<ApiDeleteResponse>(`/matriculas/${id}`);
  }

  /**
   * generateEnrollmentFee
   * pt-BR: Gera a cobrança da taxa de matrícula.
   */
  /**
   * listTrashed
   * pt-BR: Lista matrículas na lixeira.
   * en-US: Lists trashed enrollments.
   */
  async listTrashed(params?: EnrollmentsListParams): Promise<PaginatedResponse<EnrollmentRecord>> {
    const response = await this.get<any>('/matriculas/trash', params);
    return this.normalizePaginatedResponse<EnrollmentRecord>(response);
  }

  /**
   * restoreEnrollment
   * pt-BR: Restaura matrícula da lixeira.
   * en-US: Restores an enrollment from trash.
   */
  async restoreEnrollment(id: string): Promise<any> {
    return this.put<any>(`/matriculas/${id}/restore`);
  }

  /**
   * forceDeleteEnrollment
   * pt-BR: Exclui permanentemente matrícula da lixeira.
   * en-US: Permanently deletes an enrollment from trash.
   */
  async forceDeleteEnrollment(id: string): Promise<any> {
    return super.delete<any>(`/matriculas/${id}/force`);
  }

  async generateEnrollmentFee(id: string): Promise<any> {
    return this.post<any>(`/matriculas/${id}/gerar-cobranca-matricula`, {});
  }

  /**
   * syncEnrollmentInvoices
   * pt-BR: Sincroniza/recalcula as parcelas e valores financeiros de uma matrícula usando Strategy Pattern,
   *        preservando faturas já pagas.
   */
  async syncEnrollmentInvoices(id: string, payload: any): Promise<any> {
    return this.post<any>(`/matriculas/${id}/sync-invoices`, payload);
  }

  /**
   * bulkUpdateAccessValidity
   * pt-BR: Atualiza a validade de acesso de múltiplas matrículas em lote.
   */
  async bulkUpdateAccessValidity(payload: BulkAccessValidityPayload): Promise<BulkAccessValidityResponse> {
    return this.post<BulkAccessValidityResponse>('/matriculas/bulk-access-validity', payload);
  }


  // Compat layer for useGenericApi
  async list(params?: EnrollmentsListParams): Promise<PaginatedResponse<EnrollmentRecord>> {
    return this.listEnrollments(params);
  }
  async getById(id: string): Promise<EnrollmentRecord> {
    return this.getEnrollment(id);
  }
  async create(data: CreateEnrollmentInput): Promise<EnrollmentRecord> {
    return this.createEnrollment(data);
  }
  async update(id: string, data: UpdateEnrollmentInput): Promise<EnrollmentRecord> {
    return this.updateEnrollment(id, data);
  }
  async delete(id: string): Promise<ApiDeleteResponse> {
    return this.deleteEnrollment(id);
  }
}

export const enrollmentsService = new EnrollmentsService();