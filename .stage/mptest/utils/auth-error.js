const AUTH_ERROR_CODES = {
  CANCELLED: "cancelled",
  AUTH_EXPIRED: "auth_expired",
  NETWORK: "network",
  WECHAT_LOGIN: "wechat_login",
  PHONE_BIND: "phone_bind",
  VALIDATION: "validation",
  UNKNOWN: "unknown"
};

function formatAuthError(err) {
  const msg = String((err && err.message) || err || "").trim();
  const status = err && err.statusCode;
  const code = String((err && err.code) || (err && err.response && err.response.code) || "");

  if (!msg && !status) {
    return { code: AUTH_ERROR_CODES.UNKNOWN, message: "操作失败，请稍后重试" };
  }
  if (/cancel|用户取消|拒绝授权|auth deny/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.CANCELLED, message: "已取消授权" };
  }
  if (status === 401 || /未登录|登录已过期|token|Unauthorized/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.AUTH_EXPIRED, message: "登录已过期，请重新登录" };
  }
  if (/timeout|超时/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.NETWORK, message: "网络连接超时，请检查网络后重试" };
  }
  if (/fail|无法连接|网络|ssl|cert|closed|reset/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.NETWORK, message: "网络异常，请稍后重试" };
  }
  if (/invalid appsecret|invalid secret|40001/i.test(msg)) {
    return {
      code: AUTH_ERROR_CODES.WECHAT_LOGIN,
      message: "微信 AppSecret 配置错误，请确认与 AppID wx8cecb2f4e44ac8a0 匹配"
    };
  }
  if (/微信小程序登录未配置|后台未配置小程序|未配置微信小程序 AppID|AppSecret.*主理人|AppID.*主理人/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.WECHAT_LOGIN, message: msg };
  }
  if (/无法连接服务|连接服务器超时|后台接口不可用|502|后端未就绪/i.test(msg)) {
    return {
      code: AUTH_ERROR_CODES.NETWORK,
      message: "无法连接后台，请确认线上服务 https://heimq.cn 可用后重试"
    };
  }
  if (/小程序登录失败|登录失败，请稍后重试/i.test(msg)) {
    return {
      code: AUTH_ERROR_CODES.WECHAT_LOGIN,
      message: "登录服务异常，请稍后重试；若持续失败请联系主理人"
    };
  }
  if (/invalid code|code been used|40163|40029|rid:/i.test(msg)) {
    return {
      code: AUTH_ERROR_CODES.WECHAT_LOGIN,
      message: "微信登录凭证已失效，请关闭后重新打开小程序再试"
    };
  }
  if (/WECHAT_APP_SECRET|微信登录|登录凭证|code2session|jscode/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.WECHAT_LOGIN, message: "微信登录失败，请关闭后重新打开小程序" };
  }
  if (/登录绑定失败|绑定失败|APP_USER/i.test(msg)) {
    return {
      code: AUTH_ERROR_CODES.PHONE_BIND,
      message: "资料已保存，正在登录，请稍候或点「完成登录」"
    };
  }
  if (/api scope is not declared|privacy agreement|未在隐私|隐私协议.*声明|errno:\s*112/i.test(msg)) {
    return {
      code: AUTH_ERROR_CODES.WECHAT_LOGIN,
      message:
        "微信后台未声明「手机号」隐私接口。请到公众平台 → 设置 → 服务内容声明 → 用户隐私保护指引，勾选收集手机号（getPhoneNumber）并发布后重试"
    };
  }
  if (/手机号|phone|getPhoneNumber|解密/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.PHONE_BIND, message: msg || "手机号授权失败，请重试" };
  }
  if (
    code === "WECHAT_CONFLICT" ||
    /已绑定其他微信|该手机号已绑定/i.test(msg)
  ) {
    return {
      code: AUTH_ERROR_CODES.PHONE_BIND,
      message: "该手机号已绑定其他微信，请使用登记时的微信登录"
    };
  }
  if (
    code === "OPENID_CONFLICT" ||
    /该微信已绑定|微信已绑定其他|一个微信号只能绑定/i.test(msg)
  ) {
    return {
      code: AUTH_ERROR_CODES.WECHAT_LOGIN,
      message: msg || "一个微信号只能绑定一个手机号"
    };
  }
  if (code === "ALREADY_REGISTERED" || /已被其他会员使用/i.test(msg)) {
    return {
      code: AUTH_ERROR_CODES.VALIDATION,
      message: msg || "该手机号已登记，正在为你登录"
    };
  }
  if (/请输入|请填写|请选择|格式/i.test(msg)) {
    return { code: AUTH_ERROR_CODES.VALIDATION, message: msg };
  }
  return { code: AUTH_ERROR_CODES.UNKNOWN, message: msg || "操作失败，请稍后重试" };
}

function shouldUseModal(parsed, options) {
  if (options.forceModal) return true;
  if (options.modal === false) return false;
  return (
    parsed.code === AUTH_ERROR_CODES.AUTH_EXPIRED ||
    parsed.code === AUTH_ERROR_CODES.NETWORK ||
    parsed.code === AUTH_ERROR_CODES.WECHAT_LOGIN
  );
}

/**
 * 展示认证相关错误：重要错误用 showModal，其余 inline / toast
 * @returns {{ code: string, message: string }}
 */
function showAuthError(err, options) {
  options = options || {};
  const parsed = formatAuthError(err);

  if (parsed.code === AUTH_ERROR_CODES.CANCELLED) {
    if (options.showCancel) {
      wx.showToast({ title: parsed.message, icon: "none" });
    }
    return parsed;
  }

  if (options.inline) {
    return parsed;
  }

  if (shouldUseModal(parsed, options)) {
    wx.showModal({
      title: options.title || "提示",
      content: parsed.message,
      showCancel: !!options.showRetry,
      cancelText: options.cancelText || "取消",
      confirmText: options.confirmText || (options.showRetry ? "重试" : "我知道了"),
      success(res) {
        if (res.confirm && typeof options.onRetry === "function") {
          options.onRetry();
        }
      }
    });
    return parsed;
  }

  if (options.toast !== false) {
    wx.showToast({ title: parsed.message, icon: "none", duration: 2500 });
  }
  return parsed;
}

function extractPhoneCodeEvent(event) {
  const detail = (event && event.detail) || {};
  if (detail.code) {
    return { ok: true, code: detail.code };
  }
  const errMsg = String(detail.errMsg || "");
  if (/cancel|deny/i.test(errMsg)) {
    return { ok: false, cancelled: true, errMsg };
  }
  return {
    ok: false,
    cancelled: false,
    errMsg: errMsg || "未能获取手机号授权码"
  };
}

module.exports = {
  AUTH_ERROR_CODES,
  formatAuthError,
  showAuthError,
  extractPhoneCodeEvent,
  shouldUseModal
};
