/**
 * 统一 HTTP 客户端：
 * - JWT 自动注入；401 时清除 token 并派发未授权事件，由 AppContext 切回登录页
 * - 类型化请求方法、独立登录请求（不经过 rawFetch，避免无 token 循环）
 * - SSE 流式问答解析
 */
import type { ChatEvent, LoginResponse } from '../types';

const TOKEN_KEY = 'hub_token';
export const REMEMBER_KEY = 'hub_remember';
/** 401 时由 AppContext 监听，统一回到登录页。 */
export const UNAUTHORIZED_EVENT = 'hub:unauthorized';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

/** 免认证请求：登录 / 找回密码专用，失败不触发未授权事件。 */
async function authRequest<T>(path: string, body: unknown, fallback: string): Promise<T> {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    let message = `${fallback} (${resp.status})`;
    try {
      const data = await resp.json();
      message = typeof data.detail === 'string' ? data.detail : message;
    } catch {
      /* keep default */
    }
    throw new ApiError(resp.status, message);
  }
  return (await resp.json()) as T;
}

export interface ForgotPasswordResult {
  ok: boolean;
  message: string;
  demo_code: string | null;
  resend_after: number;
}

/** 登录请求：直接调用，不经过 rawFetch，登录失败不会触发未授权事件。 */
export const loginRequest = (email: string, password: string) =>
  authRequest<LoginResponse>('/api/auth/login', { email, password }, '登录失败');

export const forgotPassword = (email: string) =>
  authRequest<ForgotPasswordResult>('/api/auth/forgot-password', { email }, '获取验证码失败');

export const resetPassword = (email: string, code: string, newPassword: string) =>
  authRequest<{ ok: boolean; message: string }>(
    '/api/auth/reset-password', { email, code, new_password: newPassword }, '重置密码失败',
  );

async function rawFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const isForm = options.body instanceof FormData;
  const resp = await fetch(path, {
    ...options,
    headers: {
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (resp.status === 401) {
    clearToken();
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  return resp;
}

export async function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const resp = await rawFetch(path, options);
  if (!resp.ok) {
    let message = `请求失败 (${resp.status})`;
    try {
      const body = await resp.json();
      message = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail || body);
    } catch {
      /* keep default */
    }
    throw new ApiError(resp.status, message);
  }
  if (resp.status === 204) return undefined as T;
  return (await resp.json()) as T;
}

export const get = <T = unknown>(path: string) => api<T>(path);
export const post = <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
export const patch = <T = unknown>(path: string, body: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
export const put = <T = unknown>(path: string, body: unknown) =>
  api<T>(path, { method: 'PUT', body: JSON.stringify(body) });
export const del = <T = unknown>(path: string) => api<T>(path, { method: 'DELETE' });
export const uploadForm = <T = unknown>(path: string, form: FormData) =>
  api<T>(path, { method: 'POST', body: form });

/** 流式读取 /api/chat 的 SSE 事件，逐条回调。 */
export async function streamChat(
  question: string,
  kbId: string | undefined,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await rawFetch('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ question, kb_id: kbId }),
    signal,
  });
  if (!resp.ok || !resp.body) throw new ApiError(resp.status, '问答请求失败');

  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      const line = frame.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      try {
        onEvent(JSON.parse(line.slice(5).trim()) as ChatEvent);
      } catch {
        /* ignore malformed frame */
      }
    }
  }
}

/** 导出审计 CSV（带认证下载）。 */
export async function downloadAuditCsv(): Promise<void> {
  const resp = await rawFetch('/api/audit?limit=500');
  if (!resp.ok) throw new ApiError(resp.status, '导出失败');
  const rows = (await resp.json()) as Record<string, unknown>[];
  const header = ['时间', '操作人', '动作', '对象', '详情', '来源'];
  const lines = [header.join(',')].concat(
    rows.map((r) =>
      [r.created_at, r.actor, r.action, r.target, r.detail, r.source]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(','),
    ),
  );
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
