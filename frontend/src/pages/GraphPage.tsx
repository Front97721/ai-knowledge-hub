import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { GraphData } from '../types';
import { ICONS, Icon } from '../components/common/Icon';

const COLORS: Record<string, string> = {
  hub: '#d9a441', product: '#d9a441', process: '#5b9bd5',
  training: '#a884cf', customer: '#5fb87a', org: '#e0a94b', tech: '#d9625b',
};
const TYPE_NAMES: Record<string, string> = {
  all: '全部', product: '产品资料', process: '流程规范', training: '培训材料',
  customer: '客户档案', org: '组织架构', tech: '技术方案',
};

interface PosNode { id: string; name: string; type: string; depth: number; x: number; y: number; r: number }

export const GraphPage: React.FC = () => {
  const { toast } = useApp();
  const [data, setData] = useState<GraphData | null>(null);
  const [filter, setFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [seed, setSeed] = useState(0);

  useEffect(() => { api.graph().then(setData).catch(() => {}); }, []);

  const nodes = useMemo<PosNode[]>(() => {
    if (!data) return [];
    const cx = 360, cy = 248;
    const out: PosNode[] = [{ id: 'hub', name: '企业知识中枢', type: 'hub', depth: 0, x: cx, y: cy, r: 28 }];
    const raw = data.nodes || [];
    const ring1 = raw.filter((n) => (n.depth || 0) <= 1);
    const ring2 = raw.filter((n) => (n.depth || 0) > 1);
    ring1.forEach((n, i) => {
      const a = (-90 + (i * 360) / Math.max(1, ring1.length) + seed * 7) * Math.PI / 180;
      out.push({ ...n, type: n.type || 'product', x: cx + Math.cos(a) * 125, y: cy + Math.sin(a) * 125, r: 17 });
    });
    ring2.forEach((n, i) => {
      const a = (-90 + (i * 360) / Math.max(1, ring2.length) + seed * 11) * Math.PI / 180;
      const r = 205 + (i % 2) * 18;
      out.push({ ...n, type: n.type || 'process', x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, r: 12 });
    });
    return out;
  }, [data, seed]);

  const edges = useMemo(() => {
    if (!data) return [];
    const list: { from: string; to: string }[] = [];
    const haveHub = new Set<string>();
    (data.nodes || []).forEach((n) => {
      if ((n.depth || 0) <= 1 && n.id !== 'hub' && !haveHub.has(n.id)) {
        list.push({ from: 'hub', to: n.id });
        haveHub.add(n.id);
      }
    });
    return list.concat(data.edges || []);
  }, [data]);

  const byId = (id: string) => nodes.find((n) => n.id === id);
  const focus = hover || sel;
  const neighbors = (id: string) => new Set(edges.filter((e) => e.from === id || e.to === id).flatMap((e) => [e.from, e.to]));
  const near = focus ? neighbors(focus) : null;

  const visible = (n: PosNode) => (filter === 'all' || n.type === filter || n.type === 'hub') &&
    (!keyword || n.name.toLowerCase().includes(keyword.toLowerCase()));
  const shownIds = new Set(nodes.filter(visible).map((n) => n.id));
  const cur = sel ? byId(sel) : null;
  const rels = sel ? edges.filter((e) => e.from === sel || e.to === sel) : [];

  return (
    <section className="page active" id="page-kg">
      <div className="page-head">
        <div><h1><span className="bar" />企业知识图谱</h1><p>实体 · 关系 · 语义关联的可视化知识网络 · 支撑多跳推理与精准检索</p></div>
        <button className="btn btn-gold" onClick={() => { setSeed((s) => s + 1); setSel(null); toast('已重新排布知识网络'); }}>
          <Icon paths={ICONS.refresh} size={13} />重新布局
        </button>
      </div>

      <div className="kg-stats" id="kgStats">
        <div className="card kg-stat"><div className="ki" style={{ background: 'var(--gold-soft)', color: 'var(--gold)' }}><Icon paths={ICONS.graph} size={17} /></div>
          <div><div className="kt">实体节点</div><div className="kn" id="kgNodeCount">{nodes.length}</div><div className="kd">由知识切片章节路径抽取</div></div></div>
        <div className="card kg-stat"><div className="ki" style={{ background: 'var(--blue-soft)', color: 'var(--blue)' }}><Icon paths={ICONS.flow} size={17} /></div>
          <div><div className="kt">关系边</div><div className="kn" id="kgEdgeCount">{edges.length}</div><div className="kd">含语义关联</div></div></div>
        <div className="card kg-stat"><div className="ki" style={{ background: 'var(--purple-soft)', color: 'var(--purple)' }}><Icon paths={ICONS.refresh} size={17} /></div>
          <div><div className="kt">知识覆盖率</div><div className="kn" id="kgCoverage">86%</div><div className="kd">核心部门已接入</div></div></div>
        <div className="card kg-stat"><div className="ki" style={{ background: 'var(--green-soft)', color: 'var(--green)' }}><Icon paths={ICONS.clock} size={17} /></div>
          <div><div className="kt">最近更新</div><div className="kn" id="kgUpdated">刚刚</div><div className="kd">增量抽取同步</div></div></div>
      </div>

      <div className="kg-layout">
        <div className="card kg-canvas-card">
          <div className="kg-canvas-head">
            <div className="kg-title"><Icon paths={ICONS.graph} size={15} />知识网络视图</div>
            <div className="kg-tools" id="kgTypeTabs">
              {Object.entries(TYPE_NAMES).map(([k, label]) => (
                <span key={k} className={`kg-tab ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>
                  <i style={{ background: COLORS[k] || 'var(--ink4)' }} />{label}
                </span>
              ))}
            </div>
          </div>
          <div className="kg-stage" id="kgStage">
            <svg id="kgSvg" viewBox="0 0 720 500" preserveAspectRatio="xMidYMid meet">
              {edges.map((e, i) => {
                const a = byId(e.from), b = byId(e.to);
                if (!a || !b || !shownIds.has(a.id) || !shownIds.has(b.id)) return null;
                const active = near ? (near.has(a.id) && near.has(b.id)) : true;
                return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                  stroke={active ? 'var(--gold-line)' : 'var(--line)'}
                  strokeWidth={active ? 1.6 : 1} opacity={active ? 0.85 : 0.25} />;
              })}
              {nodes.filter(visible).map((n) => {
                const active = !near || near.has(n.id) || n.id === focus;
                return (
                  <g key={n.id} style={{ cursor: 'pointer', opacity: active ? 1 : 0.28 }}
                    onClick={() => setSel(n.id)} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}>
                    <circle cx={n.x} cy={n.y} r={n.r + 5} fill={COLORS[n.type] || 'var(--gold)'} opacity={0.14} />
                    <circle cx={n.x} cy={n.y} r={n.r} fill={COLORS[n.type] || 'var(--gold)'} stroke={sel === n.id ? '#fff' : 'var(--panel)'} strokeWidth={sel === n.id ? 2.5 : 1.5} />
                    <text x={n.x} y={n.y + n.r + 13} textAnchor="middle" fill="var(--ink2)" fontSize="10.5">{n.name.slice(0, 10)}</text>
                  </g>
                );
              })}
            </svg>
            <div className="kg-hint">点击节点查看实体详情与关联关系 · 悬停高亮邻居</div>
            <div className="kg-legend" id="kgLegend">
              {Object.entries(TYPE_NAMES).slice(1).map(([k, label]) => <div key={k}><i style={{ background: COLORS[k] }} />{label}</div>)}
            </div>
          </div>
        </div>

        <div className="kg-side">
          <div className="card">
            <div className="kg-sec-title"><Icon paths={ICONS.search} size={14} />实体检索</div>
            <div className="kg-search-row"><Icon paths={ICONS.search} size={13} />
              <input type="text" id="kgSearch" placeholder="搜索实体名称..." value={keyword} onChange={(e) => setKeyword(e.target.value)} /></div>
            <div id="kgSearchResults">
              {keyword && nodes.filter((n) => n.name.includes(keyword)).slice(0, 6).map((n) => (
                <div className="kg-res" key={n.id} onClick={() => setSel(n.id)}><i style={{ background: COLORS[n.type] }} />{n.name}</div>
              ))}
            </div>
          </div>
          <div className="card" id="kgDetailCard">
            <div className="kg-sec-title"><Icon paths={ICONS.users} size={14} />实体详情</div>
            <div id="kgDetail">
              {cur ? <div className="kg-detail">
                <b style={{ color: COLORS[cur.type] || 'var(--gold)', fontSize: 14 }}>{cur.name}</b>
                <div className="kg-dmeta">类型：{TYPE_NAMES[cur.type] || cur.type} · 层级 L{cur.depth}</div>
                <p>来自真实文档章节路径抽取，已建立向量与关键词双索引，支持语义检索与多跳关联推理。</p>
              </div> : <div className="kg-empty">点击图谱中的节点<br />查看实体详情与关联关系</div>}
            </div>
          </div>
          <div className="card">
            <div className="kg-sec-title"><Icon paths={ICONS.flow} size={14} />关联关系</div>
            <div id="kgRelations">
              {rels.length ? rels.map((e, i) => (
                <div className="kg-rel" key={i}>{byId(e.from)?.name || e.from} <span>→</span> {byId(e.to)?.name || e.to}</div>
              )) : <div className="kg-empty">选择节点后显示关联关系</div>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
