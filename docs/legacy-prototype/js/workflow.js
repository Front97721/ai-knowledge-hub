/* ===== 企业AI知识中枢 · workflow 模块 ===== */
  const flowNodes=[
    {name:'定时触发',detail:'Cron 每天 02:00 · 调度就绪'},
    {name:'LLM 处理',detail:'整理当日新增客户资料 · 10 条'},
    {name:'人工审核',detail:'写库前中断，等待人工确认'},
    {name:'写入知识库',detail:'写入飞书多维表格 · 客户档案表'}
  ];
  let flowTimers=[],flowPaused=false;
  const nodeEls=()=>Array.from(document.querySelectorAll('#page-workflow .node'));
  function flowBadge(el,cls,txt){
    let b=el.querySelector('.nbadge');
    if(!b){b=document.createElement('span');el.appendChild(b);}
    b.className='nbadge '+cls+' show';b.textContent=txt;
  }
  function flowLog(dot,title,detail){
    const box=document.getElementById('flowLog');
    if(box.querySelector('.ft-empty'))box.innerHTML='';
    const t=stamp().split(' ')[1];
    const row=document.createElement('div');row.className='ft-row';
    row.innerHTML='<div class="ft-dot '+dot+'">✓</div><div class="ft-body"><span class="tm">'+t+'</span><b>'+esc(title)+'</b><div class="d">'+esc(detail)+'</div></div>';
    box.appendChild(row);requestAnimationFrame(()=>row.classList.add('show'));
  }
  function setFlowStatus(txt,cls){
    const s=document.getElementById('flowStatus');s.textContent=txt;s.className='st'+(cls?' '+cls:'');
  }
  function resetFlow(){
    flowTimers.forEach(clearTimeout);flowTimers=[];flowPaused=false;
    nodeEls().forEach(n=>{n.classList.remove('running','done','waiting','failed','sel');const b=n.querySelector('.nbadge');if(b)b.className='nbadge';});
    document.getElementById('flowLog').innerHTML='<div class="ft-empty">点击「试运行」查看节点逐步执行过程，每一步都会写入审计轨迹</div>';
    document.getElementById('flowConfirm').style.display='none';
    document.getElementById('runFlowBtn').disabled=false;
    setFlowStatus('待运行','');
  }
  function runFlow(){
    resetFlow();
    document.getElementById('runFlowBtn').disabled=true;
    setFlowStatus('执行中…','running');
    addAudit('run','客户档案自动更新','试运行开始 · 触发 4 节点 DAG 流水线','','','flow');
    flowLog('ft-run','试运行开始','手动触发 DAG：客户档案自动更新');
    stepFlow(0);
  }
  function stepFlow(i){
    if(i>=flowNodes.length)return;
    const n=nodeEls()[i],cfg=flowNodes[i];
    n.classList.add('running');
    flowTimers.push(setTimeout(()=>{
      n.classList.remove('running');
      if(i===2){
        n.classList.add('waiting');flowBadge(n,'wait','待确认');
        flowLog('ft-wait',cfg.name,cfg.detail+' · 流程已中断');
        addAudit('wait','客户档案自动更新','人工审核节点中断，等待确认后再写库','','','flow');
        setFlowStatus('等待审核','paused');
        document.getElementById('flowConfirm').style.display='flex';
        flowPaused=true;return;
      }
      n.classList.add('done');flowBadge(n,'ok','✓');
      flowLog(i===3?'ft-run':'ft-ok',cfg.name,cfg.detail+' · 执行成功');
      addAudit('run','客户档案自动更新',cfg.name+' · '+cfg.detail,'','','flow');
      stepFlow(i+1);
    },700));
  }
  function flowDecision(act){
    if(!flowPaused)return;flowPaused=false;
    document.getElementById('flowConfirm').style.display='none';
    const rn=nodeEls()[2];
    if(act==='approve'){
      rn.classList.remove('waiting');rn.classList.add('done');flowBadge(rn,'ok','✓');
      flowLog('ft-ok','人工审核 · 已确认','审核通过，继续执行写库节点');
      addAudit('approve','客户档案自动更新','人工审核通过，确认继续写库','待确认','已通过','flow');
      stepFlow(3);
      flowTimers.push(setTimeout(()=>{
        setFlowStatus('运行成功','done');
        flowLog('ft-ok','试运行完成','4 个节点全部执行成功，审计轨迹已归档');
        addAudit('finish','客户档案自动更新','试运行完成 · 4 节点执行成功，全程留痕','','','flow');
        document.getElementById('runFlowBtn').disabled=false;
      },1500));
    }else{
      rn.classList.remove('waiting');rn.classList.add('failed');flowBadge(rn,'err','✗');
      flowLog('ft-err','人工审核 · 已终止','写库操作被拦截，流程终止');
      addAudit('reject','客户档案自动更新','人工审核终止，写库操作被拦截','待确认','已终止','flow');
      setFlowStatus('已终止','');
      document.getElementById('runFlowBtn').disabled=false;
    }
  }
  function renderFlowAudit(){
    const box=document.getElementById('flowAuditList');if(!box)return;
    const all=auditLog.filter(l=>l.source==='flow');
    document.getElementById('flowAuditSum').textContent='共 '+all.length+' 条记录';
    if(!all.length){box.innerHTML='<div class="au-empty">暂无试运行记录，点击「试运行」开始</div>';return;}
    box.innerHTML=all.map(auditItemHtml).join('');
  }

  /* ===== DOCUMENT VERSION LIFECYCLE — 全程可追溯 ===== */
