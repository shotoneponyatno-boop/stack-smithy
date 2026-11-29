const monsterPicker = (() => {
  'use strict';

  // ─── Константы ──────────────────────────────────────────────────────
  const MONSTERS_URL = 'data/monsters.json';
  const TROOPS_URL = 'data/monster-troops.json';
  const lockedCategory = 'heroic';

  // i18n-ключи для заголовков категорий
  const categoryKeys = {
    event: 'monster.event',
    rare: 'monster.rare',
    common: 'monster.common',
    citadel: 'monster.citadel',
    runic: 'monster.runic',
    ancients: 'monster.ancients',
    heroic: 'monster.heroic'
  };

  // Иконки категорий
  const categoryIcons = {
    event: 'auto_awesome',
    rare: 'diamond',
    common: 'groups',
    citadel: 'castle',
    runic: 'auto_fix_high',
    ancients: 'account_balance',
    heroic: 'workspace_premium'
  };

  // Алиасы типов: единственное → множественное
  const typeAliases = {
    beast: 'beasts',
    elemental: 'elementals',
    dragon: 'dragons',
    giant: 'giants',
    elf: 'elves',
    human: 'humans',
    monster: 'monsters',
    engineer: 'engineers'
  };

  // ─── DOM-ссылки ─────────────────────────────────────────────────────
  const categoriesEl = document.getElementById('monsterCategories');
  const categoriesErrorEl = document.getElementById('monsterCategoriesError');
  const backdrop = document.getElementById('monsterPickerBackdrop');
  const modal = document.getElementById('monsterPicker');
  const titleEl = document.getElementById('monsterPickerTitle');
  const searchEl = document.getElementById('monsterPickerSearch');
  const listEl = document.getElementById('monsterPickerList');
  const emptyEl = document.getElementById('monsterPickerEmpty');
  const errorEl = document.getElementById('monsterPickerError');
  const closeBtn = document.getElementById('monsterPickerClose');

  // Без обязательных элементов модуль не инициализируется
  if (!categoriesEl || !backdrop || !modal || !titleEl || !searchEl ||
      !listEl || !emptyEl || !errorEl || !closeBtn) return null;

  // ─── Состояние ──────────────────────────────────────────────────────
  const escape = I18N.escapeHtml;
  let monsters = {};             // категории монстров
  let troops = {};               // нормализованные войска по имени
  let loadPromise = null;        // промис загрузки данных (для повторных вызовов)
  let loadFailed = false;
  let loadErrorMessage = '';
  let activeCategory = null;     // текущая открытая категория
  let lastCategory = null;       // последняя открытая (для восстановления фокуса)
  let lastTrigger = null;        // кнопка, открывшая поповер

  // ─── Утилиты ────────────────────────────────────────────────────────

  /**
   * Форматирует целое число с разделителями разрядов по локали.
   * @param {*} value
   * @returns {string}
   */
  function formatInt(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '0';
    try {
      return new Intl.NumberFormat(I18N.lang || undefined, { maximumFractionDigits: 0 })
        .format(Math.round(number));
    } catch (e) {
      return String(Math.round(number));
    }
  }

  /**
   * Приводит ID типа к канонической форме по typeAliases.
   * @param {string} id
   * @returns {string}
   */
  function normalizeTypeId(id) {
    return typeAliases[id] || id;
  }

  /**
   * Проверяет, открыта ли страница по протоколу file:.
   * @returns {boolean}
   */
  function isFileProtocol() {
    return Boolean(window.location) && window.location.protocol === 'file:';
  }

  /**
   * Нормализует массив тегов: применяет алиасы и убирает дубли.
   * @param {string[]} tags
   * @returns {string[]}
   */
  function normalizeTags(tags) {
    const arr = Array.isArray(tags) ? tags : [];
    const seen = new Set();
    const result = [];
    for (let i = 0; i < arr.length; i++) {
      const id = normalizeTypeId(arr[i]);
      if (!seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
    return result;
  }

  /**
   * Нормализует объект strengthAgainst: алиасы ключей + числовые значения.
   * @param {object} value
   * @returns {object}
   */
  function normalizeStrengthAgainst(value) {
    const result = {};
    if (!value || typeof value !== 'object') return result;
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      const normalized = normalizeTypeId(keys[i]);
      const number = Number(value[keys[i]]);
      if (Number.isFinite(number)) result[normalized] = number;
    }
    return result;
  }

  /**
   * Объединяет теги войска и монстра (с нормализацией и дедупом).
   * @param {object} item
   * @param {object} troop
   * @returns {string[]}
   */
  function mergedTags(item, troop) {
    const base = troop && Array.isArray(troop.tags) ? troop.tags : [];
    const extra = item && Array.isArray(item.tags) ? item.tags : [];
    const combined = [];
    for (let i = 0; i < base.length; i++) combined.push(base[i]);
    for (let i = 0; i < extra.length; i++) combined.push(extra[i]);
    return normalizeTags(combined);
  }

  /**
   * Объединяет strengthAgainst войска и монстра (item переопределяет troop).
   * @param {object} item
   * @param {object} troop
   * @returns {object}
   */
  function mergedStrengthAgainst(item, troop) {
    const result = {};
    const troopAgainst = normalizeStrengthAgainst(troop && troop.strengthAgainst);
    const itemAgainst = normalizeStrengthAgainst(item && item.strengthAgainst);
    for (const k in troopAgainst) result[k] = troopAgainst[k];
    for (const k in itemAgainst) result[k] = itemAgainst[k];
    return result;
  }

  /**
   * Приводит данные о войсках к объекту { имя: {...войско, name: имя} }.
   * Поддерживает массив и словарь.
   * @param {any} data
   * @returns {object}
   */
  function normalizeTroops(data) {
    const result = {};

    // Внутренний помощник: добавить запись в result
    function add(name, value) {
      if (!value || typeof value !== 'object') return;
      const troopName = typeof value.name === 'string' && value.name.trim()
        ? value.name.trim() : name;
      if (!troopName) return;
      result[troopName] = Object.assign({}, value, { name: troopName });
    }

    if (Array.isArray(data)) {
      for (let i = 0; i < data.length; i++) {
        const item = data[i];
        if (item && typeof item === 'object') add(item.name, item);
      }
    } else if (data && typeof data === 'object') {
      const keys = Object.keys(data);
      for (let i = 0; i < keys.length; i++) {
        add(keys[i], data[keys[i]]);
      }
    }
    return result;
  }

  /**
   * Загружает JSON по URL без кэширования.
   * @param {string} url
   * @returns {Promise<any>}
   */
  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('Failed to load ' + url);
      return response.json();
    });
  }

  /**
   * Возвращает встроенные данные из window (если есть).
   * @returns {{categories:any, monsterTroops:any}|null}
   */
  function embeddedData() {
    const categories = window.MONSTER_CATEGORIES_DATA;
    const monsterTroops = window.MONSTER_TROOPS_DATA;
    if (!categories || !monsterTroops) return null;
    return { categories: categories, monsterTroops: monsterTroops };
  }

  /**
   * Гарантирует загрузку данных. Повторные вызовы переиспользуют промис.
   * Обновляет индикаторы ошибки и перерисовывает категории.
   */
  async function ensureLoaded() {
    if (!loadPromise) {
      loadPromise = (async function () {
        try {
          const embedded = embeddedData();
          let monsterData;
          let troopData;

          if (embedded) {
            monsterData = embedded.categories;
            troopData = embedded.monsterTroops;
          } else {
            const fetched = await Promise.all([
              fetchJson(MONSTERS_URL),
              fetchJson(TROOPS_URL)
            ]);
            monsterData = fetched[0];
            troopData = fetched[1];
          }

          monsters = monsterData && typeof monsterData === 'object' ? monsterData : {};
          troops = normalizeTroops(troopData);
          loadFailed = false;
        } catch (e) {
          monsters = {};
          troops = {};
          loadFailed = true;
          loadErrorMessage = e && e.message ? String(e.message) : '';
          if (window.console && typeof console.warn === 'function') {
            console.warn('Failed to load monster data:', e);
          }
        }
      })();
    }

    await loadPromise;

    // Тексты ошибок зависят от протокола
    const errorKey = loadFailed && isFileProtocol()
      ? 'monster.loadErrorFile'
      : 'monster.loadError';

    errorEl.dataset.i18n = errorKey;
    errorEl.textContent = I18N.t(errorKey);
    errorEl.hidden = !loadFailed;

    if (categoriesErrorEl) {
      categoriesErrorEl.dataset.i18n = errorKey;
      categoriesErrorEl.textContent = I18N.t(errorKey);
      categoriesErrorEl.title = loadFailed ? loadErrorMessage : '';
      categoriesErrorEl.hidden = !loadFailed;
    }

    renderCategories();
  }

  /**
   * Проверяет, что у войска заполнены обязательные поля.
   * @param {object} troop
   * @returns {boolean}
   */
  function isCompleteTroop(troop) {
    return Boolean(troop &&
      Number.isFinite(Number(troop.health)) && Number(troop.health) > 0 &&
      Number.isFinite(Number(troop.strength)) &&
      Number.isFinite(Number(troop.tier)));
  }

  /**
   * Проверяет, что запись «монстр → войско» полностью валидна.
   * @param {object} item
   * @returns {boolean}
   */
  function monsterTroopComplete(item) {
    if (!item) return false;
    const troop = troops[item.troop];
    if (!isCompleteTroop(troop)) return false;
    if (!mergedTags(item, troop).length) return false;
    const level = Number(item.level);
    const tier = Number(troop.tier);
    if (!Number.isFinite(level) || !Number.isFinite(tier)) return true;
    return level === tier;
  }

  /**
   * Возвращает список монстров категории, у которых все войска валидны.
   * @param {string} category
   * @returns {object[]}
   */
  function completeMonsters(category) {
    const list = Array.isArray(monsters[category]) ? monsters[category] : [];
    const result = [];
    for (let i = 0; i < list.length; i++) {
      const monster = list[i];
      if (!Array.isArray(monster.troops) || !monster.troops.length) continue;
      let allComplete = true;
      for (let j = 0; j < monster.troops.length; j++) {
        if (!monsterTroopComplete(monster.troops[j])) {
          allComplete = false;
          break;
        }
      }
      if (allComplete) result.push(monster);
    }
    return result;
  }

  /**
   * Возвращает локализованную строку уровня монстра.
   * @param {object} monster
   * @returns {string}
   */
  function levelText(monster) {
    const level = Number(monster && monster.level);
    return Number.isFinite(level) ? I18N.t('monster.level', { level: formatInt(level) }) : '';
  }

  /**
   * Форматирует количество: отрицательное → ∞, иначе разделённое число.
   * @param {*} quantity
   * @returns {string}
   */
  function quantityText(quantity) {
    const value = Number(quantity);
    return Number.isFinite(value) && value < 0 ? '∞' : formatInt(value);
  }

  /**
   * Строит строку состава: «Войско × N · Войско × M».
   * @param {object} monster
   * @returns {string}
   */
  function compositionText(monster) {
    const list = monster.troops || [];
    const parts = [];
    for (let i = 0; i < list.length; i++) {
      const troop = troops[list[i].troop];
      if (troop) parts.push(troop.name + ' × ' + quantityText(list[i].quantity));
    }
    return parts.join(' · ');
  }

  /**
   * Собирает поисковый «стог» по имени монстра, уровню и именам войск.
   * @param {object} monster
   * @returns {string}
   */
  function searchText(monster) {
    const parts = [monster.name || '', levelText(monster)];
    const list = monster.troops || [];
    for (let i = 0; i < list.length; i++) {
      const troop = troops[list[i].troop];
      if (troop && troop.name) parts.push(troop.name);
    }
    return parts.join(' ').toLowerCase();
  }

  /**
   * Устанавливает заголовок модалки по категории (или сырое имя).
   * @param {string} category
   */
  function categoryTitle(category) {
    const key = categoryKeys[category];
    if (key) {
      titleEl.dataset.i18n = key;
      titleEl.textContent = I18N.t(key);
    } else {
      delete titleEl.dataset.i18n;
      titleEl.textContent = category;
    }
  }

  /**
   * Создаёт кнопку категории, если её ещё нет в DOM.
   * @param {string} category
   */
  function ensureCategoryButton(category) {
    // Проверяем, существует ли кнопка
    const existing = categoriesEl.querySelectorAll('[data-monster-category]');
    for (let i = 0; i < existing.length; i++) {
      if (existing[i].dataset.monsterCategory === category) return;
    }

    const labelKey = categoryKeys[category];
    const icon = categoryIcons[category] || 'pets';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'monster-category';
    button.dataset.monsterCategory = category;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'monsterPicker');

    let dataI18n = '';
    if (labelKey) dataI18n = ' data-i18n="' + labelKey + '"';
    const labelText = escape(labelKey ? I18N.t(labelKey) : category);

    button.innerHTML =
      '<span class="monster-category-icon material-symbols-outlined" aria-hidden="true">' + icon + '</span>' +
      '<span' + dataI18n + '>' + labelText + '</span>';

    categoriesEl.appendChild(button);
  }

  /** Перерисовывает все кнопки категорий и их состояние «locked». */
  function renderCategories() {
    // Убедиться, что для всех категорий есть кнопки
    const categoryNames = Object.keys(monsters);
    for (let i = 0; i < categoryNames.length; i++) {
      ensureCategoryButton(categoryNames[i]);
    }

    // Обновить состояние каждой кнопки
    const buttons = categoriesEl.querySelectorAll('[data-monster-category]');
    for (let i = 0; i < buttons.length; i++) {
      const button = buttons[i];
      const category = button.dataset.monsterCategory;
      const locked = loadFailed || category === lockedCategory ||
        !completeMonsters(category).length;

      button.classList.toggle('is-locked', locked);

      if (locked) {
        button.setAttribute('aria-disabled', 'true');
        button.title = I18N.t(loadFailed ? 'monster.loadError' : 'monster.locked');
        if (!button.querySelector('.monster-category-lock')) {
          const lock = document.createElement('span');
          lock.className = 'monster-category-lock material-symbols-outlined';
          lock.setAttribute('aria-hidden', 'true');
          lock.textContent = 'lock';
          button.appendChild(lock);
        }
      } else {
        button.removeAttribute('aria-disabled');
        button.removeAttribute('title');
        const lock = button.querySelector('.monster-category-lock');
        if (lock) lock.remove();
      }
    }
  }

  /** Перерисовывает список монстров в модалке с учётом поиска. */
  function renderList() {
    if (!activeCategory) return;

    const all = completeMonsters(activeCategory);
    const query = searchEl.value.trim().toLowerCase();

    // Фильтрация по поиску
    const filtered = [];
    for (let i = 0; i < all.length; i++) {
      if (!query || searchText(all[i]).indexOf(query) !== -1) {
        filtered.push(all[i]);
      }
    }

    // Сборка HTML
    let html = '';
    for (let i = 0; i < filtered.length; i++) {
      const monster = filtered[i];
      const composition = compositionText(monster);
      const level = levelText(monster);
      html +=
        '<button type="button" class="monster-option" data-monster-index="' + i + '" role="listitem">' +
          '<strong>' + escape(monster.name || '') +
            (level ? ' <span class="monster-option-level">' + escape(level) + '</span>' : '') +
          '</strong>' +
          (composition ? '<small>' + escape(composition) + '</small>' : '') +
        '</button>';
    }

    listEl.innerHTML = html;
    emptyEl.hidden = filtered.length > 0 || !errorEl.hidden;
    listEl._monsters = filtered;
  }

  /**
   * Открывает модалку для указанной категории.
   * @param {string} category
   * @param {HTMLElement} trigger
   */
  async function openCategory(category, trigger) {
    if (category === lockedCategory) return;
    await ensureLoaded();
    if (!completeMonsters(category).length) return;

    activeCategory = category;
    lastCategory = category;
    lastTrigger = trigger || null;

    categoryTitle(category);
    searchEl.value = '';
    listEl.innerHTML = '';
    emptyEl.hidden = false;
    modal.hidden = false;
    backdrop.hidden = false;

    renderList();
    searchEl.focus();
  }

  /** Закрывает модалку и возвращает фокус на исходную кнопку. */
  function closePicker() {
    modal.hidden = true;
    backdrop.hidden = true;

    // Восстанавливаем фокус: сначала на сохранённый trigger, иначе — на кнопку категории
    let trigger = lastTrigger && lastTrigger.isConnected ? lastTrigger : null;
    if (!trigger) {
      const buttons = categoriesEl.querySelectorAll('[data-monster-category]');
      for (let i = 0; i < buttons.length; i++) {
        if (buttons[i].dataset.monsterCategory === lastCategory) {
          trigger = buttons[i];
          break;
        }
      }
    }

    activeCategory = null;
    lastCategory = null;
    lastTrigger = null;

    if (trigger) trigger.focus();
  }

  // ─── Обработчики ────────────────────────────────────────────────────

  // Клик по кнопке категории
  categoriesEl.addEventListener('click', function (event) {
    const button = event.target.closest('[data-monster-category]');
    if (!button || !categoriesEl.contains(button)) return;
    if (button.classList.contains('is-locked') || button.getAttribute('aria-disabled') === 'true') return;
    openCategory(button.dataset.monsterCategory, button);
  });

  // Поиск
  searchEl.addEventListener('input', renderList);

  // Закрытие
  closeBtn.addEventListener('click', closePicker);
  backdrop.addEventListener('click', closePicker);
  modal.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePicker();
    }
  });

  // Выбор монстра из списка
  listEl.addEventListener('click', function (event) {
    const button = event.target.closest('[data-monster-index]');
    if (!button || !listEl.contains(button)) return;

    const pool = listEl._monsters || [];
    const monster = pool[Number(button.dataset.monsterIndex)];
    if (!monster) return;

    const items = [];
    const troopList = monster.troops || [];
    for (let i = 0; i < troopList.length; i++) {
      const item = troopList[i];
      const troop = troops[item.troop];
      if (!troop) continue;
      items.push({
        name: troopList.length === 1
          ? monster.name
          : monster.name + ' · ' + troop.name,
        health: troop.health,
        quantity: item.quantity,
        strength: troop.strength,
        types: mergedTags(item, troop),
        strengthAgainst: mergedStrengthAgainst(item, troop)
      });
    }

    if (items.length && typeof enemyManager !== 'undefined' && enemyManager) {
      if (typeof enemyManager.clearEnemies === 'function') enemyManager.clearEnemies();
      if (typeof enemyManager.addEnemies === 'function') enemyManager.addEnemies(items);
    }

    closePicker();
  });

  // ─── Смена языка ────────────────────────────────────────────────────

  const previousLangChange = window.__onLangChange;
  window.__onLangChange = function () {
    if (typeof previousLangChange === 'function') previousLangChange();
    renderCategories();
    if (activeCategory && !modal.hidden) {
      categoryTitle(activeCategory);
      renderList();
    }
  };

  // ─── Инициализация ──────────────────────────────────────────────────
  ensureLoaded();

  // ─── Публичный API ──────────────────────────────────────────────────
  return {
    open: openCategory,
    close: closePicker
  };
})();