export type ApiKeyStatus = 'active' | 'inactive' | 'expired' | 'revoked';

export interface ApiKeyScope {
  code: string;
  label: string;
  description: string;
  group: string;
}

export interface ApiKeyPreset {
  id: string;
  label: string;
  description: string;
  scopes: string[];
}

export interface ApiKeyScopesResponse {
  scopes: ApiKeyScope[];
  groups: Record<string, ApiKeyScope[]>;
  presets: ApiKeyPreset[];
}

export interface ApiKeyItem {
  id: number;
  name: string;
  description: string | null;
  key_prefix: string;
  masked_key: string;
  scopes: string[];
  rate_limit_per_minute: number;
  allowed_ips: string[];
  active: boolean;
  computed_status: ApiKeyStatus;
  expires_at: string | null;
  last_used_at: string | null;
  last_used_ip: string | null;
  usage_count: number;
  revoked_at: string | null;
  created_by: string | null;
  creator_name: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ApiKeysSummary {
  total: number;
  active: number;
  inactive: number;
  expired: number;
  revoked: number;
  total_requests: number;
}

export interface ApiKeysListResponse {
  data: ApiKeyItem[];
  meta: {
    current_page: number;
    per_page: number;
    total: number;
    last_page: number;
  };
  summary: ApiKeysSummary;
}

export interface CreateApiKeyPayload {
  name: string;
  description?: string | null;
  scopes: string[];
  rate_limit_per_minute?: number;
  allowed_ips?: string[] | null;
  expires_at?: string | null;
}

export interface UpdateApiKeyPayload {
  name?: string;
  description?: string | null;
  scopes?: string[];
  rate_limit_per_minute?: number;
  allowed_ips?: string[] | null;
  expires_at?: string | null;
  active?: boolean;
}

export interface CreateApiKeyResponse {
  message: string;
  warning: string;
  plain_text_key: string;
  data: ApiKeyItem;
}

export interface ApiKeyMutationResponse {
  message: string;
  data: ApiKeyItem;
}

export interface OpenApiParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required?: boolean;
  description?: string;
  schema?: Record<string, unknown>;
}

export interface OpenApiMediaType {
  schema?: Record<string, unknown>;
  example?: unknown;
}

export interface OpenApiResponse {
  description: string;
  content?: Record<string, OpenApiMediaType>;
}

export interface OpenApiOperation {
  tags?: string[];
  summary?: string;
  description?: string;
  security?: Array<Record<string, string[]>>;
  'x-scope'?: string;
  parameters?: OpenApiParameter[];
  requestBody?: {
    required?: boolean;
    content?: Record<string, OpenApiMediaType>;
  };
  responses?: Record<string, OpenApiResponse>;
}

export type OpenApiMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

export type OpenApiPathItem = Partial<Record<OpenApiMethod, OpenApiOperation>>;

export interface OpenApiSpec {
  openapi: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string; description?: string }>;
  tags?: Array<{ name: string; description?: string }>;
  components?: {
    securitySchemes?: Record<string, Record<string, unknown>>;
    schemas?: Record<string, Record<string, unknown>>;
  };
  paths: Record<string, OpenApiPathItem>;
}

export interface ExternalRequestResult {
  status: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  body: unknown;
}
