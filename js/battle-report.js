const battleReport = (() => {
  'use strict';

  // ─── Константы ──────────────────────────────────────────────────────
  const STORAGE_KEY = 'battleReport';

  // i18n-ключи для заголовков групп
  const groupLabels = {
    guardsmen: 'cat.guardsmen',
    specialist: 'cat.specialists',
    engineers: 'cat.engineers',
    monsters: 'cat.monsters',
    mercenaries: 'merc.popTitle'
  };

  // Порядок групп в списке
  const groupOrder = Object.keys(groupLabels);

  // Иконки групп
  const groupIcons = {
    guardsmen: 'shield',
    specialist: 'dropper_eye',
    engineers: 'settings',
    monsters: 'japanese_curry',
    mercenaries: 'skull'
  };

  // Поля, редактируемые для каждой записи
  const fields = ['health', 'strength'];

  // ─── DOM-ссылки ─────────────────────────────────────────────────────
  const card = document.getElementById('battleReportCard');
  const list = document.getElementById('battleReportList');
  const empty = document.getElementById('battleReportEmpty');
  const count = document.getElementById('battleReportCount');
  const toggle = document.getElementById('battleReportToggle');
  const content = document.getElementById('battleReportContent');

  // Без обязательных элементов модуль не инициализируется
  if (!card || !list || !empty || !count || !toggle || !content) return null;

  // ─── Предвычисленные множества ключей ───────────────────────────────

  // Все известные ключи записей
  const knownKeys = new Set();
  for (let i = 0; i < battleReportData.length; i++) {
    knownKeys.add(battleReportData[i].key);
  }

  // Ключи записей с классом (для маппинга legacy-формата)
  const classKeys = new Set();
  for (let i = 0; i < battleReportData.length; i++) {
    if (battleReportData[i].classKey) classKeys.add(battleReportData[i].key);
  }

  // ─── Состояние ──────────────────────────────────────────────────────
  // values: { [key: string]: { health?: string, strength?: string } }
  const values = Object.create(null);

  // ─── Утилиты ────────────────────────────────────────────────────────

  /**
   * Проверяет, что значение — допустимое число (или пустая строка).
   * @param {*} value
   * @returns {boolean}
   */
  function validValue(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return false;
    const text = String(value).trim();
    if (text === '') return true;
    if (!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text)) return false;
    return Number.isFinite(Number(text.replace(',', '.')));
  }

  /** Сохраняет values + состояние раскрытия и оповещает слушателей. */
  function save() {
    try {
      StorageManager.save(STORAGE_KEY, {
        values: values,
        expanded: !content.hidden
      });
    } catch (e) { /* игнорируем ошибки хранилища */ }
    document.dispatchEvent(new Event('battlereportchange'));
  }

  /**
   * Нормализует сохранённый ключ к актуальному формату.
   * Для старых трёхчастных ключей возвращает двухчастный префикс,
   * если такой известен. Возвращает null, если ключ не распознан.
   * @param {string} key
   * @returns {string|null}
   */
  function storedKey(key) {
    if (knownKeys.has(key)) return key;
    if (typeof key !== 'string') return null;
    const parts = key.split(':');
    const currentKey = parts.slice(0, 2).join(':');
    return parts.length === 3 && classKeys.has(currentKey) ? currentKey : null;
  }

  /** Загружает сохранённые значения с миграцией старых форматов. */
  function load() {
    try {
      const state = StorageManager.load(STORAGE_KEY);
      if (!state || typeof state !== 'object') return;

      setExpanded(state.expanded !== false);
      if (!state.values || typeof state.values !== 'object') return;

      // Сначала обрабатываем ключи, известные в текущей версии,
      // чтобы legacy-значения не перебили актуальные.
      const entries = Object.entries(state.values);
      entries.sort(function (a, b) {
        return Number(knownKeys.has(b[0])) - Number(knownKeys.has(a[0]));
      });

      for (let i = 0; i < entries.length; i++) {
        const savedKey = entries[i][0];
        const bonuses = entries[i][1];
        const key = storedKey(savedKey);
        if (!key || !bonuses || typeof bonuses !== 'object') continue;
        if (!values[key]) values[key] = {};

        for (let f = 0; f < fields.length; f++) {
          const field = fields[f];
          if (!validValue(bonuses[field])) continue;
          const value = String(bonuses[field]);

          // Первое непустое значение для поля побеждает
          const alreadySet = field in values[key];
          const allowOverwrite = !Object.prototype.hasOwnProperty.call(state.values, key) &&
            values[key][field] === '' && value.trim() !== '';

          if (!alreadySet || allowOverwrite) {
            values[key][field] = value;
          }
        }
      }

      // Миграция: перенос legacyKey → актуальный key
      for (let i = 0; i < battleReportData.length; i++) {
        const entry = battleReportData[i];
        if (!entry.legacyKey) continue;
        if (Object.prototype.hasOwnProperty.call(state.values, entry.key)) continue;
        const previous = values[entry.legacyKey];
        if (previous && !values[entry.key]) {
          values[entry.key] = Object.assign({}, previous);
        }
      }
    } catch (e) { /* игнорируем ошибки чтения */ }
  }

  // ─── Выбор записей ──────────────────────────────────────────────────

  /**
   * Возвращает список записей battleReportData, соответствующих
   * выбранным войскам и наёмникам, отсортированный по группе.
   * @returns {object[]}
   */
  function selectedTypes() {
    const selectedTroops = new Set(troopPicker.getSelected());
    const selectedMercenaries = mercenaryPicker
      ? new Set(mercenaryPicker.getSelected())
      : new Set();

    const seen = new Set();
    const result = [];
    for (let i = 0; i < battleReportData.length; i++) {
      const entry = battleReportData[i];
      const set = entry.selection === 'troops' ? selectedTroops : selectedMercenaries;
      if (set.has(entry.id) && !seen.has(entry.key)) {
        seen.add(entry.key);
        result.push(entry);
      }
    }

    // Сортировка по порядку групп
    result.sort(function (a, b) {
      return groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group);
    });

    return result;
  }

  /**
   * Возвращает локализованную подпись записи.
   * @param {object} entry
   * @returns {string}
   */
  function typeLabel(entry) {
    const group = I18N.t(groupLabels[entry.group]);
    const prefix = entry.selection === 'mercenaries' && entry.group !== 'mercenaries'
      ? I18N.t('merc.popTitle') + ' · ' + group
      : group;

    if (entry.nameKey) {
      const dict = I18N.STRINGS[I18N.lang] || {};
      return prefix + ' · ' + (dict[entry.nameKey] || entry.name);
    }
    return prefix + ' · ' + I18N.t(entry.classKey);
  }

  // ─── Рендер ─────────────────────────────────────────────────────────

  /**
   * Строит HTML одного поля (input + error).
   * @param {object} entry
   * @param {string} field
   * @param {string} label
   * @returns {string}
   */
  function fieldHtml(entry, field, label) {
    const value = (values[entry.key] && values[entry.key][field]) || '';
    const id = 'report-' + entry.key.replace(/:/g, '-') + '-' + field;
    const fieldLabel = I18N.t('report.' + field);
    const ariaLabel = fieldLabel + ': ' + label + ' (%)';

    return '<label class="battle-report-field" for="' + id + '">' +
      '<span>' + I18N.escapeHtml(fieldLabel) + '</span>' +
      '<span class="battle-report-input-wrap">' +
        '<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"' +
          ' id="' + id + '" name="' + I18N.escapeHtml(entry.key) + ':' + field + '"' +
          ' data-report-key="' + I18N.escapeHtml(entry.key) + '" data-report-field="' + field + '"' +
          ' aria-label="' + I18N.escapeHtml(ariaLabel) + '"' +
          ' aria-describedby="' + id + '-error" placeholder="0"' +
          ' value="' + I18N.escapeHtml(value) + '">' +
        '<span class="battle-report-unit" aria-hidden="true">%</span>' +
      '</span>' +
      '<span class="battle-report-error" id="' + id + '-error" hidden>' +
        I18N.escapeHtml(I18N.t('report.invalid')) +
      '</span>' +
    '</label>';
  }

  /** Перерисовывает список полей по выбранным типам. */
  function render() {
    const types = selectedTypes();
    count.textContent = I18N.t('report.count', { n: types.length });
    empty.hidden = types.length > 0;
    list.hidden = types.length === 0;

    let html = '';
    for (let g = 0; g < groupOrder.length; g++) {
      const group = groupOrder[g];

      // Отбираем записи этой группы
      const entries = [];
      for (let i = 0; i < types.length; i++) {
        const entry = types[i];
        if (group === 'mercenaries') {
          if (entry.selection === 'mercenaries') entries.push(entry);
        } else if (entry.selection === 'troops' && entry.group === group) {
          entries.push(entry);
        }
      }
      if (!entries.length) continue;

      // Строим элементы группы
      let itemsHtml = '';
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const label = typeLabel(entry);
        const mercenaryIcon = entry.selection === 'mercenaries' && entry.group !== 'mercenaries'
          ? '<span class="battle-report-type-icon battle-report-mercenary-icon material-symbols-outlined" aria-hidden="true">skull</span>'
          : '';

        let fieldsHtml = '';
        for (let f = 0; f < fields.length; f++) {
          fieldsHtml += fieldHtml(entry, fields[f], label);
        }

        const groupIconClass = entry.group === 'monsters'
          ? 'battle-report-type-icon battle-report-type-icon-monsters material-symbols-outlined'
          : 'battle-report-type-icon material-symbols-outlined';

        itemsHtml +=
          '<div class="battle-report-type" data-report-key="' + I18N.escapeHtml(entry.key) + '">' +
            '<div class="battle-report-type-summary">' +
              '<span class="battle-report-type-icons" aria-hidden="true">' +
                '<span class="' + groupIconClass + '">' + groupIcons[entry.group] + '</span>' +
                mercenaryIcon +
              '</span>' +
              '<h3>' + I18N.escapeHtml(label) + '</h3>' +
            '</div>' +
            '<div class="battle-report-fields">' + fieldsHtml + '</div>' +
          '</div>';
      }

      html +=
        '<div class="battle-report-group" data-report-group="' + group + '">' +
          itemsHtml +
        '</div>';
    }
    list.innerHTML = html;
  }

  // ─── Обработчик ввода в полях ───────────────────────────────────────

  list.addEventListener('input', function (event) {
    const input = event.target;
    const key = input.dataset.reportKey;
    const field = input.dataset.reportField;
    if (!knownKeys.has(key) || fields.indexOf(field) === -1) return;

    const valid = validValue(input.value);
    input.setCustomValidity(valid ? '' : I18N.t('report.invalid'));
    input.setAttribute('aria-invalid', String(!valid));
    const errorEl = document.getElementById(input.id + '-error');
    if (errorEl) errorEl.hidden = valid;
    if (!valid) return;

    if (!values[key]) values[key] = {};
    values[key][field] = input.value.trim();
    save();
  });

  // ─── Раскрытие/сворачивание ─────────────────────────────────────────

  /**
   * Устанавливает состояние раскрытия карточки.
   * @param {boolean} expanded
   */
  function setExpanded(expanded) {
    content.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    card.classList.toggle('is-collapsed', !expanded);
  }

  toggle.addEventListener('click', function () {
    setExpanded(content.hidden);
    save();
  });

  // ─── Help-панель ────────────────────────────────────────────────────
  const help = document.getElementById('battleReportHelp');
  const helpTrigger = document.getElementById('battleReportHelpTrigger');
  const helpPreview = document.getElementById('battleReportHelpPreview');
  const helpClose = document.getElementById('battleReportHelpClose');
  let refreshHelpPosition = null;

  if (help && helpTrigger && helpPreview && helpClose) {
    const HELP_ANCHOR_MIN_WIDTH = 641;
    let helpPinned = false;
    let helpHovered = false;

    /** Позиционирует help-превью рядом с триггером. */
    function positionHelpPreview() {
      const rect = helpTrigger.getBoundingClientRect();
      const pad = 12;
      const width = helpPreview.offsetWidth;
      const height = helpPreview.offsetHeight;

      let left = rect.right - width;
      if (left < pad) left = pad;
      if (left + width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - width - pad);
      }

      let top = rect.bottom;
      if (top + height > window.innerHeight - pad) top = rect.top - height;
      if (top < pad) top = pad;
      if (top + height > window.innerHeight - pad) {
        top = Math.max(pad, window.innerHeight - height - pad);
      }

      helpPreview.style.left = left + 'px';
      helpPreview.style.top = top + 'px';
    }

    /** Синхронизирует видимость help-панели с её флагами. */
    function updateHelp() {
      const open = helpPinned || helpHovered;
      helpPreview.hidden = !open;
      helpTrigger.setAttribute('aria-expanded', String(open));

      if (!open) {
        helpPreview.classList.remove('is-anchored');
        helpPreview.style.left = '';
        helpPreview.style.top = '';
        return;
      }

      if (window.innerWidth >= HELP_ANCHOR_MIN_WIDTH) {
        helpPreview.classList.add('is-anchored');
        positionHelpPreview();
      } else {
        helpPreview.classList.remove('is-anchored');
        helpPreview.style.left = '';
        helpPreview.style.top = '';
      }
    }

    refreshHelpPosition = function () {
      if (!helpPreview.hidden) updateHelp();
    };

    window.addEventListener('resize', refreshHelpPosition);
    const helpImages = helpPreview.querySelectorAll('img');
    for (let i = 0; i < helpImages.length; i++) {
      helpImages[i].addEventListener('load', refreshHelpPosition);
    }

    /** Закрывает help и опционально возвращает фокус на триггер. */
    function closeHelp(restoreFocus) {
      helpPinned = false;
      helpHovered = false;
      updateHelp();
      if (restoreFocus) helpTrigger.focus();
    }

    help.addEventListener('pointerenter', function (event) {
      if (event.pointerType !== 'mouse') return;
      helpHovered = true;
      updateHelp();
    });

    help.addEventListener('pointerleave', function (event) {
      if (event.pointerType !== 'mouse') return;
      helpHovered = false;
      updateHelp();
    });

    helpTrigger.addEventListener('click', function () {
      if (helpPinned) closeHelp();
      else {
        helpPinned = true;
        updateHelp();
      }
    });

    helpClose.addEventListener('click', function () { closeHelp(true); });

    document.addEventListener('pointerdown', function (event) {
      if (!helpPreview.hidden && !help.contains(event.target)) closeHelp();
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !helpPreview.hidden) {
        event.preventDefault();
        closeHelp(true);
      }
    });

    help.addEventListener('focusout', function (event) {
      if (event.relatedTarget && !help.contains(event.relatedTarget)) closeHelp();
    });
  }

  // ─── Подписки ───────────────────────────────────────────────────────

  document.addEventListener('armyselectionchange', render);
  document.addEventListener('DOMContentLoaded', render);

  const previousLangChange = window.__onLangChange;
  window.__onLangChange = function () {
    if (typeof previousLangChange === 'function') previousLangChange();
    render();
    if (refreshHelpPosition) refreshHelpPosition();
  };

  // ─── Инициализация ──────────────────────────────────────────────────
  load();
  render();

  // ─── Публичный API ──────────────────────────────────────────────────
  return {
    /**
     * Возвращает числовые бонусы health/strength для записи.
     * @param {string} id
     * @param {string} [selection='troops']
     * @returns {{health: number, strength: number}}
     */
    getBonuses: function (id, selection) {
      if (selection === undefined) selection = 'troops';

      // Ищем запись по id и selection
      let entry = null;
      for (let i = 0; i < battleReportData.length; i++) {
        const item = battleReportData[i];
        if (item.id === id && item.selection === selection) {
          entry = item;
          break;
        }
      }

      const bonuses = (entry && values[entry.key]) || {};
      const result = {};
      for (let i = 0; i < fields.length; i++) {
        const field = fields[i];
        result[field] = Number(String(bonuses[field] || '').replace(',', '.'));
      }
      return result;
    }
  };
})();