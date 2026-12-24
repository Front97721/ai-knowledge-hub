import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { streamChat } from '../api/client';
import { useApp } from '../context/AppContext';
import type { ChatReference } from '../types';
import { ICONS, Icon } from '../components/common/Icon';

interface Message {
  role: 'ai' | 'user';
  text: string;
  refs?: ChatReference[];
  streaming?: boolean;
}

const QUICK = [
  '请假的审批流程是怎样的？',
  '差旅报销的标准是多少？',
  '新员工入职需要哪些材料？',
  '客户档案如何创建？',
];

export const ChatPage: React.FC = () => {
  const { toast, pendingQuestion, clearPendingQuestion } = useApp();
  const [messages, setMessages] = useState<Message[]>([
    { role: 'ai', text: '您好！我是企业知识助手，可以回答制度、流程、产品资料等问题。我的回答会标注来源，方便您核对。试试右侧的常见问题，或直接输入问题。' },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [kbId, setKbId] = useState<string>('');
  const [kbs, setKbs] = useState<{ id: string; name: string; doc_count: number }[]>([]);
  const [stats, setStats] = useState({ refs: 0, chunks: 0, used: 0, latency: '—' });
  const bottom = useRef<HTMLDivElement>(null);
  const askRef = useRef<(question: string) => Promise<void>>(async () => {});

  useEffect(() => {
    api.kbs().then(setKbs).catch(() => {});
  }, []);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setInput('');
    setBusy(true);
    setMessages((prev) => [...prev, { role: 'user', text: q }, { role: 'ai', text: '', streaming: true }]);
    const updateLast = (fn: (m: Message) => Message) =>
      setMessages((prev) => prev.map((m, i) => (i === prev.length - 1 ? fn(m) : m)));

    try {
      await streamChat(q, kbId || undefined, (ev) => {
        if (ev.refs) updateLast((m) => ({ ...m, refs: ev.refs }));
        if (ev.stats) {
          setStats({
            refs: ev.stats.used,
            chunks: ev.stats.chunks,
            used: ev.stats.used,
            latency: `${(ev.stats.latency_ms / 1000).toFixed(2)}s`,
          });
        }
        if (ev.delta) updateLast((m) => ({ ...m, text: m.text + ev.delta }));
      });
    } catch (e: any) {
      updateLast((m) => ({ ...m, text: `请求失败：${e.message || '后端不可用'}`, streaming: false }));
      toast('问答服务暂不可用');
    } finally {
      updateLast((m) => ({ ...m, streaming: false }));
      setBusy(false);
      bottom.current?.scrollIntoView({ behavior: 'smooth' });
    }
  };
  askRef.current = ask;

  useEffect(() => {
    if (pendingQuestion) {
      const q = pendingQuestion;
      clearPendingQuestion();
      askRef.current(q);
    }
  }, [pendingQuestion, clearPendingQuestion]);

  return (
    <section className="page active" id="page-chat">
      <div className="page-head"><div><h1><span className="bar" />知识问答</h1><p>基于企业知识库的智能问答，所有回答均附带来源引用与检索统计</p></div></div>
      <div className="chat-layout">
        <div className="card chat-card">
          <div className="chat-top">
            <div className="kb-pill" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon paths={ICONS.book} />
              <select value={kbId} onChange={(e) => setKbId(e.target.value)}
                style={{ background: 'transparent', border: 'none', color: 'inherit', fontSize: 12, outline: 'none' }}>
                <option value="">企业知识库 · 全量文档</option>
                {kbs.map((k) => <option key={k.id} value={k.id}>{k.name}（{k.doc_count} 篇）</option>)}
              </select>
            </div>
            <div className="live"><i />混合检索已启用</div>
          </div>
          <div className="chat-body" id="chatBody">
            {messages.map((m, i) => (
              <div className={`msg ${m.role}`} key={i}>
                {m.role === 'ai' && <div className="m-av">AI</div>}
                <div className="m-cont">
                  <p>{m.text || (m.streaming ? '正在检索并生成…' : '')}{m.streaming && <span className="cursor">▌</span>}</p>
                  {!!m.refs?.length && (
                    <div className="ref-list">
                      <div className="ref-t">来源引用</div>
                      {m.refs.map((r: any, j: number) => (
                        <div className="ref-i" key={j}><b>[{r.id || j + 1}]</b> {r.title || r.doc_title} · {r.section || r.section_path || '正文'}</div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={bottom} />
          </div>
          <div className="chat-input">
            <div className="input-box">
              <textarea id="qInput" rows={1} placeholder="输入您的问题，例如：请假流程是怎样的？"
                value={input} onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); } }} />
              <button className="send" disabled={busy} onClick={() => ask(input)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="#1a1208" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" /></svg>
              </button>
            </div>
            <div className="input-hint">回答由 AI 生成，请结合引用来源判断 · 按 Enter 发送</div>
          </div>
        </div>
        <div className="chat-side">
          <div className="card side-card">
            <h3><Icon paths={ICONS.trend} size={15} />常见问题</h3>
            {QUICK.map((q) => <div className="quick-q" key={q} onClick={() => ask(q)}>{q}</div>)}
          </div>
          <div className="card side-card">
            <h3><Icon paths={ICONS.trend} size={15} />本次检索</h3>
            <div className="stat-row"><span>检索方式</span><span className="tag">混合 RRF</span></div>
            <div className="stat-row"><span>召回文档块</span><b>{stats.chunks}</b></div>
            <div className="stat-row"><span>重排后采用</span><b>{stats.used}</b></div>
            <div className="stat-row"><span>检索耗时</span><b>{stats.latency}</b></div>
          </div>
        </div>
      </div>
    </section>
  );
};
