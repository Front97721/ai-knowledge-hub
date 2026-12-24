import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { Analytics } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { MetricCard, SecHead } from '../components/common/Primitives';

const SRC_COLORS = ['#d9a441', '#0891b2', '#a884cf', '#5fb87a'];

export const SearchPage: React.FC = () => {
  const { askFromTopbar } = useApp();
  const [range, setRange] = useState<'7d' | '30d'>('7d');
  const [a, setA] = useState<Analytics | null>(null);
  useEffect(() => { api.analytics(range).then(setA).catch(() => {}); }, [range]);
  const daily = a?.daily || [];
  const max = Math.max(1, ...daily.map((d) => d.count));
  const sources = a?.search_sources || [];
  const srcTotal = Math.max(1, sources.reduce((s, x) => s + x.pct, 0));
  let acc = 0;
  const gradient = sources.map((s, i) => {
    const from = acc / srcTotal * 100;
    acc += s.pct;
    return `${SRC_COLORS[i % SRC_COLORS.length]} ${from}% ${acc / srcTotal * 100}%`;
  }).join(',');

  return (
    <section className="page active" id="page-search">
      <div className="page-head"><div><h1><span className="bar" />检索分析</h1><p>检索质量、零结果查询与用户搜索行为分析 · 埋点实时汇总</p></div>
        <button className="btn" onClick={() => setRange((r) => r === '7d' ? '30d' : '7d')}>
          {range === '7d' ? '近 7 天 ▾' : '近 30 天 ▾'}
        </button></div>
      <div className="grid dash-stats">
        <MetricCard label="检索总次数" value={a?.chats ?? 0} delta={a?.deltas?.chats} tone="mi-doc" icon="search" />
        <MetricCard label="语义缓存命中" value={daily.reduce((s, d) => s + d.cache, 0)} delta={a?.deltas?.cache} tone="mi-update" icon="refresh" />
        <MetricCard label="召回文档" value={a?.doc_count ?? 0} delta={a?.deltas?.docs} tone="mi-review" icon="doc" />
        <MetricCard label="工具调用" value={a?.tool_calls ?? 0} delta={a?.deltas?.tools} tone="mi-empty" icon="flow" />
      </div>
      <div className="grid sa-grid">
        <div className="card chart-card"><h3>检索词趋势</h3><div className="sub">{range === '7d' ? '近 7 天检索量变化' : '近 30 天每 5 日汇总'}</div>
          <div className="bars"><div className="yl"><span>{max}</span><span>{Math.round(max / 2)}</span><span>0</span></div>
            {daily.map((d, i) => (
              <div className="bar-group" key={i}><div className="bar" style={{ height: `${Math.max(8, Math.round(d.count / max * 100))}%` }} /><span className="lbl">{d.label}</span></div>
            ))}
          </div>
        </div>
        <div className="card chart-card"><h3>检索来源分布</h3><div className="sub">用户从哪里发起检索</div>
          <div className="donut-wrap"><div className="donut" style={{ background: gradient || 'var(--ink4)' }}>
            <div className="donut-c"><b>{sources.reduce((s, x) => s + x.count, 0).toLocaleString()}</b><span>总检索</span></div></div>
            <div className="legend-d">{sources.map((s, i) => (
              <div key={s.label}><i style={{ background: SRC_COLORS[i % SRC_COLORS.length] }} />{s.label} <b>{s.pct}%</b></div>
            ))}</div>
          </div>
        </div>
      </div>
      <div className="grid ov-bottom">
        <div className="card zero-card">
          <SecHead title="零结果 / 低点击查询" icon="search" more="点击可追问" />
          {(a?.zero_queries || []).map((z) => (
            <div className="zero-item" key={z.question}>
              <span className="zq" onClick={() => askFromTopbar(z.question)} style={{ cursor: 'pointer' }}>「{z.question}」</span>
              <span className="ztag">{z.tag}</span>
              <span className="zn">{z.count} 次 · {z.hint}</span>
            </div>
          ))}
          {!a?.zero_queries?.length && <div className="au-empty">当前无零结果查询</div>}
        </div>
        <div className="card trend-card">
          <SecHead title="热门检索词 Top 6" icon="star" more="点击可追问" />
          {(a?.hot_queries || []).slice(0, 6).map((h, i) => (
            <div className="rank-row" key={i} onClick={() => askFromTopbar(h.question)} style={{ cursor: 'pointer' }}>
              <span className="rk">{i + 1}</span><span className="rn">{h.question}</span><span className="rb">{h.count.toLocaleString()} 次</span>
            </div>
          ))}
          {!a?.hot_queries?.length && <div className="au-empty">暂无热门检索词</div>}
        </div>
      </div>
    </section>
  );
};
