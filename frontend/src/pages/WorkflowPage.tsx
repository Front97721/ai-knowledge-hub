import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { AuditLog, Workflow, WorkflowDag, WorkflowNode, WorkflowRun } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { AuditItem, Empty, formatTime } from '../components/common/Primitives';

const NODE_W = 168;
const NODE_H = 56;
const CANVAS_W = 1200;
const CANVAS_H = 760;

const PALETTE = [
  { type: 'source', name: '定时触发', icon: 'clock', cls: 'ni-trigger', label: '拉取会话记录', source: 'feishu_wiki', scope: '最近 24 小时' },
  { type: 'llm', name: 'LLM 处理', icon: 'star', cls: 'ni-llm', label: '抽取客户字段', source: 'mock-llm', scope: '置信度 ≥ 0.85' },
  { type: 'tool', name: 'MCP 工具', icon: 'flow', cls: 'ni-tool', label: '调用业务工具', source: 'feishu_bitable_create_records', scope: '客户档案表' },
  { type: 'approval', name: '人工审核', icon: 'review', cls: 'ni-review', label: '人工审核', source: 'reviewer', scope: '高风险写库前确认' },
  { type: 'write', name: '写入知识库', icon: 'book', cls: 'ni-write', label: '写入知识库', source: 'kb_default', scope: '客户知识库' },
] as const;

const NODE_ICON: Record<string, keyof typeof ICONS> = {
  source: 'clock', llm: 'star', approval: 'review', tool: 'flow', write: 'book',
};

const SOURCE_OPTIONS: Record<string, string[]> = {
  source: ['feishu_wiki', 'feishu_bitable', 'local_file', 'webhook'],
  llm: ['mock-llm', 'gpt-4o', 'deepseek-chat'],
  tool: ['feishu_bitable_create_records', 'kb_search', 'feishu_wiki_update'],
  approval: ['admin', 'reviewer', 'kb_owner'],
  write: ['kb_default', 'feishu_bitable', 'feishu_wiki'],
};

function normalizeDag(dag: Workflow['dag']): WorkflowDag {
  const nodes = (dag?.nodes || []).map((n, i) => ({
    ...n,
    x: typeof n.x === 'number' ? n.x : 220,
    y: typeof n.y === 'number' ? n.y : 30 + i * 110,
    config: n.config || { source: '', scope: '', retry: 3 },
  }));
  return { nodes, edges: (dag?.edges || []).map((e) => ({ from: e.from, to: e.to })) };
}

function wouldCycle(nodes: WorkflowNode[], edges: { from: string; to: string }[], from: string, to: string): boolean {
  if (from === to) return true;
  const adj = new Map<string, string[]>();
  edges.forEach((e) => adj.set(e.from, [...(adj.get(e.from) || []), e.to]));
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    (adj.get(cur) || []).forEach((nxt) => stack.push(nxt));
  }
  return false;
}

