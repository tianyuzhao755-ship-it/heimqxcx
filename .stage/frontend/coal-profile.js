(function () {
  const api = window.CoalAppAPI;
  if (!api) return;

  const loginCard = document.getElementById('loginCard');
  const profileForm = document.getElementById('profileForm');
  const offlineBanner = document.getElementById('offlineBanner');
  const loginPhone = document.getElementById('loginPhone');
  const loginError = document.getElementById('loginError');
  const formMsg = document.getElementById('formMsg');
  const completeRate = document.getElementById('completeRate');
  const ageGrid = document.getElementById('ageGrid');
  const colorGrid = document.getElementById('colorGrid');

  let currentUser = null;
  let selectedAge = '95后';
  let selectedColor = '#D9FF00';

  function setAccent(color) {
    const accent = api.normalizeColor(color);
    document.documentElement.style.setProperty('--coal-accent', accent);
  }

  function showError(el, msg) {
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = msg;
  }

  function readForm() {
    return {
      name: document.getElementById('name').value.trim(),
      city: document.getElementById('city').value.trim(),
      mbti: document.getElementById('mbti').value.trim().toUpperCase(),
      bio: document.getElementById('bio').value.trim(),
      ageGroup: selectedAge,
      customColor: selectedColor,
    };
  }

  function updateCompletePreview() {
    const data = currentUser ? { ...currentUser, ...readForm() } : readForm();
    completeRate.textContent = `${api.computeProfileComplete(data)}%`;
  }

  function renderAgeGrid() {
    ageGrid.innerHTML = api.AGE_GROUPS.map((age) => `
      <button type="button" class="coal-age-btn ${selectedAge === age ? 'active' : ''}" data-age="${age}">${age}</button>
    `).join('');
    ageGrid.querySelectorAll('.coal-age-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedAge = btn.dataset.age;
        renderAgeGrid();
        updateCompletePreview();
      });
    });
  }

  function renderColorGrid() {
    colorGrid.innerHTML = api.COLOR_PRESETS.map((item) => `
      <button type="button" class="coal-color-item ${api.normalizeColor(selectedColor) === api.normalizeColor(item.color) ? 'active' : ''}" data-color="${item.color}">
        <span class="coal-color-dot" style="background:${item.color}"></span>
        <span class="coal-color-label">${item.label}</span>
      </button>
    `).join('');
    colorGrid.querySelectorAll('.coal-color-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedColor = btn.dataset.color;
        setAccent(selectedColor);
        renderColorGrid();
        updateCompletePreview();
      });
    });
  }

  function fillForm(user) {
    currentUser = user;
    document.getElementById('name').value = user.name || '';
    document.getElementById('city').value = user.city || '';
    document.getElementById('mbti').value = user.mbti || '';
    document.getElementById('bio').value = user.bio || '';
    selectedAge = user.ageGroup || '95后';
    selectedColor = user.customColor || '#D9FF00';
    setAccent(selectedColor);
    renderAgeGrid();
    renderColorGrid();
    updateCompletePreview();
  }

  function showForm() {
    loginCard.hidden = true;
    profileForm.hidden = false;
  }

  async function bootstrap() {
    if (!api.isOnline()) {
      offlineBanner.hidden = false;
      offlineBanner.textContent = api.offlineMessage();
      return;
    }
    renderAgeGrid();
    renderColorGrid();
    setAccent(selectedColor);

    const savedPhone = api.getPhone();
    if (savedPhone) loginPhone.value = savedPhone;

    if (savedPhone || api.getUserId()) {
      try {
        const user = await api.getProfile();
        fillForm(user);
        showForm();
        return;
      } catch (_) {}
    }
  }

  document.getElementById('btnLogin').addEventListener('click', async () => {
    showError(loginError, '');
    const phone = loginPhone.value.trim();
    if (!/^1\d{10}$/.test(phone.replace(/\D/g, ''))) {
      showError(loginError, '请输入有效手机号');
      return;
    }
    try {
      const user = await api.lookupByPhone(phone.replace(/\D/g, ''));
      fillForm(user);
      showForm();
    } catch (err) {
      showError(loginError, err.message || '登录失败');
    }
  });

  ['name', 'city', 'mbti', 'bio'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateCompletePreview);
  });

  profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError(formMsg, '');
    const data = readForm();
    if (!data.name) {
      showError(formMsg, '请填写煤球昵称');
      return;
    }
    if (!data.city) {
      showError(formMsg, '请填写城市');
      return;
    }
    if (!data.mbti) {
      showError(formMsg, '请填写 MBTI');
      return;
    }
    const btn = document.getElementById('btnSave');
    btn.disabled = true;
    btn.textContent = '保存中...';
    try {
      const user = await api.saveProfile(data);
      fillForm(user);
      showError(formMsg, '保存成功 ✓');
      formMsg.className = 'coal-form-msg success';
    } catch (err) {
      showError(formMsg, err.message || '保存失败');
      formMsg.className = 'coal-form-msg error';
    } finally {
      btn.disabled = false;
      btn.textContent = '保存资料';
    }
  });

  bootstrap();
})();
