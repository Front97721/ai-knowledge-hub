import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getToken } from '../api/client';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { AuditLog, CategoryNode, DocumentVersion, PortalDocument } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { AuditItem, Empty } from '../components/common/Primitives';

const STAGE_FILTERS = [
  { key: 'all', label: '全部状态' },
  { key: 'published', label: '已发布' },
  { key: 'pending', label: '待审核' },
  { key: 'draft', label: '草稿' },
] as const;

const VISIBILITY_LABEL: Record<string, string> = {
  public: '全员可见', dept: '按部门授权', role: '按角色授权（RBAC）', private: '仅管理员可见',
};

const fileIcon = (title: string) => {
  const ext = title.split('.').pop()?.toLowerCase();
  if (ext === 'pdf' || ext === 'pptx') return { c: 'f-p', t: 'P' };
  if (ext === 'xlsx') return { c: 'f-x', t: 'X' };
  if (ext === 'md') return { c: 'f-e', t: 'E' };
  return { c: 'f-w', t: 'W' };
};

const stageLabel = (s: string) => s === 'published' || s === 'active' ? '已发布' : s === 'pending' ? '待审核' : '草稿';
const parseTags = (s: string) => s.split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean);

interface TreeNode extends CategoryNode {
  children: TreeNode[];
  depth: number;
}

const buildTree = (cats: CategoryNode[]): TreeNode[] => {
  const map = new Map<string, TreeNode>();
  cats.forEach((c) => map.set(c.name, { ...c, children: [], depth: 0 }));
  const below = (candidate: string, ancestor: string) => {
    let cur = candidate;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      if (cur === ancestor) return true;
      seen.add(cur);
      cur = map.get(cur)?.parent_name || '';
    }
    return false;
  };
  const roots: TreeNode[] = [];
  cats.forEach((c) => {
    const node = map.get(c.name)!;
    const parent = c.parent_name ? map.get(c.parent_name) : undefined;
    if (parent && parent !== node && !below(parent.name, c.name)) parent.children.push(node);
    else roots.push(node);
  });
  const walk = (nodes: TreeNode[], depth: number) => nodes.forEach((n) => {
    n.depth = depth;
    walk(n.children, depth + 1);
  });
  walk(roots, 0);
  return roots;
};

const collectNames = (node: TreeNode): string[] => [
  node.name, ...node.children.flatMap(collectNames),
];

interface DocForm {
  title: string; category: string; source_type: string; owner: string;
  visibility: string; tags: string; content: string;
}

const emptyForm = (cats: CategoryNode[]): DocForm => ({
  title: '', category: cats.find((c) => c.name !== '全部文档')?.name || '未分类',
  source_type: 'local', owner: '', visibility: 'role', tags: '', content: '',
});

