import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { clearToken, getToken, REMEMBER_KEY, setToken, UNAUTHORIZED_EVENT } from '../api/client';
import { api } from '../api/endpoints';
import type { AuthStatus, PageKey, PlatformSettings, User } from '../types';

interface AppContextValue {
  page: PageKey;
  navigate: (page: PageKey) => void;
  toast: (message: string) => void;
  auditVersion: number;
  bumpAudit: () => void;
  authStatus: AuthStatus;
  login: (email: string, password: string, remember?: boolean) => Promise<void>;
  logout: () => void;
  user: User | null;
  settings: PlatformSettings | null;
  reloadSettings: () => void;
  pendingQuestion: string;
  askFromTopbar: (question: string) => void;
  clearPendingQuestion: () => void;
  focusCategory: string;
  setFocusCategory: (name: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const PAGE_TITLES: Record<PageKey, string> = {
  home: '首页', overview: '知识总览', docs: '文档中心', catalog: '分类目录',
  perm: '权限管理', search: '检索分析', updates: '更新记录', settings: '系统设置',
  chat: '知识问答', kg: '知识图谱', workflow: '工作流编排', review: '审核中心',
  skills: 'Skills 市场', dash: '数据看板', audit: '审计中心', blueprint: '三阶段交付蓝图',
};

export const NAV_GROUPS: { group: string; home: PageKey; pages: PageKey[] }[] = [
  { group: '工作台', home: 'home', pages: ['home', 'overview', 'dash'] },
  { group: '知识库', home: 'docs', pages: ['docs', 'catalog', 'updates', 'kg', 'search'] },
  { group: 'AI 能力', home: 'chat', pages: ['chat', 'skills'] },
  { group: '自动化', home: 'workflow', pages: ['workflow', 'review'] },
  { group: '治理', home: 'audit', pages: ['perm', 'settings', 'audit'] },
  { group: '交付蓝图', home: 'blueprint', pages: ['blueprint'] },
];

export function groupOf(page: PageKey) {
  return NAV_GROUPS.find((g) => g.pages.includes(page)) || NAV_GROUPS[0];
}

const VALID_PAGES = Object.keys(PAGE_TITLES) as PageKey[];
function pageFromHash(): PageKey {
  const hash = (typeof location !== 'undefined' ? location.hash.replace('#', '') : '') as PageKey;
  return VALID_PAGES.includes(hash) ? hash : 'home';
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [page, setPage] = useState<PageKey>(pageFromHash);
  const [toastMsg, setToastMsg] = useState('');
  const [auditVersion, setAuditVersion] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState('');
  const [focusCategory, setFocusCategory] = useState('');
  const timer = useRef<number | null>(null);

  const navigate = useCallback((next: PageKey) => {
    setPage(next);
    if (typeof location !== 'undefined') location.hash = next;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const toast = useCallback((message: string) => {
    setToastMsg(message);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(''), 2600);
  }, []);

  const bumpAudit = useCallback(() => setAuditVersion((v) => v + 1), []);
  const reloadSettings = useCallback(() => {
    api.settings().then(setSettings).catch(() => {});
  }, []);
  const askFromTopbar = useCallback((question: string) => {
    setPendingQuestion(question.trim());
    navigate('chat');
  }, [navigate]);
  const clearPendingQuestion = useCallback(() => setPendingQuestion(''), []);

  /** 登录：拿 token → 校验 /me → 切换为已认证；失败交由登录页展示错误。 */
  const login = useCallback(async (email: string, password: string, remember = true) => {
    const data = await api.login(email, password);
    setToken(data.access_token);
    if (remember) localStorage.setItem(REMEMBER_KEY, email.trim().toLowerCase());
    else localStorage.removeItem(REMEMBER_KEY);
    const u = await api.me();
    setUser(u);
    setAuthStatus('authenticated');
  }, []);

  const logout = useCallback(() => {
    // 先发退出请求写审计（此时 token 仍在），再清理本地状态
    api.logout().catch(() => { /* 离线时忽略，仍允许本地退出 */ });
    clearToken();
    setUser(null);
    setAuthStatus('guest');
  }, []);

  useEffect(() => {
    let alive = true;
    const onUnauthorized = () => {
      clearToken();
      setUser(null);
      setAuthStatus('guest');
      toast('登录已过期，请重新登录');
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);

    if (getToken()) {
      api.me()
        .then((u) => { if (alive) { setUser(u); setAuthStatus('authenticated'); } })
        .catch(() => { if (alive) { clearToken(); setAuthStatus('guest'); } });
    } else {
      setAuthStatus('guest');
    }
    return () => { alive = false; window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized); };
  }, [toast]);

  useEffect(() => {
    if (authStatus === 'authenticated') reloadSettings();
  }, [authStatus, reloadSettings]);

  useEffect(() => {
    document.title = authStatus === 'guest'
      ? '登录 · 企业 AI 知识中枢平台'
      : (settings?.platform_name || '企业 AI 知识中枢平台');
  }, [authStatus, settings?.platform_name]);

  return (
    <AppContext.Provider value={{
      page, navigate, toast, auditVersion, bumpAudit, authStatus, login, logout, user,
      settings, reloadSettings, pendingQuestion, askFromTopbar, clearPendingQuestion,
      focusCategory, setFocusCategory,
    }}>
      {children}
      <div className={`toast ${toastMsg ? 'show' : ''}`} id="toast">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M20 6L9 17l-5-5" />
        </svg>
        <span id="toastMsg">{toastMsg || '操作成功'}</span>
      </div>
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
