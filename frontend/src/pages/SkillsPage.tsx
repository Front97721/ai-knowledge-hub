import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { useApp } from '../context/AppContext';
import type { Skill } from '../types';
import { ICONS, Icon } from '../components/common/Icon';

export const SkillsPage: React.FC = () => {
  const { toast, bumpAudit } = useApp();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [filter, setFilter] = useState('全部');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: '', type: 'hitl', description: '', price_per_call: 2000 });

  const load = useCallback(() => {
    api.skills().then(setSkills).catch(() => setSkills([]));
  }, []);
  useEffect(() => { load(); }, [load]);

  const toggle = async (s: Skill) => {
    try {
      await api.toggleSkill(s.id, !s.enabled);
      toast(`${s.name} 已${s.enabled ? '停用' : '启用'}`);
      bumpAudit(); load();
    } catch (e: any) { toast(e.message || '操作失败'); }
  };
  const call = async (s: Skill) => {
    try {
      await api.callSkill(s.id);
      toast(`试调用成功 · 累计 ${s.call_count + 1} 次 · 计费 ¥${s.price_per_call}`);
      bumpAudit(); load();
    } catch (e: any) { toast(e.message || '调用失败'); }
  };
  const create = async () => {
    if (!form.name.trim()) return toast('请填写 Skill 名称');
    try {
      await api.createSkill(form);
      toast('Skill 已创建并写入审计日志');
      setModal(false);
      setForm({ name: '', type: 'hitl', description: '', price_per_call: 2000 });
      bumpAudit(); load();
    } catch (e: any) { toast(e.message || '创建失败'); }
  };

  const shown = skills.filter((s) =>
    filter === '全部' || (filter === '已启用' ? s.enabled : s.type.includes(filter === '无人值守' ? 'auto' : 'hitl')));

  return (
    <section className="page active" id="page-skills">
      <div className="page-head"><div><h1><span className="bar" />Skills 市场</h1><p>可复用的自动化技能，支持无人值守与人机协同两种执行模式 · 真实落库</p></div>
        <button className="btn btn-gold" onClick={() => setModal(true)}><Icon paths={ICONS.plus} />创建 Skill</button></div>
      <div className="skill-filter">
        {['全部', '无人值守', '人机协同', '已启用'].map((f) => (
          <div key={f} className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>{f}</div>
        ))}
      </div>
      <div className="grid skill-grid">
        {shown.map((s) => (
          <div className="card skill-card" key={s.id}>
            <div className="skill-top">
              <div className={`skill-ico ${s.type.includes('hitl') ? 'si-hitl' : 'si-auto'}`}>
                <Icon paths={s.type.includes('hitl') ? ICONS.review : ICONS.flow} size={16} />
              </div>
              <div><b>{s.name}</b><div className="type">{s.type.includes('hitl') ? '人机协同 · 需审核' : '无人值守 · 定时任务'}</div></div>
            </div>
            <p>{s.description}</p>
            <div className="skill-tags"><span>已调用 {s.call_count} 次</span><span>{s.enabled ? '运行中' : '已停用'}</span><span>审计留痕</span></div>
            <div className="skill-foot">
              <div className="price">¥{s.price_per_call.toLocaleString()} <small>/条</small></div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button className="btn btn-sm" onClick={() => call(s)}>试调用</button>
                <div className={`toggle ${s.enabled ? 'on' : ''}`} onClick={() => toggle(s)} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {modal && <div className="modal-mask open" onClick={(e) => { if (e.target === e.currentTarget) setModal(false); }}>
        <div className="modal">
          <div className="modal-head"><h3><Icon paths={ICONS.plus} size={15} />创建 Skill</h3>
            <div className="modal-x" onClick={() => setModal(false)}>×</div></div>
          <div className="modal-body">
            <div className="fld"><label>技能名称</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：合同摘要自动归档" /></div>
            <div className="fld"><label>执行模式</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                <option value="hitl">人机协同型（需人工审核）</option>
                <option value="scheduled">定时型（无人值守）</option>
              </select></div>
            <div className="fld"><label>描述</label>
              <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="说明技能的输入、动作与写入目标" /></div>
            <div className="fld"><label>单价（¥/条）</label>
              <input type="number" min={0} value={form.price_per_call} onChange={(e) => setForm({ ...form, price_per_call: Number(e.target.value) || 0 })} /></div>
          </div>
          <div className="modal-foot">
            <button className="btn" onClick={() => setModal(false)}>取消</button>
            <button className="btn btn-gold" onClick={create}>创建 Skill</button>
          </div>
        </div>
      </div>}
    </section>
  );
};
