/**
 * Match Decision Copilot — 运营看板（Phase 3+4）
 */
(function (global) {
  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pct(v) {
    if (v == null) return '—';
    return `${Math.round(v * 100)}%`;
  }

  function renderKpi(label, value, hint) {
    return `<div class="mq-copilot-kpi">
      <span class="mq-copilot-kpi-label">${esc(label)}</span>
      <strong class="mq-copilot-kpi-value">${esc(value)}</strong>
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
    </div>`;
  }

  function renderCaseLibraryTable(items) {
    if (!items?.length) {
      return '<p class="hint">暂无案例，可通过派对回访或回填积累</p>';
    }
    const rows = items.slice(0, 15).map((c) =>
      `<tr>
        <td>${esc(c.outcome)}</td>
        <td>${c.ruleScore}</td>
        <td>${esc(c.city || '—')}</td>
        <td>${esc(c.ageBand || '—')}</td>
        <td>${esc(c.source || '')}</td>
      </tr>`
    ).join('');
    return `<div class="mq-copilot-table-wrap">
      <table class="mq-copilot-table">
        <thead><tr><th>结果</th><th>分</th><th>城市</th><th>年龄段</th><th>来源</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }

  function renderDashboard(d) {
    const fb = d.feedback || {};
    const cases = d.caseLibrary || {};
    const ab = d.promptAb || {};
    const queue = d.queue || {};
    const buckets = (cases.buckets || []).slice(0, 8).map((b) =>
      `<tr><td>${esc(b.city)}</td><td>${esc(b.ageBand)}</td><td>${b.total}</td><td>${pct(b.successRate)}</td></tr>`
    ).join('') || '<tr><td colspan="4" class="hint">暂无分桶数据</td></tr>';
    const variants = (ab.variants || []).map((v) =>
      `<li>${esc(v.promptKey)} · 有帮助 ${v.helpfulCount} / 无帮助 ${v.notHelpfulCount} · ${pct(v.helpfulRate)}</li>`
    ).join('') || '<li class="hint">暂无 Prompt 反馈</li>';
    const modules = (fb.moduleUsefulness || []).map((m) =>
      `<li>${esc(m.tag)} · ${m.count} 次👍</li>`
    ).join('') || '<li class="hint">暂无模块级反馈（在报告底部点模块👍）</li>';

    return `<div class="mq-copilot-admin-intro mq-card" style="margin-bottom:12px;padding:12px 14px">
      <p class="hint" style="margin:0;line-height:1.55"><strong>Copilot 运营看板做什么？</strong>
        汇总红娘对 AI 匹配报告的反馈、历史派对案例与 Rank 4+ 后台报告队列。
        案例库用于匹配报告里的「历史相似案例」与成功率校准；不会直接改配对算法。</p>
    </div>
    <div class="mq-copilot-admin-grid">
      <section class="mq-copilot-admin-card">
        <h3>采纳与反馈</h3>
        <p class="hint mq-copilot-card-desc">来自匹配页：安排见面 / 候选池 / 继续观察 / 忽略，以及报告「有帮助」点击</p>
        <div class="mq-copilot-kpi-row">
          ${renderKpi('报告采纳率', pct(fb.adoptionRate), '安排+候选 vs 观察+忽略')}
          ${renderKpi('有帮助占比', pct(fb.helpfulRate), '红娘质量反馈')}
          ${renderKpi('反馈总数', String(fb.totalFeedback || 0))}
        </div>
      </section>
      <section class="mq-copilot-admin-card">
        <h3>案例库 & 队列</h3>
        <p class="hint mq-copilot-card-desc">案例库 = 匿名派对/反馈样本；队列 = Top4 及以后候选的 AI 报告后台生成任务</p>
        <div class="mq-copilot-kpi-row">
          ${renderKpi('案例条目', String(cases.total || 0), '含派对回填+红娘反馈')}
          ${renderKpi('队列待处理', String(queue.pendingJobs || 0), `待 ${queue.pending || 0} · 处理中 ${queue.processing || 0}`)}
        </div>
        <p class="hint" style="margin:6px 0 0">已完成 ${queue.ready || 0} · 失败 ${queue.failed || 0}</p>
        <div class="btn-row" style="margin-top:10px;flex-wrap:wrap;gap:8px">
          <button type="button" class="btn-secondary mq-copilot-backfill-btn" id="btnCopilotBackfill" title="将「派对安排」里已有记录导入案例库，同一派对不会重复导入">从派对历史回填案例</button>
          <button type="button" class="btn-secondary" id="btnCopilotProcessQueue" title="立即处理 Rank4+ 待生成的 AI 决策报告">处理报告队列</button>
        </div>
        <p class="hint" id="copilotActionMsg" style="margin-top:8px"></p>
      </section>
      <section class="mq-copilot-admin-card mq-copilot-admin-card--wide">
        <h3>案例库明细（最近 15 条）</h3>
        <p class="hint">来源 <code>date_history</code> = 派对回填；<code>matchmaker_feedback</code> = 红娘操作自动入库</p>
        <div id="copilotCaseLibraryTable">${renderCaseLibraryTable(cases.recentItems || [])}</div>
      </section>
      <section class="mq-copilot-admin-card mq-copilot-admin-card--wide">
        <h3>概率校准分桶（城市 × 年龄段）</h3>
        <p class="hint">供 AI 报告参考「同城同年龄段」历史成功率，样本越多越准</p>
        <div class="mq-copilot-table-wrap">
          <table class="mq-copilot-table">
            <thead><tr><th>城市</th><th>年龄段</th><th>样本</th><th>成功率</th></tr></thead>
            <tbody>${buckets}</tbody>
          </table>
        </div>
      </section>
      <section class="mq-copilot-admin-card">
        <h3>模块有用率</h3>
        <ul class="mq-hint-list">${modules}</ul>
      </section>
      <section class="mq-copilot-admin-card">
        <h3>Prompt A/B</h3>
        <p class="hint">当前优选：<strong>${esc(ab.activeKey || 'copilot-v2-default')}</strong></p>
        <ul class="mq-hint-list">${variants}</ul>
      </section>
    </div>`;
  }

  function formatBackfillMessage(r) {
    if (r.message) return r.message;
    if (r.skipped && r.reason === 'case_library_not_empty') {
      return '案例库已有数据，自动种子已跳过（可继续点回填，仅导入新派对）';
    }
    if (r.error) return r.error;
    const parts = [];
    if (r.seeded) parts.push(`新增 ${r.seeded} 条`);
    if (r.duplicates) parts.push(`跳过 ${r.duplicates} 条重复`);
    if (r.totalDates != null) parts.push(`扫描派对 ${r.totalDates} 条`);
    return parts.length ? parts.join('，') : '无变更';
  }

  async function loadPanel(root) {
    if (!root) return;
    root.innerHTML = '<p class="hint">加载 Copilot 看板…</p>';
    try {
      const [analyticsRes, casesRes] = await Promise.all([
        ManageAPI.getCopilotAnalytics(),
        ManageAPI.listCaseLibrary({ limit: 15 }),
      ]);
      const dashboard = analyticsRes.dashboard || {};
      dashboard.caseLibrary = {
        ...(dashboard.caseLibrary || {}),
        recentItems: casesRes.items || [],
      };
      root.innerHTML = renderDashboard(dashboard);

      const msgEl = root.querySelector('#copilotActionMsg');

      root.querySelector('#btnCopilotBackfill')?.addEventListener('click', async () => {
        const btn = root.querySelector('#btnCopilotBackfill');
        if (btn) {
          btn.disabled = true;
          btn.textContent = '回填中…';
        }
        if (msgEl) msgEl.textContent = '';
        try {
          const r = await ManageAPI.backfillCaseLibrary();
          const text = formatBackfillMessage(r);
          if (msgEl) msgEl.textContent = text;
          else alert(text);
          await loadPanel(root);
        } catch (e) {
          const err = e.message || '回填失败';
          if (msgEl) msgEl.textContent = err;
          else alert(err);
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.textContent = '从派对历史回填案例';
          }
        }
      });

      root.querySelector('#btnCopilotProcessQueue')?.addEventListener('click', async () => {
        const btn = root.querySelector('#btnCopilotProcessQueue');
        if (btn) {
          btn.disabled = true;
          btn.textContent = '处理中…';
        }
        if (msgEl) msgEl.textContent = '';
        try {
          const r = await ManageAPI.processCopilotQueue?.() || { processed: 0 };
          const text = `本次处理 ${r.processed || 0} 条队列任务${r.skipped ? '（已有任务在处理中）' : ''}`;
          if (msgEl) msgEl.textContent = text;
          await loadPanel(root);
        } catch (e) {
          if (msgEl) msgEl.textContent = e.message || '队列处理失败';
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.textContent = '处理报告队列';
          }
        }
      });
    } catch (e) {
      root.innerHTML = `<p class="error">${esc(e.message || '加载失败')}</p>`;
    }
  }

  global.CopilotAdmin = { loadPanel, renderDashboard };
})(typeof window !== 'undefined' ? window : global);
