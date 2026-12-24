import React from 'react';
import type { AuditLog, AuditSource } from '../../types';
import { ICONS, Icon } from './Icon';

/** 首页/看板指标卡：结构与 style.css 的 .card.metric 完全对齐。 */
export const MetricCard: React.FC<{
  label: string; value: string | number; delta?: string; down?: boolean;
  tone?: 'mi-doc' | 'mi-review' | 'mi-update' | 'mi-empty';
  icon?: keyof typeof ICONS; spark?: number[]; onClick?: () => void;
}> = ({
  label, value, delta, down = false, tone = 'mi-doc', icon = 'doc',
  spark = [40, 55, 45, 70, 60, 85, 75, 95], onClick,
}) => (
  <div className="card metric" onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
    <div className={`m-ico ${tone}`}><Icon paths={ICONS[icon]} /></div>
    <div className="m-body">
      <div className="m-lab">{label}</div>
      <div className="m-num">{value}</div>
      {delta && <div className="m-delta">较上周 <b className={down ? 'down' : ''}>{delta}</b></div>}
    </div>
    <div className="spark">{spark.map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
  </div>
);

/** 区块标题栏。 */
export const SecHead: React.FC<{ title: string; icon?: keyof typeof ICONS; more?: string; onMore?: () => void }> = ({
  title, icon = 'book', more, onMore,
}) => (
  <div className="sec-head">
    <Icon paths={ICONS[icon]} />
    {title}
    {more && <span className="more" onClick={onMore}>{more}</span>}
  </div>
);

export const AUDIT_ICONS: Record<string, string> = {
  invite: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>',
  remove: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  approve: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4L12 14l-3-3"/>',
  reject: '<circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/>',
  run: '<path d="M5 3l14 9-14 9z"/>',
  wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  finish: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4L12 14l-3-3"/><path d="M8 12l2.5 2.5L16 9"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l5 5-5 5M12 3v12"/>',
  submit: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>',
  publish: '<path d="M2 12h20M12 2v20"/>',
};

export const ACTION_LABELS: Record<string, string> = {
  invite: '邀请成员', edit: '权限变更', remove: '移除成员', approve: '审批通过',
  reject: '审批驳回', run: '试运行', wait: '审核中断', finish: '执行完成',
  upload: '上传版本', submit: '提交审核', publish: '发布版本',
  '邀请成员': '邀请成员', '权限变更': '权限变更', '移除成员': '移除成员',
  '审批通过': '审批通过', '审批驳回': '审批驳回', '立即同步': '立即同步',
  '上传版本': '上传版本', '提交审核': '提交审核', '发布版本': '发布版本',
  'Skill 调用': 'Skill 调用', '工具调用': '工具调用',
};

export const SOURCE_NAMES: Record<AuditSource | string, string> = {
  perm: '权限管理', review: '审核中心', flow: '工作流', doc: '文档中心',
  system: '系统设置', tool: '工具网关',
};

export const formatTime = (v: unknown): string => {
  if (!v) return '';
  if (typeof v === 'string') return v.slice(0, 16).replace('T', ' ');
  if (v instanceof Date) return v.toISOString().slice(0, 16).replace('T', ' ');
  return String(v);
};

/** 统一审计条目：权限/审核/工作流/文档/工具共用同一渲染器。 */
export const AuditItem: React.FC<{ log: AuditLog }> = ({ log }) => {
  const type = log.action in AUDIT_ICONS ? log.action : 'edit';
  const label = ACTION_LABELS[log.action] || log.action;
  const src = SOURCE_NAMES[log.source] || log.source;
  const before = typeof log.before === 'string' ? log.before : log.before ? JSON.stringify(log.before) : '';
  const after = typeof log.after === 'string' ? log.after : log.after ? JSON.stringify(log.after) : '';
  return (
    <div className="au-item">
      <div className={`au-ico au-${type}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          dangerouslySetInnerHTML={{ __html: AUDIT_ICONS[type] || AUDIT_ICONS.edit }} />
      </div>
      <div className="au-body">
        <div className="a1">
          <b>{log.actor}</b><span>{label}</span><span>· {log.target}</span>
          <span className={`au-src ${log.source !== 'perm' ? 'src-review' : ''}`}>{src}</span>
          <span className="at">{formatTime(log.created_at)}</span>
        </div>
        <div className="a2">{log.detail}</div>
        {(before || after) && (
          <div className="au-chg"><span className="old">{before || '—'}</span><span className="arw">→</span><span className="new">{after || '—'}</span></div>
        )}
      </div>
    </div>
  );
};

export const Empty: React.FC<{ text: string }> = ({ text }) => <div className="au-empty">{text}</div>;
