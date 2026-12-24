import React from 'react';
import { LoginPage } from './components/auth/LoginPage';
import { Layout } from './components/layout/Layout';
import { useApp } from './context/AppContext';
import { HomePage } from './pages/HomePage';
import { OverviewPage } from './pages/OverviewPage';
import { DocsPage } from './pages/DocsPage';
import { CatalogPage } from './pages/CatalogPage';
import { PermPage } from './pages/PermPage';
import { SearchPage } from './pages/SearchPage';
import { UpdatesPage } from './pages/UpdatesPage';
import { SettingsPage } from './pages/SettingsPage';
import { ChatPage } from './pages/ChatPage';
import { GraphPage } from './pages/GraphPage';
import { WorkflowPage } from './pages/WorkflowPage';
import { ReviewPage } from './pages/ReviewPage';
import { SkillsPage } from './pages/SkillsPage';
import { DashPage } from './pages/DashPage';
import { AuditPage } from './pages/AuditPage';
import { BlueprintPage } from './pages/BlueprintPage';

/** 页面注册表：新增页面只需在此登记，侧栏与顶部导航由 AppContext 统一驱动。 */
const PAGES: Record<string, React.ComponentType> = {
  home: HomePage, overview: OverviewPage, docs: DocsPage, catalog: CatalogPage,
  perm: PermPage, search: SearchPage, updates: UpdatesPage, settings: SettingsPage,
  chat: ChatPage, kg: GraphPage, workflow: WorkflowPage, review: ReviewPage,
  skills: SkillsPage, dash: DashPage, audit: AuditPage, blueprint: BlueprintPage,
};

/** 认证门禁：校验中显示过渡，未认证显示登录页，已认证才渲染 16 页工作台。 */
export const App: React.FC = () => {
  const { page, authStatus } = useApp();
  if (authStatus === 'checking') {
    return (
      <div className="auth-splash">
        <div className="brand-mark"><svg viewBox="0 0 24 24"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.3l6.5 3.6L12 11.5 5.5 7.9 12 4.3z" /></svg></div>
        <span>正在验证登录状态…</span>
      </div>
    );
  }
  if (authStatus === 'guest') return <LoginPage />;
  const Page = PAGES[page] || HomePage;
  return (
    <Layout>
      <Page />
    </Layout>
  );
};
