import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import type { Analytics } from '../types';
import { MetricCard } from '../components/common/Primitives';

const INTENT_COLORS = ['#d9a441', '#0891b2', '#d97706', '#5b9bd5'];
const COST_COLORS = ['var(--gold)', 'var(--blue)', 'var(--amber)', 'var(--ink4)'];

export const DashPage: React.FC = () => {
  const [range, setRange] = useState<'7d' | '30d'>('7d');
  const [a, setA] = useState<Analytics | null>(null);
  useEffect(() => { api.analytics(range).then(setA).catch(() => {}); }, [range]);
  const daily = a?.daily || [];
  const max = Math.max(1, ...daily.map((d) => d.count));
  const cacheHits = daily.reduce((s, d) => s + d.cache, 0);
  const intents = a?.intents || [];
  const intentTotal = Math.max(1, intents.reduce((s, x) => s + x.value, 0));
  let acc = 0;
  const intentGradient = intents.map((x, i) => {
    const from = acc / intentTotal * 100;
    acc += x.value;
    return `${INTENT_COLORS[i % INTENT_COLORS.length]} ${from}% ${acc / intentTotal * 100}%`;
  }).join(',');
  const cost = a?.cost || [];
  const costTotal = Math.max(1, cost.reduce((s, x) => s + x.amount, 0));

  return (
    <section className="page active" id="page-dash">
      <div className="page-head"><div><h1><span className="bar" />数据看板</h1><p>问答量、检索质量、成本消耗的全局视图 · 全部来自后端埋点</p></div>
        <button className="btn" onClick={() => setRange((r) => r === '7d' ? '30d' : '7d')}>
          {range === '7d' ? '近 7 天 ▾' : '近 30 天 ▾'}
        </button></div>
      <div className="grid dash-stats">
        <MetricCard label="问答总量" value={a?.chats ?? 0} delta={a?.deltas?.chats} tone="mi-doc" icon="chat" />
        <MetricCard label="语义缓存命中" value={cacheHits} delta={a?.deltas?.cache} tone="mi-update" icon="refresh" />
        <MetricCard label="文档总数" value={a?.doc_count ?? 0} delta={a?.deltas?.docs} tone="mi-empty" icon="doc" />
        <MetricCard label="工具调用" value={a?.tool_calls ?? 0} delta={a?.deltas?.tools} tone="mi-review" icon="flow" />
      </div>
      <div className="grid chart-grid">
        <div className="card chart-card">
          <h3>问答量趋势</h3><div className="sub">真实埋点 · 金色为总量，灰色为缓存命中</div>
          <div className="bars"><div className="yl"><span>{max}</span><span>{Math.round(max / 2)}</span><span>0</span></div>
            {daily.map((d, i) => (
              <div className="bar-group" key={i}>
                <div className="bar" style={{ height: `${Math.max(8, Math.round((d.count / max) * 100))}%` }} />
                <div className="bar b2" style={{ height: `${Math.max(4, Math.round((d.cache / max) * 100))}%` }} />
                <span className="lbl">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card chart-card">
          <h3>问答意图分布</h3><div className="sub">按问题类型统计</div>
          <div className="donut-wrap"><div className="donut" style={{ background: intentGradient || 'var(--ink4)' }}>
            <div className="donut-c"><b>{a?.chats ?? 0}</b><span>总问答</span></div></div>
            <div className="legend-d">
              {intents.map((x, i) => (
                <div key={x.label}><i style={{ background: INTENT_COLORS[i % INTENT_COLORS.length] }} />{x.label} <b>{x.value}%</b></div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="grid bottom-grid">
        <div className="card chart-card"><h3>热门知识库</h3><div className="sub">按问答引用次数</div>
          <table className="mini-table">
            {(a?.hot_docs || []).slice(0, 5).map((h, i) => <tr key={i}><td>{h.title}</td><td>{h.count.toLocaleString()} 次</td></tr>)}
          </table>
        </div>
        <div className="card chart-card"><h3>成本构成</h3><div className="sub">本月 API 消耗（模型分级路由）</div>
          {cost.map((c, i) => (
            <div className="cost-line" key={c.label}><span>{c.label}</span>
              <div className="track"><i style={{ width: `${Math.round(c.amount / costTotal * 100)}%`, background: COST_COLORS[i % COST_COLORS.length] }} /></div>
              <b>¥{c.amount.toLocaleString()}</b></div>
          ))}
          <div style={{ marginTop: 16, background: 'var(--gold-soft)', borderRadius: 8, padding: 10, fontSize: 10.5, color: 'var(--gold)' }}>
            语义缓存命中 {cacheHits} 次，累计节省约 ¥{(cacheHits * 1.2).toFixed(0)}
          </div>
        </div>
      </div>
    </section>
  );
};