function edgePath(a: WorkflowNode, b: WorkflowNode): string {
  const x1 = (a.x || 0) + NODE_W;
  const y1 = (a.y || 0) + NODE_H / 2;
  const x2 = b.x || 0;
  const y2 = (b.y || 0) + NODE_H / 2;
  const dx = Math.max(45, Math.abs(x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export const WorkflowPage: React.FC = () => {
  const { toast, bumpAudit } = useApp();
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [selected, setSelected] = useState(0);
  const [dag, setDag] = useState<WorkflowDag>({ nodes: [], edges: [] });
  const [selectedNode, setSelectedNode] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string>('');
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('客户工单自动分派');
  const [newCron, setNewCron] = useState('0 3 * * *');
  const [confirmDel, setConfirmDel] = useState(false);
  const [draft, setDraft] = useState({ label: '', type: 'source', source: '', scope: '', retry: 3 });

  const dagRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const loadMeta = useCallback(() => {
    Promise.all([
      api.workflows().catch(() => []),
      api.workflowRuns().catch(() => []),
      api.audit(300).catch(() => []),
    ]).then(([ws, rs, au]) => {
      setWorkflows(ws);
      setRuns(rs);
      setLogs(au.filter((l) => l.source === 'flow' || l.action.includes('工作流')));
    });
  }, []);

  useEffect(() => { loadMeta(); }, [loadMeta]);

  const wf = workflows[selected] || workflows[0];
  useEffect(() => {
    if (wf?.dag) {
      setDag(normalizeDag(wf.dag));
      setSelectedNode('');
      setDirty(false);
      setConnectFrom('');
      setConfirmDel(false);
    }
  }, [wf?.id]);

  const node = dag.nodes.find((n) => n.id === selectedNode) || dag.nodes[0];
  useEffect(() => {
    if (!node) return;
    setDraft({
      label: node.label || '',
      type: node.type || 'source',
      source: node.config?.source || SOURCE_OPTIONS[node.type]?.[0] || '',
      scope: node.config?.scope || '',
      retry: node.config?.retry ?? 3,
    });
  }, [node?.id, node?.label, node?.type, node?.config?.source, node?.config?.scope, node?.config?.retry]);

  const run = runs.find((r) => r.workflow_id === wf?.id) || runs[0] || null;
  const status = run?.status || 'idle';
  const completed = new Set(run?.node_states?.completed || []);
  const statusText = status === 'waiting' ? '等待人工审核' : status === 'success' ? '执行完成' : status === 'rejected' || status === 'failed' ? '已终止' : status === 'running' ? '执行中' : '待运行';
  const statusCls = status === 'waiting' ? 'paused' : status === 'success' ? 'done' : status === 'failed' || status === 'rejected' ? 'err' : 'running';

  const refreshAfterWrite = useCallback(() => {
    bumpAudit();
    Promise.all([api.workflowRuns().catch(() => []), api.audit(300).catch(() => [])])
      .then(([rs, au]) => {
        setRuns(rs);
        setLogs(au.filter((l) => l.source === 'flow' || l.action.includes('工作流')));
      });
  }, [bumpAudit]);

  const persistDag = useCallback(async (next: WorkflowDag, extra: Record<string, unknown> = {}) => {
    if (!wf) return;
    try {
      const updated = await api.updateWorkflow(wf.id, { dag: next, ...extra });
      setWorkflows((prev) => prev.map((x) => (x.id === wf.id ? updated : x)));
      setDag(normalizeDag(updated.dag));
      setDirty(false);
      refreshAfterWrite();
      return updated;
    } catch (e: any) {
      toast(e.message || '保存失败');
      return null;
    }
  }, [wf, refreshAfterWrite, toast]);

  // 从组件面板拖入新节点
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const type = e.dataTransfer.getData('application/x-wf-type');
    if (!type || !dagRef.current) return;
    const preset = PALETTE.find((p) => p.type === type);
    if (!preset) return;
    const rect = dagRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(CANVAS_W - NODE_W, Math.round(e.clientX - rect.left - NODE_W / 2)));
    const y = Math.max(0, Math.min(CANVAS_H - NODE_H, Math.round(e.clientY - rect.top - NODE_H / 2)));
    const id = `n_${Date.now().toString(36).slice(-6)}`;
    const newNode: WorkflowNode = {
      id, type: preset.type, label: preset.label, x, y,
      config: { source: preset.source, scope: preset.scope, retry: 3 },
    };
    const next = { ...dag, nodes: [...dag.nodes, newNode] };
    setDag(next); setSelectedNode(id);
    await persistDag(next);
    toast(`已添加「${preset.name}」节点并落库`);
  };

  // 画布内拖动节点
  const startDrag = (e: React.PointerEvent, n: WorkflowNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedNode(n.id);
    dragRef.current = { id: n.id, startX: e.clientX, startY: e.clientY, origX: n.x || 0, origY: n.y || 0, moved: false };
    setDragging(true);
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const nx = Math.max(0, Math.min(CANVAS_W - NODE_W, Math.round(d.origX + e.clientX - d.startX)));
      const ny = Math.max(0, Math.min(CANVAS_H - NODE_H, Math.round(d.origY + e.clientY - d.startY)));
      d.moved = true;
      setDag((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === d.id ? { ...n, x: nx, y: ny } : n)),
      }));
      setDirty(true);
    };
    const onUp = async () => {
      const d = dragRef.current;
      setDragging(false);
      dragRef.current = null;
      if (d?.moved) await persistDag(dag);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, dag, persistDag]);

  // 端口连线
  const onPortClick = async (e: React.MouseEvent, id: string, kind: 'in' | 'out') => {
    e.stopPropagation();
    if (kind === 'out') {
      setConnectFrom(id);
      toast('已选中输出端口，请点击目标节点左侧输入端口完成连线');
      return;
    }
    if (!connectFrom) return toast('请先点击上游节点右侧输出端口');
    if (wouldCycle(dag.nodes, dag.edges, connectFrom, id)) {
      setConnectFrom('');
      return toast('连线会形成环，DAG 不允许循环依赖');
    }
    if (dag.edges.some((ed) => ed.from === connectFrom && ed.to === id)) {
      setConnectFrom('');
      return toast('这两个节点已连线');
    }
    const next = { ...dag, edges: [...dag.edges, { from: connectFrom, to: id }] };
    setConnectFrom('');
    setDag(next);
    await persistDag(next);
    toast('连线已保存');
  };

  const removeEdge = async (from: string, to: string) => {
    const next = { ...dag, edges: dag.edges.filter((e) => !(e.from === from && e.to === to)) };
    setDag(next);
    await persistDag(next);
    toast('已删除连线');
  };

  const removeNode = async (id: string) => {
    if (dag.nodes.length <= 1) return toast('至少保留一个节点');
    const next = {
      nodes: dag.nodes.filter((n) => n.id !== id),
      edges: dag.edges.filter((e) => e.from !== id && e.to !== id),
    };
    setDag(next); setSelectedNode(next.nodes[0]?.id || '');
    await persistDag(next);
    toast('节点及其连线已删除');
  };

  const applyNode = async () => {
    if (!node || !draft.label.trim()) return toast('节点名称不能为空');
    const preset = PALETTE.find((p) => p.type === draft.type);
    const next: WorkflowDag = {
      ...dag,
      nodes: dag.nodes.map((n) => n.id === node.id ? {
        ...n,
        label: draft.label.trim(),
        type: draft.type,
        config: { source: draft.source, scope: draft.scope, retry: Number(draft.retry) || 0 },
      } : n),
    };
    setDag(next);
    const ok = await persistDag(next);
    if (ok) toast(`节点「${draft.label.trim()}」配置已保存，执行时将应用 ${preset?.name || draft.type} 参数`);
  };

  const saveAll = async () => {
    const ok = await persistDag(dag, { enabled: true, name: wf?.name });
    if (ok) toast(`已保存并启用「${wf?.name}」（${dag.nodes.length} 节点 / ${dag.edges.length} 连线）`);
  };

  const toggleEnabled = async () => {
    if (!wf) return;
    const enabled = wf.enabled === false;
    const updated = await api.updateWorkflow(wf.id, { enabled });
    if (updated) {
      setWorkflows((prev) => prev.map((x) => (x.id === wf.id ? updated : x)));
      refreshAfterWrite();
      toast(enabled ? '工作流已启用' : '工作流已停用');
    }
  };

  const start = async () => {
    if (!wf) return toast('暂无工作流');
    if (dirty) { await persistDag(dag); }
    setBusy(true);
    try {
      const r = await api.runWorkflow(wf.id, false);
      setRuns((prev) => [r, ...prev]);
      toast(r.status === 'waiting' ? '试运行已启动，在人工审核节点中断等待确认' : '试运行已完成');
      refreshAfterWrite();
    } catch (e: any) { toast(e.message || '启动失败'); }
    finally { setBusy(false); }
  };

  const stepNext = async () => {
    if (!run) return;
    setBusy(true);
    try {
      const r = await api.stepWorkflow(run.id);
      setRuns((prev) => prev.map((x) => (x.id === r.id ? r : x)));
      toast(r.status === 'waiting' ? '已推进至人工审核节点并中断' : '已执行下一步');
      refreshAfterWrite();
    } catch (e: any) { toast(e.message || '单步执行失败'); }
    finally { setBusy(false); }
  };

  const decide = async (decision: 'approve' | 'reject') => {
    if (!run) return;
    setBusy(true);
    try {
      const r = await api.resumeWorkflow(run.id, decision);
      setRuns((prev) => prev.map((x) => (x.id === r.id ? r : x)));
      toast(decision === 'approve'
        ? (r.status === 'waiting' ? '已通过，继续推进至下一个审核节点' : '审核通过，剩余节点已执行完成')
        : '已终止本次执行');
      refreshAfterWrite();
    } catch (e: any) { toast(e.message || '决策失败'); }
    finally { setBusy(false); }
  };

  const createNew = async () => {
    if (!newName.trim()) return toast('请输入工作流名称');
    try {
      const created = await api.createWorkflow({
        name: newName.trim(), cron: newCron.trim(),
        dag: {
          nodes: [{ id: 'n_start', type: 'source', label: '定时触发', x: 220, y: 60,
            config: { source: 'feishu_wiki', scope: '最近 24 小时', retry: 3 } }],
          edges: [],
        },
      });
      setWorkflows((prev) => [...prev, created]);
      setSelected(workflows.length);
      setDag(normalizeDag(created.dag));
      setSelectedNode('n_start');
      setShowNew(false);
      refreshAfterWrite();
      toast(`已新建「${created.name}」，可从左侧拖入节点编排`);
    } catch (e: any) { toast(e.message || '新建失败'); }
  };

  const deleteCurrent = async () => {
    if (!wf) return;
    if (workflows.length <= 1) return toast('至少保留一条工作流');
    try {
      await api.deleteWorkflow(wf.id);
      const rest = workflows.filter((x) => x.id !== wf.id);
      setWorkflows(rest); setSelected(0); setConfirmDel(false);
      refreshAfterWrite();
      toast(`已删除「${wf.name}」`);
    } catch (e: any) { toast(e.message || '删除失败'); }
  };

  const nodeState = (id: string) => {
    if (completed.has(id)) return 'done';
    if (run?.current_node === id) return status === 'waiting' ? 'waiting' : 'running';
    if (status === 'failed' && run?.node_states?.waiting_node === id) return 'failed';
    return '';
  };
  const badgeText = (id: string) => {
    if (completed.has(id)) return '已完成';
    if (run?.current_node === id) return status === 'waiting' ? '待审核' : '执行中';
    return '';
  };

  return (
    <section className="page active" id="page-workflow">
      <div className="page-head"><div><h1><span className="bar" />工作流编排</h1><p>拖拽式 DAG 编排自动化流程 · 节点坐标/参数/连线实时落库 · 审核节点中断等待人工确认</p></div>
        <button className="btn btn-gold" onClick={saveAll}><Icon paths={ICONS.plus} />保存并启用</button></div>

      <div className="wf-layout">
        <div className="card wf-palette">
          <h3>节点组件 <span className="wf-hint">拖入画布</span></h3>
          {PALETTE.map((p) => (
            <div className="palette-item" key={p.type} draggable
              onDragStart={(e) => { e.dataTransfer.setData('application/x-wf-type', p.type); e.dataTransfer.effectAllowed = 'copy'; }}>
              <div className={`pi ${p.cls}`}><Icon paths={ICONS[p.icon]} size={15} /></div>{p.name}
            </div>
          ))}
          <div className="mini-note" style={{ marginTop: 12, background: 'var(--gold-soft)', borderRadius: 8, padding: 10, fontSize: 10.5, color: 'var(--gold)', lineHeight: 1.6 }}>
            拖入节点 → 拖动定位 → 点击右侧输出端口再点目标左侧输入端口连线；点击连线可删除。
          </div>
        </div>

        <div className="card wf-canvas">
          <div className="wf-canvas-head">
            <select className="wf-select" value={wf?.id || ''} onChange={(e) => setSelected(workflows.findIndex((x) => x.id === e.target.value))}>
              {workflows.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button className="btn btn-sm" onClick={() => setShowNew(true)}><Icon paths={ICONS.plus} size={12} />新建</button>
            <button className="btn btn-sm" onClick={toggleEnabled}>{wf?.enabled === false ? '启用' : '停用'}</button>
            {confirmDel ? <button className="btn btn-sm btn-danger" onClick={deleteCurrent}>确认删除</button>
              : <button className="btn btn-sm" onClick={() => setConfirmDel(true)}>删除</button>}
            <span className={`st ${wf?.enabled === false ? '' : 'st-ok'}`}>{wf?.enabled === false ? '已停用' : `${dag.nodes.length} 节点 · ${dag.edges.length} 连线`}</span>
            <button className="btn btn-sm" style={{ marginLeft: 'auto' }} id="runFlowBtn" disabled={busy} onClick={start}>
              <Icon paths={ICONS.run} size={12} />试运行
            </button>
            {status === 'running' && <button className="btn btn-sm btn-gold" disabled={busy} onClick={stepNext}>单步执行</button>}
          </div>
          {connectFrom && <div className="wf-connect-bar">连线中：点击目标节点左侧输入端口完成连接，或 <button className="link-btn" onClick={() => setConnectFrom('')}>取消</button></div>}
          <div className="canvas" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
            <div className="dag" ref={dagRef} style={{ width: CANVAS_W, height: CANVAS_H }}>
              <svg className="wf-edges" width={CANVAS_W} height={CANVAS_H}>
                <defs>
                  <marker id="wfArrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L0,6 L7,3 z" fill="var(--gold)" />
                  </marker>
                </defs>
                {dag.edges.map((e) => {
                  const a = dag.nodes.find((n) => n.id === e.from);
                  const b = dag.nodes.find((n) => n.id === e.to);
                  if (!a || !b) return null;
                  const d = edgePath(a, b);
                  return (
                    <g key={`${e.from}-${e.to}`} className="wf-edge">
                      <path d={d} className="wf-edge-hit" onClick={() => removeEdge(e.from, e.to)} />
                      <path d={d} className="wf-edge-line" markerEnd="url(#wfArrow)" />
                    </g>
                  );
                })}
              </svg>
              {dag.nodes.map((n) => {
                const ico = NODE_ICON[n.type] || 'flow';
                const st = nodeState(n.id);
                const btxt = badgeText(n.id);
                return (
                  <div key={n.id}
                    className={`node ${selectedNode === n.id ? 'sel' : ''} ${st}`}
                    style={{ top: n.y || 0, left: n.x || 0, width: NODE_W }}
                    onClick={() => setSelectedNode(n.id)}>
                    <span className={`wf-port in ${connectFrom && connectFrom !== n.id ? 'ready' : ''}`}
                      title="输入端口" onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => onPortClick(e, n.id, 'in')} />
                    <span className="wf-port out" title="输出端口：点击后选择目标节点"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => onPortClick(e, n.id, 'out')} />
                    <div className="nt" onPointerDown={(e) => startDrag(e, n)} style={{ cursor: 'grab' }}>
                      <span className={`ni ni-${ico}`}><Icon paths={ICONS[ico]} size={13} /></span>
                      <span className="node-label">{n.label}</span>
                    </div>
                    <div className="nd">{n.type} · {n.config?.source || '未配置'}{n.config?.retry ? ` · 重试${n.config.retry}` : ''}</div>
                    {btxt && <span className={`nbadge show ${st === 'done' ? 'ok' : st === 'waiting' ? 'wait' : 'err'}`}>{btxt}</span>}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="wf-inspect">
            <h4>节点配置 <span>{node?.id || '未选中'}</span></h4>
            <div className="field"><label>节点名称</label><input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></div>
            <div className="field"><label>节点类型</label>
              <select value={draft.type} onChange={(e) => {
                const t = e.target.value;
                setDraft({ ...draft, type: t, source: SOURCE_OPTIONS[t]?.[0] || '' });
              }}>
                {PALETTE.map((p) => <option key={p.type} value={p.type}>{p.name}</option>)}
              </select>
            </div>
            <div className="field"><label>SOURCE · 数据源 / 模型 / 工具</label>
              <select value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value })}>
                {(SOURCE_OPTIONS[draft.type] || []).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="field"><label>触发范围 / 参数</label><input value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })} /></div>
            <div className="field"><label>失败重试</label>
              <select value={draft.retry} onChange={(e) => setDraft({ ...draft, retry: Number(e.target.value) })}>
                {[0, 1, 3, 5].map((v) => <option key={v} value={v}>{v === 0 ? '不重试' : `${v} 次 · 指数退避`}</option>)}
              </select>
            </div>
            <div className="wf-inspect-actions">
              <button className="btn btn-gold btn-sm" onClick={applyNode} disabled={!node}>应用配置</button>
              <button className="btn btn-sm btn-danger" onClick={() => node && removeNode(node.id)} disabled={!node}>删除</button>
            </div>
          </div>
        </div>
      </div>

      <div className="flow-trace">
        <div className="card">
          <div className="ft-head"><Icon paths={ICONS.run} size={15} />实时执行日志<span className={`st ${statusCls}`} id="flowStatus">{statusText}</span></div>
          <div className="ft-log" id="flowLog">
            {(run?.node_states?.logs || []).length ? [...(run?.node_states?.logs || [])].reverse().slice(0, 8).map((entry, i) => (
              <div className="ft-row show" key={`${entry.node}-${i}`}>
                <div className={`ft-dot ${entry.status === 'approved' ? 'ft-wait' : 'ft-ok'}`}>●</div>
                <div className="ft-body"><b>{entry.label || entry.node}</b><span className="tm">{formatTime(entry.at).slice(11)}</span>
                  <div className="d">{entry.node} · {entry.status}{entry.config?.source ? ` · source=${entry.config.source}` : ''}</div></div>
              </div>
            )) : logs.length ? logs.slice(0, 8).map((l) => (
              <div className="ft-row show" key={l.id}>
                <div className={`ft-dot ${l.action.includes('中断') ? 'ft-wait' : l.action.includes('完成') ? 'ft-ok' : 'ft-run'}`}>●</div>
                <div className="ft-body"><b>{l.action}</b><span className="tm">{formatTime(l.created_at).slice(11)}</span><div className="d">{l.detail}</div></div>
              </div>
            )) : <div className="ft-empty">点击「试运行」查看节点逐步执行过程，每一步都会写入审计轨迹</div>}
          </div>
          {status === 'waiting' && <div className="ft-confirm" id="flowConfirm">
            <div className="tip"><Icon paths={ICONS.review} size={14} /><span>人工审核节点已中断，高风险写库需人工确认后再继续</span></div>
            <button className="btn btn-sm" disabled={busy} onClick={() => decide('reject')}>终止</button>
            <button className="btn btn-sm btn-gold" disabled={busy} onClick={() => decide('approve')}>确认继续</button>
          </div>}
        </div>
        <div className="card">
          <div className="ft-head"><Icon paths={ICONS.shield} size={15} />执行审计轨迹<span className="st" id="flowAuditSum">共 {logs.length} 条记录</span></div>
          <div className="audit-list" id="flowAuditList">
            {logs.slice(0, 12).map((l) => <AuditItem key={l.id} log={l} />)}
            {!logs.length && <Empty text="暂无工作流执行记录" />}
          </div>
        </div>
      </div>

      {showNew && <div className="modal-mask open" onClick={() => setShowNew(false)}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div className="modal-head"><h3>新建工作流</h3><span className="modal-x" onClick={() => setShowNew(false)}>×</span></div>
          <div className="modal-body">
            <div className="field"><label>工作流名称</label><input value={newName} onChange={(e) => setNewName(e.target.value)} /></div>
            <div className="field"><label>调度表达式（Cron，可留空）</label><input value={newCron} onChange={(e) => setNewCron(e.target.value)} /></div>
          </div>
          <div className="modal-foot">
            <button className="btn" onClick={() => setShowNew(false)}>取消</button>
            <button className="btn btn-gold" onClick={createNew}>创建并编排</button>
          </div>
        </div>
      </div>}
    </section>
  );
};
