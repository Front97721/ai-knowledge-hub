import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { downloadAuditCsv } from '../api/client';
import { useApp } from '../context/AppContext';
import type { Approval, AuditLog } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { AuditItem, Empty, SecHead, formatTime } from '../components/common/Primitives';

export const ReviewPage: React.FC = () => {
  const { toast, bumpAudit } = useApp();
  const [items, setItems] = useState<Approval[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [filter, setFilter] = useState('all');

  const load = useCallback(() => {
    Promise.all([
      api.approvals().catch(() => []),
      api.audit(300).catch(() => []),
    ]).then(([ap, au]) => {
      setItems(ap);
      setSelected((prev) => (ap.find((x) => x.id === prev) ? prev : ap[0]?.id || null));
      setLogs(au.filter((l) => l.source === 'review'));
    });
  }, []);
  useEffect(() => { load(); }, [load]);

  const decide = async (decision: 'approve' | 'reject') => {
    if (!selected) return;
    try {
      await api.decideApproval(selected, decision);
      toast(decision === 'approve' ? '已通过并写入业务系统，审计已留痕' : '已驳回草稿，审计已留痕');
      bumpAudit(); load();
    } catch (e: any) { toast(e.message || '审批失败'); }
  };

  const cur = items.find((x) => x.id === selected) as any;
  const shownLogs = logs.filter((l) => filter === 'all' || l.action === (filter === 'approve' ? '审批通过' : '审批驳回'));

  return (
    <section className="page active" id="page-review">
      <div className="page-head"><div><h1><span className="bar" />审核中心</h1><p>人机协同模式下，AI 草稿需人工确认后才会写入业务系统</p></div></div>
      <div className="grid review-layout">
        <div className="card review-list" id="reviewList">
          {items.map((it: any) => (
            <div key={it.id} className={`review-item ${selected === it.id ? 'sel' : ''}`} onClick={() => setSelected(it.id)}>
              <div className="review-ico ri-write"><Icon paths={ICONS.review} size={16} /></div>
              <div className="review-meta">
                <b>{it.title}</b>
                <div className="desc">{it.draft ? String(it.draft).slice(0, 60) : 'AI 生成草稿，等待人工确认'}</div>
                <div className="sub"><span>工具：{it.tool_name || 'MCP 网关'}</span><span>{formatTime(it.created_at)}</span></div>
              </div>
            </div>
          ))}
          {!items.length && <Empty text="当前没有待审核的 AI 草稿" />}
        </div>

        <div className="card review-detail" id="reviewDetail">
          <div className="rd-head"><span className="review-ico ri-write" style={{ width: 29, height: 29 }}><Icon paths={ICONS.review} size={15} /></span><b>{cur?.title || '请选择审核项'}</b></div>
          <div className="draft-box" id="draftBox">{cur?.draft || '【待写入内容预览】\n暂无草稿内容'}</div>
          <div className="risk-tip"><Icon paths={ICONS.review} size={14} /><span>{cur?.risk_note || '批准后将通过 MCP 网关写入飞书多维表格并记录审计日志。'}</span></div>
          <div className="rd-actions">
            <button className="btn btn-no" onClick={() => decide('reject')}>驳回</button>
            <button className="btn btn-ok" onClick={() => decide('approve')}>通过并写入</button>
          </div>
        </div>
      </div>

      <div className="card audit-card">
        <SecHead title="审核操作记录" icon="shield" more="导出日志" onMore={() => downloadAuditCsv().then(() => toast('已导出审核日志')).catch(() => toast('导出失败'))} />
        <div className="audit-toolbar">
          {[['all', '全部'], ['approve', '通过'], ['reject', '驳回']].map(([k, label]) => (
            <span key={k} className={`chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{label}</span>
          ))}
          <span className="audit-sum">共 {shownLogs.length} 条记录</span>
        </div>
        <div className="audit-list">
          {shownLogs.slice(0, 30).map((l) => <AuditItem key={l.id} log={l} />)}
          {!shownLogs.length && <Empty text="暂无审核操作记录" />}
        </div>
      </div>
    </section>
  );
};
