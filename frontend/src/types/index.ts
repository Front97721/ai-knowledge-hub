/** 领域模型：与后端 SQLAlchemy/Pydantic 契约一一对应。 */

export type PageKey =
  | 'home' | 'overview' | 'docs' | 'catalog' | 'perm' | 'search' | 'updates' | 'settings'
  | 'chat' | 'kg' | 'workflow' | 'review' | 'skills' | 'dash' | 'audit' | 'blueprint';

export type Role = 'admin' | 'edit' | 'view' | 'external';
export type AuditSource = 'perm' | 'review' | 'flow' | 'doc' | 'system' | 'tool';
export type DocStage = 'published' | 'draft' | 'pending' | 'active';

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

/** POST /api/auth/login 响应，对应后端 TokenResponse。 */
export interface LoginResponse {
  access_token: string;
  token_type: string;
  role: string;
  name: string;
}

export type AuthStatus = 'checking' | 'authenticated' | 'guest';

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  dept: string;
  scope: string;
  initial: string;
  color: string;
}

export interface JoinRequest {
  id: string;
  name: string;
  email: string;
  role: string;
  roleKey: Role;
  scope: string;
  time: string;
}

export interface Connector {
  id: string;
  name: string;
  description: string;
  direction: string;
  status: string;
  scope: string;
  last_sync: string;
}

export interface PortalDocument {
  id: string;
  title: string;
  source_type: string;
  category?: string;
  owner?: string;
  visibility?: string;
  tags?: string[];
  content?: string;
  chunk_count?: number;
  active_chunks?: number;
  original_filename?: string;
  stage: DocStage;
  version: string;
  updated_at: string;
}

export interface DocumentVersion {
  id: number;
  action: string;
  actor: string;
  detail: string;
  version: number;
  stage: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: string;
}

export interface AuditLog {
  id: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
  source: AuditSource;
  created_at: string;
  before?: Record<string, unknown> | string;
  after?: Record<string, unknown> | string;
}

export interface Analytics {
  daily: { label: string; count: number; cache: number }[];
  intents: { label: string; value: number }[];
  hot_docs: { title: string; count: number }[];
  chats: number;
  doc_count: number;
  chunk_count: number;
  tool_calls: number;
  audit_total: number;
  cost: { label: string; amount: number }[];
  search_sources: { label: string; count: number; pct: number }[];
  zero_queries: { question: string; tag: string; count: number; hint: string }[];
  hot_queries: { question: string; count: number }[];
  categories: { id: string; name: string; parent_name: string; owner: string; count: number; share: number }[];
  tags: { label: string; count: number }[];
  dept_coverage: { label: string; doc_count: number; coverage: number }[];
  deltas: { chats: string; cache: string; docs: string; tools: string };
}

export interface PlatformSettings {
  platform_name: string;
  org_name: string;
  default_language: string;
  default_visibility: string;
  llm_model: string;
  embedding_model: string;
  rerank_model: string;
  updated_at: string;
}

export interface CategoryNode {
  id: string;
  name: string;
  parent_name: string;
  owner: string;
  count: number;
}

export interface MetricsOverview {
  chats: number;
  tool_calls: number;
  approvals_pending: number;
  documents: number;
  audit_by_source: Record<string, number>;
  skills: Record<string, unknown>;
}

export interface GraphData {
  nodes: { id: string; name: string; type: string; depth: number }[];
  edges: { from: string; to: string }[];
  chunk_count: number;
  doc_count: number;
}

export interface Skill {
  id: string;
  name: string;
  type: string;
  description: string;
  price_per_call: number;
  enabled: boolean;
  call_count: number;
  revenue?: number;
}

export interface Approval {
  id: string;
  title: string;
  status: string;
  [key: string]: unknown;
}

export interface WorkflowNode {
  id: string;
  label: string;
  type: string;
  x?: number;
  y?: number;
  config?: { source?: string; scope?: string; retry?: number; timeout?: number };
}

export interface WorkflowDag {
  nodes: WorkflowNode[];
  edges: { from: string; to: string }[];
}

export interface Workflow {
  id: string;
  name: string;
  order?: string[];
  enabled?: boolean;
  cron?: string;
  nodes?: number;
  dag?: WorkflowDag;
}

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  status: string;
  current_node: string;
  idempotency_key: string;
  node_states?: {
    order?: string[];
    completed?: string[];
    waiting_node?: string;
    logs?: { node: string; label: string; status: string; config?: Record<string, unknown>; at: string }[];
  };
}

export interface ChatReference {
  title: string;
  section: string;
  score: number;
  [key: string]: unknown;
}

export interface ChatEvent {
  delta?: string;
  refs?: ChatReference[];
  stats?: { chunks: number; used: number; latency_ms: number; kb_id: string };
  event?: string;
  usage?: { prompt_tokens: number; completion_tokens: number };
}

export interface UpdateRecord {
  action: string;
  target: string;
  detail: string;
  time: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  required_permission: string;
  timeout_ms: number;
}
