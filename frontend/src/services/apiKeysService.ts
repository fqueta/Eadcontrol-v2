import { BaseApiService } from './BaseApiService';
import type {
  ApiKeyMutationResponse,
  ApiKeyScopesResponse,
  ApiKeysListResponse,
  CreateApiKeyPayload,
  CreateApiKeyResponse,
  ExternalRequestResult,
  OpenApiMethod,
  OpenApiSpec,
  UpdateApiKeyPayload,
} from '@/types/apiKeys';

class ApiKeysService extends BaseApiService {
  constructor() {
    super();
  }

  public getBaseApiUrl(): string {
    return this.API_BASE_URL;
  }

  public getExternalBaseUrl(): string {
    return `${this.API_BASE_URL}/external`;
  }

  public getOpenApiSpecUrl(): string {
    return `${this.API_BASE_URL}/openapi.json`;
  }

  public getStandaloneDocsUrl(): string {
    return `${this.API_BASE_URL}/docs`;
  }

  public async list(params?: {
    search?: string;
    status?: string;
    page?: number;
    per_page?: number;
  }): Promise<ApiKeysListResponse> {
    return this.get<ApiKeysListResponse>('/api-keys', params);
  }

  public async getScopes(): Promise<ApiKeyScopesResponse> {
    return this.get<ApiKeyScopesResponse>('/api-keys/scopes');
  }

  public async create(payload: CreateApiKeyPayload): Promise<CreateApiKeyResponse> {
    return this.post<CreateApiKeyResponse>('/api-keys', payload);
  }

  public async update(id: number, payload: UpdateApiKeyPayload): Promise<ApiKeyMutationResponse> {
    return this.put<ApiKeyMutationResponse>(`/api-keys/${id}`, payload);
  }

  public async rotate(id: number): Promise<CreateApiKeyResponse> {
    return this.post<CreateApiKeyResponse>(`/api-keys/${id}/rotate`, {});
  }

  public async revoke(id: number): Promise<ApiKeyMutationResponse> {
    return this.post<ApiKeyMutationResponse>(`/api-keys/${id}/revoke`, {});
  }

  public async destroy(id: number): Promise<{ message: string }> {
    return this.delete<{ message: string }>(`/api-keys/${id}`);
  }

  public async getOpenApiSpec(): Promise<OpenApiSpec> {
    const response = await fetch(this.getOpenApiSpecUrl(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Falha ao carregar OpenAPI spec (HTTP ${response.status}).`);
    }
    return response.json();
  }

  /**
   * Executa uma requisição diretamente contra a API externa/pública usando apenas
   * X-API-Key (sem enviar o Bearer token da sessão do painel admin).
   */
  public async executeExternalRequest(params: {
    method: OpenApiMethod;
    path: string;
    apiKey?: string;
    queryParams?: Record<string, string>;
    body?: string;
  }): Promise<ExternalRequestResult> {
    const { method, path, apiKey, queryParams, body } = params;
    const url = this.buildUrlWithParams(`${this.API_BASE_URL}${path}`, queryParams);
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    const trimmedKey = apiKey?.trim();
    if (trimmedKey) {
      headers['X-API-Key'] = trimmedKey;
    }

    const upperMethod = method.toUpperCase();
    const shouldSendBody = ['POST', 'PUT', 'PATCH'].includes(upperMethod) && Boolean(body?.trim());
    if (shouldSendBody) {
      headers['Content-Type'] = 'application/json';
    }

    const startedAt = performance.now();
    const response = await fetch(url, {
      method: upperMethod,
      headers,
      body: shouldSendBody ? body : undefined,
    });
    const durationMs = Math.round(performance.now() - startedAt);

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    let parsedBody: unknown;
    const text = await response.text();
    try {
      parsedBody = text ? JSON.parse(text) : null;
    } catch {
      parsedBody = text;
    }

    return {
      status: response.status,
      statusText: response.statusText,
      durationMs,
      headers: responseHeaders,
      body: parsedBody,
    };
  }
}

export const apiKeysService = new ApiKeysService();
