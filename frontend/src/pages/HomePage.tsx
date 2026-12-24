import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { Analytics, Approval, PortalDocument, UpdateRecord } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { MetricCard, SecHead, formatTime } from '../components/common/Primitives';

const BOOK_STYLE = [
  { cls: 'bk-1', color: '#d9a441', icon: 'doc' as const, desc: '部门知识 · 业务模块<br/>文档与表格沉淀' },
  { cls: 'bk-2', color: '#8e3f38', icon: 'grid' as const, desc: '流程规范 · 行政制度<br/>审批指引' },
  { cls: 'bk-3', color: '#3f7355', icon: 'book' as const, desc: '员工培训 · 入职指引<br/>课件资料' },
  { cls: 'bk-4', color: '#9a6a2e', icon: 'chat' as const, desc: '常见问题 · 故障排查<br/>FAQ 知识库' },
];

const fileIcon = (title: string) => {
  const ext = title.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return { c: 'f-p', t: 'P' };
  if (ext === 'xlsx') return { c: 'f-x', t: 'X' };
  if (ext === 'pptx') return { c: 'f-p', t: 'P' };
  return { c: 'f-w', t: 'W' };
};

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const pad = (n: number) => String(n).padStart(2, '0');
const formatClock = (d: Date) =>
  `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

export const HomePage: React.FC = () => {
  const { navigate, settings } = useApp();
  const [a, setA] = useState<Analytics | null>(null);
  const [docs, setDocs] = useState<PortalDocument[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [updates, setUpdates] = useState<UpdateRecord[]>([]);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = window.setInterval(tick, 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    Promise.all([
      api.analytics().catch(() => null),
      api.documents().catch(() => []),
      api.approvals().catch(() => []),
      api.updates().catch(() => []),
    ]).then(([an, ds, ap, up]) => {
      setA(an); setDocs(ds); setApprovals(ap); setUpdates(up);
    });
  }, []);

  const pending = approvals.filter((x) => x.status === 'pending').length;
  const total = a?.doc_count ?? docs.length;
  const daily = a?.daily || [];
  const maxDaily = Math.max(1, ...daily.map((d) => d.count));
  const books = (a?.categories || []).filter((c) => c.parent_name === '全部文档' && c.name !== '全部文档').slice(0, 4);
  const topQueries = a?.hot_queries || [];
  const maxQuery = Math.max(1, ...topQueries.map((q) => q.count));

  return (
    <section className="page active" id="page-home">
      <div className="home-hero">
        <div><h1>{settings?.platform_name || '企业知识库工作台'}</h1><p>沉淀企业知识，促进经验共享，助力团队高效协作。</p></div>
        <div className="page-date"><b><i className="live-dot" />{formatClock(now)}</b>{WEEK[now.getDay()]} · 知识中枢系统</div>
      </div>

      <div className="grid metric-grid">
        <MetricCard label="文档总数" value={total} delta={a?.deltas?.docs} tone="mi-doc" icon="doc" onClick={() => navigate('docs')} />
        <MetricCard label="待审核" value={pending} tone="mi-review" icon="review"
          spark={[80, 70, 85, 60, 50, 40, 35, 30]} onClick={() => navigate('review')} />
        <MetricCard label="本周更新" value={updates.length} tone="mi-update" icon="upload"
          spark={[30, 45, 40, 65, 55, 80, 70, 90]} onClick={() => navigate('updates')} />
        <MetricCard label="问答累计" value={a?.chats ?? 0} delta={a?.deltas?.chats} down={a?.deltas?.chats?.startsWith('-')}
          tone="mi-empty" icon="star" spark={[70, 60, 65, 50, 55, 40, 45, 35]} onClick={() => navigate('chat')} />
      </div>

      <div className="grid overview-row">
        <div className="card books-card">
          <SecHead title="知识总览" icon="book" more="查看全部 ›" onMore={() => navigate('docs')} />
          <div className="books">
            {books.map((b, i) => {
              const st = BOOK_STYLE[i % BOOK_STYLE.length];
              return (
                <div key={b.name} className={`book ${st.cls}`} onClick={() => navigate('docs')}>
                  <span className="bk-tag">{b.share}%</span>
                  <div className="bk-ico"><Icon paths={ICONS[st.icon]} size={18} /></div>
                  <div className="bk-name">{b.name}</div>
                  <div className="bk-num">{b.count} 篇</div>
                  <div className="bk-desc" dangerouslySetInnerHTML={{ __html: st.desc }} />
                </div>
              );
            })}
          </div>
        </div>

        <div className="card review-side">
          <SecHead title="待审核队列" icon="review" more="查看全部 ›" onMore={() => navigate('review')} />
          {approvals.filter((x) => x.status === 'pending').slice(0, 5).map((ap: any) => (
            <div className="r-item" key={ap.id}>
              <div className="r-ico r-w">A</div>
              <div className="r-meta"><b>{ap.title || ap.target || 'AI 草稿待审核'}</b><span>{ap.actor || 'AI 助手'} · {formatTime(ap.created_at)}</span></div>
              <span className="r-status rs-pending">待审核</span>
            </div>
          ))}
          {pending === 0 && <div className="au-empty">当前无待审核项，全部已处理</div>}
        </div>
      </div>

      <div className="grid bottom-row" style={{ marginBottom: 16 }}>
        <div className="card doc-table-card">
          <SecHead title="最近更新的文档" icon="doc" more="查看全部 ›" onMore={() => navigate('docs')} />
          <table className="table">
            <thead><tr><th>文档名称</th><th>来源</th><th>分类</th><th>版本</th><th>更新时间</th><th>状态</th></tr></thead>
            <tbody>
              {docs.slice(0, 7).map((d) => {
                const fi = fileIcon(d.title);
                return (
                  <tr key={d.id}>
                    <td><div className="doc-name"><span className={`f-ico ${fi.c}`}>{fi.t}</span>{d.title}</div></td>
                    <td>{d.source_type}</td><td>{d.category || '未分类'}</td><td>{d.version}</td><td>{d.updated_at}</td>
                    <td><span className={`st ${d.stage === 'published' || d.stage === 'active' ? 'st-ok' : 'st-pending'}`}>
                      {d.stage === 'published' || d.stage === 'active' ? '已发布' : d.stage === 'pending' ? '待审核' : '草稿'}
                    </span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="card trend-card" style={{ padding: '16px 18px' }}>
          <SecHead title="热门检索词" icon="trend" more="来自问答埋点" />
          <div id="hotWords">
            {topQueries.slice(0, 8).map((h, i) => (
              <div className="cost-line" style={{ marginBottom: 11 }} key={h.question}>
                <span style={{ width: 88, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  title={h.question}>{h.question.slice(0, 8)}</span>
                <div className="track"><i style={{
                  width: `${Math.max(20, Math.round((h.count / maxQuery) * 100))}%`,
                  background: i < 2 ? 'linear-gradient(90deg,#d9a441,#b8802a)' : i < 4 ? 'linear-gradient(90deg,#a884cf,#7d5ba8)' : 'var(--ink4)',
                }} /></div><b>{h.count}</b>
              </div>
            ))}
            {!topQueries.length && <div className="au-empty">暂无检索记录</div>}
          </div>
        </div>
      </div>

      <div className="grid bottom-row">
        <div className="card trend-card">
          <SecHead title="问答量趋势" icon="trend" more={`累计 ${a?.chats ?? 0} 次`} />
          <div className="trend-tip">语义缓存命中 <b>{daily.reduce((s, d) => s + d.cache, 0)} 次</b></div>
          <div className="trend">
            {daily.length ? daily.map((d, i) => (
              <i className="t-bar" key={i} title={`${d.label}: ${d.count}`} style={{ height: `${Math.max(12, Math.round((d.count / maxDaily) * 100))}%` }} />
            )) : <div className="au-empty">暂无趋势数据</div>}
          </div>
          <div className="trend-axis"><span>{daily[0]?.label || '近7天'}</span><span>{daily[Math.floor(daily.length / 2)]?.label || ''}</span><span>{daily[daily.length - 1]?.label || ''}</span></div>
        </div>

        <div className="card donut-card">
          <SecHead title="分类占比" icon="clock" more={`文档总数 ${total}`} />
          <div className="donut-wrap">
            <div className="donut" style={{ background: books.length ? `conic-gradient(${books.map((b, i) => {
              const st = BOOK_STYLE[i % BOOK_STYLE.length];
              const from = books.slice(0, i).reduce((s, x) => s + x.share, 0);
              return `${st.color} ${from}% ${from + b.share}%`;
            }).join(',')})` : 'var(--ink4)' }}>
              <div className="donut-c"><b>{total}</b><span>文档总数</span></div>
            </div>
            <div className="legend-d">
              {books.map((b, i) => <div key={b.name}><i style={{ background: BOOK_STYLE[i % BOOK_STYLE.length].color }} />{b.name} <b>{b.count} · {b.share}%</b></div>)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