export const DocsPage: React.FC = () => {
  const { toast, bumpAudit } = useApp();
  const [docs, setDocs] = useState<PortalDocument[]>([]);
  const [selected, setSelected] = useState<PortalDocument | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [versions, setVersions] = useState<DocumentVersion[]>([]);
  const [keyword, setKeyword] = useState('');
  const [treeSel, setTreeSel] = useState('全部文档');
  const [stageFilter, setStageFilter] = useState('all');
  const [cats, setCats] = useState<CategoryNode[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [treeInit, setTreeInit] = useState(false);
  const [catForm, setCatForm] = useState<{ mode: 'add' | 'rename'; parent: string; targetId?: string; value: string } | null>(null);
  const [delCat, setDelCat] = useState<TreeNode | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const [uploadMode, setUploadMode] = useState<'file' | 'blank'>('file');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [form, setForm] = useState<DocForm>(emptyForm([]));
  const [tagInput, setTagInput] = useState('');
  const [detail, setDetail] = useState<{ title: string; action: string; actor: string; at: string; body: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([
      api.documents().catch(() => []),
      api.audit(300).catch(() => []),
      api.categories().catch(() => []),
    ]).then(([ds, au, cs]) => {
      setDocs(ds);
      setSelected((prev) => ds.find((d) => d.id === prev?.id) || ds[0] || null);
      setLogs(au.filter((l) => l.source === 'doc'));
      setCats(cs);
    });
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (selected?.id) api.documentVersions(selected.id).then(setVersions).catch(() => setVersions([]));
    else setVersions([]);
  }, [selected?.id]);

  const tree = useMemo(() => buildTree(cats), [cats]);
  const treeFlat = useMemo(() => new Map(tree.flatMap((root) => {
    const out: Array<[string, TreeNode]> = [];
    const walk = (n: TreeNode) => { out.push([n.name, n]); n.children.forEach(walk); };
    walk(root);
    return out;
  })), [tree]);

  useEffect(() => {
    if (!treeInit && cats.length) {
      setExpanded(Object.fromEntries(cats.map((c) => [c.name, true])));
      setTreeInit(true);
    }
  }, [cats, treeInit]);

  const selectedNames = useMemo(() => {
    if (treeSel === '全部文档') return null;
    const node = treeFlat.get(treeSel);
    return node ? new Set(collectNames(node)) : new Set([treeSel]);
  }, [treeSel, treeFlat]);

  const refresh = useCallback(() => {
    bumpAudit(); load();
    if (selected?.id) api.documentVersions(selected.id).then(setVersions).catch(() => setVersions([]));
  }, [bumpAudit, load, selected?.id]);

  const docLogs = logs.filter((l) =>
    l.target === selected?.title || (l.detail || '').includes(`doc=${selected?.id.slice(0, 8)}`));

  const changeStage = async (action: 'upload' | 'submit' | 'publish', id?: string) => {
    const target = docs.find((d) => d.id === (id || selected?.id));
    if (!target) return toast('请先选择文档');
    try {
      const r = await api.docStage(target.id, action);
      const label = action === 'upload' ? '上传新版本' : action === 'submit' ? '提交审核' : '发布版本';
      toast(`${label}成功 · ${r.version}${action === 'publish' ? ' · 切片已激活可检索' : ''}`);
      setMenuFor(null); refresh();
    } catch (e: any) { toast(e.message || '操作失败'); setMenuFor(null); }
  };

  const startAdd = (parent?: string) =>
    setCatForm({ mode: 'add', parent: parent || treeSel || '全部文档', value: '' });
  const startRename = (node: TreeNode) =>
    setCatForm({ mode: 'rename', parent: node.parent_name, targetId: node.id, value: node.name });

  const submitCat = async () => {
    if (!catForm) return;
    const name = catForm.value.trim();
    if (!name) return toast('请输入分类名称');
    try {
      if (catForm.mode === 'add') {
        await api.createCategory({ name, parent_name: catForm.parent });
        setExpanded((p) => ({ ...p, [catForm.parent]: true, [name]: true }));
        setTreeSel(name);
        toast(`分类「${name}」已创建于「${catForm.parent}」下`);
      } else if (catForm.targetId) {
        if (name === catForm.value) return setCatForm(null);
        await api.updateCategory(catForm.targetId, { name });
        if (treeSel === catForm.value) setTreeSel(name);
        toast(`分类已重命名为「${name}」`);
      }
      setCatForm(null); refresh();
    } catch (e: any) { toast(e.message || '操作失败'); }
  };

  const removeCat = async (node: TreeNode) => {
    try {
      await api.deleteCategory(node.id);
      if (treeSel === node.name) setTreeSel('全部文档');
      setDelCat(null);
      toast(`分类「${node.name}」已删除`);
      refresh();
    } catch (e: any) { toast(e.message || '删除失败'); setDelCat(null); }
  };

  const openUpload = () => {
    setForm(emptyForm(cats)); setUploadMode('file'); setUploadFile(null); setShowUpload(true);
  };
  const openEdit = (d?: PortalDocument) => {
    const t = d || selected;
    if (!t) return;
    if (d) setSelected(d);
    setForm({
      title: t.title, category: t.category || '未分类', source_type: t.source_type,
      owner: t.owner || '', visibility: t.visibility || 'role',
      tags: (t.tags || []).join(', '), content: t.content || '',
    });
    setMenuFor(null); setShowEdit(true);
  };

  const submitCreate = async () => {
    if (!form.title.trim()) return toast('请输入文档名称');
    try {
      const created = await api.createDocument({
        title: form.title.trim(), category: form.category, source_type: form.source_type,
        owner: form.owner.trim() || undefined, visibility: form.visibility,
        tags: parseTags(form.tags), content: form.content.trim(),
      });
      setSelected(created); setShowUpload(false); refresh();
      toast(`「${created.title}」已创建并生成切片（草稿，发布后可检索）`);
    } catch (e: any) { toast(e.message || '创建失败'); }
  };

  const submitUpload = async () => {
    if (!uploadFile) return toast('请先选择要上传的文件');
    const fd = new FormData();
    fd.append('file', uploadFile);
    fd.append('category', form.category);
    fd.append('owner', form.owner.trim());
    fd.append('visibility', form.visibility);
    fd.append('tags', parseTags(form.tags).join(','));
    try {
      setUploading(true);
      const created = await api.uploadDocument(fd);
      setSelected(created); setShowUpload(false); refresh();
      toast(`已解析 ${created.chunk_count || 0} 个语义切片，请校对正文`);
      openEdit(created);
    } catch (e: any) { toast(e.message || '上传解析失败'); }
    finally { setUploading(false); }
  };

  const downloadOriginal = async (d: PortalDocument) => {
    try {
      const token = getToken();
      const resp = await fetch(api.originalUrl(d.id), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('下载原件失败');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = d.original_filename || d.title;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast(`原件「${d.original_filename}」已开始下载`);
    } catch (e: any) { toast(e.message || '下载原件失败'); }
  };

  const submitEdit = async () => {
    if (!selected) return;
    const wasPublished = selected.stage === 'published' || selected.stage === 'active';
    try {
      const updated = await api.updateDocument(selected.id, {
        title: form.title.trim(), category: form.category, source_type: form.source_type,
        owner: form.owner.trim(), visibility: form.visibility,
        tags: parseTags(form.tags), content: form.content.trim(),
      });
      setSelected(updated); setShowEdit(false); refresh();
      toast(wasPublished && updated.stage === 'draft'
        ? '正文已重建切片并回退草稿，需重新提交审核'
        : `已保存，当前 ${updated.chunk_count || 0} 个语义切片`);
    } catch (e: any) { toast(e.message || '保存失败'); }
  };

  const deleteDoc = async (id: string) => {
    try {
      const r = await api.deleteDocument(id);
      setConfirmDel(null); setMenuFor(null); setSelected(null);
      refresh(); toast(`已删除「${r.title}」及其切片`);
    } catch (e: any) { toast(e.message || '删除失败'); }
  };

  const setTags = async (tags: string[]) => {
    if (!selected) return;
    try {
      const updated = await api.updateDocument(selected.id, { tags });
      setSelected(updated); setTagInput(''); refresh(); toast('标签已更新');
    } catch (e: any) { toast(e.message || '更新失败'); }
  };

  const setVisibility = async (v: string) => {
    if (!selected) return;
    try {
      const updated = await api.updateDocument(selected.id, { visibility: v });
      setSelected(updated); refresh(); toast(`可见范围已改为「${VISIBILITY_LABEL[v]}」`);
    } catch (e: any) { toast(e.message || '更新失败'); }
  };

  const showVersionDetail = (v: DocumentVersion) => setDetail({
    title: `${v.action} · v${v.version}`, action: v.action, actor: v.actor,
    at: v.at ? v.at.slice(0, 16).replace('T', ' ') : '—',
    body: `${v.detail}\n\n变更前：${JSON.stringify(v.before || {}, null, 2)}\n变更后：${JSON.stringify(v.after || {}, null, 2)}`,
  });
  const showLogDetail = (l: AuditLog) => setDetail({
    title: `${l.action} · ${l.target}`, action: l.action, actor: l.actor,
    at: l.created_at?.toString().slice(0, 16).replace('T', ' ') || '—',
    body: `${l.detail}\n\n变更前：${JSON.stringify(l.before || {}, null, 2)}\n变更后：${JSON.stringify(l.after || {}, null, 2)}`,
  });

  const filtered = docs.filter((d) => {
    const kw = keyword.toLowerCase();
    if (kw && ![d.title, d.category || '', d.owner || '', ...(d.tags || [])].some((x) => x.toLowerCase().includes(kw))) return false;
    if (selectedNames && !selectedNames.has(d.category || '未分类')) return false;
    if (stageFilter === 'published' && d.stage !== 'published' && d.stage !== 'active') return false;
    if (stageFilter !== 'all' && stageFilter !== 'published' && d.stage !== stageFilter) return false;
    return true;
  });

  useEffect(() => {
    if (selected && !filtered.some((d) => d.id === selected.id)) {
      setSelected(filtered[0] || null);
    }
  }, [treeSel, stageFilter, keyword, docs]);
  const fi = selected ? fileIcon(selected.title) : { c: 'f-w', t: 'W' };
  const canSubmit = selected?.stage === 'draft';
  const canPublish = selected?.stage === 'pending';

  const renderNode = (node: TreeNode) => {
    const hasKids = node.children.length > 0;
    const open = expanded[node.name] !== false;
    const isRoot = node.name === '全部文档';
    const names = new Set(collectNames(node));
    const count = docs.filter((d) => names.has(d.category || '未分类')).length;
    const isEditing = catForm?.mode === 'rename' && catForm.targetId === node.id;
    const isConfirmDel = delCat?.id === node.id;
    return (
      <React.Fragment key={node.id}>
        <div className={`tree-item ${treeSel === node.name ? 'active' : ''}`}
          style={{ paddingLeft: 6 + node.depth * 15 }}
          onClick={() => { setTreeSel(node.name); setDelCat(null); }}>
          <span className={`car ${hasKids ? '' : 'leaf'}`} onClick={(e) => {
            e.stopPropagation();
            if (hasKids) setExpanded((p) => ({ ...p, [node.name]: !open }));
          }}>{hasKids ? (open ? '▾' : '▸') : '·'}</span>
          {isEditing
            ? <span className="tree-edit-row" onClick={(e) => e.stopPropagation()}>
                <input className="tree-input" autoFocus value={catForm?.value || ''}
                  onChange={(e) => setCatForm(catForm ? { ...catForm, value: e.target.value } : null)}
                  onKeyDown={(e) => { if (e.key === 'Enter') submitCat(); if (e.key === 'Escape') setCatForm(null); }} />
                <i title="保存" onClick={submitCat}>✓</i>
              </span>
            : isConfirmDel
              ? <span className="tree-confirm" onClick={(e) => e.stopPropagation()}>
                  删除「{node.name}」？<i onClick={() => removeCat(node)}>是</i><i onClick={() => setDelCat(null)}>否</i>
                </span>
              : <>
                  <span className="tree-name">{node.name}</span>
                  <span className="cnt">{count}</span>
                  <span className="tree-ops">
                    <i title="新建子分类" onClick={(e) => { e.stopPropagation(); startAdd(node.name); }}>＋</i>
                    {!isRoot && <i title="重命名" onClick={(e) => { e.stopPropagation(); startRename(node); }}>✎</i>}
                    {!isRoot && <i title="删除分类" onClick={(e) => { e.stopPropagation(); setDelCat(node); }}>×</i>}
                  </span>
                </>}
        </div>
        {hasKids && open && node.children.map(renderNode)}
      </React.Fragment>
    );
  };

  const renderForm = (isEdit: boolean) => (
    <>
      <div className="field"><label>文档名称</label><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="例如：2026 差旅报销制度.docx" /></div>
      <div className="form-grid">
        <div className="field"><label>所属分类</label>
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {cats.filter((c) => c.name !== '全部文档').map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            <option value="未分类">未分类</option>
          </select>
        </div>
        <div className="field"><label>来源类型</label>
          <select value={form.source_type} onChange={(e) => setForm({ ...form, source_type: e.target.value })}>
            {['local', 'seed', 'feishu_wiki', 'notion', 'upload'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="field"><label>维护人</label><input value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} placeholder="默认当前用户" /></div>
        <div className="field"><label>可见范围</label>
          <select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
            {Object.entries(VISIBILITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>
      <div className="field"><label>标签（逗号分隔）</label><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="制度, 高频问答" /></div>
      <div className="field"><label>正文（Markdown，按标题层级与表格重建语义切片）</label>
        <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={8} placeholder="# 一级标题&#10;&#10;正文段落…&#10;&#10;| 字段 | 说明 |&#10;|---|---|" />
      </div>
      <p className="form-note">{isEdit
        ? '保存正文会按标题层级与表格重建语义切片并写入审计；已发布文档改正文将回退草稿，需重新审核。'
        : '创建后为草稿状态，正文按标题层级自动切分；提交审核并发布后才参与 RAG 检索。'}</p>
    </>
  );

  return (
    <section className="page active" id="page-docs">
      <div className="page-head">
        <div><h1><span className="bar" />文档中心</h1><p>统一文档 CRUD、分类、版本控制、审核流转与 RBAC 可见范围 · 全部落库留痕</p></div>
        <button className="btn btn-gold" onClick={openUpload}><Icon paths={ICONS.plus} />上传 / 新建文档</button>
      </div>

      <div className="doc-center">
        <div className="card tree-card">
          <div className="tree-title"><Icon paths={ICONS.book} />文档目录<span className="add" title={`在「${treeSel}」下新建子分类`} onClick={() => startAdd()}>＋</span></div>
          {catForm?.mode === 'add' && <div className="tree-add">
            <div className="tree-add-hint">上级：{catForm.parent}</div>
            <div style={{ display: 'flex', gap: 4 }}>
              <input className="tree-input" autoFocus value={catForm.value} placeholder="新分类名称"
                onChange={(e) => setCatForm({ ...catForm, value: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') submitCat(); if (e.key === 'Escape') setCatForm(null); }} />
              <button className="btn btn-sm btn-gold" onClick={submitCat}>建</button>
            </div>
          </div>}
          {tree.map(renderNode)}
        </div>

        <div className="card doc-list-card">
          <div className="doc-list-head">
            <div className="sm-search"><Icon paths={ICONS.search} /><input placeholder="搜索名称 / 分类 / 维护人 / 标签" value={keyword} onChange={(e) => setKeyword(e.target.value)} /></div>
            <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}
              style={{ background: 'var(--panel2)', color: 'var(--ink2)', border: '1px solid var(--line2)', borderRadius: 6, fontSize: 11, padding: '5px 8px' }}>
              {STAGE_FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </div>
          <div className="doc-list-scroll">
            <table className="table">
              <thead><tr><th>文档名称</th><th>来源</th><th>维护人</th><th>版本</th><th>更新时间</th><th>状态</th><th>操作</th></tr></thead>
              <tbody>
                {filtered.map((d) => {
                  const f = fileIcon(d.title);
                  return (
                    <tr key={d.id} onClick={() => { setSelected(d); setMenuFor(null); }} style={{ background: selected?.id === d.id ? 'var(--gold-soft)' : '' }}>
                      <td><div className="doc-name"><span className={`f-ico ${f.c}`}>{f.t}</span>{d.title}</div></td>
                      <td>{d.source_type}</td><td>{d.owner || '—'}</td><td>{d.version}</td><td>{d.updated_at}</td>
                      <td><span className={`st ${d.stage === 'published' || d.stage === 'active' ? 'st-ok' : 'st-pending'}`}>{stageLabel(d.stage)}</span></td>
                      <td>
                        <button className="row-menu-btn" onClick={(e) => { e.stopPropagation(); setSelected(d); setMenuFor(menuFor === d.id ? null : d.id); }}>···</button>
                        {menuFor === d.id && <div className="doc-menu" onClick={(e) => e.stopPropagation()}>
                          <button onClick={() => openEdit(d)}>编辑正文 / 信息</button>
                          {d.original_filename && <button onClick={() => { setMenuFor(null); downloadOriginal(d); }}>下载留档原件</button>}
                          <button onClick={() => changeStage('upload', d.id)}>上传新版本</button>
                          <button onClick={() => changeStage('submit', d.id)}>提交审核</button>
                          <button onClick={() => changeStage('publish', d.id)}>发布版本</button>
                          <div className="doc-menu-sep" />
                          {confirmDel === d.id
                            ? <button className="danger" onClick={() => deleteDoc(d.id)}>确认删除？</button>
                            : <button className="danger" onClick={() => setConfirmDel(d.id)}>删除文档</button>}
                        </div>}
                      </td>
                    </tr>
                  );
                })}
                {!filtered.length && <tr><td colSpan={7}><Empty text="没有匹配的文档，试试调整筛选或上传新文档" /></td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card doc-detail-card">
          <div className="dd-head">
            <div className="dd-ico">{fi.t}</div>
            <div>
              <b>{selected?.title || '—'}</b>
              <span>来源：{selected?.source_type || 'local'} · 维护人：{selected?.owner || '—'}</span>
              <span style={{ display: 'block' }}>更新：{selected?.updated_at || '—'} · {selected?.version || 'v1.0'} ·
                <span className={`ver-state ${selected?.stage === 'published' || selected?.stage === 'active' ? 'vs-published' : 'vs-pending'}`}>
                  {stageLabel(selected?.stage || 'draft')}
                </span>
              </span>
            </div>
          </div>
          <div className="dd-actions">
            <div className="dd-btn dd-gold" onClick={() => selected && changeStage('upload')}><Icon paths={ICONS.upload} />上传新版本</div>
            <div className={`dd-btn dd-outline ${canSubmit ? '' : 'disabled'}`} onClick={() => canSubmit && changeStage('submit')}><Icon paths={ICONS.submit} />提交审核</div>
            <div className={`dd-btn dd-outline ${canPublish ? '' : 'disabled'}`} onClick={() => canPublish && changeStage('publish')}><Icon paths={ICONS.publish} />发布版本</div>
          </div>
          <div className="dd-sec">
            <h4><Icon paths={ICONS.flow} size={14} />基本信息<span className="e" onClick={() => openEdit()}>编辑</span></h4>
            <div className="dd-kv"><span>所属分类</span><b>{selected?.category || '未分类'}</b></div>
            <div className="dd-kv"><span>维护人</span><b>{selected?.owner || '—'}</b></div>
            <div className="dd-kv"><span>向量切片</span><b>{selected?.active_chunks || 0} / {selected?.chunk_count || 0} 已激活</b></div>
            {selected?.original_filename && <div className="dd-kv"><span>留档原件</span><b><a className="lnk" onClick={() => downloadOriginal(selected)}>{selected.original_filename}</a></b></div>}
            <div className="dd-kv"><span>可见范围</span>
              <select value={selected?.visibility || 'role'} onChange={(e) => setVisibility(e.target.value)}>
                {Object.entries(VISIBILITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="dd-sec">
            <h4><Icon paths={ICONS.flow} size={14} />版本历史<span className="e">共 {versions.length} 次变更</span></h4>
            <div id="verHistory">
              {versions.slice(0, 6).map((v) => (
                <div className="ver-row" key={v.id}>
                  <div className={`vpoint ${v.stage !== 'published' ? 'dim' : ''}`} />
                  <div className="vinfo"><b>v{v.version} · {v.action}</b>
                    <span>{v.at ? v.at.slice(0, 16).replace('T', ' ') : '种子数据'} · {v.actor}</span></div>
                  <span className="vtag clickable" onClick={() => showVersionDetail(v)}>详情</span>
                </div>
              ))}
              {!versions.length && <div className="au-empty">暂无版本记录</div>}
            </div>
          </div>
          <div className="dd-sec">
            <h4><Icon paths={ICONS.star} size={14} />文档标签<span className="e">可编辑</span></h4>
            <div className="tag-row">
              {(selected?.tags || []).map((t) => <span key={t} className="tag-chip">{t}<i onClick={() => setTags((selected?.tags || []).filter((x) => x !== t))}>×</i></span>)}
              {!(selected?.tags || []).length && <span>暂无标签</span>}
            </div>
            <div className="tag-add">
              <input value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="输入新标签"
                onKeyDown={(e) => { if (e.key === 'Enter' && tagInput.trim()) setTags([...(selected?.tags || []), tagInput.trim()]); }} />
              <button className="btn btn-sm" onClick={() => tagInput.trim() && setTags([...(selected?.tags || []), tagInput.trim()])}>添加</button>
            </div>
          </div>
          <div className="dd-sec">
            <h4><Icon paths={ICONS.users} size={14} />权限范围<span className="e">来自 RBAC</span></h4>
            <div className="perm-row"><Icon paths={ICONS.users} size={13} />可见范围：{VISIBILITY_LABEL[selected?.visibility || 'role']}</div>
            <div className="perm-row"><Icon paths={ICONS.star} size={13} />可编辑：admin / editor 角色</div>
          </div>
          <div className="dd-sec">
            <h4><Icon paths={ICONS.review} size={14} />审核记录<span className="e">{docLogs.length} 条</span></h4>
            <div id="docReviewLog">
              {docLogs.slice(0, 4).map((l) => (
                <div className="audit-row" key={l.id}><div className="av">{l.actor?.[0] || 'A'}</div>
                  <div className="ai"><b>{l.actor}</b><span>{l.created_at?.toString().slice(0, 16).replace('T', ' ')} · {l.action}</span></div>
                  <span className="r-status rs-ok clickable" onClick={() => showLogDetail(l)}>详情</span>
                </div>
              ))}
              {!docLogs.length && <div className="au-empty">暂无该文档的审核记录</div>}
            </div>
          </div>
        </div>
      </div>

      <div className="doc-audit">
        <div className="card">
          <div className="ft-head"><Icon paths={ICONS.doc} size={15} />文档生命周期<span className="st">{selected?.version || 'v1.0'} · {stageLabel(selected?.stage || 'draft')}</span></div>
          <div className="ft-log">
            {docLogs.length ? docLogs.slice(0, 8).map((l) => (
              <div className="ft-row show" key={l.id}><div className="ft-dot ft-run">●</div>
                <div className="ft-body"><b>{l.action}</b><span className="tm">{l.created_at?.toString().slice(11, 16)}</span><div className="d">{l.detail}</div></div></div>
            )) : <div className="ft-empty">上传新版本 → 提交审核 → 发布版本，每一步都写入审计轨迹</div>}
          </div>
        </div>
        <div className="card">
          <div className="ft-head"><Icon paths={ICONS.review} size={15} />文档审计轨迹<span className="st">共 {logs.length} 条记录</span></div>
          <div className="audit-list">
            {logs.slice(0, 12).map((l) => <AuditItem key={l.id} log={l} />)}
            {!logs.length && <Empty text="暂无文档操作记录，上传文档开始" />}
          </div>
        </div>
      </div>

      {showUpload && <div className="modal-mask open" onClick={() => setShowUpload(false)}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div className="modal-head"><h3>上传 / 新建文档</h3><span className="modal-x" onClick={() => setShowUpload(false)}>×</span></div>
          <div className="modal-tabs">
            <button className={uploadMode === 'file' ? 'active' : ''} onClick={() => setUploadMode('file')}>上传文件并解析</button>
            <button className={uploadMode === 'blank' ? 'active' : ''} onClick={() => setUploadMode('blank')}>新建空白文档</button>
          </div>
          <div className="modal-body">
            {uploadMode === 'file' ? <>
              <div className="field"><label>选择文件（md / txt / docx / pdf，≤10 MB）</label>
                <label className="upload-drop"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) setUploadFile(f); }}>
                  <input type="file" accept=".md,.markdown,.txt,.docx,.pdf" style={{ display: 'none' }}
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)} />
                  <Icon paths={ICONS.upload} size={20} />
                  <b>{uploadFile ? uploadFile.name : '点击选择或拖拽文件到此处'}</b>
                  <span>{uploadFile ? `${(uploadFile.size / 1024).toFixed(1)} KB` : '自动解析标题层级与表格，原件留档可下载'}</span>
                </label>
              </div>
              <div className="form-grid">
                <div className="field"><label>所属分类</label>
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    {cats.filter((c) => c.name !== '全部文档').map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                  </select>
                </div>
                <div className="field"><label>维护人</label><input value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} placeholder="默认当前用户" /></div>
                <div className="field" style={{ gridColumn: '1 / -1' }}><label>可见范围</label>
                  <select value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
                    {Object.entries(VISIBILITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div className="field"><label>标签（逗号分隔）</label><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="制度, 高频问答" /></div>
              <p className="form-note">上传后自动解析为结构化 Markdown 并生成语义切片，原件留档；随后在编辑器中校对正文，再走草稿 → 待审 → 发布。</p>
            </> : renderForm(false)}
          </div>
          <div className="modal-foot"><button className="btn" onClick={() => setShowUpload(false)}>取消</button>
            {uploadMode === 'file'
              ? <button className="btn btn-gold" disabled={uploading} onClick={submitUpload}>{uploading ? '解析中…' : '上传并解析'}</button>
              : <button className="btn btn-gold" onClick={submitCreate}>创建并解析</button>}
          </div>
        </div>
      </div>}

      {showEdit && <div className="modal-mask open" onClick={() => setShowEdit(false)}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div className="modal-head"><h3>编辑文档信息</h3><span className="modal-x" onClick={() => setShowEdit(false)}>×</span></div>
          <div className="modal-body">{renderForm(true)}</div>
          <div className="modal-foot"><button className="btn" onClick={() => setShowEdit(false)}>取消</button>
            <button className="btn btn-gold" onClick={submitEdit}>保存修改</button></div>
        </div>
      </div>}

      {detail && <div className="modal-mask open" onClick={() => setDetail(null)}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          <div className="modal-head"><h3>{detail.title}</h3><span className="modal-x" onClick={() => setDetail(null)}>×</span></div>
          <div className="modal-body">
            <div className="dd-kv"><span>操作人</span><b>{detail.actor}</b></div>
            <div className="dd-kv"><span>时间</span><b>{detail.at}</b></div>
            <pre className="json-detail">{detail.body}</pre>
          </div>
          <div className="modal-foot"><button className="btn" onClick={() => setDetail(null)}>关闭</button></div>
        </div>
      </div>}
    </section>
  );
};
