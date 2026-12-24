import React, { useEffect, useState } from 'react';
import { api } from '../../api/endpoints';
import { useApp } from '../../context/AppContext';
import type { PageKey } from '../../types';
import { ICONS, Icon } from '../common/Icon';

const NAV_SECTIONS: { label: string; items: { key: PageKey; label: string; icon: keyof typeof ICONS; badge?: 'review' | 'audit'; isNew?: boolean }[] }[] = [
  {
    label: '知识库管理',
    items: [
      { key: 'home', label: '首页', icon: 'home' },
      { key: 'overview', label: '知识总览', icon: 'grid' },
      { key: 'docs', label: '文档中心', icon: 'doc' },
      { key: 'catalog', label: '分类目录', icon: 'folder' },
      { key: 'perm', label: '权限管理', icon: 'users' },
      { key: 'search', label: '检索分析', icon: 'search' },
      { key: 'updates', label: '更新记录', icon: 'clock' },
      { key: 'settings', label: '系统设置', icon: 'settings' },
    ],
  },
  {
    label: 'AI 能力',
    items: [
      { key: 'chat', label: '知识问答', icon: 'chat' },
      { key: 'kg', label: '知识图谱', icon: 'graph', isNew: true },
      { key: 'workflow', label: '工作流编排', icon: 'flow' },
      { key: 'review', label: '审核中心', icon: 'review', badge: 'review' },
      { key: 'skills', label: 'Skills 市场', icon: 'star' },
      { key: 'dash', label: '数据看板', icon: 'dash' },
      { key: 'audit', label: '审计中心', icon: 'shield', badge: 'audit' },
    ],
  },
  {
    label: '交付方案',
    items: [{ key: 'blueprint', label: '三阶段交付蓝图', icon: 'blueprint' }],
  },
];

export const Sidebar: React.FC = () => {
  const { page, navigate, auditVersion, settings } = useApp();
  const [badges, setBadges] = useState({ review: 0, audit: 0 });

  useEffect(() => {
    Promise.all([api.approvals().catch(() => []), api.auditStats().catch(() => ({} as Record<string, number>))])
      .then(([approvals, stats]) => {
        const pending = approvals.filter((a: any) => a.status === 'pending').length;
        setBadges({ review: pending, audit: Number(stats.all || 0) });
      });
  }, [auditVersion]);

  return (
    <aside className="sidebar">
      <div className="brand" onClick={() => navigate('home')} style={{ cursor: 'pointer' }}>
        <div className="brand-mark">
          <svg viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5zm0 7.5L5.5 6 12 3.5 18.5 6 12 9.5zM2 17l10 5 10-5-10-5-10 5zm10 3.1L5.5 17.5 12 14.9l6.5 2.6L12 20.1zM2 12l10 5 10-5-10-5-10 5zm10 3.1L5.5 12.5 12 9.9l6.5 2.6L12 15.1z"/></svg>
        </div>
        <div className="brand-text"><b>{settings?.org_name || 'XX公司'}</b><span>{settings?.platform_name || '企业知识中枢'}</span></div>
      </div>
      <nav className="nav">
        {NAV_SECTIONS.map((sec, idx) => (
          <React.Fragment key={sec.label}>
            {idx > 0 && <div className="nav-label" style={{ marginTop: 14 }}>{sec.label}</div>}
            {idx === 0 && <div className="nav-label">{sec.label}</div>}
            {sec.items.map((item) => (
              <div
                key={item.key}
                className={`nav-item ${page === item.key ? 'active' : ''}`}
                data-page={item.key}
                onClick={() => navigate(item.key)}
              >
                <Icon paths={ICONS[item.icon]} />
                {item.label}
                {item.isNew && <span className="nav-new">NEW</span>}
                {item.badge && badges[item.badge] > 0 && (
                  <span className="nav-badge" id={`${item.badge}Badge`}>{badges[item.badge]}</span>
                )}
              </div>
            ))}
          </React.Fragment>
        ))}
      </nav>
      <div className="side-foot">
        <div className="status"><i />系统运行正常</div>
        <div>v1.0 · 私有化部署版</div>
      </div>
    </aside>
  );
};
