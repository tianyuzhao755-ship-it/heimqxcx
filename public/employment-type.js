/** 单位性质选项（与 backend/employment-type.js 保持一致） */
window.EmploymentType = (function () {
  const OPTIONS = [
    '私企',
    '国企',
    '编制',
    '体制内',
    '体制外',
    '外企',
    '自主创业',
    '其他',
  ];

  function fillSelect(selectEl, selected, emptyLabel) {
    if (!selectEl) return;
    const label = emptyLabel || '请选择';
    selectEl.innerHTML = `<option value="">${label}</option>` +
      `<option${selected === '不限' ? ' selected' : ''}>不限</option>` +
      OPTIONS.map((item) => `<option${item === selected ? ' selected' : ''}>${item}</option>`).join('');
  }

  return { OPTIONS, fillSelect };
})();
