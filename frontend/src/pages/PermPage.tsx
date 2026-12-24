import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { downloadAuditCsv } from '../api/client';
import { useApp } from '../context/AppContext';
import type { AuditLog, JoinRequest, Member, Role } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { AuditItem, Empty, MetricCard, SecHead } from '../components/common/Primitives';

const ROLE_NAME: Record<Role, string> = { admin: '管理员', edit: '编辑', view: '只读', external: '外部' };
const ROLE_CLASS: Record<Role, string> = { admin: 'role-admin', edit: 'role-edit', view: 'role-view', external: 'role-view' };
const ROLE_PERMS: Record<Role, [string, string, number][]> = {
  admin: [['查看文档', '全部知识分类', 1], ['上传 / 编辑', '全部知识分类', 1], ['审核发布', '可发布版本', 1], ['管理成员', '邀请 / 编辑 / 移除', 1], ['导出下载', '允许批量导出', 1]],
  edit: [['查看文档', '授权分类', 1], ['上传 / 编辑', '授权分类', 1], ['审核发布', '提交审核', 0], ['管理成员', '无权限', 0], ['导出下载', '允许导出', 1]],
  view: [['查看文档', '授权分类', 1], ['上传 / 编辑', '无权限', 0], ['审核发布', '无权限', 0], ['管理成员', '无权限', 0], ['导出下载', '禁止导出', 0]],
  external: [['查看文档', '仅指定分类', 1], ['上传 / 编辑', '无权限', 0], ['审核发布', '无权限', 0], ['管理成员', '无权限', 0], ['导出下载', '禁止导出', 0]],
};

