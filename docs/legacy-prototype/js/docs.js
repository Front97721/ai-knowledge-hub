/* ===== 企业AI知识中枢 · docs 模块 ===== */
  let docState={ver:'2.1',status:'published'}; // draft / pending / published
  function docStage(dot,title,detail){
    const box=document.getElementById('docStageLog');
    if(box.querySelector('.ft-empty'))box.innerHTML='';
    const t=stamp().split(' ')[1];
    const row=document.createElement('div');row.className='ft-row show';
    row.innerHTML='<div class="ft-dot '+dot+'">✓</div><div class="ft-body"><span class="tm">'+t+'</span><b>'+esc(title)+'</b><div class="d">'+esc(detail)+'</div></div>';
    box.appendChild(row);
  }
  function updateDocUI(){
    const st=docState.status;
    const map={draft:['vs-draft','草稿'],pending:['vs-pending','待审核'],published:['vs-published','已发布']};
    const [cls,label]=map[st];
    const vs=document.getElementById('ddVerState');if(vs){vs.className='ver-state '+cls;vs.textContent=label;}
    const up=document.getElementById('ddUploader');if(up)up.textContent='v'+docState.ver;
    const lc=document.getElementById('docLifecycleState');if(lc)lc.textContent='v'+docState.ver+' · '+label;
    const bu=document.getElementById('btnUpload'),bs=document.getElementById('btnSubmit'),bp=document.getElementById('btnPublish');
    if(bu)bu.classList.toggle('disabled',st!=='published');
    if(bs)bs.classList.toggle('disabled',st!=='draft');
    if(bp)bp.classList.toggle('disabled',st!=='pending');
  }
  function docUpload(){
    if(docState.status!=='published')return;
    const oldVer=docState.ver,nv=(parseFloat(oldVer)+0.1).toFixed(1);
    docState={ver:nv,status:'draft'};
    docStage('ft-run','上传新版本 v'+nv,'文档已解析切片，等待提交审核');
    const vh=document.getElementById('verHistory');
    if(vh){
      const old=vh.querySelector('.vtag');if(old)old.remove();
      const row=document.createElement('div');row.className='ver-row';
      row.innerHTML='<div class="vpoint"></div><div class="vinfo"><b>V'+nv+' · 当前版本</b><span>'+stamp()+' · 小寒</span></div><span class="vtag" style="background:var(--amber-soft);color:var(--amber)">草稿</span>';
      vh.insertBefore(row,vh.firstChild);
    }
    const rl=document.getElementById('docReviewLog');
    if(rl){const ar=document.createElement('div');ar.className='audit-row';ar.innerHTML='<div class="av">寒</div><div class="ai"><b>小寒</b><span>'+stamp()+' · 上传新版本 v'+nv+'</span></div><span class="r-status rs-pending">草稿</span>';rl.insertBefore(ar,rl.firstChild);}
    addAudit('upload','产品功能使用手册.docx','上传新版本 v'+nv+'，自动解析切片','v'+oldVer+' · 已发布','v'+nv+' · 草稿','doc');
    updateDocUI();toast('已上传 v'+nv+'，请提交审核');
  }
  function docSubmit(){
    if(docState.status!=='draft')return;
    docState.status='pending';
    docStage('ft-wait','提交审核 v'+docState.ver,'已进入审核队列，等待管理员确认');
    const rl=document.getElementById('docReviewLog');
    if(rl){const ar=document.createElement('div');ar.className='audit-row';ar.innerHTML='<div class="av">寒</div><div class="ai"><b>小寒</b><span>'+stamp()+' · 提交审核 v'+docState.ver+'</span></div><span class="r-status rs-pending">待审核</span>';rl.insertBefore(ar,rl.firstChild);}
    addAudit('submit','产品功能使用手册.docx','提交 v'+docState.ver+' 进入审核队列','草稿','待审核','doc');
    updateDocUI();toast('已提交审核 v'+docState.ver);
  }
  function docPublish(){
    if(docState.status!=='pending')return;
    docState.status='published';
    docStage('ft-ok','发布版本 v'+docState.ver,'审核通过，版本已发布并重建检索索引');
    const vh=document.getElementById('verHistory');
    if(vh){const tag=vh.querySelector('.vtag');if(tag){tag.className='vtag';tag.textContent='最新';tag.removeAttribute('style');}}
    const rl=document.getElementById('docReviewLog');
    if(rl){const ar=document.createElement('div');ar.className='audit-row';ar.innerHTML='<div class="av">王</div><div class="ai"><b>小王</b><span>'+stamp()+' · 审核通过 v'+docState.ver+'</span></div><span class="r-status rs-ok">已通过</span>';rl.insertBefore(ar,rl.firstChild);}
    // 联动文档列表首行的版本与状态
    const firstRow=document.querySelector('#page-docs .doc-list-scroll tbody tr:first-child');
    if(firstRow){
      const cells=firstRow.querySelectorAll('td');
      if(cells[3])cells[3].textContent='v'+docState.ver;
      if(cells[5])cells[5].innerHTML='<span class="st st-ok">已发布</span>';
    }
    addAudit('publish','产品功能使用手册.docx','审核通过，发布 v'+docState.ver+' 并重建索引','待审核','已发布','doc');
    updateDocUI();toast('v'+docState.ver+' 已发布');
  }
  function renderDocAudit(){
    const box=document.getElementById('docAuditList');if(!box)return;
    const all=auditLog.filter(l=>l.source==='doc');
    document.getElementById('docAuditSum').textContent='共 '+all.length+' 条记录';
    if(!all.length){box.innerHTML='<div class="au-empty">暂无文档操作记录，上传新版本开始</div>';return;}
    box.innerHTML=all.map(auditItemHtml).join('');
  }
