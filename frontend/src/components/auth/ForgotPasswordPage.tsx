import React, { useEffect, useState } from 'react';
import { api } from '../../api/endpoints';
import { ICONS, Icon } from '../common/Icon';

const MAIL_ICON = '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 6l10 7 10-7"/>';
const LOCK_ICON = '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>';
const CODE_ICON = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h10M7 14h6"/>';
const CHECK_ICON = '<path d="M20 6L9 17l-5-5"/>';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STEPS = ['验证邮箱', '设置新密码', '完成'];

interface Props {
  initialEmail: string;
  onBack: () => void;
  onSuccess: (email: string) => void;
}

/** 找回密码：邮箱验证码 → 新密码 → 返回登录。演示环境验证码直接展示，不依赖邮件服务。 */
export const ForgotPasswordPage: React.FC<Props> = ({ initialEmail, onBack, onSuccess }) => {
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [email, setEmail] = useState(initialEmail);
  const [demoCode, setDemoCode] = useState('');
  const [code, setCode] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const sendCode = async () => {
    if (loading) return;
    const normalized = email.trim().toLowerCase();
    if (!EMAIL_RE.test(normalized)) {
      setError('请输入有效的邮箱地址');
      return;
    }
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const res = await api.forgotPassword(normalized);
      setEmail(normalized);
      setMessage(res.message);
      setCooldown(res.resend_after || 60);
      if (res.demo_code) {
        setDemoCode(res.demo_code);
        setCode(res.demo_code);
        setStep('reset');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '获取验证码失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setError('请输入 6 位数字验证码');
      return;
    }
    if (newPwd.length < 8 || newPwd.length > 64) {
      setError('新密码长度需为 8–64 位');
      return;
    }
    if (newPwd !== confirmPwd) {
      setError('两次输入的新密码不一致');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await api.resetPassword(email.trim().toLowerCase(), code.trim(), newPwd);
      setMessage(res.message || '密码已重置，请使用新密码登录');
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置密码失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  const stepIndex = step === 'request' ? 0 : step === 'reset' ? 1 : 2;

  return (
    <div className="auth-card">
      <div className="auth-kicker">ACCOUNT RECOVERY</div>
      <h2>{step === 'done' ? '密码已重置' : '找回密码'}</h2>
      <p className="auth-sub">
        {step === 'done' ? '现在可以使用新密码登录工作台' : '通过邮箱验证码验证身份，重新设置登录密码'}
      </p>

      <div className="auth-steps">
        {STEPS.map((label, i) => (
          <div key={label} className={`auth-step ${i <= stepIndex ? 'active' : ''} ${i === stepIndex ? 'current' : ''}`}>
            <span>{i + 1}</span>
            {label}
          </div>
        ))}
      </div>

      {step === 'request' && (
        <form onSubmit={(e) => { e.preventDefault(); void sendCode(); }}>
          <label className="auth-label" htmlFor="forgotEmail">注册邮箱</label>
          <div className="auth-field">
            <Icon paths={MAIL_ICON} size={15} />
            <input
              id="forgotEmail" type="email" autoComplete="username" placeholder="name@company.com"
              value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }}
            />
          </div>
          <div className="auth-tip">演示环境未接入邮件服务，已注册账号的验证码会显示在下一步。</div>
          {error && <div className="auth-error"><Icon paths={ICONS.help} size={14} />{error}</div>}
          {message && <div className="auth-notice"><Icon paths={ICONS.guard} size={14} />{message}</div>}
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? '正在生成验证码…' : '获取验证码'}
            {!loading && <Icon paths={ICONS.run} size={14} />}
          </button>
          <button type="button" className="auth-back" onClick={onBack}>← 返回登录</button>
        </form>
      )}

      {step === 'reset' && (
        <form onSubmit={submitReset}>
          <div className="auth-code-box">
            <div className="auth-code-head">
              <Icon paths={ICONS.guard} size={14} /> 演示验证码（10 分钟有效）
            </div>
            <code>{demoCode}</code>
            <button
              type="button" className="auth-link" disabled={loading || cooldown > 0}
              onClick={() => void sendCode()}
            >
              {cooldown > 0 ? `${cooldown} 秒后可重发` : '重新获取验证码'}
            </button>
          </div>

          <label className="auth-label">注册邮箱</label>
          <div className="auth-readonly"><Icon paths={MAIL_ICON} size={14} />{email}</div>

          <label className="auth-label" htmlFor="forgotCode">6 位验证码</label>
          <div className="auth-field">
            <Icon paths={CODE_ICON} size={15} />
            <input
              id="forgotCode" inputMode="numeric" maxLength={6} placeholder="请输入验证码"
              value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
            />
          </div>

          <label className="auth-label" htmlFor="forgotNewPwd">新密码</label>
          <div className="auth-field">
            <Icon paths={LOCK_ICON} size={15} />
            <input
              id="forgotNewPwd" type={showPwd ? 'text' : 'password'} autoComplete="new-password"
              placeholder="8–64 位字符" value={newPwd}
              onChange={(e) => { setNewPwd(e.target.value); setError(''); }}
            />
            <button type="button" className="auth-eye" onClick={() => setShowPwd((v) => !v)}>
              {showPwd ? '隐藏' : '显示'}
            </button>
          </div>

          <label className="auth-label" htmlFor="forgotConfirmPwd">确认新密码</label>
          <div className="auth-field">
            <Icon paths={LOCK_ICON} size={15} />
            <input
              id="forgotConfirmPwd" type={showPwd ? 'text' : 'password'} autoComplete="new-password"
              placeholder="再次输入新密码" value={confirmPwd}
              onChange={(e) => { setConfirmPwd(e.target.value); setError(''); }}
            />
          </div>

          {error && <div className="auth-error"><Icon paths={ICONS.help} size={14} />{error}</div>}
          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? '正在重置…' : '重置密码'}
            {!loading && <Icon paths={ICONS.run} size={14} />}
          </button>
          <button type="button" className="auth-back" onClick={onBack}>← 返回登录</button>
        </form>
      )}

      {step === 'done' && (
        <div className="auth-done">
          <div className="auth-done-ico"><Icon paths={CHECK_ICON} size={22} /></div>
          <div className="auth-done-text">{message}</div>
          <button type="button" className="auth-submit" onClick={() => onSuccess(email)}>
            返回登录
            <Icon paths={ICONS.run} size={14} />
          </button>
        </div>
      )}

      <div className="auth-card-foot">
        验证码申请与密码重置均写入统一审计 · <code>POST /api/auth/forgot-password</code>
      </div>
    </div>
  );
};
