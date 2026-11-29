const troopPicker = (() => {
  // ─── DOM-ссылки ──────────────────────────────────────────────────────
  const popover = document.getElementById('troopPopover');
  const backdrop = document.getElementById('popoverBackdrop');
  const categoryTiles = document.querySelectorAll('.category-tile[data-category]');
  const selectedCountEl = document.getElementById('selectedCount');

  // ─── Константы ───────────────────────────────────────────────────────
  const STORAGE_KEY = 'troopSelection';

  // Карта замены последней цифры в name.
  // Все цифры отображаются римскими, при этом 8 -> "I", 9 -> "II"
  // (визуально нумерация troop'ов идёт 1..7, затем снова 1, 2,
  //  хотя тир остаётся 8 и 9).
  const DIGIT_MAP = {
    1: 'I',
    2: 'II',
    3: 'III',
    4: 'IV',
    5: 'V',
    6: 'VI',
    7: 'VII',
    8: 'I',
    9: 'II'
  };

  // i18n-ключи для заголовков категорий
  const categoryLabels = {
    guardsmen: 'cat.guardsmen',
    specialist: 'cat.specialists',
    engineers: 'cat.engineers',
    monsters: 'cat.monsters'
  };

  // Буквенные префиксы тиров (например "G1", "M3")
  const categoryPrefix = {
    guardsmen: 'G',
    specialist: 'S',
    engineers: 'E',
    monsters: 'M'
  };

  // Иконки в шапке поповера
  const categoryIcons = {
    guardsmen: { icon: 'shield' },
    specialist: { icon: 'dropper_eye', extraClass: 'popover-header-icon-specialist' },
    engineers: { icon: 'settings' },
    monsters: { icon: 'japanese_curry', extraClass: 'popover-header-icon-monsters' }
  };

  // ─── Группировка войск по категориям ─────────────────────────────────
  const categoryMap = {
    guardsmen: [],
    specialist: [],
    engineers: [],
    monsters: monstersData
  };
  for (let i = 0; i < troopData.length; i++) {
    const t = troopData[i];
    if (categoryMap[t.group]) categoryMap[t.group].push(t);
  }

  // Предвычисленные наборы ID по категориям (для быстрого поиска)
  const categoryIdSets = {};
  for (const cat in categoryMap) {
    categoryIdSets[cat] = new Set();
    const troops = categoryMap[cat];
    for (let i = 0; i < troops.length; i++) categoryIdSets[cat].add(troops[i].id);
  }

  // ─── Состояние ───────────────────────────────────────────────────────
  const selected = new Set();
  let currentPopoverCategory = null;
  let currentTile = null;

  // ─── Вспомогательные функции ─────────────────────────────────────────

  /**
   * Переводит базовое название войска (без цифры) через I18N.
   * Если перевод не найден — возвращает исходное название.
   * @param {string} base
   * @returns {string}
   */
  function translateTroopName(base) {
    const key = 'troop.' + base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const label = I18N.t(key);
    return label === key ? base : label;
  }

  /**
   * Формирует отображаемое имя: переводит базовое название,
   * затем добавляет через пробел римскую цифру по DIGIT_MAP.
   * Пример: "Archer 1" -> "Лучник I", "Purifier 9" -> "Очиститель II".
   * @param {string} name
   * @returns {string}
   */
  function formatTroopName(name) {
    const str = String(name);
    const match = str.match(/\s*(\d+)\s*$/);
    if (!match) return translateTroopName(str);
    const base = str.slice(0, match.index).trim();
    const translated = translateTroopName(base);
    const mapped = DIGIT_MAP[match[1]];
    return translated + ' ' + (mapped !== undefined ? mapped : match[1]);
  }

  /**
   * Сохраняет текущий выбор в Storage и оповещает слушателей.
   */
  function saveSelection() {
    const arr = [];
    for (const id of selected) arr.push(id);
    StorageManager.save(STORAGE_KEY, arr);
    document.dispatchEvent(new Event('armyselectionchange'));
  }

  /**
   * Загружает сохранённый выбор, отбрасывая ID, которых больше нет в данных.
   */
  function loadSelection() {
    const stored = StorageManager.load(STORAGE_KEY);
    if (!stored || !Array.isArray(stored)) return;
    for (let i = 0; i < stored.length; i++) {
      const id = stored[i];
      for (const cat in categoryIdSets) {
        if (categoryIdSets[cat].has(id)) {
          selected.add(id);
          break;
        }
      }
    }
  }

  /**
   * Возвращает true, если войско с указанным ID выбрано.
   * @param {string} id
   * @returns {boolean}
   */
  function isSelected(id) {
    return selected.has(id);
  }

  /**
   * Синхронизирует визуальное состояние чекбокса (label + иконка).
   * @param {HTMLInputElement} cb
   */
  function syncCheckbox(cb) {
    const label = cb.closest('.custom-checkbox');
    if (!label) return;
    label.classList.toggle('is-selected', cb.checked);
    const state = label.querySelector('.checkbox-state');
    if (state) state.textContent = cb.checked ? 'check' : 'add';
  }

  /**
   * Добавляет/удаляет ID из выбора, обновляет UI и сохраняет.
   * Синхронизирует видимый чекбокс, если поповер открыт.
   * @param {string} id
   * @param {boolean} checked
   */
  function toggleTroop(id, checked) {
    if (checked) selected.add(id);
    else selected.delete(id);
    updateCounts();
    saveSelection();
    if (currentPopoverCategory && !popover.hidden) {
      const checkboxes = popover.querySelectorAll('input[type=checkbox]');
      for (let i = 0; i < checkboxes.length; i++) {
        if (checkboxes[i].dataset.troopId === id) {
          checkboxes[i].checked = checked;
          syncCheckbox(checkboxes[i]);
          break;
        }
      }
    }
  }

  /**
   * Обновляет счётчики на плитках категорий и общий счётчик.
   */
  function updateCounts() {
    // Считаем выбранные войска по категориям за один проход
    const counts = {};
    for (const cat in categoryMap) counts[cat] = 0;
    for (const id of selected) {
      for (const cat in categoryIdSets) {
        if (categoryIdSets[cat].has(id)) {
          counts[cat]++;
          break;
        }
      }
    }
    // Обновляем бейджи на плитках
    for (let i = 0; i < categoryTiles.length; i++) {
      const tile = categoryTiles[i];
      const count = counts[tile.dataset.category] || 0;
      const span = tile.querySelector('.tile-selected');
      if (!span) continue;
      if (count > 0) {
        span.hidden = false;
        span.textContent = count;
        tile.classList.add('has-selection');
      } else {
        span.hidden = true;
        tile.classList.remove('has-selection');
      }
    }
    // Общий счётчик
    if (selectedCountEl) {
      selectedCountEl.textContent = I18N.t('ui.count', { n: selected.size });
    }
  }

  /**
   * Строит HTML содержимое поповера для указанной категории.
   * @param {string} category
   * @returns {string}
   */
  function buildHtml(category) {
    const troops = categoryMap[category];
    const icon = categoryIcons[category] || { icon: 'stacks' };
    const iconClass = icon.extraClass ? ' ' + icon.extraClass : '';
    const resetTip = I18N.t('pop.resetTip');
    const resetAria = I18N.t('pop.resetAria', { cat: I18N.t(categoryLabels[category]) });
    const closeTip = I18N.t('pop.closeTip');
    const closeAria = I18N.t('pop.closeAria');

    let html =
      '<div class="popover-header">' +
        '<div class="popover-header-title">' +
          '<span class="popover-header-icon material-symbols-outlined' + iconClass + '">' + icon.icon + '</span>' +
          '<h3>' + I18N.t(categoryLabels[category]) + '</h3>' +
        '</div>' +
        '<div class="popover-actions">' +
          '<button class="popover-reset popover-reset-btn" aria-label="' + I18N.escapeHtml(resetAria) + '" title="' + I18N.escapeHtml(resetTip) + '"><span class="material-symbols-outlined popover-reset-icon">refresh</span></button>' +
          '<button class="popover-close" aria-label="' + I18N.escapeHtml(closeAria) + '" title="' + I18N.escapeHtml(closeTip) + '">&#215;</button>' +
        '</div>' +
      '</div>';

    // Группировка по тирам
    const troopsByTier = {};
    for (let i = 0; i < troops.length; i++) {
      const t = troops[i];
      if (!troopsByTier[t.tier]) troopsByTier[t.tier] = [];
      troopsByTier[t.tier].push(t);
    }

    const prefix = categoryPrefix[category] || 'T';
    const sortedTiers = Object.keys(troopsByTier).sort(function (a, b) { return a - b; });

    for (let i = 0; i < sortedTiers.length; i++) {
      const tier = sortedTiers[i];
      const tierTroops = troopsByTier[tier];
      html += '<div class="tier-block" data-tier="' + tier + '">';
      html += '<div class="tier-label">' + prefix + tier + '</div>';
      html += '<div class="checkbox-group">';
      for (let j = 0; j < tierTroops.length; j++) {
        const t = tierTroops[j];
        const sel = isSelected(t.id);
        html +=
          '<label class="custom-checkbox' + (sel ? ' is-selected' : '') + '">' +
            '<input type="checkbox" data-troop-id="' + t.id + '"' + (sel ? ' checked' : '') + ' value="' + t.id + '">' +
            '<span class="checkbox-name">' + formatTroopName(t.name) + '</span>' +
            '<span class="checkbox-state material-symbols-outlined">' + (sel ? 'check' : 'add') + '</span>' +
          '</label>';
      }
      html += '</div></div>';
    }
    return html;
  }

  /**
   * Позиционирует поповер рядом с плиткой, не выходя за пределы вьюпорта.
   * @param {HTMLElement} btn
   */
  function positionPopover(btn) {
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const pad = 12;
    const popW = popover.offsetWidth;
    const popH = popover.offsetHeight;

    let left = rect.left;
    if (left + popW > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - popW - pad);
    }

    let top = rect.bottom + 8;
    if (top + popH > window.innerHeight - pad) {
      top = rect.top - popH - 8;
    }
    if (top < pad) top = pad;
    if (top + popH > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - popH - pad);
    }

    popover.style.left = left + 'px';
    popover.style.top = top + 'px';
    popover.style.transform = 'none';
    popover.style.opacity = '1';
    popover.style.pointerEvents = 'auto';
  }

  /**
   * Навешивает обработчики на свежеотрисованный поповер.
   */
  function wirePopover() {
    const checkboxes = popover.querySelectorAll('input[type=checkbox]');
    for (let i = 0; i < checkboxes.length; i++) {
      checkboxes[i].addEventListener('change', function (e) {
        toggleTroop(e.target.dataset.troopId, e.target.checked);
      });
    }
    const closeBtn = popover.querySelector('.popover-close');
    if (closeBtn) closeBtn.addEventListener('click', closePopover);
    const resetBtn = popover.querySelector('.popover-reset');
    if (resetBtn) resetBtn.addEventListener('click', resetSelection);
  }

  /**
   * Открывает поповер для категории указанной плитки.
   * @param {HTMLElement} btn
   */
  function openPopover(btn) {
    const category = btn.dataset.category;
    popover.innerHTML = buildHtml(category);
    popover.classList.add('is-open');
    popover.hidden = false;
    backdrop.classList.add('is-open');
    backdrop.hidden = false;

    currentPopoverCategory = category;
    currentTile = btn;
    positionPopover(btn);
    wirePopover();
  }

  /**
   * Сбрасывает все выборы текущей открытой категории.
   */
  function resetSelection() {
    if (!currentPopoverCategory) return;
    const catIds = categoryIdSets[currentPopoverCategory];
    if (!catIds) return;
    for (const id of catIds) selected.delete(id);
    const checkboxes = popover.querySelectorAll('input[type=checkbox]');
    for (let i = 0; i < checkboxes.length; i++) {
      checkboxes[i].checked = false;
      syncCheckbox(checkboxes[i]);
    }
    updateCounts();
    saveSelection();
  }

  /**
   * Закрывает поповер и сбрасывает временное состояние.
   */
  function closePopover() {
    popover.classList.remove('is-open');
    popover.hidden = true;
    backdrop.classList.remove('is-open');
    backdrop.hidden = true;
    for (let i = 0; i < categoryTiles.length; i++) {
      categoryTiles[i].setAttribute('aria-expanded', 'false');
    }
    currentTile = null;
    currentPopoverCategory = null;
  }

  // ─── Инициализация ───────────────────────────────────────────────────

  loadSelection();
  updateCounts();

  /**
   * Перерисовывает UI при смене языка.
   */
  window.__onLangChange = function () {
    updateCounts();
    if (currentPopoverCategory && !popover.hidden) {
      popover.innerHTML = buildHtml(currentPopoverCategory);
      wirePopover();
      positionPopover(currentTile);
    }
  };

  // Обработчики кликов по плиткам категорий
  for (let i = 0; i < categoryTiles.length; i++) {
    const tile = categoryTiles[i];
    tile.addEventListener('click', function () {
      const expanding = tile.getAttribute('aria-expanded') === 'true';
      if (!expanding) {
        for (let j = 0; j < categoryTiles.length; j++) {
          categoryTiles[j].setAttribute('aria-expanded', 'false');
        }
        tile.setAttribute('aria-expanded', 'true');
        openPopover(tile);
      } else {
        closePopover();
      }
    });
  }

  // Закрытие по клику на backdrop
  backdrop.addEventListener('click', closePopover);

  // Перепозиционирование при ресайзе
  window.addEventListener('resize', function () {
    if (!popover.hidden) positionPopover(currentTile);
  });

  // ─── Публичный API ───────────────────────────────────────────────────
  return {
    toggleTroop: toggleTroop,
    isSelected: isSelected,
    getSelected: function () { return Array.from(selected); }
  };
})();