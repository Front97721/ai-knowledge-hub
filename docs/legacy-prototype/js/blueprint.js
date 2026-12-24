/* ===== 企业AI知识中枢 · blueprint 模块 ===== */
  const bpFrame=[
    {dept:'产品部',mod:'产品资料',item:'产品功能使用手册',form:'doc',freq:'版本迭代',owner:'李娜'},
    {dept:'产品部',mod:'产品资料',item:'版本发布记录',form:'tbl',freq:'每次发布',owner:'李娜'},
    {dept:'产品部',mod:'需求管理',item:'需求池台账',form:'tbl',freq:'实时',owner:'王强'},
    {dept:'产品部',mod:'需求管理',item:'PRD 文档库',form:'doc',freq:'按迭代',owner:'王强'},
    {dept:'行政部',mod:'流程规范',item:'员工手册',form:'doc',freq:'年度',owner:'张伟'},
    {dept:'行政部',mod:'流程规范',item:'请假与报销制度',form:'doc',freq:'年度',owner:'张伟'},
    {dept:'行政部',mod:'资产管理',item:'办公资产台账',form:'tbl',freq:'实时',owner:'陈静'},
    {dept:'人力资源部',mod:'组织管理',item:'岗位说明书',form:'doc',freq:'半年',owner:'赵敏'},
    {dept:'人力资源部',mod:'组织管理',item:'员工花名册',form:'tbl',freq:'实时',owner:'赵敏'},
    {dept:'人力资源部',mod:'培训管理',item:'培训课件库',form:'doc',freq:'月度',owner:'赵敏'},
    {dept:'人力资源部',mod:'培训管理',item:'培训签到与考核',form:'tbl',freq:'月度',owner:'赵敏'},
    {dept:'销售部',mod:'客户管理',item:'客户档案库',form:'tbl',freq:'实时',owner:'刘洋'},
    {dept:'销售部',mod:'客户管理',item:'客户常见问题 FAQ',form:'doc',freq:'月度',owner:'刘洋'},
    {dept:'销售部',mod:'销售管理',item:'销售话术与案例',form:'doc',freq:'季度',owner:'刘洋'},
    {dept:'销售部',mod:'销售管理',item:'商机跟进表',form:'tbl',freq:'实时',owner:'刘洋'},
    {dept:'财务部',mod:'费用核算',item:'差旅报销制度',form:'doc',freq:'年度',owner:'孙倩'},
    {dept:'财务部',mod:'费用核算',item:'费用台账',form:'tbl',freq:'实时',owner:'孙倩'},
    {dept:'财务部',mod:'预算管理',item:'年度预算表',form:'tbl',freq:'季度',owner:'孙倩'},
    {dept:'技术部',mod:'研发规范',item:'技术方案配置',form:'tbl',freq:'按项目',owner:'周凯'},
    {dept:'技术部',mod:'研发规范',item:'架构设计文档',form:'doc',freq:'按项目',owner:'周凯'},
    {dept:'技术部',mod:'运维管理',item:'故障处理手册',form:'doc',freq:'按需',owner:'周凯'}
  ];
  const bpDepts=['全部部门',...new Set(bpFrame.map(r=>r.dept))];
  let bpDeptCur='全部部门';

  const bpScenes=[
    {name:'日报周报自动汇总',desc:'以前要员工自己写日报、写周报，现在 AI 自动整理、自动汇总到公司的日报群里面。规则设计好之后，员工的工作记录持续流入，人不再手写。',flow:[
      {k:'资料从哪来',v:'飞书日历 / 任务看板 / Git 提交 / 会话记录',d:'多源工作痕迹，无需人工填报'},
      {k:'AI 怎么处理',v:'LLM 按人 / 项目分类汇总，生成日报草稿',d:'意图识别 → 检索 → 生成，LangGraph 状态机'},
      {k:'写到哪里',v:'公司日报群 + 周报归档',d:'低置信度字段进人工审核中断点'},
      {k:'存到哪里',v:'飞书多维表格「工作记录表」+ 知识库周报文档',d:'表格沉淀结构化数据，文档沉淀叙述性内容'},
      {k:'触发与保障',v:'每日 18:00 cron · 幂等键 task+日期',d:'Schema 校验 / 熔断 / tool_call_log 审计'}
    ]},
    {name:'新员工入职归档',desc:'今天有个新员工入职了，新员工的资料会自动写到公司的花名册里面，并自动生成入职指引与欢迎消息。',flow:[
      {k:'资料从哪来',v:'HR 入职表单 / Offer 信息 / 证件与学历资料',d:'事件驱动，表单提交即触发'},
      {k:'AI 怎么处理',v:'字段抽取、必填校验、生成花名册行与欢迎指引',d:'MCP 工具参数 jsonschema 校验'},
      {k:'写到哪里',v:'公司花名册 + 入职指引文档',d:'写库前人工确认，避免误写'},
      {k:'存到哪里',v:'飞书多维表格「员工花名册」+ 知识库「入职指引」',d:'与权限管理模块的成员列表同源'},
      {k:'触发与保障',v:'入职事件触发 · 幂等键 employee_id',d:'重复投递直接返回，不产生重复行'}
    ]},
    {name:'客户档案自动更新',desc:'今天新增了十个客户，每个客户从哪来的、有什么需求、想解决什么问题、什么时候跟销售取得的联系、打了什么电话、聊了什么天，全部自动更新到客户档案的资料库里面。',flow:[
      {k:'资料从哪来',v:'官网表单 / 销售通话记录 / 企微聊天 / CRM 变更',d:'结构化与非结构化混合输入'},
      {k:'AI 怎么处理',v:'抽取来源 / 需求 / 联系人 / 首次联系 / 沟通摘要，去重合并',d:'表格字段单独结构化，不走普通切分'},
      {k:'写到哪里',v:'客户档案资料库',d:'审核中心预览草稿后点「通过并写入」'},
      {k:'存到哪里',v:'飞书多维表格「客户档案表」',d:'tenant_id 隔离，写入留审计轨迹'},
      {k:'触发与保障',v:'新增客户事件 + 每日 02:00 定时兜底',d:'幂等键 + 死信队列 + 断点续跑'}
    ]}
  ];
  let bpSceneCur=0;

  const bpRules=[
    {tool:'feishu.bitable.append_row',src:'官网表单 / 企微会话',dst:'客户档案表',trig:'事件 + 每日 02:00',mode:'幂等写入 · 人工审核'},
    {tool:'feishu.im.post_message',src:'LLM 汇总草稿',dst:'公司日报群',trig:'每日 18:00',mode:'审核后发送'},
    {tool:'feishu.bitable.upsert_row',src:'HR 入职表单',dst:'员工花名册',trig:'事件触发',mode:'Schema 校验 + 幂等'},
    {tool:'kb.document.create',src:'培训资料 / 知识库文档',dst:'培训课件库',trig:'每周一 02:00',mode:'无人值守'},
    {tool:'kb.index.rebuild',src:'文档版本发布事件',dst:'pgvector 向量索引',trig:'事件触发',mode:'异步事务'}
  ];

  const bpJobData=[
    {name:'销售专员',actions:[
      {n:'客户资料整理录入',f:'每日',h:false,t:'auto',p:2000},
      {n:'客户通话纪要归档',f:'每日',h:false,t:'auto',p:2000},
      {n:'商机跟进表更新',f:'每周',h:false,t:'auto',p:2000},
      {n:'销售话术与文案撰写',f:'每周',h:true,t:'hitl',p:5000},
      {n:'报价单核算',f:'每月',h:true,t:'hitl',p:5000},
      {n:'季度销售复盘报告',f:'每季度',h:true,t:'hitl',p:5000}
    ]},
    {name:'行政专员',actions:[
      {n:'考勤与请假记录汇总',f:'每日',h:false,t:'auto',p:2000},
      {n:'办公资产台账更新',f:'每周',h:false,t:'auto',p:2000},
      {n:'会议纪要与通知生成',f:'每日',h:false,t:'auto',p:2000},
      {n:'制度文档修订',f:'每月',h:true,t:'hitl',p:5000},
      {n:'年度行政费用核算',f:'每季度',h:true,t:'hitl',p:5000}
    ]},
    {name:'财务会计',actions:[
      {n:'票据归集与分类',f:'每日',h:false,t:'auto',p:2000},
      {n:'费用台账登记',f:'每日',h:false,t:'auto',p:2000},
      {n:'差旅报销制度问答',f:'每周',h:false,t:'auto',p:2000},
      {n:'月度费用核算草稿',f:'每月',h:true,t:'hitl',p:5000},
      {n:'季度财务报表复核',f:'每季度',h:true,t:'hitl',p:5000}
    ]},
    {name:'培训讲师',actions:[
      {n:'培训课件自动生成',f:'每周',h:false,t:'auto',p:3000},
      {n:'培训签到与考核统计',f:'每月',h:false,t:'auto',p:2000},
      {n:'课程讲义润色',f:'每月',h:true,t:'hitl',p:5000},
      {n:'季度课程体系规划',f:'每季度',h:true,t:'hitl',p:5000}
    ]},
    {name:'人力资源',actions:[
      {n:'入职资料归档',f:'每日',h:false,t:'auto',p:2000},
      {n:'员工花名册维护',f:'每周',h:false,t:'auto',p:2000},
      {n:'岗位说明书更新',f:'每月',h:false,t:'auto',p:2000},
      {n:'招聘文案撰写',f:'每月',h:true,t:'hitl',p:5000},
      {n:'季度人力盘点报告',f:'每季度',h:true,t:'hitl',p:5000}
    ]},
    {name:'内容运营',actions:[
      {n:'产品资料摘要生成',f:'每日',h:false,t:'auto',p:2000},
      {n:'短视频自动剪辑',f:'每周',h:false,t:'auto',p:3000},
      {n:'公众号推文生成',f:'每周',h:true,t:'hitl',p:5000},
      {n:'月度内容复盘',f:'每月',h:true,t:'hitl',p:5000},
      {n:'季度选题规划',f:'每季度',h:true,t:'hitl',p:5000}
    ]}
  ];
  let bpJobCur=0;

  function bpTab(t,el){
    document.querySelectorAll('#bpTabs .bp-tab').forEach(x=>x.classList.remove('active'));
    (el||document.querySelector('#bpTabs .bp-tab[data-tab="'+t+'"]')).classList.add('active');
    document.querySelectorAll('.bp-panel').forEach(p=>p.classList.remove('active'));
    document.getElementById('bp-'+t).classList.add('active');
    const map={frame:1,flow:2,jobs:3};
    document.querySelectorAll('.bp-stage').forEach(s=>s.classList.toggle('active',+s.dataset.stage===map[t]));
  }
  function bpStage(n){bpTab({1:'frame',2:'flow',3:'jobs'}[n],null);}

  function bpFrameRender(){
    const rows=bpDeptCur==='全部部门'?bpFrame:bpFrame.filter(r=>r.dept===bpDeptCur);
    const depts=new Set(bpFrame.map(r=>r.dept)).size,mods=new Set(bpFrame.map(r=>r.dept+'/'+r.mod)).size;
    const sd=new Set(rows.map(r=>r.dept)).size,sm=new Set(rows.map(r=>r.dept+'/'+r.mod)).size;
    const docs=rows.filter(r=>r.form==='doc').length,tbls=rows.filter(r=>r.form==='tbl').length;
    document.getElementById('bpFrameStats').innerHTML=[['部门',sd],['业务模块',sm],['文档型知识',docs],['表格型知识',tbls]].map(x=>`<div class="bp-stat"><div class="v">${x[1]}</div><div class="k">${x[0]}</div></div>`).join('');
    document.getElementById('bpFrameCount').textContent='共 '+rows.length+' 项知识资产'+(bpDeptCur==='全部部门'?'（全公司 '+depts+' 部门 / '+mods+' 模块）':'');
    document.getElementById('bpDeptChips').innerHTML=bpDepts.map(d=>`<div class="bp-chip${d===bpDeptCur?' active':''}" onclick="bpDept('${d}',this)">${d}</div>`).join('');
    document.getElementById('bpFrameBody').innerHTML=rows.map(r=>`<tr><td><b>${esc(r.dept)}</b></td><td>${esc(r.mod)}</td><td>${esc(r.item)}</td><td><span class="bp-tag ${r.form}">${r.form==='doc'?'文档':'表格'}</span></td><td>${esc(r.freq)}</td><td class="bp-mini">${esc(r.owner)}</td></tr>`).join('');
  }
  function bpDept(d,el){bpDeptCur=d;bpFrameRender();}

  function bpSceneRender(){
    const s=bpScenes[bpSceneCur];
    document.getElementById('bpSceneChips').innerHTML=bpScenes.map((x,i)=>`<div class="bp-chip${i===bpSceneCur?' active':''}" onclick="bpScene(${i},this)">${esc(x.name)}</div>`).join('');
    document.getElementById('bpSceneName').textContent=s.name;
    document.getElementById('bpSceneDesc').textContent=s.desc;
    document.getElementById('bpFlow').innerHTML=s.flow.map((f,i)=>`${i?'<div class="bp-farr">→</div>':''}<div class="bp-fnode"><div class="fk">${esc(f.k)}</div><div class="fv">${esc(f.v)}</div><div class="fd">${esc(f.d)}</div></div>`).join('');
    document.getElementById('bpRuleBody').innerHTML=bpRules.map(r=>`<tr><td><b>${esc(r.tool)}</b></td><td>${esc(r.src)}</td><td>${esc(r.dst)}</td><td class="bp-mini">${esc(r.trig)}</td><td>${esc(r.mode)}</td><td><span class="bp-tag auto">已启用</span></td></tr>`).join('');
  }
  function bpScene(i,el){bpSceneCur=i;bpSceneRender();}

  function bpJobRender(){
    const j=bpJobData[bpJobCur];
    document.getElementById('bpJobList').innerHTML=bpJobData.map((x,i)=>`<div class="bp-job${i===bpJobCur?' active':''}" onclick="bpJob(${i},this)">${esc(x.name)}<span>${x.actions.length} 项动作</span></div>`).join('');
    document.getElementById('bpJobTitle').textContent=j.name+' · 岗位动作清单（'+j.actions.length+' 项）';
    document.getElementById('bpJobBody').innerHTML=j.actions.map(a=>`<tr><td><b>${esc(a.n)}</b></td><td class="bp-mini">${esc(a.f)}</td><td>${a.h?'是':'否'}</td><td><span class="bp-tag ${a.t==='auto'?'auto':'hitl'}">${a.t==='auto'?'无人值守 · 定时任务':'人机协同 · 需审核'}</span></td><td>¥${a.p.toLocaleString()}</td></tr>`).join('');
  }
  function bpJob(i,el){bpJobCur=i;bpJobRender();}

  function bpCalc(){
    const n=Math.max(1,parseInt(document.getElementById('bpCount').value)||1),p=parseInt(document.getElementById('bpPrice').value);
    document.getElementById('bpTotal').textContent='¥'+(n*p).toLocaleString();
    const all=bpJobData.reduce((s,j)=>s+j.actions.length,0);
    document.getElementById('bpCalcNote').textContent='按 '+n+' 条 × ¥'+p.toLocaleString()+' 计算；当前已盘点 '+bpJobData.length+' 个核心岗位共 '+all+' 项动作（演示样本），完整交付按全公司岗位逐条统计。¥2,000 适用于简单定时任务，¥5,000 适用于财务 / 文案等需人机协同的复杂 Skill。';
  }
  function bpInit(){bpFrameRender();bpSceneRender();bpJobRender();bpCalc();}
