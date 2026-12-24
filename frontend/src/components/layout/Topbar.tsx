import React, { useState } from 'react';
import { NAV_GROUPS, PAGE_TITLES, groupOf, useApp } from '../../context/AppContext';
import { ICONS, Icon } from '../common/Icon';

const GROUP_ICONS: Record<string, keyof typeof ICONS> = {
  工作台: 'grid', 知识库: 'book', 'AI 能力': 'star',
  自动化: 'bolt', 治理: 'guard', 交付蓝图: 'trend',
};

export const Topbar: React.FC = () => {
  const { page, navigate, user, askFromTopbar, settings, logout } = useApp();
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);
  const group = groupOf(page);
  const submit = () => {
    if (!q.trim()) return;
    askFromTopbar(q);
    setQ('');
  };
  return (
    <header className="topbar">
      <nav className="top-nav" id="topNav">
        {NAV_GROUPS.map((g) => (
          <div
            key={g.group}
            className={`tn-tab ${g.group === group.group ? 'active' : ''}`}
            data-group={g.group}
            onClick={() => navigate(g.home)}
          >
            <Icon paths={ICONS[GROUP_ICONS[g.group]]} />
            {g.group}
          </div>
        ))}
      </nav>
      <div className="tn-crumb" id="tnCrumb">
        <span className="tn-group" id="tnGroup" onClick={() => navigate(group.home)} style={{ cursor: 'pointer' }}>{group.group}</span>
        <span className="tn-sep">/</span>
        <span className="tn-cur" id="tnCur">{PAGE_TITLES[page]}</span>
      </div>
      <div className="top-search">
        <Icon paths={ICONS.search} />
        <input placeholder="搜索文档、知识、问题或关键词..." value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
      </div>
      <div className="top-ico" onClick={() => navigate('review')} title="待审核提醒"><Icon paths={ICONS.bell} /><span className="dot" /></div>
      <div className="top-ico" onClick={() => navigate('blueprint')} title="交付方案说明"><Icon paths={ICONS.help} /></div>
      <div className="top-user" onClick={() => setMenu((v) => !v)} style={{ cursor: 'pointer' }}>
        <div className="av">{user?.name?.[0] || '小'}</div><b>{user?.name || '小寒'}</b><span className="arw">▾</span>
        {menu && <div className="filter-menu" onClick={(e) => e.stopPropagation()}
          style={{ display: 'block', right: 0, top: '100%', left: 'auto' }}>
          <div onClick={() => { setMenu(false); navigate('perm'); }}>成员与权限</div>
          <div onClick={() => { setMenu(false); navigate('settings'); }}>系统设置</div>
          <div onClick={() => { setMenu(false); navigate('audit'); }}>审计中心</div>
          <div onClick={() => { setMenu(false); logout(); }} style={{ color: 'var(--red)' }}>退出登录</div>
          <div style={{ borderTop: '1px solid var(--line)', marginTop: 4, paddingTop: 6, color: 'var(--ink3)', fontSize: 11 }}>
            {settings?.org_name || 'XX公司'} · {user?.role === 'admin' ? '管理员' : user?.role || '成员'}
            <br />{user?.email || ''}
          </div>
        </div>}
      </div>
    </header>
  );
};
