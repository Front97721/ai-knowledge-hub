import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { bpDepts, bpFrame, bpJobData, bpRules, bpScenes } from '../data/blueprint';
import { ICONS, Icon } from '../components/common/Icon';
import { SecHead } from '../components/common/Primitives';

const STAGES = [
  { n: 1, tag: 'STAGE 01 · 搭框架', title: '知识库框架梳理', desc: '部门 → 模块 → 知识项 → 存储形式，把散落的企业知识资产理成一套可落地的目录与表结构', price: '¥10,000', unit: '/ 单', link: '对应方案 4.1' },
  { n: 2, tag: 'STAGE 02 · 自动写入', title: 'CLI / MCP 数据通路', desc: '设计「资料从哪来、写到哪、存到哪」，日报、花名册、客户档案由 AI 自动汇总入库', price: '¥100,000', unit: '/ 单', link: '对应方案 4.3' },
  { n: 3, tag: 'STAGE 03 · Skills 商业化', title: '岗位工作 → Skills', desc: '统计岗位日/周/月/季动作，开发成定时型与人机协同型 Skills，按条报价', price: '¥1,000,000', unit: '/ 大单', link: '对应方案 4.6' },
];

const FORM_NAME: Record<string, string> = { doc: '知识库文档', tbl: '多维表格' };

