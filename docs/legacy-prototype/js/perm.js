/* ===== 企业AI知识中枢 · perm 模块 ===== */
  const roleName={admin:'管理员',edit:'编辑',view:'只读',external:'外部'};
  const roleClass={admin:'role-admin',edit:'role-edit',view:'role-view',external:'role-view'};
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let members=[
    {name:'小寒',initial:'小',color:'linear-gradient(135deg,#d9a441,#8a5a1e)',dept:'全公司',scope:'全公司',role:'admin'},
    {name:'李娜',initial:'李',color:'#4a7fb5',dept:'产品部',scope:'产品资料分类',role:'edit'},
    {name:'王强',initial:'王',color:'#7d5ba8',dept:'行政部',scope:'流程规范分类',role:'edit'},
    {name:'张伟',initial:'张',color:'#4a8c6a',dept:'培训组',scope:'培训材料分类',role:'view'},
    {name:'陈静',initial:'陈',color:'#b5564a',dept:'销售部',scope:'客户常见问题分类',role:'view'},
    {name:'外部顾问 A',initial:'外',color:'#6b5e51',dept:'外部协作者',scope:'仅产品资料',role:'external'}
  ];
  let requests=[
    {name:'赵敏',role:'编辑',roleKey:'edit',scope:'产品资料',time:'2026-10-16 14:20'},
    {name:'外部顾问 B',role:'外部访问',roleKey:'external',scope:'培训材料',time:'2026-10-16 11:08'}
  ];
  const rolePerms={
    admin:[['查看文档','全部知识分类',1],['上传 / 编辑','全部知识分类',1],['审核发布','可发布版本',1],['管理成员','邀请 / 编辑 / 移除',1],['导出下载','允许批量导出',1]],
    edit:[['查看文档','授权分类',1],['上传 / 编辑','授权分类',1],['审核发布','提交审核',0],['管理成员','无权限',0],['导出下载','允许导出',1]],
    view:[['查看文档','授权分类',1],['上传 / 编辑','无权限',0],['审核发布','无权限',0],['管理成员','无权限',0],['导出下载','禁止导出',0]],
    external:[['查看文档','仅指定分类',1],['上传 / 编辑','无权限',0],['审核发布','无权限',0],['管理成员','无权限',0],['导出下载','禁止导出',0]]
  };
  let curFilter='all',editingIdx=-1,curRole='admin',curAudit='all';

  /* audit log — 权限变更留痕 */
  const auditIcons={
    invite:'<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/>',
    edit:'<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>',
    remove:'<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    approve:'<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4L12 14l-3-3"/>',
    reject:'<circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/>',
    run:'<path d="M5 3l14 9-14 9z"/>',
    wait:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    finish:'<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4L12 14l-3-3"/><path d="M8 12l2.5 2.5L16 9"/>',
    upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l5 5-5 5M12 3v12"/>',
    submit:'<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>',
    publish:'<path d="M2 12h20M12 2v20"/>'
  };
  const auditLabels={invite:'邀请成员',edit:'权限变更',remove:'移除成员',approve:'审批通过',reject:'审批驳回',run:'试运行',wait:'审核中断',finish:'执行完成',upload:'上传版本',submit:'提交审核',publish:'发布版本'};
  let auditLog=[
    {type:'approve',actor:'小寒',target:'客户档案批量更新',detail:'批准 AI 草稿并写入飞书多维表格',before:'待审核',after:'已写入业务系统',time:'2026-10-16 16:05',source:'review'},
    {type:'approve',actor:'小寒',target:'李娜',detail:'批准「编辑」权限申请',before:'只读',after:'编辑',time:'2026-10-16 15:42',source:'perm'},
    {type:'reject',actor:'小寒',target:'月度费用核算草稿',detail:'驳回 AI 草稿，3 处金额待核对',before:'待审核',after:'已驳回',time:'2026-10-16 13:20',source:'review'},
    {type:'edit',actor:'小寒',target:'王强',detail:'调整权限范围',before:'产品资料分类',after:'流程规范分类',time:'2026-10-16 10:15',source:'perm'},
    {type:'invite',actor:'小寒',target:'张伟',detail:'邀请加入团队',before:'',after:'只读',time:'2026-10-15 16:30',source:'perm'},
    {type:'remove',actor:'李娜',target:'刘洋',detail:'移除成员',before:'编辑',after:'',time:'2026-10-14 09:20',source:'perm'},
    {type:'publish',actor:'小寒',target:'产品功能使用手册.docx',detail:'审核通过，发布 v2.1 并重建索引',before:'待审核',after:'已发布',time:'2026-10-16 10:18',source:'doc'},
    {type:'submit',actor:'小寒',target:'产品功能使用手册.docx',detail:'提交 v2.1 进入审核队列',before:'草稿',after:'待审核',time:'2026-10-16 10:20',source:'doc'}
  ];
  function stamp(){
    const d=new Date(),p=n=>String(n).padStart(2,'0');
    return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
  }
  function addAudit(type,target,detail,before,after,source){
    auditLog.unshift({type,actor:'小寒',target,detail,before:before||'',after:after||'',time:stamp(),source:source||'perm'});
    renderAudit();renderReviewAudit();renderFlowAudit();renderDocAudit();renderGlobalAudit();
  }
  function auditItemHtml(l){
    const chg=(l.before||l.after)?`<div class="au-chg"><span class="old">${esc(l.before)||'—'}</span><span class="arw">→</span><span class="new">${esc(l.after)||'—'}</span></div>`:'';
    const src=l.source==='review'?`<span class="au-src src-review">审核中心</span>`:l.source==='flow'?`<span class="au-src src-review">工作流</span>`:l.source==='doc'?`<span class="au-src src-review">文档中心</span>`:`<span class="au-src">权限管理</span>`;
    return `<div class="au-item"><div class="au-ico au-${l.type}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${auditIcons[l.type]}</svg></div><div class="au-body"><div class="a1"><b>${esc(l.actor)}</b><span>${auditLabels[l.type]}</span><span>· ${esc(l.target)}</span>${src}<span class="at">${l.time}</span></div><div class="a2">${esc(l.detail)}</div>${chg}</div></div>`;
  }
  /* ===== GLOBAL AUDIT CENTER ===== */
  let gaSource='all';
  const gaSrcName={perm:'权限管理',review:'审核中心',flow:'工作流',doc:'文档中心'};
  function gaItemHtml(l){
    const chg=(l.before||l.after)?`<div class="au-chg"><span class="old">${esc(l.before)||'—'}</span><span class="arw">→</span><span class="new">${esc(l.after)||'—'}</span></div>`:'';
    const src=`<span class="au-src ${l.source==='perm'?'':'src-review'}">${gaSrcName[l.source]||'权限管理'}</span>`;
    return `<div class="au-item"><div class="au-ico au-${l.type}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${auditIcons[l.type]}</svg></div><div class="au-body"><div class="a1"><b>${esc(l.actor)}</b><span>${auditLabels[l.type]}</span><span>· ${esc(l.target)}</span>${src}<span class="at">${l.time}</span></div><div class="a2">${esc(l.detail)}</div>${chg}</div></div>`;
  }
  function renderGlobalAudit(){
    const box=document.getElementById('gaList');if(!box)return;
    const kw=(document.getElementById('gaSearch')?.value||'').trim().toLowerCase();
    const counts={all:auditLog.length,perm:0,review:0,flow:0,doc:0};
    auditLog.forEach(l=>{if(counts[l.source]!==undefined)counts[l.source]++;});
    const setTxt=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
    setTxt('gaTotal',counts.all);setTxt('gaPerm',counts.perm);setTxt('gaReview',counts.review);setTxt('gaFlow',counts.flow);setTxt('gaDoc',counts.doc);
    setTxt('gaCntAll',counts.all);setTxt('gaCntPerm',counts.perm);setTxt('gaCntReview',counts.review);setTxt('gaCntFlow',counts.flow);setTxt('gaCntDoc',counts.doc);
    const badge=document.getElementById('auditBadge');if(badge)badge.textContent=counts.all;
    const list=auditLog.filter(l=>{
      const okSrc=gaSource==='all'||l.source===gaSource;
      const hay=(l.actor+' '+l.target+' '+l.detail+' '+(auditLabels[l.type]||'')).toLowerCase();
      return okSrc&&hay.includes(kw);
    });
    setTxt('gaResultCount',list.length);
    if(!list.length){box.innerHTML='<div class="au-empty">没有匹配的审计记录</div>';return;}
    const groups={};
    list.forEach(l=>{const day=l.time.slice(0,10);(groups[day]=groups[day]||[]).push(l);});
    box.innerHTML=Object.keys(groups).map(day=>`<div class="ga-day">${day} <span>· ${groups[day].length} 条操作</span></div>`+groups[day].map(gaItemHtml).join('')).join('');
  }
  function setAuditSource(src,el){
    gaSource=src;
    document.querySelectorAll('#gaSourceTabs .ga-tab').forEach(t=>t.classList.remove('active'));
    el.classList.add('active');renderGlobalAudit();
  }
  function exportAudit(){toast('已导出 '+auditLog.length+' 条审计记录（原型演示）');}

  function renderAudit(){
    const list=auditLog.filter(l=>curAudit==='all'||l.type===curAudit);
    document.getElementById('auditSum').textContent='共 '+auditLog.length+' 条记录';
    const box=document.getElementById('auditList');
    if(!list.length){box.innerHTML='<div class="au-empty">没有匹配的变更记录</div>';return;}
    box.innerHTML=list.map(auditItemHtml).join('');
  }
  function setAuditFilter(f,el){
    curAudit=f;
    document.querySelectorAll('#page-perm .audit-toolbar .chip').forEach(c=>c.classList.remove('active'));
    el.classList.add('active');renderAudit();
  }
  let curReviewAudit='all';
  function renderReviewAudit(){
    const all=auditLog.filter(l=>l.source==='review');
    const list=all.filter(l=>curReviewAudit==='all'||l.type===curReviewAudit);
    document.getElementById('reviewAuditSum').textContent='共 '+all.length+' 条记录';
    const box=document.getElementById('reviewAuditList');
    if(!list.length){box.innerHTML='<div class="au-empty">没有匹配的审核记录</div>';return;}
    box.innerHTML=list.map(auditItemHtml).join('');
  }
  function setReviewAuditFilter(f,el){
    curReviewAudit=f;
    document.querySelectorAll('#page-review .audit-toolbar .chip').forEach(c=>c.classList.remove('active'));
    el.classList.add('active');renderReviewAudit();
  }

  function renderMembers(){
    const kw=(document.getElementById('memberSearch')?.value||'').trim().toLowerCase();
    const list=members.map((m,i)=>({...m,i})).filter(m=>{
      const okRole=curFilter==='all'||m.role===curFilter;
      const hay=(m.name+' '+m.dept+' '+m.scope+' '+roleName[m.role]).toLowerCase();
      return okRole&&hay.includes(kw);
    });
    document.getElementById('memberCountLabel').textContent='共 '+members.length+' 人';
    const box=document.getElementById('memberList');
    if(!list.length){box.innerHTML='<div class="m-empty">没有匹配的成员</div>';return;}
    box.innerHTML=list.map(m=>`<div class="member-row"><div class="m-avatar" style="background:${m.color}">${esc(m.initial)}</div><div class="m-info"><b>${esc(m.name)}</b><span>${esc(m.dept)} · ${esc(m.scope)}</span></div><span class="role-pill ${roleClass[m.role]}" style="cursor:pointer" title="点击管理" onclick="editMember(${m.i})">${roleName[m.role]}</span><button class="btn btn-sm" onclick="editMember(${m.i})">管理</button></div>`).join('');
  }
  function renderRequests(){
    const box=document.getElementById('requestList');
    document.getElementById('requestCount').textContent=requests.length+' 条';
    document.getElementById('statRequests').textContent=requests.length;
    if(!requests.length){box.innerHTML='<div class="m-empty" style="padding:18px 0">✓ 暂无待审批申请</div>';return;}
    box.innerHTML=requests.map((r,i)=>`<div class="req-item"><b>${esc(r.name)} 申请「${esc(r.role)}」权限</b><span>范围：${esc(r.scope)} · ${r.time}</span><div class="req-act"><button class="btn btn-sm btn-gold" onclick="handleRequest(${i},'approve')">批准</button><button class="btn btn-sm" onclick="handleRequest(${i},'reject')">驳回</button></div></div>`).join('');
  }
  function updateStats(){
    document.getElementById('statMembers').textContent=48+(members.length-6);
    document.getElementById('statExternal').textContent=7+members.filter(m=>m.role==='external').length-1;
  }
  function handleRequest(i,act){
    const r=requests[i];
    if(act==='approve'){
      members.push({name:r.name,initial:r.name[0],color:'#4a7fb5',dept:r.roleKey==='external'?'外部协作者':'新成员',scope:r.scope,role:r.roleKey});
      addAudit('approve',r.name,'批准「'+r.role+'」权限申请','',roleName[r.roleKey]);
      toast('已批准 '+r.name+' 的权限申请');
    }else{
      addAudit('reject',r.name,'驳回「'+r.role+'」权限申请','','');
      toast('已驳回 '+r.name+' 的申请');
    }
    requests.splice(i,1);renderRequests();renderMembers();updateStats();
  }
  function renderRoleMatrix(){
    document.getElementById('roleMatrix').innerHTML=rolePerms[curRole].map(p=>`<div class="perm-line"><span>${p[0]}</span><span class="${p[2]?'yes':'no'}"><span class="ptick">${p[2]?'✓':'✗'}</span> ${p[1]}</span></div>`).join('');
  }
  function switchRole(role){
    curRole=role;
    document.querySelectorAll('#page-perm .role-tab').forEach(t=>t.classList.toggle('sel',t.dataset.role===role));
    renderRoleMatrix();
  }
  function toggleFilter(e){e.stopPropagation();document.getElementById('filterMenu').classList.toggle('open');}
  function setFilter(role,label){
    curFilter=role;document.getElementById('filterLabel').textContent=label;
    document.querySelectorAll('#filterMenu div').forEach(d=>d.classList.toggle('sel',d.dataset.role===role));
    document.getElementById('filterMenu').classList.remove('open');renderMembers();
  }
  document.addEventListener('click',()=>{const fm=document.getElementById('filterMenu');if(fm)fm.classList.remove('open');});

  const roleOpts=['admin','edit','view','external'];
  function openInvite(){
    editingIdx=-1;document.getElementById('modalTitle').textContent='邀请成员';
    document.getElementById('modalBody').innerHTML=`
      <div class="fld"><label>姓名</label><input id="fName" placeholder="输入成员姓名"></div>
      <div class="fld-row"><div class="fld"><label>部门 / 身份</label><input id="fDept" placeholder="如：产品部"></div><div class="fld"><label>权限范围</label><input id="fScope" placeholder="如：产品资料分类"></div></div>
      <div class="fld"><label>角色</label><div class="radio-set" id="fRole">
        ${roleOpts.map((r,i)=>`<div class="radio-opt ${i===1?'sel':''}" data-role="${r}" onclick="pickRole(this)">${roleName[r]}</div>`).join('')}
      </div><div class="hint">不同角色对应的操作权限见右侧「角色权限矩阵」</div></div>`;
    document.getElementById('modalFoot').innerHTML=`<button class="btn" onclick="closeModal()">取消</button><button class="btn btn-gold" onclick="submitMember()">发送邀请</button>`;
    document.getElementById('permModal').classList.add('open');
  }
  function editMember(i){
    editingIdx=i;const m=members[i];
    document.getElementById('modalTitle').textContent='管理成员 · '+m.name;
    document.getElementById('modalBody').innerHTML=`
      <div class="fld"><label>姓名</label><input id="fName" value="${esc(m.name)}"></div>
      <div class="fld-row"><div class="fld"><label>部门 / 身份</label><input id="fDept" value="${esc(m.dept)}"></div><div class="fld"><label>权限范围</label><input id="fScope" value="${esc(m.scope)}"></div></div>
      <div class="fld"><label>角色</label><div class="radio-set" id="fRole">
        ${roleOpts.map(r=>`<div class="radio-opt ${m.role===r?'sel':''}" data-role="${r}" onclick="pickRole(this)">${roleName[r]}</div>`).join('')}
      </div></div>`;
    document.getElementById('modalFoot').innerHTML=`<button class="btn" style="margin-right:auto;color:var(--red);border-color:rgba(217,98,91,.4)" onclick="deleteMember()">移除成员</button><button class="btn" onclick="closeModal()">取消</button><button class="btn btn-gold" onclick="submitMember()">保存</button>`;
    document.getElementById('permModal').classList.add('open');
  }
  function pickRole(el){document.querySelectorAll('#fRole .radio-opt').forEach(o=>o.classList.remove('sel'));el.classList.add('sel');}
  function closeModal(){document.getElementById('permModal').classList.remove('open');}
  function submitMember(){
    const name=document.getElementById('fName').value.trim();
    if(!name){toast('请填写成员姓名');return;}
    const dept=document.getElementById('fDept').value.trim()||'未分配';
    const scope=document.getElementById('fScope').value.trim()||'全公司';
    const role=document.querySelector('#fRole .radio-opt.sel').dataset.role;
    const initial=name[0],color=['#4a7fb5','#7d5ba8','#4a8c6a','#b5564a','#6b5e51'][members.length%5];
    if(editingIdx>=0){
      const old=members[editingIdx];
      members[editingIdx]={name,initial,color:old.color,dept,scope,role};
      const changes=[];
      if(old.role!==role)changes.push('角色 '+roleName[old.role]+' → '+roleName[role]);
      if(old.scope!==scope)changes.push('范围 '+old.scope+' → '+scope);
      addAudit('edit',name,changes.length?'修改成员权限：'+changes.join('；'):'更新成员信息',old.role!==role?roleName[old.role]:'',old.role!==role?roleName[role]:'');
      toast('已保存成员权限');
    }else{
      members.push({name,initial,color,dept,scope,role});
      addAudit('invite',name,'邀请加入团队 · '+dept,'',roleName[role]);
      toast('已邀请 '+name+' 加入');
    }
    closeModal();renderMembers();updateStats();
  }
  function deleteMember(){
    if(editingIdx<0)return;
    const m=members[editingIdx],n=m.name;members.splice(editingIdx,1);
    addAudit('remove',n,'移除成员 · '+m.dept,roleName[m.role],'');
    closeModal();renderMembers();updateStats();toast('已移除成员 '+n);
  }
  /* ===== KNOWLEDGE GRAPH ===== */
