(function () {
  const $ = (id) => document.getElementById(id);

  const authCard = $('authCard');
  const loggedInCard = $('loggedInCard');
  const loginForm = $('loginForm');
  const registerForm = $('registerForm');
  const authError = $('authError');
  const authMsg = $('authMsg');
  const offlineBanner = $('offlineBanner');
  const wechatSection = $('wechatSection');
  const wechatHint = $('wechatHint');
  const btnWechatLogin = $('btnWechatLogin');
  const btnWechatBind = $('btnWechatBind');
  const btnBindWechatLogged = $('btnBindWechatLogged');

  let authConfig = null;
  let pendingWxCode = '';

  function isWeChatBrowser() {
    return /MicroMessenger/i.test(navigator.userAgent || '');
  }

  function normalizePhone(raw) {
    return String(raw || '').replace(/\D/g, '');
  }

  function returnUrl() {
    const params = new URLSearchParams(location.search);
    const next = params.get('next') || params.get('return');
    if (next && !/^javascript:/i.test(next)) return next;
    return 'member-register.html';
  }

  function showError(msg) {
    authError.textContent = msg || '';
    authError.hidden = !msg;
    if (msg) authMsg.hidden = true;
  }

  function showMsg(msg) {
    authMsg.textContent = msg || '';
    authMsg.hidden = !msg;
    if (msg) authError.hidden = true;
  }

  function setTab(tab) {
    document.querySelectorAll('.mq-login-tab').forEach((btn) => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    loginForm.hidden = tab !== 'login';
    registerForm.hidden = tab !== 'register';
    showError('');
    showMsg('');
  }

  function showLoggedIn(session) {
    authCard.hidden = true;
    loggedInCard.hidden = false;
    $('loggedInName').textContent = session?.name || session?.member?.profile?.name || '会员';
    $('loggedInPhone').textContent = session?.phone || session?.member?.profile?.phone || '';
    const bound = session?.wechatBound || session?.session?.wechatBound;
    $('wechatBoundHint').hidden = !bound;
    if (btnBindWechatLogged) {
      btnBindWechatLogged.hidden = bound || !authConfig?.wechat?.oauth;
    }
  }

  function showAuthForm() {
    authCard.hidden = false;
    loggedInCard.hidden = true;
  }

  function redirectAfterAuth() {
    location.replace(returnUrl());
  }

  async function initOffline() {
    if (window.MemberAPI?.isOnlineMode?.()) return true;
    if (offlineBanner) {
      offlineBanner.hidden = false;
      offlineBanner.textContent = window.MemberAPI?.offlineMessage?.() || '请先启动服务';
    }
    return false;
  }

  async function loadConfig() {
    try {
      authConfig = await window.MemberAPI.fetchAuthConfig();
    } catch (_) {
      authConfig = { wechat: { configured: false, oauth: false } };
    }

    const wxEnabled = authConfig?.wechat?.configured || authConfig?.wechat?.oauth;
    if (wechatSection) wechatSection.hidden = !wxEnabled && !isWeChatBrowser();

    if (wechatHint) {
      if (!authConfig?.wechat?.oauth) {
        wechatHint.textContent = isWeChatBrowser()
          ? '微信登录需配置公众号 AppID/Secret'
          : '请在微信内打开以使用微信登录';
      } else if (!isWeChatBrowser()) {
        wechatHint.textContent = '微信登录请在微信内打开本页';
      } else {
        wechatHint.textContent = '已绑定微信的账号可直接微信登录';
      }
    }
  }

  async function tryRestoreSession() {
    if (!window.MemberAPI?.isLoggedIn?.()) return;
    try {
      const data = await window.MemberAPI.authSession();
      if (data?.session) {
        const params = new URLSearchParams(location.search);
        if (params.get('stay') === '1') {
          showLoggedIn(data.session);
        } else {
          redirectAfterAuth();
        }
      }
    } catch (_) {
      window.MemberAPI.clearMemberSession();
    }
  }

  async function handleOAuthCallback() {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    if (!code) return;

    params.delete('code');
    params.delete('state');
    const clean = `${location.pathname}${params.toString() ? `?${params}` : ''}`;
    history.replaceState(null, '', clean);

    showMsg('正在验证微信…');
    try {
      if (window.MemberAPI.isLoggedIn()) {
        await window.MemberAPI.authWechatBind({ wxCode: code, code });
        showMsg('微信绑定成功');
        if (location.search.includes('stay=1')) {
          showLoggedIn({ wechatBound: true });
        } else {
          setTimeout(redirectAfterAuth, 600);
        }
        return;
      }

      const data = await window.MemberAPI.authWechatLogin(code);
      showMsg(data.message || '微信登录成功');
      setTimeout(redirectAfterAuth, 600);
    } catch (e) {
      if (e.message && /尚未绑定|NOT_BOUND/i.test(e.message)) {
        pendingWxCode = code;
        setTab('register');
        showMsg('该微信尚未绑定账号，请填写姓名和手机号完成注册');
        if (btnWechatBind) btnWechatBind.hidden = false;
      } else {
        showError(e.message || '微信授权失败');
      }
    }
  }

  async function startWechatOAuth() {
    if (!isWeChatBrowser()) {
      showError('请在微信内打开本页后再使用微信登录');
      return;
    }
    try {
      const redirect = `${location.origin}${location.pathname}`;
      const data = await window.MemberAPI.fetchWechatAuthorizeUrl(redirect);
      if (data.error || !data.url) {
        showError(data.error || '未配置微信登录');
        return;
      }
      location.href = data.url;
    } catch (e) {
      showError(e.message || '无法启动微信授权');
    }
  }

  document.querySelectorAll('.mq-login-tab').forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.dataset.tab));
  });

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const phone = normalizePhone($('loginPhone')?.value);
    if (!/^1\d{10}$/.test(phone)) {
      showError('请输入正确的 11 位手机号');
      return;
    }
    $('btnLogin').disabled = true;
    try {
      const data = await window.MemberAPI.authLogin(phone);
      showMsg(data.message || '登录成功');
      setTimeout(redirectAfterAuth, 400);
    } catch (err) {
      if (/尚未注册|NOT_REGISTERED/i.test(err.message || '')) {
        setTab('register');
        $('regPhone').value = phone;
        showMsg('该手机号尚未注册，请填写姓名完成注册');
      } else {
        showError(err.message || '登录失败');
      }
    } finally {
      $('btnLogin').disabled = false;
    }
  });

  registerForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const name = String($('regName')?.value || '').trim();
    const phone = normalizePhone($('regPhone')?.value);
    const wechat = String($('regWechat')?.value || '').trim();
    if (!name) {
      showError('请填写姓名');
      return;
    }
    if (!/^1\d{10}$/.test(phone)) {
      showError('请输入正确的 11 位手机号');
      return;
    }
    $('btnRegister').disabled = true;
    try {
      const payload = { name, phone, wechat };
      if (pendingWxCode) payload.wxCode = pendingWxCode;
      const data = await window.MemberAPI.authRegister(payload);
      showMsg(data.message || '注册成功');
      pendingWxCode = '';
      setTimeout(redirectAfterAuth, 400);
    } catch (err) {
      showError(err.message || '注册失败');
    } finally {
      $('btnRegister').disabled = false;
    }
  });

  btnWechatLogin?.addEventListener('click', startWechatOAuth);
  btnWechatBind?.addEventListener('click', startWechatOAuth);
  btnBindWechatLogged?.addEventListener('click', startWechatOAuth);

  $('btnLogout')?.addEventListener('click', () => {
    window.MemberAPI.clearMemberSession();
    pendingWxCode = '';
    showAuthForm();
    showMsg('已退出登录');
  });

  async function init() {
    if (!(await initOffline())) return;
    await loadConfig();
    await tryRestoreSession();
    await handleOAuthCallback();

    const savedPhone = window.MemberAPI.getLocalMemberPhone?.();
    if (savedPhone) {
      if ($('loginPhone')) $('loginPhone').value = savedPhone;
      if ($('regPhone')) $('regPhone').value = savedPhone;
    }

    if (window.MemberAPI.isLoggedIn() && location.search.includes('stay=1')) {
      showLoggedIn({
        name: '',
        phone: savedPhone,
        wechatBound: false,
      });
      try {
        const data = await window.MemberAPI.authSession();
        showLoggedIn(data.session || data);
      } catch (_) {}
    }
  }

  init();
})();
