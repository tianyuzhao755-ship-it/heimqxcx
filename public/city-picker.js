/**
 * 城市输入+选择组件：现居城市 / 籍贯
 * initCityPicker(el, { mode: 'city' | 'hometown' })
 */
(function (global) {
  const CC = global.ChinaCities || {};
  const RECENT_PREFIX = 'mq_city_recent_';
  const RECENT_MAX = 5;
  const SEARCH_LIMIT = 28;
  const IDLE_LIMIT = 14;

  const POPULAR_CITIES = [
    '太原市', '北京市', '上海市', '广州市', '深圳市', '杭州市', '成都市',
    '武汉市', '南京市', '西安市', '重庆市', '苏州市',
    '东莞市', '长沙市', '郑州市',
  ];

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeAttr(s) {
    return escapeHtml(s);
  }

  function highlightMatch(text, query) {
    const q = String(query || '').trim();
    if (!q) return escapeHtml(text);
    const lower = String(text).toLowerCase();
    const idx = lower.indexOf(q.toLowerCase());
    if (idx < 0) return escapeHtml(text);
    return `${escapeHtml(text.slice(0, idx))}<mark>${escapeHtml(text.slice(idx, idx + q.length))}</mark>${escapeHtml(text.slice(idx + q.length))}`;
  }

  function resolveEl(el) {
    if (!el) return null;
    if (typeof el === 'string') return document.querySelector(el);
    return el;
  }

  function getRecent(mode) {
    try {
      const raw = localStorage.getItem(RECENT_PREFIX + mode);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter(Boolean) : [];
    } catch (_) {
      return [];
    }
  }

  function pushRecent(mode, value) {
    const v = String(value || '').trim();
    if (!v) return;
    const prev = getRecent(mode).filter((x) => x !== v);
    prev.unshift(v);
    try {
      localStorage.setItem(RECENT_PREFIX + mode, JSON.stringify(prev.slice(0, RECENT_MAX)));
    } catch (_) {}
  }

  function cityCoreName(city) {
    return String(city || '')
      .replace(/市$/, '')
      .replace(/地区$/, '')
      .replace(/盟$/, '')
      .replace(/自治州$/, '');
  }

  function buildHometownPopular() {
    const map = new Map();
    (CC.HOMETOWN_OPTIONS || []).forEach((h) => map.set(h, h));
    return POPULAR_CITIES.map((city) => {
      for (const h of map.values()) {
        if (h === city || h.endsWith(city)) return h;
      }
      return null;
    }).filter(Boolean);
  }

  function matchCity(city, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    const core = cityCoreName(city).toLowerCase();
    return city.toLowerCase().includes(q) || core.includes(q);
  }

  function matchHometown(value, query, meta) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    const full = value.toLowerCase();
    if (full.includes(q)) return true;
    if (meta?.province && meta.province.toLowerCase().includes(q)) return true;
    if (meta?.city && meta.city.toLowerCase().includes(q)) return true;
    if (meta?.cityCore && meta.cityCore.toLowerCase().includes(q)) return true;
    return false;
  }

  function buildCityIndex() {
    return (CC.CITY_OPTIONS || []).map((city) => ({
      value: city,
      label: city,
      search: `${city} ${cityCoreName(city)}`.toLowerCase(),
    }));
  }

  function buildHometownIndex() {
    const regions = CC.CHINA_REGIONS || [];
    const items = [];
    regions.forEach((region) => {
      const province = region.province;
      const isMuni = (CC.CHINA_REGIONS && province && ['北京市', '天津市', '上海市', '重庆市'].includes(province))
        || (region.cities.length === 1 && region.cities[0] === province);
      region.cities.forEach((city) => {
        const value = isMuni ? province : `${province}${city}`;
        const cityCore = cityCoreName(city);
        items.push({
          value,
          label: isMuni ? province : city,
          sub: isMuni ? '直辖市' : province,
          province,
          city,
          cityCore,
          isMuni,
          search: `${value} ${province} ${city} ${cityCore}`.toLowerCase(),
        });
      });
    });
    return items;
  }

  function dedupeValues(values) {
    const seen = new Set();
    return values.filter((v) => {
      const key = String(v);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function buildCitySuggestions(query) {
    const q = String(query || '').trim();
    const all = buildCityIndex();
    if (!q) {
      const recent = getRecent('city');
      const popular = dedupeValues([...recent, ...POPULAR_CITIES]).slice(0, IDLE_LIMIT);
      return {
        sections: [
          recent.length ? { type: 'section', label: '最近选择' } : null,
          ...recent.map((v) => ({ type: 'item', value: v, label: v })),
          { type: 'section', label: '热门城市' },
          ...popular.filter((v) => !recent.includes(v)).map((v) => ({ type: 'item', value: v, label: v })),
          { type: 'hint', label: '输入关键字搜索全部城市' },
        ].filter(Boolean),
        selectable: dedupeValues([...recent, ...popular.filter((v) => !recent.includes(v))]),
      };
    }

    const matched = all
      .filter((item) => matchCity(item.value, q))
      .slice(0, SEARCH_LIMIT)
      .map((item) => ({ type: 'item', value: item.value, label: item.label }));

    return {
      sections: matched.length
        ? matched
        : [{ type: 'hint', label: '未找到匹配城市，可继续手动输入' }],
      selectable: matched.map((m) => m.value),
    };
  }

  function buildHometownSuggestions(query) {
    const q = String(query || '').trim();
    const all = buildHometownIndex();
    const popularFull = buildHometownPopular();

    if (!q) {
      const recent = getRecent('hometown');
      const popular = dedupeValues([...recent, ...popularFull]).slice(0, IDLE_LIMIT);
      const sections = [];
      if (recent.length) {
        sections.push({ type: 'section', label: '最近选择' });
        recent.forEach((v) => {
          const meta = all.find((x) => x.value === v);
          sections.push({
            type: 'item',
            value: v,
            label: meta?.isMuni ? v : (meta?.city || v),
            sub: meta?.isMuni ? '直辖市' : meta?.province,
          });
        });
      }
      sections.push({ type: 'section', label: '热门城市' });
      popular.filter((v) => !recent.includes(v)).forEach((v) => {
        const meta = all.find((x) => x.value === v);
        sections.push({
          type: 'item',
          value: v,
          label: meta?.isMuni ? v : (meta?.city || v),
          sub: meta?.isMuni ? '直辖市' : meta?.province,
        });
      });

      sections.push({ type: 'hint', label: '输入省名或城市名，按省份浏览全部城市' });

      const selectable = dedupeValues([
        ...recent,
        ...popular.filter((v) => !recent.includes(v)),
      ]);

      return { sections, selectable };
    }

    const matched = all
      .filter((item) => matchHometown(item.value, q, item))
      .slice(0, SEARCH_LIMIT);

    const byProvince = new Map();
    matched.forEach((item) => {
      if (!byProvince.has(item.province)) byProvince.set(item.province, []);
      byProvince.get(item.province).push(item);
    });

    const sections = [];
    byProvince.forEach((items, province) => {
      sections.push({ type: 'group', label: province });
      items.forEach((item) => {
        sections.push({
          type: 'item',
          value: item.value,
          label: item.value,
          sub: item.isMuni ? '直辖市' : item.province,
        });
      });
    });

    if (!sections.length) {
      sections.push({ type: 'hint', label: '未找到匹配籍贯，可继续手动输入' });
    }

    return {
      sections,
      selectable: matched.map((m) => m.value),
    };
  }

  function initCityPicker(el, options = {}) {
    const target = resolveEl(el);
    if (!target) return null;

    let input = target.tagName === 'INPUT' ? target : target.querySelector('input');
    if (!input) return null;
    if (input.dataset.mqCityPicker) {
      return input.closest('.mq-city-picker') || input.parentElement;
    }
    input.dataset.mqCityPicker = '1';

    const mode = options.mode || target.dataset.cityMode || input.dataset.cityMode || 'city';
    const placeholder = mode === 'hometown'
      ? (options.placeholder || '搜索或选择籍贯')
      : (options.placeholder || '搜索或选择城市');

    let wrap = input.closest('.mq-city-picker');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'mq-combobox mq-city-picker';
      wrap.dataset.cityMode = mode;
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
    } else {
      wrap.classList.add('mq-combobox', 'mq-city-picker');
      wrap.dataset.cityMode = mode;
    }

    input.classList.add('mq-input');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    if (!input.placeholder) input.placeholder = placeholder;

    const listId = `${input.id || 'city'}List`;
    let toggle = wrap.querySelector('.mq-combobox-toggle');
    if (!toggle) {
      toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'mq-combobox-toggle';
      toggle.setAttribute('aria-label', mode === 'hometown' ? '展开籍贯列表' : '展开城市列表');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.textContent = '▾';
      wrap.appendChild(toggle);
    }

    let list = wrap.querySelector('.mq-combobox-list');
    if (!list) {
      list = document.createElement('ul');
      list.className = 'mq-combobox-list mq-city-list';
      list.id = listId;
      list.setAttribute('role', 'listbox');
      list.hidden = true;
      wrap.appendChild(list);
    }
    input.setAttribute('aria-controls', listId);

    let activeIdx = -1;
    let selectableValues = [];

    function buildSuggestions(query) {
      return mode === 'hometown'
        ? buildHometownSuggestions(query)
        : buildCitySuggestions(query);
    }

    function setOpen(open) {
      wrap.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      input.setAttribute('aria-expanded', open ? 'true' : 'false');
      list.hidden = !open;
    }

    function closeList() {
      activeIdx = -1;
      setOpen(false);
    }

    function renderItem(section, idx) {
      if (section.type === 'section') {
        return `<li class="mq-city-section" role="presentation">${escapeHtml(section.label)}</li>`;
      }
      if (section.type === 'group') {
        return `<li class="mq-city-group-label" role="presentation">${escapeHtml(section.label)}</li>`;
      }
      if (section.type === 'hint') {
        return `<li class="mq-city-hint-item" role="presentation">${escapeHtml(section.label)}</li>`;
      }

      const isActive = idx === activeIdx;
      const sub = section.sub
        ? `<span class="mq-city-item-sub">${highlightMatch(section.sub, input.value.trim())}</span>`
        : '';
      return `<li class="mq-combobox-item mq-city-item${isActive ? ' active' : ''}" role="option" data-idx="${idx}" data-value="${escapeAttr(section.value)}"><span class="mq-city-item-main">${highlightMatch(section.label, input.value.trim())}</span>${sub}</li>`;
    }

    function renderList(query) {
      const { sections, selectable } = buildSuggestions(query);
      selectableValues = selectable;

      let itemIdx = 0;
      const html = sections.map((section) => {
        if (section.type === 'item') {
          const row = renderItem(section, itemIdx);
          itemIdx += 1;
          return row;
        }
        return renderItem(section, -1);
      }).join('');

      if (!selectable.length && sections.every((s) => s.type === 'hint')) {
        list.innerHTML = html;
        setOpen(true);
        return;
      }

      if (!selectable.length) {
        closeList();
        return;
      }

      list.innerHTML = html;
      setOpen(true);
    }

    function normalizeInputValue(raw) {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (mode === 'hometown') {
        return CC.normalizeHometownValue ? CC.normalizeHometownValue(s) : s;
      }
      return CC.normalizeCityValue ? CC.normalizeCityValue(s) : s;
    }

    function pick(value) {
      const v = normalizeInputValue(value) || String(value || '').trim();
      if (!v) return;
      input.value = v;
      pushRecent(mode, v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      closeList();
      input.focus();
    }

    function openList() {
      activeIdx = -1;
      renderList(input.value.trim());
    }

    function scrollActiveIntoView() {
      const active = list.querySelector('.mq-city-item.active');
      active?.scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('focus', openList);
    input.addEventListener('input', () => {
      activeIdx = -1;
      renderList(input.value.trim());
    });

    toggle.addEventListener('click', (e) => {
      e.preventDefault();
      if (list.hidden) {
        input.focus();
        openList();
      } else {
        closeList();
      }
    });

    list.addEventListener('mousedown', (e) => e.preventDefault());

    list.addEventListener('click', (e) => {
      const li = e.target.closest('.mq-city-item');
      if (li?.dataset.value) pick(li.dataset.value);
    });

    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (!wrap.contains(document.activeElement)) {
          const normalized = normalizeInputValue(input.value);
          if (normalized && normalized !== input.value.trim()) {
            input.value = normalized;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          closeList();
        }
      }, 160);
    });

    input.addEventListener('keydown', (e) => {
      const items = [...list.querySelectorAll('.mq-city-item')];
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (list.hidden) openList();
        else {
          activeIdx = Math.min(activeIdx + 1, items.length - 1);
          items.forEach((li, i) => li.classList.toggle('active', i === activeIdx));
          scrollActiveIntoView();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = Math.max(activeIdx - 1, 0);
        items.forEach((li, i) => li.classList.toggle('active', i === activeIdx));
        scrollActiveIntoView();
      } else if (e.key === 'Enter') {
        if (!list.hidden && activeIdx >= 0 && items[activeIdx]) {
          e.preventDefault();
          pick(items[activeIdx].dataset.value);
        }
      } else if (e.key === 'Escape') {
        closeList();
      }
    });

    input._mqGetValue = () => String(input.value || '').trim();
    input._mqSetValue = (v) => { input.value = v == null ? '' : String(v); };

    wrap._mqCityPicker = { mode, input, openList, closeList };
    return wrap;
  }

  global.CityPicker = { initCityPicker };
})(typeof window !== 'undefined' ? window : global);
