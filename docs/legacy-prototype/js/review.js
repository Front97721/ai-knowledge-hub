/* ===== 企业AI知识中枢 · review 模块 ===== */
  const drafts={
    r1:{title:'客户档案批量更新',text:'【待写入内容预览】\n客户A｜来源：官网表单｜需求：了解企业版报价｜联系人：张伟｜首次联系：2026-09-12\n客户B｜来源：线下展会｜需求：私有化部署咨询｜联系人：李娜｜首次联系：2026-09-12\n客户C｜来源：老客户推荐｜需求：API 集成方案｜联系人：<span class="hl">王强（电话待核实）</span>｜首次联系：2026-09-12\n… 共 10 条记录',risk:'检测到 1 处低置信度字段（客户C 电话），建议核实后再写入。批准后将写入飞书多维表格并记录审计日志。'},
    r2:{title:'月度费用核算草稿',text:'【核算草稿预览】\n市场部：¥28,400｜研发部：¥156,200\n行政部：¥19,800｜销售部：¥42,100\n合计：¥246,500\n<span class="hl">其中 3 处票据金额与系统记录不一致</span>，请核对后确认。',risk:'含 3 处金额待核对，涉及财务数据写入，请仔细核对后批准。'},
    r3:{title:'产品发布文案',text:'【公众号文案草稿】\n标题：全新发布｜企业知识管理进入 AI 时代\n正文：还在为找不到制度文件发愁？企业 AI 知识中枢，让知识即问即答……\n<span class="hl">（全文 860 字，配图 3 张）</span>',risk:'内容生成类任务，批准后可直接发布至公众号，请确认措辞与配图。'}
  };
  let curReview='r1';
  function pickReview(el,id){
    curReview=id;document.querySelectorAll('.review-item').forEach(r=>r.classList.remove('sel'));el.classList.add('sel');
    const d=drafts[id];document.querySelector('#reviewDetail .rd-head b').textContent=d.title;
    document.getElementById('draftBox').innerHTML=d.text;
    document.querySelector('#reviewDetail .risk-tip span').textContent=d.risk;
    document.querySelector('#reviewDetail .rd-actions').classList.remove('decided');
  }
  function decide(btn,res){
    const d=drafts[curReview]||{title:'AI 草稿'};
    toast(res==='通过'?'已批准，系统正在写入业务系统':'已驳回，草稿已退回');
    document.querySelector('#reviewDetail .rd-actions').classList.add('decided');
    const item=document.querySelector(`.review-item[data-id="${curReview}"]`);
    if(res==='通过'){
      item.querySelector('.review-meta .desc').textContent='✓ 已通过审批，写入完成';
      const badge=document.getElementById('reviewBadge');badge.textContent=Math.max(0,parseInt(badge.textContent)-1);
      const hn=document.getElementById('homeReviewNum');if(hn)hn.textContent=Math.max(0,parseInt(hn.textContent)-1);
    }else{item.querySelector('.review-meta .desc').textContent='✗ 已驳回';}
    addAudit(res==='通过'?'approve':'reject',d.title,
      res==='通过'?'批准 AI 草稿并写入业务系统':'驳回 AI 草稿，退回重新生成',
      '待审核',res==='通过'?'已写入业务系统':'已驳回','review');
  }

  /* ===== PERMISSION MANAGEMENT ===== */