export const BlueprintPage: React.FC = () => {
  const { toast } = useApp();
  const [tab, setTab] = useState<'frame' | 'flow' | 'jobs'>('frame');
  const [stage, setStage] = useState(1);
  const [dept, setDept] = useState('全部部门');
  const [scene, setScene] = useState(0);
  const [job, setJob] = useState(0);
  const [count, setCount] = useState(200);
  const [price, setPrice] = useState(5000);

  const frameRows = useMemo(() => bpFrame.filter((r) => dept === '全部部门' || r.dept === dept), [dept]);
  const currentScene = bpScenes[scene];
  const currentJob = bpJobData[job];
  const total = count * price;

  const exportPlan = () => {
    const lines = [
      '# 企业 AI 知识中枢 · 三阶段交付方案',
      '',
      ...STAGES.map((s) => `## ${s.tag} ${s.title}\n${s.desc}\n报价：${s.price}${s.unit}（${s.link}）`),
      '',
      '## 第三阶段按条计价测算',
      `Skills 条数：${count}，单价：¥${price.toLocaleString()} / 条，合同总额：¥${total.toLocaleString()}`,
      '',
      '## 知识库框架清单',
      ...bpFrame.map((r) => `- ${r.dept} / ${r.mod} / ${r.item}（${FORM_NAME[r.form] || r.form}，${r.freq}，负责人 ${r.owner}）`),
      '',
      '## MCP 写入规则',
      ...bpRules.map((r) => `- ${r.tool}：${r.src} → ${r.dst}（${r.trig}，${r.mode}）`),
    ];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `enterprise-ai-delivery-plan-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast('交付方案已导出为 Markdown');
  };

  return (
    <section className="page active" id="page-blueprint">
      <div className="page-head">
        <div><h1><span className="bar" />三阶段交付蓝图</h1><p>知识库框架 → AI 自动写入 → 岗位 Skills 商业化，对应技术方案 4.1 / 4.3 / 4.6</p></div>
        <button className="btn btn-gold" onClick={exportPlan}>导出方案</button>
      </div>

      <div className="bp-stages">
        {STAGES.map((s) => (
          <div key={s.n} className={`bp-stage ${stage === s.n ? 'active' : ''}`} onClick={() => { setStage(s.n); setTab(s.n === 1 ? 'frame' : s.n === 2 ? 'flow' : 'jobs'); }}>
            <div className="bs-n">{s.tag}</div><h3>{s.title}</h3><div className="bs-d">{s.desc}</div>
            <div className="bs-foot"><div className="bs-price">{s.price}<small>{s.unit}</small></div><div className="bs-link">{s.link}</div></div>
          </div>
        ))}
      </div>

      <div className="bp-tabs" id="bpTabs">
        <div className={`bp-tab ${tab === 'frame' ? 'active' : ''}`} onClick={() => { setTab('frame'); setStage(1); }}>① 知识库框架蓝图</div>
        <div className={`bp-tab ${tab === 'flow' ? 'active' : ''}`} onClick={() => { setTab('flow'); setStage(2); }}>② 数据写入规则</div>
        <div className={`bp-tab ${tab === 'jobs' ? 'active' : ''}`} onClick={() => { setTab('jobs'); setStage(3); }}>③ 岗位盘点与报价测算</div>
      </div>

      {tab === 'frame' && <div className="bp-panel active" id="bp-frame">
        <div className="bp-note">第一阶段交付物：一个公司有多少<b>部门</b>、每个部门下多少<b>模块</b>、每个模块下有哪些<b>知识与资料</b>、哪些用<b>文档</b>存、哪些用<b>表格</b>存。这张蓝图本身就是可收费的咨询产物，落地为飞书知识库 / Notion 的目录结构与多维表格。</div>
        <div className="bp-stats" id="bpFrameStats">
          <div className="card bp-stat"><div className="v">{bpDepts.length - 1}</div><div className="k">部门</div></div>
          <div className="card bp-stat"><div className="v">{bpFrame.length}</div><div className="k">知识项</div></div>
          <div className="card bp-stat"><div className="v">{bpFrame.filter((r) => r.form === 'doc').length}</div><div className="k">文档类</div></div>
          <div className="card bp-stat"><div className="v">{bpFrame.filter((r) => r.form === 'tbl').length}</div><div className="k">表格类</div></div>
        </div>
        <div className="card" style={{ padding: '16px 18px' }}>
          <SecHead title="部门 / 模块 / 知识项框架" more={`显示 ${frameRows.length} 项`} />
          <div className="bp-chips" id="bpDeptChips">
            {bpDepts.map((d) => <span key={d} className={`chip ${dept === d ? 'active' : ''}`} onClick={() => setDept(d)}>{d}</span>)}
          </div>
          <div style={{ overflowX: 'auto' }}><table className="bp-table"><thead><tr><th>部门</th><th>业务模块</th><th>知识 / 资料项</th><th>存储形式</th><th>更新频率</th><th>负责人</th></tr></thead><tbody id="bpFrameBody">
            {frameRows.map((r, i) => <tr key={i}><td>{r.dept}</td><td>{r.mod}</td><td>{r.item}</td><td>{FORM_NAME[r.form] || r.form}</td><td>{r.freq}</td><td>{r.owner}</td></tr>)}
          </tbody></table></div>
        </div>
      </div>}

      {tab === 'flow' && <div className="bp-panel active" id="bp-flow">
        <div className="bp-note">第二阶段核心是先把<b>规则</b>设计好：所有资料应该从哪里来、应该写到哪里、存到哪里。规则通过 <b>MCP 工具网关</b>注册，Agent 只按 Schema 调用，不直接碰业务系统；写库前经幂等键与人工审核，全程留审计日志。</div>
        <div className="bp-chips" id="bpSceneChips">
          {bpScenes.map((s, i) => <span key={s.name} className={`chip ${scene === i ? 'active' : ''}`} onClick={() => setScene(i)}>{s.name}</span>)}
        </div>
        <div className="card" style={{ padding: '16px 18px', marginBottom: 16 }}>
          <SecHead title="数据流向" more={currentScene.name} />
          <div className="bp-flow" id="bpFlow">
            {currentScene.flow.map((f: any, i: number) => (
              <React.Fragment key={i}>
                {i > 0 && <div className="bp-farr">→</div>}
                <div className="bp-fnode"><div className="fk">{f.k}</div><div className="fv">{f.v}</div><div className="fd">{f.d}</div></div>
              </React.Fragment>
            ))}
          </div>
          <div className="bp-mini" id="bpSceneDesc">{currentScene.desc}</div>
        </div>
        <div className="card" style={{ padding: '16px 18px' }}>
          <SecHead title="写入规则清单" more="MCP 工具网关 · 4.3" />
          <div style={{ overflowX: 'auto' }}><table className="bp-table"><thead><tr><th>规则 / 工具</th><th>数据来源</th><th>写入目标</th><th>触发方式</th><th>写入模式</th><th>状态</th></tr></thead><tbody id="bpRuleBody">
            {bpRules.map((r, i) => <tr key={i}><td>{r.tool}</td><td>{r.src}</td><td>{r.dst}</td><td>{r.trig}</td><td>{r.mode}</td><td><span className="st st-ok">已注册</span></td></tr>)}
          </tbody></table></div>
        </div>
      </div>}

      {tab === 'jobs' && <div className="bp-panel active" id="bp-jobs">
        <div className="bp-note">第三阶段：把每个岗位<b>从上班第一秒到下班最后一秒</b>做了哪些事，以及每周、每月、每季度的动作全部统计出来，再让 AI 开发成 Skills。<b>不用人盯着</b>的做成定时任务夜间执行；<b>需要人盯</b>的做成人机协同型，人工确认后才进下一步。</div>
        <div className="bp-jobs">
          <div className="bp-joblist" id="bpJobList">
            {bpJobData.map((j, i) => <div key={j.name} className={`bp-job ${job === i ? 'active' : ''}`} onClick={() => setJob(i)}>
              <b>{j.name}</b><span>{j.actions.length} 个动作</span>
            </div>)}
          </div>
          <div className="card" style={{ padding: '16px 18px' }}>
            <SecHead title="岗位动作清单" more={currentJob.name} />
            <div style={{ overflowX: 'auto' }}><table className="bp-table"><thead><tr><th>工作动作</th><th>频率</th><th>是否需人盯</th><th>Skill 类型</th><th>报价</th></tr></thead><tbody id="bpJobBody">
              {currentJob.actions.map((a: any, i: number) => <tr key={i}><td>{a.n}</td><td>{a.f}</td><td>{a.h ? '需要人工审核' : '无人值守'}</td><td>{a.t === 'hitl' ? '人机协同型' : '定时型'}</td><td>¥{a.p.toLocaleString()} / 条</td></tr>)}
            </tbody></table></div>
          </div>
        </div>
        <div className="bp-calc">
          <h4><Icon paths={ICONS.grid} size={16} />按条计价测算</h4>
          <div className="bp-calc-row">
            <span>Skills 条数</span><input id="bpCount" type="number" value={count} min={1} onChange={(e) => setCount(Number(e.target.value) || 0)} />
            <span>×</span><span>单价</span>
            <select id="bpPrice" value={price} onChange={(e) => setPrice(Number(e.target.value))}>
              <option value={2000}>¥2,000 / 条（标准）</option>
              <option value={3000}>¥3,000 / 条</option>
              <option value={5000}>¥5,000 / 条（复杂业务）</option>
            </select>
            <div className="bp-calc-out"><small>合同总额</small><span id="bpTotal">¥{total.toLocaleString()}</span></div>
          </div>
          <div className="bp-mini" style={{ marginTop: 9 }} id="bpCalcNote">
            按 {count} 条 × ¥{price.toLocaleString()} 测算，对应原文「两百条乘以五千块就是一百万」的报价模型；实际按岗位盘点结果与客户确认的 SLA 定价。
          </div>
        </div>
      </div>}
    </section>
  );
};
