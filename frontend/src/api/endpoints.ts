/** 类型化 API 端点：页面只依赖这一层，不直接拼 URL。 */
import { del, forgotPassword, get, loginRequest, patch, post, put, resetPassword, uploadForm } from './client';
import type {
  Analytics, Approval, AuditLog, CategoryNode, Connector, GraphData, JoinRequest, Member,
  DocumentVersion, MetricsOverview, PlatformSettings, PortalDocument, Skill, ToolSpec, UpdateRecord, User, Workflow, WorkflowDag, WorkflowRun,
} from '../types';

export const api = {
  health: () => get<{ status: string; database: string; embedding: string; llm: string }>('/api/health'),
  me: () => get<User>('/api/auth/me'),
  login: (email: string, password: string) => loginRequest(email, password),
  logout: () => post<{ ok: boolean }>('/api/auth/logout'),
  forgotPassword: (email: string) => forgotPassword(email),
  resetPassword: (email: string, code: string, newPassword: string) =>
    resetPassword(email, code, newPassword),

  // 成员与权限
  members: () => get<Member[]>('/api/portal/members'),
  createMember: (body: { name: string; email?: string; role: string; dept: string; scope: string }) =>
    post<Member>('/api/portal/members', body),
  updateMember: (id: string, body: Record<string, unknown>) =>
    patch<Member>(`/api/portal/members/${id}`, body),
  deleteMember: (id: string) => del<{ ok: boolean; name: string }>(`/api/portal/members/${id}`),
  requests: () => get<JoinRequest[]>('/api/portal/requests'),
  handleRequest: (id: string, decision: 'approve' | 'reject') =>
    post(`/api/portal/requests/${id}/handle`, { decision }),

  // 数据源与文档
  connectors: () => get<Connector[]>('/api/portal/connectors'),
  syncConnector: (id: string) => post(`/api/portal/connectors/${id}/sync`),
  documents: () => get<PortalDocument[]>('/api/portal/documents'),
  uploadDocument: (form: FormData) => uploadForm<PortalDocument>('/api/portal/documents/upload', form),
  originalUrl: (id: string) => `/api/portal/documents/${id}/original`,
  createDocument: (body: {
    title: string; category?: string; source_type?: string; owner?: string;
    visibility?: string; tags?: string[]; content?: string;
  }) => post<PortalDocument>('/api/portal/documents', body),
  updateDocument: (id: string, body: {
    title?: string; category?: string; owner?: string; visibility?: string;
    tags?: string[]; content?: string; source_type?: string;
  }) => patch<PortalDocument>(`/api/portal/documents/${id}`, body),
  deleteDocument: (id: string) => del<{ deleted: string; title: string }>(`/api/portal/documents/${id}`),
  documentVersions: (id: string) => get<DocumentVersion[]>(`/api/portal/documents/${id}/versions`),
  docStage: (id: string, action: 'upload' | 'submit' | 'publish') =>
    post<{ id: string; title: string; stage: string; version: string }>(
      `/api/portal/documents/${id}/stage`, { action }),
  updates: () => get<UpdateRecord[]>('/api/portal/updates'),

  // 检索与图谱
  graph: () => get<GraphData>('/api/portal/graph'),
  analytics: (period: '7d' | '30d' = '7d') => get<Analytics>(`/api/portal/analytics?period=${period}`),
  search: (kb_id: string, question: string) =>
    post('/api/kb/' + kb_id + '/search', { question }),
  kbs: () => get<{ id: string; name: string; source_type: string; doc_count: number }[]>('/api/kb'),

  // 系统设置与分类目录
  settings: () => get<PlatformSettings>('/api/portal/settings'),
  saveSettings: (body: Partial<PlatformSettings>) => put<PlatformSettings>('/api/portal/settings', body),
  categories: () => get<CategoryNode[]>('/api/portal/categories'),
  createCategory: (body: { name: string; parent_name?: string; owner?: string }) =>
    post<CategoryNode>('/api/portal/categories', body),
  updateCategory: (id: string, body: { name?: string; owner?: string; parent_name?: string }) =>
    patch<CategoryNode>(`/api/portal/categories/${id}`, body),
  deleteCategory: (id: string) => del<{ ok: boolean; name: string }>(`/api/portal/categories/${id}`),

  // 治理与审计
  audit: (limit = 200) => get<AuditLog[]>(`/api/audit?limit=${limit}`),
  auditStats: () => get<Record<string, number>>('/api/audit/stats'),
  metrics: () => get<MetricsOverview>('/api/metrics/overview'),

  // 工作流、审核、Skills、工具
  workflows: () => get<Workflow[]>('/api/workflows'),
  workflowRuns: () => get<WorkflowRun[]>('/api/workflows/runs'),
  createWorkflow: (body: { name: string; dag: WorkflowDag; cron?: string; enabled?: boolean }) =>
    post<Workflow>('/api/workflows', body),
  updateWorkflow: (id: string, body: {
    name?: string; enabled?: boolean; cron?: string; dag?: WorkflowDag;
    node_labels?: Record<string, string>;
  }) => patch<Workflow>(`/api/workflows/${id}`, body),
  deleteWorkflow: (id: string) => del<{ deleted: string }>(`/api/workflows/${id}`),
  runWorkflow: (id: string, autoApprove = false) =>
    post<WorkflowRun>(`/api/workflows/${id}/run?auto_approve=${autoApprove}`),
  stepWorkflow: (runId: string) => post<WorkflowRun>(`/api/workflows/runs/${runId}/step`),
  decideWorkflow: (runId: string, decision: 'approve' | 'reject') =>
    post(`/api/workflows/runs/${runId}/decide`, { decision }),
  resumeWorkflow: (runId: string, decision: 'approve' | 'reject') =>
    post<WorkflowRun>(`/api/workflows/runs/${runId}/resume`, { decision }),
  approvals: () => get<Approval[]>('/api/approvals'),
  decideApproval: (id: string, decision: 'approve' | 'reject') =>
    post(`/api/approvals/${id}/decide`, { decision }),
  skills: () => get<Skill[]>('/api/skills'),
  skillsSummary: () => get('/api/skills/summary'),
  createSkill: (body: { name: string; type?: string; description?: string; price_per_call?: number }) =>
    post<Skill>('/api/skills', body),
  toggleSkill: (id: string, enabled: boolean) => post(`/api/skills/${id}/toggle?enabled=${enabled}`),
  callSkill: (id: string) => post(`/api/skills/${id}/call`),
  tools: () => get<{ tools: ToolSpec[] }>('/api/tools'),
  callTool: (name: string, params: Record<string, unknown>, idempotency_key?: string) =>
    post('/api/tools/call', { name, params, idempotency_key }),
};
