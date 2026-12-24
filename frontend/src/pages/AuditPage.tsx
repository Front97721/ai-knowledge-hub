import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { downloadAuditCsv } from '../api/client';
import { useApp } from '../context/AppContext';
import type { AuditLog } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { AuditItem, Empty, formatTime } from '../components/common/Primitives';

const SOURCES = [
  { key: 'all', label: '全部来源', color: 'var(--gold)' },
  { key: 'perm', label: '权限管理', color: 'var(--blue)' },
  { key: 'review', label: '审核中心', color: 'var(--gold)' },
  { key: 'flow', label: '工作流', color: 'var(--purple)' },
  { key: 'doc', label: '文档中心', color: 'var(--green)' },
];

export const AuditPage: React.FC = () => {
  const { toast, auditVersion } = useApp();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [source, setSource] = useState('all');
  const [keyword, setKeyword] = useState('');

  const load = useCallback(() => {
    api.audit(300).then(setLogs).catch(() => setLogs([]));
  }, []);
  useEffect(() => { load(); }, [load, auditVersion]);

  const count = (s: string) => s === 'all' ? logs.length : logs.filter((l) => l.source === s).length;
  const shown = logs.filter((l) =>
    (source === 'all' || l.source === source) &&
    `${l.target} ${l.action} ${l.detail} ${l.actor}`.toLowerCase().includes(keyword.toLowerCase()));

  const grouped = shown.reduce<Record<string, AuditLog[]>>((acc, l) => {
    const day = formatTime(l.created_at).slice(0, 10) || '未知日期';
    (acc[day] ||= []).push(l);
    return acc;
  }, {});

  return (
    <section className="page active" id="page-audit">
      <div className="page-head">
        <div><h1><span className="bar" />审计中心</h1><p>全平台操作统一留痕 · 权限 / 审核 / 工作流 / 文档 全程可追溯</p></div>
        <button className="btn btn-gold" onClick={() => downloadAuditCsv().then(() => toast(`已导出 ${logs.length} 条记录`)).catch(() => toast('导出失败'))}>
          <Icon paths={ICONS.upload} size={13} />导出日志
        </button>
      </div>

      <div className="ga-stats" id="gaStats">
        {SOURCES.map((s) => (
          <div className="card ga-stat" key={s.key}>
            <div className="gl"><i style={{ background: s.color }} />{s.label}</div>
            <div className="gn">{count(s.key)}</div>
            <div className="gd">全平台累计操作</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '16px 18px 0' }}>
          <div className="ga-toolbar">
            <div className="ga-tabs" id="gaSourceTabs">
              {SOURCES.map((s) => (
                <div key={s.key} className={`ga-tab ${source === s.key ? 'active' : ''}`} onClick={() => setSource(s.key)}>
                  {s.label} <span className="cnt">{count(s.key)}</span>
                </div>
              ))}
            </div>
            <div className="ga-search">
              <Icon paths={ICONS.search} />
              <input type="text" placeholder="搜索对象 / 操作 / 详情..." value={keyword} onChange={(e) => setKeyword(e.target.value)} />
            </div>
          </div>
          <div className="ga-legend">
            <span><i style={{ background: 'var(--blue)' }} />成员变更</span>
            <span><i style={{ background: 'var(--gold)' }} />审批 / 执行</span>
            <span><i style={{ background: 'var(--purple)' }} />工作流</span>
            <span><i style={{ background: 'var(--green)' }} />发布 / 完成</span>
            <span><i style={{ background: 'var(--red)' }} />移除 / 驳回</span>
            <span style={{ marginLeft: 'auto', color: 'var(--ink4)' }}>共 <b style={{ color: 'var(--gold)' }}>{shown.length}</b> 条结果</span>
          </div>
        </div>
        <div className="ga-list-wrap" id="gaList">
          {Object.entries(grouped).map(([day, items]) => (
            <div className="ga-day" key={day}>
              <div className="ga-day-label">{day}</div>
              <div className="audit-list">{items.map((l) => <AuditItem key={l.id} log={l} />)}</div>
            </div>
          ))}
          {!shown.length && <Empty text="暂无匹配的审计记录" />}
        </div>
      </div>
    </section>
  );
};
