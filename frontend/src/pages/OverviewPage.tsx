import React, { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { Analytics, PortalDocument } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { MetricCard, SecHead } from '../components/common/Primitives';

const COLORS = ['var(--gold)', 'var(--blue)', 'var(--green)', 'var(--purple)', 'var(--amber)', 'var(--ink3)'];

export const OverviewPage: React.FC = () => {
  const { toast, navigate, setFocusCategory } = useApp();
  const [a, setA] = useState<Analytics | null>(null);
  const [docs, setDocs] = useState<PortalDocument[]>([]);
  useEffect(() => {
    api.analytics().then(setA).catch(() => {});
    api.documents().then(setDocs).catch(() => {});
  }, []);

  const top = (a?.categories || []).filter((c) => c.parent_name === '全部文档' && c.name !== '全部文档');
  const childrenOf = (name: string) => (a?.categories || []).filter((c) => c.parent_name === name);
  const tags = a?.tags || [];
  const maxTag = Math.max(1, ...tags.map((t) => t.count));
  const coverage = a?.dept_coverage || [];

  const openCat = (name: string) => {
    setFocusCategory(name);
    navigate('catalog');
  };

  const exportReport = () => {
    const rows: (string | number)[][] = [
      ['指标', '数值'],
      ['文档总数', a?.doc_count ?? docs.length],
      ['知识切片', a?.chunk_count ?? 0],
      ['问答累计', a?.chats ?? 0],
      ['审计留痕', a?.audit_total ?? 0],
      ['工具调用', a?.tool_calls ?? 0],
      [],
      ['分类', '关联知识数', '占比', '负责人'],
      ...(a?.categories || []).map((c) => [c.name, c.count, `${c.share}%`, c.owner]),
      [],
      ['部门/模块', '知识文档数', '覆盖率'],
      ...coverage.map((c) => [c.label, c.doc_count, `${c.coverage}%`]),
    ];
    const csv = '\ufeff' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `knowledge-asset-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast('知识资产报告已导出');
  };

  return (
    <section className="page active" id="page-overview">
      <div className="page-head"><div><h1><span className="bar" />知识总览</h1><p>企业知识资产分布、标签体系与部门覆盖情况 · 实时统计自数据库</p></div>
        <button className="btn btn-gold" onClick={exportReport}>导出报告</button></div>
      <div className="grid dash-stats">
        <MetricCard label="知识资产总数" value={a?.doc_count ?? docs.length} tone="mi-doc" icon="doc" />
        <MetricCard label="知识切片" value={a?.chunk_count ?? 0} tone="mi-update" icon="grid" />
        <MetricCard label="审计留痕" value={a?.audit_total ?? 0} tone="mi-review" icon="shield" />
        <MetricCard label="工具调用" value={a?.tool_calls ?? 0} tone="mi-empty" icon="flow" />
      </div>
      <div className="grid ov-grid">
        <div className="card map-card">
          <SecHead title="知识地图" icon="graph" more="管理分类 ›" onMore={() => navigate('catalog')} />
          <div className="know-map">
            {top.flatMap((cat, i) => {
              const subs = childrenOf(cat.name);
              return [
                <div className="km-node km-l1" key={`${cat.id}-l1`} onClick={() => openCat(cat.name)}>
                  {cat.name}<span>{cat.count}</span>
                </div>,
                <div className="km-node km-l2" key={`${cat.id}-l2`} onClick={() => openCat(cat.name)}>
                  {subs[0]?.name || cat.name}
                </div>,
                <div className="km-node km-l3" key={`${cat.id}-l3`} onClick={() => openCat(subs[1]?.name || cat.name)}>
                  {subs[1]?.name || `${cat.count} 篇知识`}
                </div>,
              ];
            })}
          </div>
        </div>
        <div className="card cloud-card">
          <SecHead title="热门标签云" icon="star" more="从真实文档抽取" />
          <div className="tag-cloud">
            {tags.map((t, i) => (
              <span className="tc" key={t.label}
                style={{ fontSize: `${12 + Math.round((t.count / maxTag) * 8)}px`, color: COLORS[i % COLORS.length] }}
                onClick={() => toast(`标签「${t.label}」关联 ${t.count} 处知识`)}>{t.label}</span>
            ))}
            {!tags.length && <div className="au-empty">暂无标签</div>}
          </div>
        </div>
      </div>
      <div className="grid ov-bottom">
        <div className="card trend-card">
          <SecHead title="部门知识覆盖率" icon="trend" more="按已沉淀知识计算" />
          {coverage.map((c) => <div className="cov-row" key={c.label}>
            <span className="cv-name">{c.label}</span><div className="cv-track"><i style={{ width: `${c.coverage}%` }} /></div>
            <span className="cv-num">{c.coverage}% · {c.doc_count} 篇</span>
          </div>)}
          {!coverage.length && <div className="au-empty">暂无部门数据</div>}
        </div>
        <div className="card trend-card">
          <SecHead title="高频引用知识 Top 6" icon="star" />
          {(a?.hot_docs || []).slice(0, 6).map((h, i) => (
            <div className="rank-row" key={i}><span className="rk">{i + 1}</span><span className="rn">{h.title}</span><span className="rb">{h.count.toLocaleString()} 次</span></div>
          ))}
        </div>
      </div>
    </section>
  );
};
