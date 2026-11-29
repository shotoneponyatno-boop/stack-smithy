const mercenaryPicker = (() => {
  'use strict';

  // ─── DOM-ссылки ─────────────────────────────────────────────────────
  const popover = document.getElementById('mercPopover');
  const backdrop = document.getElementById('popoverBackdrop');
  const addButton = document.getElementById('mercAddBtn');
  const resetAllButton = document.getElementById('mercResetBtn');
  const countEl = document.getElementById('mercCount');
  const emptyEl = document.getElementById('mercEmpty');
  const emptyTextEl = document.getElementById('mercEmptyText');
  const chipsEl = document.getElementById('mercChips');

  // Обязательные элементы: без них модуль не инициализируется
  if (!popover || !addButton || !countEl || !emptyEl || !emptyTextEl || !chipsEl) {
    return null;
  }

  // ─── Константы ──────────────────────────────────────────────────────
  const STORAGE_KEY = 'mercenarySelection';
  const ALL_FILTER = 'all';

  // Карта римских цифр для суффикса в name (визуальная нумерация 1..7, затем I, II)
  const DIGIT_MAP = {
    1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V',
    6: 'VI', 7: 'VII', 8: 'I', 9: 'II'
  };

  // Фильтры по типу войск
  const filters = [
    { id: ALL_FILTER, icon: 'apps', labelKey: 'merc.filterAll' },
    { id: 'guardsmen', icon: 'shield', labelKey: 'cat.guardsmen' },
    { id: 'specialist', icon: 'dropper_eye', labelKey: 'cat.specialists', iconClass: 'merc-filter-icon-specialist' },
    { id: 'engineers', icon: 'settings', labelKey: 'cat.engineers' },
    { id: 'monster', icon: 'japanese_curry', labelKey: 'cat.monsters', iconClass: 'merc-filter-icon-monsters' }
  ];

  // Быстрый доступ к меркам по ID
  const mercById = new Map();
  for (let i = 0; i < mercenariesData.length; i++) {
    mercById.set(mercenariesData[i].id, mercenariesData[i]);
  }

  // ─── Состояние ──────────────────────────────────────────────────────
  const selected = new Set();
  let activeFilter = ALL_FILTER;
  let searchQuery = '';
  let open = false;

  // ─── Утилиты ────────────────────────────────────────────────────────

  /** Короткий алиас для экранирования HTML. */
  function esc(value) {
    return I18N.escapeHtml(value == null ? '' : value);
  }

  /**
   * Переводит число в римскую запись (для заголовков тиров).
   * @param {number} value
   * @returns {string}
   */
  function toRoman(value) {
    let n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '';
    const map = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let out = '';
    for (let i = 0; i < map.length; i++) {
      while (n >= map[i][0]) {
        out += map[i][1];
        n -= map[i][0];
      }
    }
    return out;
  }

  /**
   * Переводит базовое имя мерка (без цифры) через I18N.
   * Если перевода нет — возвращает базовое имя как есть.
   * @param {string} base
   * @returns {string}
   */
  function translateMercName(base) {
    const key = 'merc.item.' + base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const label = I18N.t(key);
    return label === key ? base : label;
  }

  /**
   * Формирует отображаемое имя мерка: переводит базовое название,
   * затем добавляет римский суффикс по DIGIT_MAP.
   * Пример: "Wyvern 2" -> "Виверна II", "Ariel 9" -> "Ариэль II".
   * @param {object} merc
   * @returns {string}
   */
  function formatMercName(merc) {
    const str = String(merc.name);
    const match = str.match(/\s*(\d+)\s*$/);
    if (!match) return translateMercName(str);
    const base = str.slice(0, match.index).trim();
    const translated = translateMercName(base);
    const mapped = DIGIT_MAP[match[1]];
    return translated + ' ' + (mapped !== undefined ? mapped : match[1]);
  }

  /**
   * Нормализует строку для поиска (убирает диакритику, нижний регистр,
   * не-буквенно-цифровые символы превращает в пробелы).
   * @param {string} value
   * @returns {string}
   */
  function normalize(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  /**
   * Строит поисковый «стог» для мерка: оригинальное имя, база без цифры,
   * pillLabel и переводы базового имени на все языки.
   * @param {object} merc
   * @returns {string}
   */
  function searchText(merc) {
    const values = [merc.name, merc.pillLabel];
    const base = String(merc.name).replace(/\s*\d+\s*$/, '');
    if (base !== merc.name) values.push(base);
    const key = 'merc.item.' + base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const strings = I18N.STRINGS || {};
    for (const lang in strings) {
      const dict = strings[lang];
      if (dict && dict[key]) values.push(dict[key]);
    }
    return normalize(values.filter(Boolean).join(' '));
  }

  /**
   * Проверяет, что мерк соответствует поисковым терминам.
   * @param {object} merc
   * @param {string[]} terms
   * @returns {boolean}
   */
  function matchesSearch(merc, terms) {
    if (!terms.length) return true;
    const haystack = searchText(merc);
    for (let i = 0; i < terms.length; i++) {
      if (haystack.indexOf(terms[i]) === -1) return false;
    }
    return true;
  }

  /**
   * Проверяет, что мерк соответствует активному фильтру.
   * @param {object} merc
   * @returns {boolean}
   */
  function matchesFilter(merc) {
    return activeFilter === ALL_FILTER || merc.tags.indexOf(activeFilter) !== -1;
  }

  /**
   * Возвращает отфильтрованный список мерков по фильтру и поисковому запросу.
   * @returns {object[]}
   */
  function filteredMercs() {
    const terms = normalize(searchQuery).split(' ').filter(Boolean);
    const result = [];
    for (let i = 0; i < mercenariesData.length; i++) {
      const merc = mercenariesData[i];
      if (matchesFilter(merc) && matchesSearch(merc, terms)) result.push(merc);
    }
    return result;
  }

  /**
   * Группирует мерков по тиру и сортирует по локализованному имени внутри тира.
   * @param {object[]} mercs
   * @returns {{tier:number, mercs:object[]}[]}
   */
  function groupByTier(mercs) {
    const groups = new Map();
    for (let i = 0; i < mercs.length; i++) {
      const merc = mercs[i];
      if (!groups.has(merc.tier)) groups.set(merc.tier, []);
      groups.get(merc.tier).push(merc);
    }
    const tiers = [];
    for (const tier of groups.keys()) tiers.push(tier);
    tiers.sort(function (a, b) { return a - b; });
    const result = [];
    for (let i = 0; i < tiers.length; i++) {
      const tier = tiers[i];
      const list = groups.get(tier);
      list.sort(function (a, b) {
        return formatMercName(a).localeCompare(formatMercName(b), I18N.lang);
      });
      result.push({ tier: tier, mercs: list });
    }
    return result;
  }

  // ─── Работа с выбором ───────────────────────────────────────────────

  /** Сохраняет выбранные ID в StorageManager и оповещает слушателей. */
  function saveSelection() {
    const arr = [];
    for (const id of selected) arr.push(id);
    try {
      if (window.StorageManager) StorageManager.save(STORAGE_KEY, arr);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
    } catch (e) { /* игнорируем ошибки хранилища */ }
    document.dispatchEvent(new Event('armyselectionchange'));
  }

  /** Загружает сохранённый выбор, отбрасывая неизвестные ID. */
  function loadSelection() {
    let value = null;
    try {
      if (window.StorageManager) value = StorageManager.load(STORAGE_KEY);
      else {
        const raw = localStorage.getItem(STORAGE_KEY);
        value = raw ? JSON.parse(raw) : null;
      }
    } catch (e) {
      value = null;
    }
    if (!Array.isArray(value)) return;
    for (let i = 0; i < value.length; i++) {
      if (mercById.has(value[i])) selected.add(value[i]);
    }
  }

  /** Обновляет текст счётчика выбранных мерков. */
  function updateCount() {
    countEl.textContent = I18N.t('merc.count', { n: selected.size });
  }

  /** Перерисовывает список выбранных мерков (чипы). */
  function renderSelected() {
    const mercs = [];
    for (const id of selected) {
      const merc = mercById.get(id);
      if (merc) mercs.push(merc);
    }

    // Переключаем видимость пустого состояния и чипов
    emptyTextEl.hidden = mercs.length > 0;
    chipsEl.hidden = mercs.length === 0;
    emptyEl.classList.toggle('has-items', mercs.length > 0);

    // Строим HTML чипов
    let html = '';
    for (let i = 0; i < mercs.length; i++) {
      const merc = mercs[i];
      const name = formatMercName(merc);
      const removeLabel = I18N.t('merc.removeAria', { name: name });
      html +=
        '<li class="merc-chip" data-merc-id="' + esc(merc.id) + '">' +
          '<span class="merc-chip-name">' + esc(name) + '</span>' +
          '<button type="button" class="merc-chip-delete"' +
            ' data-merc-remove="' + esc(merc.id) + '"' +
            ' title="' + esc(removeLabel) + '"' +
            ' aria-label="' + esc(removeLabel) + '">' +
            '<span class="material-symbols-outlined">delete</span>' +
          '</button>' +
        '</li>';
    }
    chipsEl.innerHTML = html;

    // Навешиваем обработчики удаления
    const removeButtons = chipsEl.querySelectorAll('[data-merc-remove]');
    for (let i = 0; i < removeButtons.length; i++) {
      removeButtons[i].addEventListener('click', function () {
        removeMercenary(removeButtons[i].dataset.mercRemove);
      });
    }

    updateCount();
  }

  /**
   * Добавляет мерка в выбор.
   * @param {string} id
   */
  function addMercenary(id) {
    if (!mercById.has(id) || selected.has(id)) return;
    selected.add(id);
    saveSelection();
    renderSelected();
    if (open) renderResults();
  }

  /**
   * Удаляет мерка из выбора.
   * @param {string} id
   */
  function removeMercenary(id) {
    if (!selected.delete(id)) return;
    saveSelection();
    renderSelected();
    if (open) renderResults();
  }

  /** Очищает весь выбор мерков. */
  function resetMercenaries() {
    if (!selected.size) return;
    selected.clear();
    saveSelection();
    renderSelected();
    if (open) renderResults();
  }

  // ─── Рендер поповера ────────────────────────────────────────────────

  /**
   * Строит HTML одной кнопки-фильтра.
   * @param {object} filter
   * @returns {string}
   */
  function filterButtonHtml(filter) {
    const active = filter.id === activeFilter;
    const label = I18N.t(filter.labelKey);
    const title = I18N.t('merc.filterAria', { cls: label });
    const iconClass = filter.iconClass ? ' ' + filter.iconClass : '';
    return '<button type="button" class="merc-filter' + (active ? ' is-active' : '') + '"' +
      ' data-merc-filter="' + filter.id + '" aria-pressed="' + active + '"' +
      ' title="' + esc(title) + '">' +
        '<span class="merc-filter-icon material-symbols-outlined' + iconClass + '">' + filter.icon + '</span>' +
        '<span class="merc-filter-label">' + esc(label) + '</span>' +
      '</button>';
  }

  /**
   * Строит HTML содержимого поповера: шапка, поиск, фильтры, контейнер результатов.
   * @returns {string}
   */
  function buildPopover() {
    const searchLabel = I18N.t('merc.search');
    const clearLabel = I18N.t('merc.searchClear');
    const resetLabel = I18N.t('merc.resetTip');
    const closeLabel = I18N.t('pop.closeAria');

    let filterButtons = '';
    for (let i = 0; i < filters.length; i++) filterButtons += filterButtonHtml(filters[i]);

    return '' +
      '<div class="merc-popover-head">' +
        '<div class="merc-popover-title">' +
          '<span class="merc-popover-title-icon material-symbols-outlined">skull</span>' +
          '<h3>' + esc(I18N.t('merc.popTitle')) + '</h3>' +
        '</div>' +
        '<div class="merc-popover-actions">' +
          '<button type="button" class="popover-reset merc-reset"' +
            ' title="' + esc(resetLabel) + '" aria-label="' + esc(resetLabel) + '">' +
            '<span class="material-symbols-outlined">refresh</span>' +
          '</button>' +
          '<button type="button" class="popover-close merc-close"' +
            ' title="' + esc(closeLabel) + '" aria-label="' + esc(closeLabel) + '">&#215;</button>' +
        '</div>' +
      '</div>' +
      '<div class="merc-search-wrap">' +
        '<span class="merc-search-icon material-symbols-outlined">search</span>' +
        '<input type="text" class="merc-search-input" id="mercSearchInput"' +
          ' role="searchbox" autocomplete="off" spellcheck="false"' +
          ' placeholder="' + esc(searchLabel) + '" aria-label="' + esc(searchLabel) + '"' +
          ' value="' + esc(searchQuery) + '">' +
        '<button type="button" class="merc-search-clear" id="mercSearchClear"' +
          ' title="' + esc(clearLabel) + '" aria-label="' + esc(clearLabel) + '"' +
          (searchQuery ? '' : ' hidden') + '>' +
          '<span class="material-symbols-outlined">close</span>' +
        '</button>' +
      '</div>' +
      '<div class="merc-filters" role="group">' + filterButtons + '</div>' +
      '<div class="merc-results" id="mercResults"></div>';
  }

  /** Перерисовывает список результатов в поповере. */
  function renderResults() {
    const resultsEl = popover.querySelector('#mercResults');
    if (!resultsEl) return;

    const mercs = filteredMercs();

    // Пустой результат
    if (!mercs.length) {
      resultsEl.innerHTML = '<p class="merc-not-found">' + esc(I18N.t('merc.notFound')) + '</p>';
      return;
    }

    // Группируем по тирам и рендерим
    const groups = groupByTier(mercs);
    let html = '';
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      let itemsHtml = '';
      for (let j = 0; j < group.mercs.length; j++) {
        const merc = group.mercs[j];
        const isSelected = selected.has(merc.id);
        const name = formatMercName(merc);
        itemsHtml +=
          '<button type="button" class="merc-item' + (isSelected ? ' is-selected' : '') + '"' +
            ' data-merc-id="' + esc(merc.id) + '" aria-pressed="' + isSelected + '">' +
            '<span class="merc-item-name">' + esc(name) + '</span>' +
            '<span class="merc-item-state material-symbols-outlined">' + (isSelected ? 'check' : 'add') + '</span>' +
          '</button>';
      }
      html +=
        '<section class="merc-tier-block" data-tier="' + group.tier + '">' +
          '<h4 class="merc-tier-label">' + esc(I18N.t('merc.tier', { n: toRoman(group.tier) })) + '</h4>' +
          '<div class="merc-tier-items">' + itemsHtml + '</div>' +
        '</section>';
    }
    resultsEl.innerHTML = html;

    // Обработчики клика по меркам
    const itemButtons = resultsEl.querySelectorAll('[data-merc-id]');
    for (let i = 0; i < itemButtons.length; i++) {
      itemButtons[i].addEventListener('click', function () {
        addMercenary(itemButtons[i].dataset.mercId);
      });
    }
  }

  /** Синхронизирует состояние кнопок-фильтров с activeFilter. */
  function syncFilterButtons() {
    const buttons = popover.querySelectorAll('[data-merc-filter]');
    for (let i = 0; i < buttons.length; i++) {
      const active = buttons[i].dataset.mercFilter === activeFilter;
      buttons[i].classList.toggle('is-active', active);
      buttons[i].setAttribute('aria-pressed', String(active));
    }
  }

  /** Навешивает обработчики на свежеотрисованный поповер. */
  function wirePopover() {
    const input = popover.querySelector('#mercSearchInput');
    const clearButton = popover.querySelector('#mercSearchClear');
    const closeButton = popover.querySelector('.merc-close');
    const resetButton = popover.querySelector('.merc-reset');

    // Поиск
    input.addEventListener('input', function () {
      searchQuery = input.value;
      clearButton.hidden = !searchQuery;
      renderResults();
    });

    // Очистка поиска
    clearButton.addEventListener('click', function () {
      searchQuery = '';
      input.value = '';
      clearButton.hidden = true;
      renderResults();
      input.focus();
    });

    // Фильтры
    const filterButtons = popover.querySelectorAll('[data-merc-filter]');
    for (let i = 0; i < filterButtons.length; i++) {
      filterButtons[i].addEventListener('click', function () {
        activeFilter = filterButtons[i].dataset.mercFilter;
        syncFilterButtons();
        renderResults();
      });
    }

    closeButton.addEventListener('click', closePopover);
    resetButton.addEventListener('click', resetMercenaries);

    renderResults();
  }

  /** Позиционирует поповер относительно кнопки добавления. */
  function positionPopover() {
    const rect = addButton.getBoundingClientRect();
    const pad = 12;
    const popWidth = popover.offsetWidth;
    const popHeight = popover.offsetHeight;

    let left = rect.right - popWidth;
    if (left < pad) left = pad;
    if (left + popWidth > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - popWidth - pad);
    }

    let top = rect.bottom + 8;
    if (top + popHeight > window.innerHeight - pad) {
      top = rect.top - popHeight - 8;
    }
    if (top < pad) top = pad;
    if (top + popHeight > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - popHeight - pad);
    }

    popover.style.left = Math.round(left) + 'px';
    popover.style.top = Math.round(top) + 'px';
  }

  /** Открывает поповер и перерисовывает содержимое. */
  function openPopover() {
    searchQuery = '';
    activeFilter = ALL_FILTER;
    popover.innerHTML = buildPopover();
    popover.hidden = false;
    popover.classList.add('is-open');
    if (backdrop) {
      backdrop.classList.add('is-open');
      backdrop.hidden = false;
    }
    addButton.setAttribute('aria-expanded', 'true');
    open = true;

    wirePopover();
    positionPopover();
  }

  /** Закрывает поповер и сбрасывает флаг open. */
  function closePopover() {
    open = false;
    popover.classList.remove('is-open');
    popover.hidden = true;
    if (backdrop) {
      backdrop.classList.remove('is-open');
      backdrop.hidden = true;
    }
    addButton.setAttribute('aria-expanded', 'false');
  }

  // ─── Инициализация и глобальные обработчики ─────────────────────────

  addButton.addEventListener('click', function () {
    if (open) closePopover();
    else openPopover();
  });

  if (resetAllButton) resetAllButton.addEventListener('click', resetMercenaries);
  if (backdrop) backdrop.addEventListener('click', closePopover);

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && open) closePopover();
  });

  window.addEventListener('resize', function () {
    if (open) positionPopover();
  });

  // Сохраняем предыдущий обработчик смены языка и навешиваем свой
  const previousLangChange = window.__onLangChange;
  window.__onLangChange = function () {
    if (typeof previousLangChange === 'function') previousLangChange();
    renderSelected();
    if (open) {
      popover.innerHTML = buildPopover();
      wirePopover();
      positionPopover();
    }
  };

  loadSelection();
  renderSelected();

  // ─── Публичный API ──────────────────────────────────────────────────
  return {
    add: addMercenary,
    remove: removeMercenary,
    reset: resetMercenaries,
    getSelected: function () { return Array.from(selected); }
  };
})();