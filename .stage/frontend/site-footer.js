/**
 * 客户侧统一页脚 — 隐私政策 | 投诉电话 | ICP 备案 | 公安备案
 * 在 </body> 前引入即可自动插入。
 */
window.SiteFooter = (function () {
  const ICP_TEXT = '晋ICP备2026009017号-1';
  const ICP_URL = 'https://beian.miit.gov.cn';
  const MPS_TEXT = '晋公网安备14010502990671号';
  const MPS_URL = 'https://beian.mps.gov.cn/#/query/webSearch?code=14010502990671';
  const MPS_ICON = 'assets/beian-mps.png';
  const COMPLAINT_PHONE = '18501358054';
  const COMPLAINT_DISPLAY = '投诉电话：18501358054';

  const DOCS = {
    privacy: {
      title: '隐私政策',
      html: `
        <p><strong>更新日期：2026年7月9日</strong></p>
        <p>欢迎使用「嘿！煤球」婚恋交友与会员匹配服务（以下简称「本平台」）。请您仔细阅读本隐私政策。</p>
        <h4>一、信息收集</h4>
        <p>为提供匹配与活动服务，我们可能收集：姓名、性别、出生年月、手机号、微信号、居住城市、学历职业、收入区间、照片、婚恋意愿、情感经历与相处期待，以及您主动填写的三观与择偶偏好等信息。</p>
        <h4>二、信息使用</h4>
        <p>上述信息仅用于：会员身份核验、同频匹配推荐、活动组织、客服沟通及法律法规要求的留存，不会用于与婚恋交友无关的营销目的。</p>
        <h4>三、信息存储与安全</h4>
        <p>我们采取合理技术与管理措施保护您的个人信息。匹配展示中对他人仅呈现经脱敏或模糊处理后的必要字段，完整联系方式不会在未经您同意的情况下公开展示。</p>
        <h4>四、信息共享</h4>
        <p>除以下情形外，我们不会向第三方出售或转让您的个人信息：（1）获得您明确同意；（2）法律法规、司法机关或监管部门要求；（3）为完成您选择的活动所必需的合作方（仅限必要范围）。</p>
        <h4>五、您的权利</h4>
        <p>您有权查询、更正本人资料，或联系主理人申请注销会员与删除相关信息（法律法规另有规定的除外）。</p>
        <h4>六、未成年人</h4>
        <p>本平台仅面向年满 18 周岁的成年人。如发现未成年人登记，我们有权删除相关信息并终止服务。</p>
        <h4>七、联系我们</h4>
        <p>如对本政策有疑问或需投诉，可拨打投诉电话 <a href="tel:${COMPLAINT_PHONE}">${COMPLAINT_PHONE}</a>，或通过登记页、活动主理人公布的官方渠道与我们联系。</p>
      `,
    },
    icp: {
      title: '网站备案信息',
      html: `
        <p>本站已依法完成 ICP 备案。</p>
        <p><strong>备案号：</strong>${ICP_TEXT}</p>
        <p>您可前往工信部备案管理系统核验备案信息。</p>
        <p><a href="${ICP_URL}" target="_blank" rel="noopener noreferrer">打开工信部备案查询 →</a></p>
      `,
    },
  };

  function renderHtml() {
    return (
      `<footer class="mq-site-footer" role="contentinfo">` +
      `<div class="mq-site-footer-row">` +
      `<button type="button" class="mq-footer-link" data-footer-doc="privacy">隐私政策</button>` +
      `<span class="mq-footer-sep" aria-hidden="true">|</span>` +
      `<a class="mq-footer-link mq-footer-phone" href="tel:${COMPLAINT_PHONE}">${COMPLAINT_DISPLAY}</a>` +
      `<span class="mq-footer-sep" aria-hidden="true">|</span>` +
      `<button type="button" class="mq-footer-link" data-footer-doc="icp" data-footer-href="${ICP_URL}">${ICP_TEXT}</button>` +
      `</div>` +
      `<div class="mq-site-footer-row mq-site-footer-row--mps">` +
      `<a class="mq-footer-mps" href="${MPS_URL}" rel="noreferrer" target="_blank">` +
      `<img class="mq-footer-mps-icon" src="${MPS_ICON}" width="20" height="20" alt="公安备案" decoding="async">` +
      `<span>${MPS_TEXT}</span>` +
      `</a>` +
      `</div>` +
      `</footer>`
    );
  }

  function ensureDialog() {
    let dialog = document.getElementById('siteFooterDialog');
    if (dialog) return dialog;
    const wrap = document.createElement('div');
    wrap.innerHTML =
      `<div class="mq-site-footer-dialog hidden" id="siteFooterDialog" role="dialog" aria-modal="true" aria-labelledby="siteFooterDialogTitle">` +
      `<div class="mq-site-footer-dialog-panel">` +
      `<h3 class="mq-site-footer-dialog-title" id="siteFooterDialogTitle"></h3>` +
      `<div class="mq-site-footer-dialog-body" id="siteFooterDialogBody"></div>` +
      `<div class="mq-site-footer-dialog-actions">` +
      `<a class="mq-site-footer-dialog-ext hidden" id="siteFooterDialogExt" href="#" target="_blank" rel="noopener noreferrer">打开链接</a>` +
      `<button type="button" class="mq-btn mq-btn-primary mq-site-footer-dialog-close" id="siteFooterDialogClose">我已了解</button>` +
      `</div>` +
      `</div>` +
      `</div>`;
    dialog = wrap.firstElementChild;
    document.body.appendChild(dialog);

    const close = () => dialog.classList.add('hidden');
    document.getElementById('siteFooterDialogClose')?.addEventListener('click', close);
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !dialog.classList.contains('hidden')) close();
    });
    return dialog;
  }

  function openDoc(key) {
    const doc = DOCS[key];
    if (!doc) return;
    const dialog = ensureDialog();
    const titleEl = document.getElementById('siteFooterDialogTitle');
    const bodyEl = document.getElementById('siteFooterDialogBody');
    const extEl = document.getElementById('siteFooterDialogExt');
    if (titleEl) titleEl.textContent = doc.title;
    if (bodyEl) bodyEl.innerHTML = doc.html;
    if (extEl) {
      if (key === 'icp') {
        extEl.href = ICP_URL;
        extEl.textContent = '前往工信部核验';
        extEl.classList.remove('hidden');
      } else {
        extEl.classList.add('hidden');
      }
    }
    dialog.classList.remove('hidden');
  }

  function bindFooter(root) {
    root.querySelectorAll('[data-footer-doc]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        openDoc(btn.getAttribute('data-footer-doc'));
      });
    });
  }

  function init() {
    if (document.querySelector('.mq-site-footer')) {
      bindFooter(document);
      return;
    }

    const mount = document.getElementById('siteFooterMount');
    let footer;
    if (mount) {
      mount.innerHTML = renderHtml();
      footer = mount.querySelector('.mq-site-footer');
    } else {
      const wrap = document.createElement('div');
      wrap.innerHTML = renderHtml();
      footer = wrap.firstElementChild;
      const gate = document.querySelector('.mq-card.gate');
      const pageWrap = document.querySelector('.mq-page-wrap');
      if (gate) {
        gate.appendChild(footer);
      } else if (pageWrap) {
        pageWrap.appendChild(footer);
      } else {
        document.body.appendChild(footer);
      }
    }
    if (footer) bindFooter(footer);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    init,
    openDoc,
    ICP_TEXT,
    ICP_URL,
    MPS_TEXT,
    MPS_URL,
    COMPLAINT_PHONE,
  };
})();
