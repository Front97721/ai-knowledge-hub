/* ===== 企业AI知识中枢 · graph 模块 ===== */
  const kgTypes=['product','process','training','customer','org','tech'];
  const kgTypeMeta={
    product:{name:'产品资料',color:'#d9a441'},
    process:{name:'流程规范',color:'#5b9bd5'},
    training:{name:'培训材料',color:'#a884cf'},
    customer:{name:'客户档案',color:'#5fb87a'},
    org:{name:'组织架构',color:'#e0a94b'},
    tech:{name:'技术方案',color:'#d9625b'},
    hub:{name:'知识中枢',color:'#d9a441'}
  };
  const kgCatDesc={
    product:'产品功能、版本发布与接口文档等产品线知识',
    process:'报销、入职、审批等标准化业务流程规范',
    training:'新人入职、产品使用与合规培训材料',
    customer:'客户档案、售前话术与常见问题知识库',
    org:'组织架构、岗位说明与花名册信息',
    tech:'系统架构、接口规范与技术实现方案'
  };
  const kgEntities={
    product:[['产品功能手册','产品部',5],['API 接口文档','研发部',4],['版本发布说明','产品部',3]],
    process:[['费用报销流程','财务部',4],['员工入职流程','行政部',4],['合同审批流程','法务部',3]],
    training:[['新人入职培训','培训组',4],['产品使用培训','培训组',3],['合规培训材料','法务部',3]],
    customer:[['客户档案库','销售部',5],['售前标准话术','销售部',3],['常见问题集','客服部',4]],
    org:[['组织架构图','行政部',4],['岗位说明书','人力资源部',3],['员工花名册','人力资源部',3]],
    tech:[['系统架构设计','研发部',5],['接口规范','研发部',4],['私有化部署方案','研发部',3]]
  };
  let kgNodes=[],kgEdges=[],kgSel=null,kgFilter='all',kgSeed=0;
  function kgBuild(){
    kgNodes=[{id:'hub',name:'企业知识中枢',type:'hub',level:0,desc:'平台核心知识资产，连接全公司六大知识域',dept:'全公司',tags:['核心','枢纽','语义中心'],w:6}];
    kgEdges=[];
    kgTypes.forEach((t,i)=>{
      const catId='cat_'+t;
      kgNodes.push({id:catId,name:kgTypeMeta[t].name,type:t,level:1,group:t,desc:kgCatDesc[t],dept:kgTypeMeta[t].name,tags:[kgTypeMeta[t].name,'知识域'],w:5});
      kgEdges.push({s:'hub',t:catId,rel:'包含'});
      kgEntities[t].forEach((e,j)=>{
        const id=t+'_'+j;
        kgNodes.push({id,name:e[0],type:t,level:2,group:t,desc:e[0]+'，归属'+e[1]+'，由知识抽取自动生成实体与语义关联。',dept:e[1],tags:[kgTypeMeta[t].name,e[1],'已索引'],w:e[2]});
        kgEdges.push({s:catId,t:id,rel:'下属实体'});
      });
    });
    // 跨领域语义关联
    [['product_0','customer_2','语义相似'],['process_1','training_0','强关联'],['tech_0','tech_2','引用'],['customer_0','customer_1','关联'],['org_0','org_1','关联'],['product_1','tech_1','依赖']].forEach(e=>kgEdges.push({s:e[0],t:e[1],rel:e[2],cross:true}));
    kgLayout();
  }
  function kgLayout(){
    const cx=360,cy=248;
    kgNodes.forEach(n=>{
      if(n.level===0){n.x=cx;n.y=cy;}
    });
    const jitter=kgSeed?((Math.sin(kgSeed*12.9898)*43758.5453)%1)*16:0;
    kgTypes.forEach((t,i)=>{
      const a=(-90+i*60)*Math.PI/180;
      const cat=kgNodes.find(n=>n.id==='cat_'+t);
      cat.x=cx+Math.cos(a)*125+(kgSeed?Math.sin(kgSeed+i)*10:0);
      cat.y=cy+Math.sin(a)*125+(kgSeed?Math.cos(kgSeed+i)*10:0);
      const es=kgNodes.filter(n=>n.group===t&&n.level===2);
      es.forEach((e,j)=>{
        const ea=(a+((j-(es.length-1)/2)*19)*Math.PI/180);
        const r=208+(j%2)*16;
        e.x=cx+Math.cos(ea)*r+(kgSeed?Math.cos(kgSeed+j+i)*14:0);
        e.y=cy+Math.sin(ea)*r+(kgSeed?Math.sin(kgSeed+j+i)*14:0);
      });
    });
  }
  function kgNodeById(id){return kgNodes.find(n=>n.id===id);}
  function kgNeighbors(id){
    const s=new Set([id]);
    kgEdges.forEach(e=>{if(e.s===id)s.add(e.t);if(e.t===id)s.add(e.s);});
    return s;
  }
  function kgRender(){
    const svg=document.getElementById('kgSvg');if(!svg)return;
    // tabs + legend
    document.getElementById('kgTypeTabs').innerHTML='<div class="kg-mini '+(kgFilter==='all'?'active':'')+'" onclick="kgSetFilter(\'all\',this)">全部</div>'+
      kgTypes.map(t=>`<div class="kg-mini ${kgFilter===t?'active':''}" onclick="kgSetFilter('${t}',this)"><span style="width:7px;height:7px;border-radius:50%;background:${kgTypeMeta[t].color};display:inline-block"></span>${kgTypeMeta[t].name}</div>`).join('');
    document.getElementById('kgLegend').innerHTML=kgTypes.map(t=>`<div><i style="background:${kgTypeMeta[t].color}"></i>${kgTypeMeta[t].name}</div>`).join('');
    // edges
    let html='<g id="kgEdges">';
    kgEdges.forEach((e,i)=>{
      const a=kgNodeById(e.s),b=kgNodeById(e.t);if(!a||!b)return;
      html+=`<line class="kg-edge ${e.cross?'dash':''}" data-s="${e.s}" data-t="${e.t}" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/>`;
    });
    html+='</g><g id="kgNodes">';
    kgNodes.forEach(n=>{
      const c=kgTypeMeta[n.type].color;
      const r=n.level===0?26:n.level===1?15:8+n.w*0.5;
      const halo=n.level===0?38:n.level===1?24:18;
      html+=`<g class="kg-node" data-id="${n.id}" onclick="kgSelect('${n.id}')" onmouseenter="kgHover('${n.id}')" onmouseleave="kgUnhover()" style="color:${c}">
        <circle class="halo kg-pulse" cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${halo}" fill="${c}" opacity=".14"/>
        <circle class="core" cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${r}" fill="${c}" opacity="${n.level===0?1:.92}"/>
        <text class="lbl ${n.level===0?'hub':''}" x="${n.x.toFixed(1)}" y="${(n.y+r+14).toFixed(1)}">${esc(n.name)}</text>
      </g>`;
    });
    html+='</g>';
    svg.innerHTML=html;
    document.getElementById('kgNodeCount').textContent=kgNodes.length;
    document.getElementById('kgEdgeCount').textContent=kgEdges.length;
    if(kgSel)kgApplyVisual(kgSel);
  }
  function kgApplyVisual(focus){
    const nb=kgNeighbors(focus);
    const svg=document.getElementById('kgSvg');if(!svg)return;
    svg.querySelectorAll('.kg-node').forEach(g=>{
      const id=g.dataset.id,n=kgNodeById(id);
      const typeOk=kgFilter==='all'||n.type===kgFilter||n.type==='hub';
      const near=nb.has(id);
      g.classList.toggle('dim',!typeOk||!near);
      g.classList.toggle('sel',id===focus);
    });
    svg.querySelectorAll('.kg-edge').forEach(l=>{
      const on=nb.has(l.dataset.s)&&nb.has(l.dataset.t)&&(l.dataset.s===focus||l.dataset.t===focus);
      l.classList.toggle('hl',on);
      l.classList.toggle('dim',!on);
    });
  }
  function kgSelect(id){
    kgSel=id;kgApplyVisual(id);
    const n=kgNodeById(id),c=kgTypeMeta[n.type].color;
    const rels=kgEdges.filter(e=>e.s===id||e.t===id);
    document.getElementById('kgDetail').innerHTML=`
      <div class="kg-det-head"><div class="kg-det-ico" style="background:${c}33;color:${c}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/></svg></div>
        <div><div class="kg-det-name">${esc(n.name)}</div><div class="kg-det-type"><i style="background:${c}"></i>${kgTypeMeta[n.type].name} · ${n.level===0?'根节点':n.level===1?'知识域':'实体'}</div></div></div>
      <div class="kg-kv"><span class="k">实体描述</span><span class="v" style="max-width:175px">${esc(n.desc)}</span></div>
      <div class="kg-kv"><span class="k">归属部门</span><span class="v">${esc(n.dept)}</span></div>
      <div class="kg-kv"><span class="k">关联实体</span><span class="v">${rels.length} 个</span></div>
      <div class="kg-kv"><span class="k">重要度</span><span class="v">${'●'.repeat(Math.min(n.w,6))}${'○'.repeat(6-Math.min(n.w,6))}</span></div>
      <div style="margin-top:10px">${n.tags.map(t=>`<span class="kg-tag">${esc(t)}</span>`).join('')}</div>`;
    document.getElementById('kgRelations').innerHTML=rels.map(e=>{
      const other=kgNodeById(e.s===id?e.t:e.s),oc=kgTypeMeta[other.type].color;
      return `<div class="kg-rel" onclick="kgSelect('${other.id}')"><span class="rd" style="background:${oc}"></span><span class="rn">${esc(other.name)}</span><span class="rt">${esc(e.rel)}</span><span class="ra">›</span></div>`;
    }).join('')||'<div class="kg-empty">该节点暂无关联关系</div>';
    document.getElementById('kgUpdated').textContent='刚刚';
  }
  function kgHover(id){
    if(kgSel)return;
    const nb=kgNeighbors(id),svg=document.getElementById('kgSvg');if(!svg)return;
    svg.querySelectorAll('.kg-node').forEach(g=>g.classList.toggle('dim',!nb.has(g.dataset.id)));
    svg.querySelectorAll('.kg-edge').forEach(l=>{const on=l.dataset.s===id||l.dataset.t===id;l.classList.toggle('hl',on);l.classList.toggle('dim',!on);});
  }
  function kgUnhover(){
    if(kgSel){kgApplyVisual(kgSel);return;}
    const svg=document.getElementById('kgSvg');if(!svg)return;
    svg.querySelectorAll('.kg-node,.kg-edge').forEach(g=>{g.classList.remove('dim');g.classList.remove('hl');});
  }
  function kgSetFilter(t,el){
    kgFilter=t;
    document.querySelectorAll('#kgTypeTabs .kg-mini').forEach(x=>x.classList.remove('active'));
    el.classList.add('active');
    const svg=document.getElementById('kgSvg');if(!svg)return;
    svg.querySelectorAll('.kg-node').forEach(g=>{
      const n=kgNodeById(g.dataset.id);
      g.classList.toggle('dim',t!=='all'&&n.type!==t&&n.type!=='hub');
    });
    if(kgSel)kgApplyVisual(kgSel);
    toast(t==='all'?'已显示全部实体':'已筛选「'+kgTypeMeta[t].name+'」实体');
  }
  function kgSearchNode(){
    const kw=(document.getElementById('kgSearch').value||'').trim().toLowerCase();
    const box=document.getElementById('kgSearchResults');
    if(!kw){box.innerHTML='';if(kgSel)kgApplyVisual(kgSel);return;}
    const hits=kgNodes.filter(n=>n.name.toLowerCase().includes(kw)||n.dept.toLowerCase().includes(kw));
    box.innerHTML=hits.length?hits.slice(0,8).map(n=>`<div class="kg-rel" onclick="kgSelect('${n.id}')"><span class="rd" style="background:${kgTypeMeta[n.type].color}"></span><span class="rn">${esc(n.name)}</span><span class="rt">${kgTypeMeta[n.type].name}</span></div>`).join(''):'<div class="kg-empty">未找到匹配实体</div>';
    const svg=document.getElementById('kgSvg');if(svg)svg.querySelectorAll('.kg-node').forEach(g=>g.classList.toggle('dim',!hits.some(h=>h.id===g.dataset.id)));
  }
  function kgRelayout(){kgSeed++;kgLayout();kgRender();kgSel=null;document.getElementById('kgDetail').innerHTML='<div class="kg-empty">点击图谱中的节点<br>查看实体详情与关联关系</div>';document.getElementById('kgRelations').innerHTML='<div class="kg-empty">选择节点后显示关联关系</div>';toast('已重新排布知识网络');}

  /* ============ DELIVERY BLUEPRINT (三阶段交付蓝图) ============ */
