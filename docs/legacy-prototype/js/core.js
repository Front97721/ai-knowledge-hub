/* ===== 企业AI知识中枢 · core 模块 ===== */
  const titles={home:'首页',overview:'知识总览',docs:'文档中心',catalog:'分类目录',perm:'权限管理',search:'检索分析',updates:'更新记录',settings:'系统设置',chat:'知识问答',kg:'知识图谱',workflow:'工作流编排',review:'审核中心',skills:'Skills 市场',dash:'数据看板',audit:'审计中心',blueprint:'三阶段交付蓝图'};
  const navGroups=[
    {g:'工作台',home:'home',pages:['home','overview','dash']},
    {g:'知识库',home:'docs',pages:['docs','catalog','updates','kg','search']},
    {g:'AI 能力',home:'chat',pages:['chat','skills']},
    {g:'自动化',home:'workflow',pages:['workflow','review']},
    {g:'治理',home:'audit',pages:['perm','settings','audit']},
    {g:'交付蓝图',home:'blueprint',pages:['blueprint']}
  ];
  function updateTopNav(pg){
    const n=navGroups.find(x=>x.pages.indexOf(pg)>=0)||navGroups[0];
    document.querySelectorAll('.tn-tab').forEach(t=>t.classList.toggle('active',t.dataset.group===n.g));
    document.getElementById('tnGroup').textContent=n.g;
    document.getElementById('tnCur').textContent=titles[pg]||n.g;
    document.getElementById('tnGroup').onclick=()=>jump(n.home);
  }
  function jump(pg){
    document.querySelectorAll('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.page===pg));
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    document.getElementById('page-'+pg).classList.add('active');
    updateTopNav(pg);
    window.scrollTo({top:0,behavior:'smooth'});
  }
  document.querySelectorAll('.nav-item').forEach(item=>item.addEventListener('click',()=>jump(item.dataset.page)));
  updateTopNav('home');

  let toastTimer;
  function toast(msg){
    document.getElementById('toastMsg').textContent=msg;
    const t=document.getElementById('toast');t.classList.add('show');
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2200);
  }
  function toggleSwitch(el){el.classList.toggle('on');toast(el.classList.contains('on')?'已启用':'已停用');}
  function pickTree(el){document.querySelectorAll('.tree-item').forEach(t=>t.classList.remove('active'));el.classList.add('active');}
  function pickDoc(el){document.querySelectorAll('.doc-list-scroll tr').forEach(r=>r.style.background='');el.style.background='var(--gold-soft)';const n=el.querySelector('.doc-name');if(n)document.getElementById('ddName').textContent=n.textContent.trim();}
  function pickCat(el,name){document.querySelectorAll('#page-catalog .cat-node').forEach(t=>t.classList.remove('sel'));el.classList.add('sel');if(name)document.getElementById('catTitle').textContent=name;}
  function pickChip(el){document.querySelectorAll('#page-updates .chip').forEach(c=>c.classList.remove('active'));el.classList.add('active');}
  function pickSet(el){document.querySelectorAll('#page-settings .set-nav-item').forEach(s=>s.classList.remove('sel'));el.classList.add('sel');toast('已切换：'+el.textContent.trim());}

  const answers={
    '请假审批':'根据<span class="cite">[1]</span>《员工手册-2026版》，请假流程如下：<ol><li>员工在 OA 系统提交请假申请，写明事由与时间</li><li>3 天以内由直属主管审批，3 天以上需部门负责人审批</li><li>审批通过后自动同步至考勤系统</li></ol>年假需提前 3 个工作日申请。',
    '差旅报销':'根据<span class="cite">[1]</span>《差旅报销管理制度》，报销标准为：<ul><li>一线城市住宿：≤ 500 元/晚</li><li>二线城市住宿：≤ 350 元/晚</li><li>市内交通：实报实销，需提供票据</li></ul>超标部分需部门负责人书面说明。',
    '入职材料':'根据<span class="cite">[1]</span>《入职指引手册》，新员工需准备：<ol><li>身份证原件及复印件</li><li>学历学位证书</li><li>离职证明</li><li>银行卡信息与 1 寸照片</li></ol>材料齐全后由 HR 录入花名册。',
    '客户档案':'根据<span class="cite">[1]</span>产品 FAQ，客户档案由「客户档案自动更新」Skill 自动创建，包含客户来源、需求、联系人及沟通记录，写入飞书多维表格。'
  };
  const srcMap={'请假审批':{n:'员工手册-2026版.pdf',p:'制度>考勤>请假'},'差旅报销':{n:'差旅报销管理制度.docx',p:'行政>费用>差旅'},'入职材料':{n:'入职指引手册.pdf',p:'人事>入职>材料'},'客户档案':{n:'产品FAQ.md',p:'产品>客户管理'}};
  function matchKey(q){if(q.includes('请假'))return'请假审批';if(q.includes('报销')||q.includes('差旅'))return'差旅报销';if(q.includes('入职'))return'入职材料';if(q.includes('客户'))return'客户档案';return'请假审批';}
  function sendQuestion(){
    const input=document.getElementById('qInput');const q=input.value.trim();if(!q)return;input.value='';
    const body=document.getElementById('chatBody');
    body.insertAdjacentHTML('beforeend',`<div class="msg user"><div class="m-av">我</div><div class="m-cont">${q}</div></div>`);
    const typing=document.createElement('div');typing.className='msg ai';
    typing.innerHTML='<div class="m-av">AI</div><div class="m-cont"><div class="typing"><span></span><span></span><span></span></div></div>';
    body.appendChild(typing);body.scrollTop=body.scrollHeight;
    setTimeout(()=>{
      typing.remove();const key=matchKey(q);const src=srcMap[key];
      body.insertAdjacentHTML('beforeend',`<div class="msg ai"><div class="m-av">AI</div><div class="m-cont"><p>${answers[key]}</p><div class="sources"><div class="sources-t">引用来源 · 3 个文档块</div><div class="src-item"><span class="idx">1</span>${src.n}<span class="pth">${src.p}</span></div><div class="src-item"><span class="idx">2</span>行政制度汇编.pdf<span class="pth">相关条款</span></div><div class="src-item"><span class="idx">3</span>员工手册-2026版.pdf<span class="pth">${src.p}</span></div></div></div></div>`);
      body.scrollTop=body.scrollHeight;
    },1100);
  }
  function askQuick(el){document.getElementById('qInput').value=el.textContent;sendQuestion();}
  document.getElementById('qInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendQuestion();}});

  function selectNode(el,name,desc){document.querySelectorAll('.node').forEach(n=>n.classList.remove('sel'));el.classList.add('sel');document.getElementById('inspName').value=name;document.getElementById('inspDesc').value=desc;}

  /* ===== FLOW TRIAL RUN — 全程可追溯 ===== */
