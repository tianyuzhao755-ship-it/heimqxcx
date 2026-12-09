/** 单位性质选项（与 backend/employment-type.js 保持一致） */
window.EmploymentType = (function () {
  const OPTIONS = [
    '学生',
    '待业',
    '私企',
    '国企',
    '外企',
    '事业单位',
    '编制',
    '公务员',
    '体制内',
    '体制外',
    '自主创业',
    '其它',
  ];

  const PREF_OPTIONS = ['不限', ...OPTIONS];

  function fillSelect(selectEl, selected, emptyLabel) {
    if (!selectEl) return;
    const label = emptyLabel || '请选择';
    selectEl.innerHTML = `<option value="">${label}</option>` +
      OPTIONS.map((item) => `<option${item === selected ? ' selected' : ''}>${item}</option>`).join('');
  }

  return { OPTIONS, PREF_OPTIONS, fillSelect };
})();
