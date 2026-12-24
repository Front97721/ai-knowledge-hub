import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { Connector, PlatformSettings } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { SecHead } from '../components/common/Primitives';

const NAV = [
  { label: '基础设置', icon: 'home', paths: ICONS.home },
  { label: 'AI 模型配置', icon: 'star', paths: ICONS.star },
  { label: '数据源连接', icon: 'chat', paths: ICONS.chat },
  { label: '通知设置', icon: 'bell', paths: ICONS.bell },
  { label: '安全设置', icon: 'guard', paths: ICONS.guard },
];

const EMPTY: PlatformSettings = {
  platform_name: '', org_name: '', default_language: '简体中文', default_visibility: '全公司',
  llm_model: 'mock', embedding_model: 'mock', rerank_model: 'BGE-Reranker', updated_at: '',
};

export const SettingsPage: React.FC = () => {
  const { toast, bumpAudit, reloadSettings, navigate } = useApp();
  const [active, setActive] = useState('数据源连接');
  const [form, setForm] = useState<PlatformSettings>(EMPTY);
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [health, setHealth] = useState<{ database: string; embedding: string; llm: string } | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  const load = () => {
    api.settings().then(setForm).catch(() => {});
    api.connectors().then(setConnectors).catch(() => {});
    api.health().then(setHealth).catch(() => {});
    api.auditStats().then(setStats).catch(() => {});
  };
  useEffect(load, []);

  const save = async (patch: Partial<PlatformSettings>) => {
    setSaving(true);
    try {
      const saved = await api.saveSettings(patch);
      setForm((prev) => ({ ...prev, ...saved }));
      reloadSettings();
      bumpAudit();
      toast('设置已保存并写入审计日志');
    } catch (e: any) {
      toast(e.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const sync = async (c: Connector) => {
    try {
      await api.syncConnector(c.id);
      toast(`已触发 ${c.name} 增量同步，审计已留痕`);
      bumpAudit();
      api.connectors().then(setConnectors).catch(() => {});
    } catch (e: any) { toast(e.message || '同步失败'); }
  };

  const field = (key: keyof PlatformSettings, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <section className="page active" id="page-settings">
      <div className="page-head"><div><h1><span className="bar" />系统设置</h1><p>平台基础配置、AI 模型与数据源管理 · 所有变更落库并留痕</p></div>
        {active !== '数据源连接' && active !== '安全设置' && (
          <button className="btn btn-gold" disabled={saving} onClick={() => save(form)}>
            {saving ? '保存中…' : '保存设置'}
          </button>
        )}</div>
      <div className="grid set-layout">
        <div className="card set-nav">
          {NAV.map((n) => (
            <div key={n.label} className={`set-nav-item ${active === n.label ? 'sel' : ''}`}
              onClick={() => setActive(n.label)}>
              <Icon paths={n.paths} />{n.label}
            </div>
          ))}
        </div>
        <div className="card set-main">
          {active === '基础设置' && <>
            <h2>基础设置</h2><div className="sd">配置平台名称、组织信息与基础参数，保存后即时生效于侧栏与页面标题</div>
            <div className="form-group"><label>平台名称</label>
              <input value={form.platform_name} onChange={(e) => field('platform_name', e.target.value)} />
              <div className="hint">显示在浏览器标题与登录页</div></div>
            <div className="form-group"><label>组织名称</label>
              <input value={form.org_name} onChange={(e) => field('org_name', e.target.value)} /></div>
            <div className="form-group"><label>默认语言</label>
              <select value={form.default_language} onChange={(e) => field('default_language', e.target.value)}>
                <option>简体中文</option><option>English</option>
              </select></div>
            <div className="form-group"><label>文档默认可见范围</label>
              <select value={form.default_visibility} onChange={(e) => field('default_visibility', e.target.value)}>
                <option>仅自己</option><option>全公司</option><option>指定部门</option>
              </select></div>
            <div className="sd" style={{ marginTop: 12 }}>最近保存：{form.updated_at || '尚未修改'}</div>
          </>}

          {active === 'AI 模型配置' && <>
            <h2>AI 模型配置</h2><div className="sd">模型名称持久化到平台设置；当前运行环境：{health?.database || 'sqlite'} / {health?.llm || 'mock'}</div>
            <div className="form-group"><label>主对话模型标识</label>
              <input value={form.llm_model} onChange={(e) => field('llm_model', e.target.value)} />
              <div className="hint">当前运行实例：{health?.llm || 'mock'}，可配置为 OpenAI 兼容模型</div></div>
            <div className="form-group"><label>Embedding 模型标识</label>
              <input value={form.embedding_model} onChange={(e) => field('embedding_model', e.target.value)} />
              <div className="hint">当前运行实例：{health?.embedding || 'mock'}</div></div>
            <div className="form-group"><label>重排模型</label>
              <input value={form.rerank_model} onChange={(e) => field('rerank_model', e.target.value)} /></div>
            <div className="set-divider" />
            <div className="model-row"><div className="mi mi-doc"><Icon paths={ICONS.chat} size={16} /></div>
              <div className="mn"><b>主对话模型 · {health?.llm || 'mock'}</b><span>用于复杂问答与推理任务</span></div><span className="mstat">已连接</span></div>
            <div className="model-row"><div className="mi mi-update"><Icon paths={ICONS.graph} size={16} /></div>
              <div className="mn"><b>Embedding 模型 · {health?.embedding || 'mock'}</b><span>用于文档向量化，支持切换 OpenAI 兼容服务</span></div><span className="mstat">已连接</span></div>
            <div className="model-row"><div className="mi mi-empty"><Icon paths={ICONS.trend} size={16} /></div>
              <div className="mn"><b>重排模型 · {form.rerank_model}</b><span>用于检索结果二次精排</span></div><span className="mstat">已连接</span></div>
          </>}

          {active === '数据源连接' && <>
            <SecHead title="数据源连接" icon="chat" more="飞书对接入口 · 读侧 Wiki / 写侧多维表格" />
            <div className="sd" style={{ marginBottom: 12 }}>连接状态保存在数据库，点击「立即同步」会更新时间并写入统一审计。</div>
            {connectors.map((c) => (
              <div className="model-row" key={c.id}>
                <div className="mi" style={{ background: 'rgba(91,155,213,.16)', color: 'var(--blue)', fontWeight: 700 }}>{c.name[0]}</div>
                <div className="mn"><b>{c.name}</b><span>{c.description} · 上次同步 {c.last_sync}</span></div>
                <span className="mstat" style={{ marginRight: 8 }}>{c.status}</span>
                <button className="btn btn-sm" onClick={() => sync(c)}>立即同步</button>
              </div>
            ))}
            {!connectors.length && <div className="au-empty">暂无数据源连接</div>}
          </>}

          {active === '通知设置' && <>
            <h2>通知设置</h2><div className="sd">审核与权限变更通过统一审计实时留痕，可在审计中心按来源筛选</div>
            <div className="model-row"><div className="mi mi-review"><Icon paths={ICONS.review} size={16} /></div>
              <div className="mn"><b>待审核提醒</b><span>新审批进入队列时提示审核人</span></div><span className="mstat">已启用</span></div>
            <div className="model-row"><div className="mi mi-empty"><Icon paths={ICONS.shield} size={16} /></div>
              <div className="mn"><b>权限变更通知</b><span>成员角色、授权范围变更时推送审计摘要</span></div><span className="mstat">已启用</span></div>
            <div style={{ marginTop: 14 }}><button className="btn" onClick={() => navigate('audit')}>前往审计中心（{stats.all || 0} 条）</button></div>
          </>}

          {active === '安全设置' && <>
            <h2>安全设置</h2><div className="sd">多租户强隔离 · JWT 鉴权 · RBAC 角色白名单 · MCP 写操作人工审核</div>
            <div className="model-row"><div className="mi mi-doc"><Icon paths={ICONS.guard} size={16} /></div>
              <div className="mn"><b>租户隔离</b><span>所有查询强制注入 tenant_id，当前数据库 {health?.database || 'sqlite'}</span></div><span className="mstat">已启用</span></div>
            <div className="model-row"><div className="mi mi-review"><Icon paths={ICONS.review} size={16} /></div>
              <div className="mn"><b>敏感写入审核</b><span>飞书多维表格写入经 JSON Schema 校验 + HITL 人工确认</span></div><span className="mstat">已启用</span></div>
            <div className="model-row"><div className="mi mi-empty"><Icon paths={ICONS.shield} size={16} /></div>
              <div className="mn"><b>统一审计留痕</b><span>权限 / 审核 / 工作流 / 文档 / 工具五源共 {stats.all || 0} 条记录</span></div><span className="mstat">运行中</span></div>
            <div style={{ marginTop: 14 }}><button className="btn" onClick={() => navigate('perm')}>管理成员权限</button></div>
          </>}
        </div>
      </div>
    </section>
  );
};
