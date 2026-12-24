/* ===== 初始化：在各模块定义完成后统一启动 ===== */
renderMembers(); renderRequests(); renderRoleMatrix(); renderAudit();
renderReviewAudit(); renderFlowAudit(); renderDocAudit(); renderGlobalAudit();
updateDocUI();
bpInit();
kgBuild(); kgRender();