export const PermPage: React.FC = () => {
  const { toast, bumpAudit } = useApp();
  const [members, setMembers] = useState<Member[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [keyword, setKeyword] = useState('');
  const [filter, setFilter] = useState<'all' | Role>('all');
  const [filterMenu, setFilterMenu] = useState(false);
  const [curRole, setCurRole] = useState<Role>('admin');
  const [auditFilter, setAuditFilter] = useState('all');
  const [modal, setModal] = useState<{ mode: 'invite' | 'edit'; member?: Member } | null>(null);
  const [form, setForm] = useState({ name: '', email: '', role: 'view' as Role, dept: '', scope: '' });

  const load = useCallback(() => {
    Promise.all([
      api.members().catch(() => []),
      api.requests().catch(() => []),
      api.audit(200).catch(() => []),
    ]).then(([ms, rs, au]) => {
      setMembers(ms); setRequests(rs); setLogs(au.filter((l) => l.source === 'perm'));
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  const openInvite = () => {
    setForm({ name: '', email: '', role: 'view', dept: '', scope: '' });
    setModal({ mode: 'invite' });
  };
  const openEdit = (m: Member) => {
    setForm({ name: m.name, email: m.email, role: m.role, dept: m.dept, scope: m.scope });
    setModal({ mode: 'edit', member: m });
  };

  const submit = async () => {
    if (!form.name.trim()) return toast('请输入成员姓名');
    try {
      if (modal?.mode === 'edit' && modal.member) {
        await api.updateMember(modal.member.id, form);
        toast('成员权限已更新并留痕');
      } else {
        await api.createMember(form);
        toast('成员已邀请并记录审计');
      }
      setModal(null); bumpAudit(); load();
    } catch (e: any) { toast(e.message || '操作失败'); }
  };

  const remove = async (m: Member) => {
    try {
      await api.deleteMember(m.id);
      toast('已移除成员 ' + m.name); bumpAudit(); load();
    } catch (e: any) { toast(e.message || '操作失败'); }
  };

  const handleRequest = async (r: JoinRequest, decision: 'approve' | 'reject') => {
    try {
      await api.handleRequest(r.id, decision);
      toast(`${decision === 'approve' ? '已批准' : '已驳回'} ${r.name} 的申请`);
      bumpAudit(); load();
    } catch (e: any) { toast(e.message || '操作失败'); }
  };

  const shown = members.filter((m) =>
    (filter === 'all' || m.role === filter) &&
    `${m.name} ${m.dept} ${m.scope}`.toLowerCase().includes(keyword.toLowerCase()));
  const shownLogs = logs.filter((l) => auditFilter === 'all' || l.action === auditFilter);

  return (
    <section className="page active" id="page-perm">
      <div className="page-head"><div><h1><span className="bar" />权限管理</h1><p>成员、角色与知识访问权限统一管理</p></div>
        <button className="btn btn-gold" onClick={openInvite}>＋ 邀请成员</button></div>

      <div className="grid dash-stats">
        <MetricCard label="团队成员" value={members.length} tone="mi-doc" icon="users" />
        <MetricCard label="角色数量" value={4} tone="mi-update" icon="star" />
        <MetricCard label="待审批申请" value={requests.length} tone="mi-review" icon="bell" />
        <MetricCard label="外部协作者" value={members.filter((m) => m.role === 'external').length} tone="mi-empty" icon="guard" />
      </div>

      <div className="grid perm-layout">
        <div className="card doc-table-card" style={{ padding: 18 }}>
          <SecHead title="成员列表" icon="users" more={`共 ${members.length} 人`} />
          <div className="m-toolbar">
            <div className="m-search"><Icon paths={ICONS.search} /><input placeholder="搜索姓名、部门或权限范围..." value={keyword} onChange={(e) => setKeyword(e.target.value)} /></div>
            <div className="filter-wrap">
              <div className="filter-btn" onClick={() => setFilterMenu((v) => !v)}>
                <span>{filter === 'all' ? '全部角色' : ROLE_NAME[filter]}</span><span className="arw">▾</span>
              </div>
              {filterMenu && <div className="filter-menu" style={{ display: 'block' }}>
                {(['all', 'admin', 'edit', 'view', 'external'] as const).map((r) => (
                  <div key={r} className={filter === r ? 'sel' : ''} onClick={() => { setFilter(r); setFilterMenu(false); }}>
                    {r === 'all' ? '全部角色' : ROLE_NAME[r]}
                  </div>
                ))}
              </div>}
            </div>
          </div>
          <div id="memberList">
            {shown.map((m) => (
              <div className="member-row" key={m.id}>
                <div className="m-avatar" style={{ background: m.color }}>{m.initial}</div>
                <div className="m-info"><b>{m.name}</b><span>{m.email} · {m.dept} · {m.scope}</span></div>
                <span className={`role-tag ${ROLE_CLASS[m.role]}`}>{ROLE_NAME[m.role] || m.role}</span>
                <div className="m-ops">
                  <button className="m-edit-icon" onClick={() => openEdit(m)}>编辑</button>
                  <button className="m-edit-icon" onClick={() => remove(m)}>移除</button>
                </div>
              </div>
            ))}
            {!shown.length && <Empty text="没有符合条件的成员" />}
          </div>
        </div>

        <div className="card perm-side">
          <div className="role-card">
            <h4><Icon paths={ICONS.star} size={15} />角色权限矩阵</h4>
            <div className="role-tabs">
              {(['admin', 'edit', 'view', 'external'] as Role[]).map((r) => (
                <div key={r} className={`role-tab ${curRole === r ? 'sel' : ''}`} onClick={() => setCurRole(r)}>{ROLE_NAME[r]}</div>
              ))}
            </div>
            <div id="roleMatrix">
              {ROLE_PERMS[curRole].map(([p, desc, ok]) => (
                <div className="perm-line" key={p}><span>{p}<i>{desc}</i></span><b className={ok ? 'yes' : 'no'}>{ok ? '✓' : '✕'}</b></div>
              ))}
            </div>
          </div>
          <div>
            <SecHead title="待审批申请" icon="bell" more={`${requests.length} 条`} />
            <div id="requestList">
              {requests.map((r) => (
                <div className="req-row" key={r.id}>
                  <div className="m-info"><b>{r.name}</b><span>申请「{r.role}」· {r.scope} · {r.time}</span></div>
                  <button className="btn btn-sm btn-gold" onClick={() => handleRequest(r, 'approve')}>批准</button>
                  <button className="btn btn-sm" onClick={() => handleRequest(r, 'reject')}>驳回</button>
                </div>
              ))}
              {!requests.length && <Empty text="暂无待审批申请" />}
            </div>
          </div>
        </div>
      </div>

      <div className="card audit-card">
        <SecHead title="权限变更记录" icon="shield" more="导出日志" onMore={() => downloadAuditCsv().then(() => toast('已导出 CSV')).catch(() => toast('导出失败'))} />
        <div className="audit-toolbar">
          {[['all', '全部'], ['invite', '邀请'], ['edit', '变更'], ['approve', '审批'], ['remove', '移除']].map(([k, label]) => (
            <span key={k} className={`chip ${auditFilter === k ? 'active' : ''}`} onClick={() => setAuditFilter(k)}>{label}</span>
          ))}
          <span className="audit-sum">共 {shownLogs.length} 条记录</span>
        </div>
        <div className="audit-list">
          {shownLogs.slice(0, 30).map((l) => <AuditItem key={l.id} log={l} />)}
          {!shownLogs.length && <Empty text="暂无权限变更记录" />}
        </div>
      </div>

      {modal && <div className="modal-mask open" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
        <div className="modal">
          <div className="modal-head"><h3><Icon paths={ICONS.users} size={15} />{modal.mode === 'invite' ? '邀请成员' : '编辑成员权限'}</h3>
            <div className="modal-x" onClick={() => setModal(null)}>×</div></div>
          <div className="modal-body">
            <div className="fld"><label>姓名</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="成员姓名" /></div>
            <div className="fld"><label>邮箱</label>
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@company.com" /></div>
            <div className="fld"><label>角色</label>
              <div className="radio-set">
                {(['admin', 'edit', 'view', 'external'] as Role[]).map((r) => (
                  <div key={r} className={`radio-opt ${form.role === r ? 'sel' : ''}`} onClick={() => setForm({ ...form, role: r })}>{ROLE_NAME[r]}</div>
                ))}
              </div></div>
            <div className="fld"><label>部门</label>
              <input value={form.dept} onChange={(e) => setForm({ ...form, dept: e.target.value })} placeholder="如：产品部" /></div>
            <div className="fld"><label>授权范围</label>
              <input value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} placeholder="如：产品资料分类" /></div>
          </div>
          <div className="modal-foot">
            <button className="btn" onClick={() => setModal(null)}>取消</button>
            <button className="btn btn-gold" onClick={submit}>{modal.mode === 'invite' ? '发送邀请' : '保存变更'}</button>
          </div>
        </div>
      </div>}
    </section>
  );
};
