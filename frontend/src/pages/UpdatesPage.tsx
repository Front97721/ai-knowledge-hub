import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { UpdateRecord } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { Empty } from '../components/common/Primitives';

const FILTERS = ['全部', '新增', '更新', '发布', '删除'] as const;

export const UpdatesPage: React.FC = () => {
  const { toast } = useApp();
  const [items, setItems] = useState<UpdateRecord[]>([]);
  const [filter, setFilter] = useState<string>('全部');
  useEffect(() => { api.updates().then(setItems).catch(() => setItems([])); }, []);

  const shown = items.filter((it) => filter === '全部' || it.action.includes(filter));
  const dotOf = (action: string) => action.includes('发布') ? 'tl-pub' : action.includes('上传') ? 'tl-add' : action.includes('移除') ? 'tl-del' : 'tl-edit';

  const exportCsv = () => {
    const lines = [['时间', '动作', '对象', '详情']]
      .concat(shown.map((it) => [it.time, it.action, it.target, it.detail]))
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `updates-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`已导出 ${shown.length} 条更新记录`);
  };

  return (
    <section className="page active" id="page-updates">
      <div className="page-head"><div><h1><span className="bar" />更新记录</h1><p>全平台文档与知识变更的完整时间线</p></div>
        <button className="btn" onClick={exportCsv}>导出记录</button></div>
      <div className="upd-filter">
        {FILTERS.map((f) => <span key={f} className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>{f}</span>)}
      </div>
      <div className="card timeline">
        {shown.map((it, i) => (
          <div className="tl-item" key={i}>
            <div className={`tl-dot ${dotOf(it.action)}`}><Icon paths={ICONS.refresh} size={12} /></div>
            <div className="tl-body">
              <div className="t1"><span className="tt">{it.action}：{it.target}</span><span className="tm">{it.time}</span></div>
              <div className="t2">{it.detail}</div>
            </div>
          </div>
        ))}
        {!shown.length && <Empty text="暂无更新记录" />}
      </div>
    </section>
  );
};
