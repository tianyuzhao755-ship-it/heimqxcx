window.CoalAdminAPI = (function () {
  function headers() {
    return {
      'Content-Type': 'application/json',
      'X-Admin-Pin': AdminPinSession.getPin(),
    };
  }

  function base() {
    return MemberAPI.getBase();
  }

  async function request(path, options = {}) {
    const res = await fetch(`${base()}${path}`, {
      ...options,
      headers: { ...headers(), ...(options.headers || {}) },
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('PIN 不正确，请重新登录');
    if (!res.ok) throw new Error(json.error || '请求失败');
    return json;
  }

  return {
    listUsers(q) {
      const qs = q ? `?q=${encodeURIComponent(q)}` : '';
      return request(`/api/admin/users${qs}`);
    },
    getUser(id) {
      return request(`/api/admin/users/${id}`);
    },
    updateUser(id, data) {
      return request(`/api/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
    },
    createUser(data) {
      return request('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    deleteUser(id) {
      return request(`/api/admin/users/${id}`, { method: 'DELETE' });
    },
  };
})();
