import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { CategoryNode, PortalDocument } from '../types';
import { ICONS, Icon } from '../components/common/Icon';
import { SecHead, Empty } from '../components/common/Primitives';

type ModalMode = 'create' | 'edit' | null;

export const CatalogPage: React.FC = () => {
  const { toast, bumpAudit, focusCategory, setFocusCategory } = useApp();
  const [sel, setSel] = useState('全部文档');
  const [docs, setDocs] = useState<PortalDocument[]>([]);
  const [cats, setCats] = useState<CategoryNode[]>([]);
  const [modal, setModal] = useState<ModalMode>(null);
  const [form, setForm] = useState({ name: '', parent_name: '全部文档', owner: '' });

  const load = useCallback(() => {
    api.documents().then(setDocs).catch(() => {});
    api.categories().then(setCats).catch(() => {});
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    if (focusCategory) {
      setSel(focusCategory);
      setFocusCategory('');
    }
  }, [focusCategory, setFocusCategory]);

  const current = cats.find((c) => c.name === sel);
  const children = cats.filter((c) => c.parent_name === sel);
  const shownDocs = docs.filter((d) =>
    sel === '全部文档' || d.category === sel || d.title.includes(sel) || (children.some((c) => d.category === c.name))
  );

  const open = (mode: ModalMode) => {
    setForm({ name: mode === 'edit' ? current?.name || '' : '', parent_name: current?.name || '全部文档', owner: '' });
    setModal(mode);
  };

  const submit = async () => {
    if (!form.name.trim()) return toast('请填写分类名称');
    try {
      if (modal === 'create') {
        await api.createCategory({ name: form.name.trim(), parent_name: form.parent_name, owner: form.owner || undefined });
        toast('分类已创建并写入审计日志');
      } else if (modal === 'edit' && current) {
        await api.updateCategory(current.id, { name: form.name.trim(), owner: form.owner || undefined });
        toast('分类已更新并写入审计日志');
      }
      setModal(null);
      bumpAudit();
      load();
    } catch (e: any) { toast(e.message || '操作失败'); }
  };

  return (
    <section className="page active" id="page-catalog">
      <div className="page-head"><div><h1><span className="bar" />分类目录</h1><p>按部门与业务模块组织知识分类体系 · 分类与文档统计实时来自数据库</p></div>
        <button className="btn btn-gold" onClick={() => open('create')}>＋ 新建分类</button></div>
      <div className="grid cat-layout">
        <div className="card cat-tree">
          <SecHead title="全部分类" icon="folder" more="＋" onMore={() => open('create')} />
          {cats.map((c) => (
            <div key={c.id} className={`cat-node ${c.parent_name && c.parent_name !== '全部文档' ? 'lv2' : ''} ${sel === c.name ? 'sel' : ''}`}
              onClick={() => setSel(c.name)}>
              <span className="cico">{c.parent_name && c.parent_name !== '全部文档' ? '▫' : '▣'}</span>
              {c.name}<span className="cc">{c.count}</span>
            </div>
          ))}
          {!cats.length && <Empty text="暂无分类" />}
        </div>
        <div className="cat-main">
          <div className="card cat-info">
            <div className="cat-info-head"><h2><Icon paths={ICONS.folder} size={18} />{sel}</h2>
              <button className="btn btn-sm" onClick={() => open('edit')}>编辑分类</button></div>
            <div className="cat-kv">
              <div className="kv"><span>匹配文档</span><b>{shownDocs.length}</b></div>
              <div className="kv"><span>子分类</span><b>{children.length}</b></div>
              <div className="kv"><span>负责人</span><b style={{ fontSize: 13 }}>{current?.owner || '管理员'}</b></div>
            </div>
            <SecHead title="下级分类" />
            {children.map((n) => (
              <div className="sub-cat" key={n.id} onClick={() => setSel(n.name)} style={{ cursor: 'pointer' }}>
                <span className="sico"><Icon paths={ICONS.doc} size={14} /></span><b>{n.name}</b>
                <span className="sm">{n.count} 篇关联知识 · 负责人 {n.owner}</span>
              </div>
            ))}
            {!children.length && <Empty text="该分类暂无下级分类" />}
          </div>
          <div className="card doc-table-card">
            <SecHead title="该分类下文档" icon="doc" more={`${shownDocs.length} 篇`} />
            <table className="table"><thead><tr><th>文档名称</th><th>来源</th><th>版本</th><th>更新时间</th><th>状态</th></tr></thead>
              <tbody>{shownDocs.slice(0, 8).map((d) => (
                <tr key={d.id}><td><span className="doc-name"><span className="f-ico f-w">W</span>{d.title}</span></td>
                  <td>{d.source_type}</td><td>{d.version}</td><td>{d.updated_at}</td>
                  <td><span className={`st ${d.stage === 'published' || d.stage === 'active' ? 'st-ok' : 'st-pending'}`}>
                    {d.stage === 'published' || d.stage === 'active' ? '已发布' : d.stage === 'pending' ? '待审核' : '草稿'}
                  </span></td></tr>
              ))}</tbody></table>
            {!shownDocs.length && <Empty text="该分类下暂无文档，可在文档中心上传或发布" />}
          </div>
        </div>
      </div>

      {modal && <div className="modal-mask open" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
        <div className="modal">
          <div className="modal-head"><h3><Icon paths={ICONS.folder} size={15} />{modal === 'create' ? '新建分类' : '编辑分类'}</h3>
            <div className="modal-x" onClick={() => setModal(null)}>×</div></div>
          <div className="modal-body">
            <div className="fld"><label>分类名称</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：合同模板" /></div>
            <div className="fld"><label>上级分类</label>
              <select value={form.parent_name} onChange={(e) => setForm({ ...form, parent_name: e.target.value })}>
                {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select></div>
            <div className="fld"><label>负责人</label>
              <input value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} placeholder="如：李娜" /></div>
          </div>
          <div className="modal-foot">
            <button className="btn" onClick={() => setModal(null)}>取消</button>
            <button className="btn btn-gold" onClick={submit}>{modal === 'create' ? '创建分类' : '保存变更'}</button>
          </div>
        </div>
      </div>}
    </section>
  );
};
