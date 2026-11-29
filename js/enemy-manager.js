const enemyManager = (() => {
  'use strict';

  // ─── Константы ──────────────────────────────────────────────────────
  const STORAGE_KEY = 'enemies';

  // Карта i18n-ключей для типов войск и рас
  const typeLabels = {
    melee: 'report.class.melee',
    ranged: 'report.class.ranged',
    mounted: 'report.class.mounted',
    flying: 'report.class.flying',
    engineers: 'cat.engineers',
    guardsmen: 'cat.guardsmen',
    specialist: 'cat.specialists',
    monsters: 'cat.monsters',
    mercenaries: 'merc.popTitle',
    humans: 'enemy.humans',
    beasts: 'type.beast',
    dragons: 'type.dragon',
    giants: 'type.giant',
    elementals: 'type.elemental',
    elves: 'type.elves',
    runic: 'type.runic',
    fortifications: 'enemy.fortifications',
    epicMonsters: 'enemy.epicMonsters'
  };

  // Список всех возможных ID типов
  const typeIds = Object.keys(typeLabels);

  // Типы, доступные для выбора вручную (всё, кроме runic)
  const manualTypeIds = [];
  for (let i = 0; i < typeIds.length; i++) {
    if (typeIds[i] !== 'runic') manualTypeIds.push(typeIds[i]);
  }

  // ─── DOM-ссылки ─────────────────────────────────────────────────────
  const form = document.getElementById('enemyForm');
  const formDetails = document.getElementById('enemyFormDetails');
  const typesEl = document.getElementById('enemyTypes');
  const typeFieldset = document.getElementById('enemyTypesFieldset');
  const bonusFields = document.getElementById('enemyBonusFields');
  const bonusDetails = document.getElementById('enemyBonuses');
  const nameInput = document.getElementById('enemyName');
  const healthInput = document.getElementById('enemyHealth');
  const quantityInput = document.getElementById('enemyQuantity');
  const strengthInput = document.getElementById('enemyStrength');
  const errorEl = document.getElementById('enemyError');
  const submit = document.getElementById('enemySubmit');
  const cancel = document.getElementById('enemyCancel');
  const list = document.getElementById('enemyList');
  const empty = document.getElementById('enemyEmpty');
  const count = document.getElementById('enemyCount');

  // Без обязательных элементов модуль не инициализируется
  if (!form || !typesEl || !typeFieldset || !bonusFields || !bonusDetails || !nameInput ||
      !healthInput || !quantityInput || !strengthInput || !errorEl || !submit || !cancel ||
      !list || !empty || !count) return null;

  if (formDetails) formDetails.open = false;

  // ─── Состояние ──────────────────────────────────────────────────────
  const escape = I18N.escapeHtml;
  const selected = new Set();   // ID выбранных типов в форме
  let enemies = [];              // список сохранённых противников
  let nextId = 1;                // следующий свободный ID
  let editingId = null;          // ID редактируемого противника или null
  let errorKey = null;           // i18n-ключ текущей ошибки

  // ─── Утилиты ────────────────────────────────────────────────────────

  /**
   * Парсит десятичное число с поддержкой запятой, экспоненты и знака.
   * Возвращает null для пустой строки, NaN для некорректного ввода.
   * @param {*} value
   * @param {boolean} allowNegative
   * @returns {number|null|NaN}
   */
  function decimal(value, allowNegative) {
    const text = String(value).trim();
    if (!text) return null;
    const pattern = allowNegative
      ? /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i
      : /^\+?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i;
    if (!pattern.test(text)) return NaN;
    const number = Number(text.replace(',', '.'));
    return Number.isFinite(number) ? number : NaN;
  }

  /**
   * Парсит положительное целое количество.
   * Возвращает null для пустой строки, NaN для некорректного ввода.
   * @param {*} value
   * @returns {number|null|NaN}
   */
  function quantity(value) {
    const text = String(value).trim();
    if (!text) return null;
    if (!/^\d+$/.test(text)) return NaN;
    const number = Number(text);
    return Number.isSafeInteger(number) && number > 0 ? number : NaN;
  }

  /**
   * Возвращает локализованное название типа.
   * @param {string} id
   * @returns {string}
   */
  function label(id) {
    return I18N.t(typeLabels[id]);
  }

  /**
   * Возвращает имя противника или дефолтное «Enemy N».
   * @param {object} enemy
   * @param {number} index
   * @returns {string}
   */
  function displayName(enemy, index) {
    return enemy.name || I18N.t('enemy.defaultName', { n: index + 1 });
  }

  // ─── Сохранение / загрузка ──────────────────────────────────────────

  /** Сохраняет состояние в Storage и оповещает слушателей. */
  function save() {
    try {
      StorageManager.save(STORAGE_KEY, { nextId: nextId, enemies: enemies });
    } catch (e) { /* игнорируем ошибки хранилища */ }
    document.dispatchEvent(new Event('enemychange'));
  }

  /** Загружает состояние из Storage с полной валидацией записей. */
  function load() {
    try {
      const state = StorageManager.load(STORAGE_KEY);
      if (!state || !Array.isArray(state.enemies)) return;

      const used = new Set();
      for (let i = 0; i < state.enemies.length; i++) {
        const item = state.enemies[i];

        // Базовая валидация
        if (!item || !Number.isSafeInteger(item.id) || item.id < 1 || used.has(item.id) ||
            typeof item.health !== 'number' || !Number.isFinite(item.health) || item.health <= 0 ||
            !Array.isArray(item.types)) continue;

        // Отфильтровать типы: только известные, без дублей
        const types = [];
        const seenTypes = new Set();
        for (let j = 0; j < item.types.length; j++) {
          const tid = item.types[j];
          if (typeIds.indexOf(tid) !== -1 && !seenTypes.has(tid)) {
            seenTypes.add(tid);
            types.push(tid);
          }
        }
        if (!types.length) continue;

        // Собрать бонусы против известных типов
        const strengthAgainst = {};
        for (let j = 0; j < typeIds.length; j++) {
          const tid = typeIds[j];
          if (item.strengthAgainst && typeof item.strengthAgainst[tid] === 'number' &&
              Number.isFinite(item.strengthAgainst[tid])) {
            strengthAgainst[tid] = item.strengthAgainst[tid];
          }
        }

        enemies.push({
          id: item.id,
          name: typeof item.name === 'string' ? item.name.slice(0, 120) : '',
          health: item.health,
          quantity: Number.isSafeInteger(item.quantity) && item.quantity > 0 ? item.quantity : null,
          strength: typeof item.strength === 'number' && Number.isFinite(item.strength) && item.strength >= 0
            ? item.strength : null,
          types: types,
          strengthAgainst: strengthAgainst
        });
        used.add(item.id);
      }

      // Вычислить следующий свободный ID
      let highestId = 0;
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].id > highestId) highestId = enemies[i].id;
      }
      nextId = Math.max(highestId + 1, Number.isSafeInteger(state.nextId) ? state.nextId : 1);
    } catch (e) { /* игнорируем ошибки чтения */ }
  }

  // ─── Форма ──────────────────────────────────────────────────────────

  /** Строит HTML кнопок типов и полей бонусов. */
  function buildFields() {
    let buttonsHtml = '';
    for (let i = 0; i < manualTypeIds.length; i++) {
      const id = manualTypeIds[i];
      buttonsHtml +=
        '<button type="button" class="enemy-type" data-enemy-type="' + id + '" aria-pressed="false">' +
          '<span data-i18n="' + typeLabels[id] + '">' + escape(label(id)) + '</span>' +
        '</button>';
    }
    typesEl.innerHTML = buttonsHtml;

    let bonusHtml = '';
    for (let i = 0; i < manualTypeIds.length; i++) {
      const id = manualTypeIds[i];
      bonusHtml +=
        '<label class="enemy-field" for="enemy-bonus-' + id + '">' +
          '<span data-i18n="' + typeLabels[id] + '">' + escape(label(id)) + '</span>' +
          '<span class="enemy-bonus-input">' +
            '<input id="enemy-bonus-' + id + '" data-enemy-bonus="' + id + '" type="text"' +
              ' inputmode="decimal" autocomplete="off" placeholder="0">' +
            '<span aria-hidden="true">%</span>' +
          '</span>' +
        '</label>';
    }
    bonusFields.innerHTML = bonusHtml;
  }

  /** Обновляет состояние aria-pressed на кнопках типов. */
  function updateTypes() {
    const buttons = typesEl.querySelectorAll('[data-enemy-type]');
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-pressed', String(selected.has(buttons[i].dataset.enemyType)));
    }
  }

  /** Очищает текущую ошибку формы и снимает aria-invalid. */
  function clearError() {
    errorKey = null;
    errorEl.hidden = true;
    errorEl.textContent = '';
    const invalidEls = form.querySelectorAll('[aria-invalid]');
    for (let i = 0; i < invalidEls.length; i++) {
      invalidEls[i].removeAttribute('aria-invalid');
    }
  }

  /**
   * Показывает ошибку валидации и фокусирует проблемный элемент.
   * @param {string} key — i18n-ключ
   * @param {HTMLElement} element
   */
  function invalid(key, element) {
    errorKey = key;
    errorEl.textContent = I18N.t(key);
    errorEl.hidden = false;
    element.setAttribute('aria-invalid', 'true');
    if (bonusFields.contains(element)) bonusDetails.open = true;
    element.focus();
  }

  /** Полностью сбрасывает форму и выходит из режима редактирования. */
  function resetForm() {
    form.reset();
    selected.clear();
    updateTypes();
    editingId = null;
    bonusDetails.open = false;
    submit.dataset.i18n = 'enemy.add';
    submit.textContent = I18N.t('enemy.add');
    cancel.hidden = true;
    clearError();
  }

  /**
   * Заполняет форму данными противника для редактирования.
   * @param {object} enemy
   */
  function edit(enemy) {
    resetForm();
    if (formDetails) formDetails.open = true;

    editingId = enemy.id;
    nameInput.value = enemy.name;
    healthInput.value = String(enemy.health);
    quantityInput.value = enemy.quantity === null ? '' : String(enemy.quantity);
    strengthInput.value = enemy.strength === null ? '' : String(enemy.strength);

    // Отметить типы
    for (let i = 0; i < enemy.types.length; i++) {
      selected.add(enemy.types[i]);
    }
    updateTypes();

    // Заполнить бонусы
    const bonusKeys = Object.keys(enemy.strengthAgainst);
    for (let i = 0; i < bonusKeys.length; i++) {
      const id = bonusKeys[i];
      const input = document.getElementById('enemy-bonus-' + id);
      if (input) input.value = String(enemy.strengthAgainst[id]);
    }
    bonusDetails.open = bonusKeys.length > 0;

    submit.dataset.i18n = 'enemy.save';
    submit.textContent = I18N.t('enemy.save');
    cancel.hidden = false;
    nameInput.focus();
  }

  // ─── Рендер списка ──────────────────────────────────────────────────

  /** Перерисовывает список сохранённых противников и счётчик. */
  function renderList() {
    count.textContent = I18N.t('enemy.count', { n: enemies.length });
    empty.hidden = enemies.length > 0;

    let html = '';
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      const name = displayName(enemy, i);

      // Собрать строку бонусов
      const bonusParts = [];
      for (let j = 0; j < typeIds.length; j++) {
        const id = typeIds[j];
        if (Object.prototype.hasOwnProperty.call(enemy.strengthAgainst, id)) {
          bonusParts.push(escape(label(id)) + ': ' + escape(enemy.strengthAgainst[id]) + '%');
        }
      }
      const bonuses = bonusParts.join(', ');

      // Количество: число или ∞
      const quantityText = enemy.quantity === null
        ? '<span aria-label="' + escape(I18N.t('enemy.unlimited')) + '">∞</span>'
        : escape(enemy.quantity);

      html +=
        '<li class="enemy-item">' +
          '<div class="enemy-item-header">' +
            '<h4>' + escape(name) + '</h4>' +
            '<div class="enemy-item-actions">' +
              '<button type="button" class="enemy-button" data-enemy-edit="' + enemy.id + '"' +
                ' aria-label="' + escape(I18N.t('enemy.editAria', { name: name })) + '">' +
                escape(I18N.t('enemy.edit')) +
              '</button>' +
              '<button type="button" class="enemy-button" data-enemy-delete="' + enemy.id + '"' +
                ' aria-label="' + escape(I18N.t('enemy.deleteAria', { name: name })) + '">' +
                escape(I18N.t('enemy.delete')) +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="enemy-item-stats">' +
            '<span>' + escape(I18N.t('enemy.quantityLabel')) + ': <strong>' + quantityText + '</strong></span>' +
            (enemy.strength === null
              ? ''
              : '<span>' + escape(I18N.t('report.strength')) + ': <strong>' + escape(enemy.strength) + '</strong></span>') +
            '<span>' + escape(I18N.t('report.health')) + ': <strong>' + escape(enemy.health) + '</strong></span>' +
          '</div>' +
          '<div class="enemy-item-types">';

      for (let j = 0; j < enemy.types.length; j++) {
        html += '<span>' + escape(label(enemy.types[j])) + '</span>';
      }
      html += '</div>';

      if (bonuses) {
        html += '<p class="enemy-item-bonuses">' +
          escape(I18N.t('enemy.bonusLabel')) + ': ' + bonuses +
          '</p>';
      }

      html += '</li>';
    }
    list.innerHTML = html;
  }

  // ─── Обработчики формы ──────────────────────────────────────────────

  // Клик по кнопке типа
  typesEl.addEventListener('click', function (event) {
    const button = event.target.closest('[data-enemy-type]');
    if (!button || !typesEl.contains(button)) return;
    const id = button.dataset.enemyType;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    updateTypes();
    clearError();
  });

  // Любой ввод — очищаем ошибку
  form.addEventListener('input', clearError);

  // Отправка формы
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearError();

    // Валидация здоровья
    const health = decimal(healthInput.value, false);
    if (health === null || !Number.isFinite(health) || health <= 0) {
      invalid('enemy.invalidHealth', healthInput);
      return;
    }

    // Валидация количества
    const amount = quantity(quantityInput.value);
    if (amount !== null && !Number.isFinite(amount)) {
      invalid('enemy.invalidQuantity', quantityInput);
      return;
    }

    // Валидация силы
    const strength = decimal(strengthInput.value, false);
    if (strength !== null && (!Number.isFinite(strength) || strength < 0)) {
      invalid('enemy.invalidStrength', strengthInput);
      return;
    }

    // Хотя бы один тип
    if (!selected.size) {
      invalid('enemy.invalidTypes', typesEl.querySelector('button'));
      typeFieldset.setAttribute('aria-invalid', 'true');
      return;
    }

    // Бонусы
    const strengthAgainst = {};
    const bonusInputs = bonusFields.querySelectorAll('[data-enemy-bonus]');
    for (let i = 0; i < bonusInputs.length; i++) {
      const input = bonusInputs[i];
      const value = decimal(input.value, true);
      if (value !== null && !Number.isFinite(value)) {
        invalid('enemy.invalidBonus', input);
        return;
      }
      if (value !== null) strengthAgainst[input.dataset.enemyBonus] = value;
    }

    // Собрать объект
    const types = [];
    for (let i = 0; i < typeIds.length; i++) {
      if (selected.has(typeIds[i])) types.push(typeIds[i]);
    }

    const enemy = {
      id: editingId === null ? nextId++ : editingId,
      name: nameInput.value.trim(),
      health: health,
      quantity: amount,
      strength: strength,
      types: types,
      strengthAgainst: strengthAgainst
    };

    if (editingId === null) {
      enemies.push(enemy);
    } else {
      let replaced = false;
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].id === editingId) {
          enemies[i] = enemy;
          replaced = true;
          break;
        }
      }
      if (!replaced) return;
    }

    save();
    resetForm();
    renderList();
  });

  // Отмена редактирования
  cancel.addEventListener('click', resetForm);

  // Делегирование кликов по списку: edit / delete
  list.addEventListener('click', function (event) {
    const editButton = event.target.closest('[data-enemy-edit]');
    const deleteButton = event.target.closest('[data-enemy-delete]');

    if (editButton && list.contains(editButton)) {
      const id = Number(editButton.dataset.enemyEdit);
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].id === id) {
          edit(enemies[i]);
          break;
        }
      }
    } else if (deleteButton && list.contains(deleteButton)) {
      const id = Number(deleteButton.dataset.enemyDelete);
      const remaining = [];
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].id !== id) remaining.push(enemies[i]);
      }
      enemies = remaining;
      if (editingId === id) resetForm();
      save();
      renderList();
    }
  });

  // ─── Смена языка ────────────────────────────────────────────────────

  const previousLangChange = window.__onLangChange;
  window.__onLangChange = function () {
    if (typeof previousLangChange === 'function') previousLangChange();
    if (errorKey) errorEl.textContent = I18N.t(errorKey);
    renderList();
  };

  // ─── Инициализация ──────────────────────────────────────────────────

  buildFields();
  load();
  renderList();
  document.addEventListener('DOMContentLoaded', renderList);

  // ─── Публичный API ──────────────────────────────────────────────────

  /** Полностью очищает список противников и сбрасывает ID. */
  function clearEnemies() {
    enemies = [];
    nextId = 1;
    save();
    renderList();
  }

  /**
   * Добавляет несколько противников из внешнего источника.
   * Возвращает количество реально добавленных.
   * @param {object[]} items
   * @returns {number}
   */
  function addEnemies(items) {
    let added = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || typeof item !== 'object') continue;

      // Валидация здоровья
      const health = Number(item.health);
      if (!Number.isFinite(health) || health <= 0) continue;

      // Отфильтровать типы
      const types = [];
      const seenTypes = new Set();
      const itemTypes = item.types || [];
      for (let j = 0; j < itemTypes.length; j++) {
        const tid = itemTypes[j];
        if (typeIds.indexOf(tid) !== -1 && !seenTypes.has(tid)) {
          seenTypes.add(tid);
          types.push(tid);
        }
      }
      if (!types.length) continue;

      // Парсинг чисел
      const amount = Number(item.quantity);
      const strength = Number(item.strength);

      // Сборка бонусов
      const strengthAgainst = {};
      for (let j = 0; j < typeIds.length; j++) {
        const id = typeIds[j];
        const value = Number(item.strengthAgainst && item.strengthAgainst[id]);
        if (Number.isFinite(value)) strengthAgainst[id] = value;
      }

      enemies.push({
        id: nextId++,
        name: String(item.name || '').trim().slice(0, 120),
        health: health,
        quantity: Number.isSafeInteger(amount) && amount > 0 ? amount : null,
        strength: Number.isFinite(strength) && strength >= 0 ? strength : null,
        types: types,
        strengthAgainst: strengthAgainst
      });
      added++;
    }

    if (added > 0) {
      save();
      renderList();
    }
    return added;
  }

  return {
    addEnemies: addEnemies,
    clearEnemies: clearEnemies,
    getEnemies: function () {
      const result = [];
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        result.push({
          id: e.id,
          name: e.name,
          health: e.health,
          quantity: e.quantity,
          strength: e.strength,
          types: Array.from(e.types),
          strengthAgainst: Object.assign({}, e.strengthAgainst)
        });
      }
      return result;
    }
  };
})();