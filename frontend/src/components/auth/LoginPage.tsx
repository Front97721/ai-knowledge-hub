import React, { useCallback, useEffect, useState } from 'react';
import { REMEMBER_KEY } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { ICONS, Icon } from '../common/Icon';
import { ForgotPasswordPage } from './ForgotPasswordPage';

const MAIL_ICON = '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 6l10 7 10-7"/>';
const LOCK_ICON = '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>';
const DEMO_PASSWORD = 'demo1234';

const DEMO_ACCOUNTS = [
  { email: 'admin@demo.com', label: '管理员', desc: '全部权限', tone: 'gold' },
  { email: 'editor@demo.com', label: '编辑者', desc: '内容与编排', tone: 'blue' },
  { email: 'viewer@demo.com', label: '查看者', desc: '只读访问', tone: 'purple' },
];

const FEATURES = [
  { icon: ICONS.search, title: '混合检索问答', desc: 'BM25 + 向量双路召回，RRF 融合，带引用流式回答' },
  { icon: ICONS.bolt, title: 'MCP 安全写库', desc: 'Schema 校验、RBAC 白名单、幂等键与人工审核中断' },
  { icon: ICONS.guard, title: '全链路可追溯', desc: '权限 / 审核 / 工作流 / 文档 / 工具五源统一审计' },
];

/** 登录页：真实调用 POST /api/auth/login，认证成功后由 AppContext 切回工作台。 */
export const LoginPage: React.FC = () => {
  const { login } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgot, setForgot] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(REMEMBER_KEY);
    if (saved) {
      setEmail(saved);
      setRemember(true);
    }
  }, []);

  const doLogin = useCallback(async (mail: string, pwd: string) => {
    if (loading) return;
    const normalized = mail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    if (!pwd) {
      setError('请输入密码');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await login(normalized, pwd, remember);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请重试');
    } finally {
      setLoading(false);
    }
  }, [login, remember, loading]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void doLogin(email, password);
  };

  const quickLogin = (mail: string) => {
    setEmail(mail);
    setPassword(DEMO_PASSWORD);
    void doLogin(mail, DEMO_PASSWORD);
  };

  return (
    <div className="auth-page">
      <section className="auth-brand">
        <div className="auth-brand-inner">
          <div className="auth-logo">
            <div className="brand-mark">
              <svg viewBox="0 0 24 24"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.3l6.5 3.6L12 11.5 5.5 7.9 12 4.3z" /></svg>
            </div>
            <div className="auth-logo-text">
              <b>企业 AI 知识中枢</b>
              <span>ENTERPRISE KNOWLEDGE HUB</span>
            </div>
          </div>

          <h1 className="auth-slogan">让企业知识<br /><em>可检索 · 可写入 · 可追溯</em></h1>
          <p className="auth-lead">
            把散落在飞书、Notion 与本地文件里的知识建成可检索的知识库，
            用 AI 安全地写入业务系统，并让每一步操作都有迹可循。
          </p>

          <div className="auth-feats">
            {FEATURES.map((f) => (
              <div className="auth-feat" key={f.title}>
                <div className="auth-feat-ico"><Icon paths={f.icon} size={16} /></div>
                <div><b>{f.title}</b><span>{f.desc}</span></div>
              </div>
            ))}
          </div>

          <div className="auth-brand-foot">
            FastAPI · SQLAlchemy · JWT/RBAC · Vite + React + TypeScript
            <br />16 页组件化工作台 / SSE 流式问答 / 五源统一审计
          </div>
        </div>
      </section>

      <section className="auth-side">
        {forgot ? (
          <ForgotPasswordPage
            initialEmail={email}
            onBack={() => setForgot(false)}
            onSuccess={(mail) => { setEmail(mail); setPassword(''); setError(''); setForgot(false); }}
          />
        ) : (
        <div className="auth-card">
          <div className="auth-kicker">ACCOUNT LOGIN</div>
          <h2>欢迎回来</h2>
          <p className="auth-sub">登录以进入企业 AI 知识中枢工作台</p>

          <form onSubmit={submit}>
            <label className="auth-label" htmlFor="authEmail">邮箱地址</label>
            <div className="auth-field">
              <Icon paths={MAIL_ICON} size={15} />
              <input
                id="authEmail" type="email" autoComplete="username" placeholder="name@company.com"
                value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }}
              />
            </div>

            <label className="auth-label" htmlFor="authPwd">密码</label>
            <div className="auth-field">
              <Icon paths={LOCK_ICON} size={15} />
              <input
                id="authPwd" type={showPwd ? 'text' : 'password'} autoComplete="current-password"
                placeholder="请输入登录密码" value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') submit(e); }}
              />
              <button type="button" className="auth-eye" onClick={() => setShowPwd((v) => !v)}>
                {showPwd ? '隐藏' : '显示'}
              </button>
            </div>

            <div className="auth-row">
              <label className="auth-check">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                记住邮箱
              </label>
              <button type="button" className="auth-link" onClick={() => { setError(''); setForgot(true); }}>
                忘记密码？
              </button>
            </div>

            {error && <div className="auth-error"><Icon paths={ICONS.help} size={14} />{error}</div>}

            <button className="auth-submit" type="submit" disabled={loading}>
              {loading ? '正在登录…' : '登录工作台'}
              {!loading && <Icon paths={ICONS.run} size={14} />}
            </button>
          </form>

          <div className="auth-demo">
            <div className="auth-demo-head"><span>演示账号</span><small>点击直登 · 密码 demo1234</small></div>
            <div className="auth-demo-grid">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  type="button" key={a.email} className={`auth-demo-item ${a.tone}`}
                  disabled={loading} onClick={() => quickLogin(a.email)}
                >
                  <b>{a.label}</b>
                  <span>{a.desc}</span>
                  <em>{a.email.split('@')[0]}</em>
                </button>
              ))}
            </div>
          </div>

          <div className="auth-card-foot">
            登录 / 退出均写入统一审计 · <code>POST /api/auth/login</code>
          </div>
        </div>
        )}
      </section>
    </div>
  );
};
