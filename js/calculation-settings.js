const calculationSettings = (() => {
  'use strict';

  // ─── Константы ──────────────────────────────────────────────────────
  const STORAGE_KEY = 'calculationSettings';

  // i18n-ключи для режимов расчёта
  const modeLabels = {
    maxDamage: 'settings.maxDamage',
    doctorStrange: 'settings.doctorStrange',
    damagePerSilver: 'settings.damagePerSilver'
  };

  // ─── DOM-ссылки ─────────────────────────────────────────────────────
  const section = document.querySelector('.calculation-settings');
  const mode = document.getElementById('calculationMode');
  const modeValue = document.getElementById('calculationModeValue');
  if (!section || !mode || !modeValue) return null;

  // Преобразуем NodeList в обычные массивы для удобства обхода
  const fields = [];
  const rawFields = section.querySelectorAll('[data-setting]');
  for (let i = 0; i < rawFields.length; i++) fields.push(rawFields[i]);

  const options = [];
  const rawOptions = mode.querySelectorAll('input[name="calculationMode"]');
  for (let i = 0; i < rawOptions.length; i++) options.push(rawOptions[i]);

  const trigger = mode.querySelector('summary');

  // ─── Утилиты ────────────────────────────────────────────────────────

  /**
   * Парсит строку как неотрицательное целое число.
   * Возвращает null, если строка не является валидным целым.
   * @param {string} value
   * @returns {number|null}
   */
  function parseValue(value) {
    if (!/^\d+$/.test(value)) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
  }

  /**
   * Обновляет aria-invalid у поля и видимость связанной ошибки.
   * @param {HTMLInputElement} input
   */
  function updateValidity(input) {
    const valid = parseValue(input.value) !== null;
    const error = document.getElementById(input.getAttribute('aria-describedby'));
    input.setAttribute('aria-invalid', String(!valid));
    if (error) error.hidden = valid;
  }

  /**
   * Возвращает value выбранного и не-disabled режима с известной меткой.
   * @returns {string|null}
   */
  function selectedMode() {
    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      if (option.checked && !option.disabled && modeLabels[option.value]) {
        return option.value;
      }
    }
    return null;
  }

  /** Обновляет текст текущего режима в сводке дропдауна. */
  function updateModeLabel() {
    const key = modeLabels[selectedMode()];
    if (!key) {
      delete modeValue.dataset.i18n;
      modeValue.textContent = '—';
      return;
    }
    modeValue.dataset.i18n = key;
    modeValue.textContent = I18N.t(key);
  }

  /**
   * Синхронизирует disabled-состояние опций с классом .is-locked на контейнере.
   * Если выбранный режим пропал — выбирает первый доступный.
   * Возвращает true, если выбранный режим изменился.
   * @returns {boolean}
   */
  function syncLocks() {
    const previous = selectedMode();

    // Синхронизируем disabled с классом на контейнере
    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      option.disabled = option.closest('.calculation-mode-option').classList.contains('is-locked');
    }

    // Если ничего не выбрано — выбираем первый доступный
    if (!selectedMode()) {
      let picked = false;
      for (let i = 0; i < options.length; i++) {
        if (!options[i].disabled) {
          options[i].checked = true;
          picked = true;
          break;
        }
      }
      // Если все заблокированы — снимаем выделение со всех
      if (!picked) {
        for (let i = 0; i < options.length; i++) options[i].checked = false;
      }
    }

    updateModeLabel();
    return previous !== selectedMode();
  }

  /**
   * Собирает объект текущих настроек: числа по data-setting + mode.
   * @returns {object}
   */
  function getSettings() {
    const settings = {};
    for (let i = 0; i < fields.length; i++) {
      const input = fields[i];
      settings[input.dataset.setting] = parseValue(input.value);
    }
    settings.mode = selectedMode();
    return settings;
  }

  /** Сохраняет значения и режим в Storage, оповещает слушателей. */
  function save() {
    const values = {};
    for (let i = 0; i < fields.length; i++) {
      const input = fields[i];
      values[input.dataset.setting] = input.value;
    }
    try {
      StorageManager.save(STORAGE_KEY, { values: values, mode: selectedMode() });
    } catch (e) { /* игнорируем ошибки хранилища */ }
    document.dispatchEvent(new CustomEvent('calculationsettingschange', { detail: getSettings() }));
  }

  /** Загружает сохранённые значения и режим из Storage. */
  function load() {
    try {
      const state = StorageManager.load(STORAGE_KEY);
      if (!state || typeof state !== 'object') return;

      // Восстановить значения полей
      if (state.values && typeof state.values === 'object') {
        for (let i = 0; i < fields.length; i++) {
          const input = fields[i];
          const saved = state.values[input.dataset.setting];
          if (typeof saved === 'string' || typeof saved === 'number') {
            input.value = String(saved);
          }
        }
      }

      // Восстановить режим (с поддержкой legacy-значения guaranteedVictory)
      const savedMode = state.mode === 'guaranteedVictory' ? 'doctorStrange' : state.mode;
      for (let i = 0; i < options.length; i++) {
        const option = options[i];
        if (option.value === savedMode && !option.disabled) {
          option.checked = true;
          break;
        }
      }
    } catch (e) { /* игнорируем ошибки чтения */ }
  }

  // ─── Обработчики полей ──────────────────────────────────────────────

  // Валидация и сохранение при каждом вводе
  for (let i = 0; i < fields.length; i++) {
    fields[i].addEventListener('input', function () {
      updateValidity(this);
      save();
    });
  }

  // ─── Обработчики дропдауна режима ───────────────────────────────────

  // Клик по уже выбранной опции — закрыть дропдаун и вернуть фокус
  mode.addEventListener('click', function (event) {
    const target = event.target;
    if (options.indexOf(target) !== -1 && modeValue.dataset.i18n === modeLabels[target.value]) {
      mode.open = false;
      trigger.focus();
    }
  });

  // Смена режима
  mode.addEventListener('change', function (event) {
    const target = event.target;
    if (options.indexOf(target) === -1) return;

    // Если цель заблокирована — просто пересинхронизировать состояние
    if (target.disabled || target.closest('.calculation-mode-option').classList.contains('is-locked')) {
      if (syncLocks()) save();
      return;
    }

    updateModeLabel();
    mode.open = false;
    trigger.focus();
    save();
  });

  // Закрытие дропдауна по клику вне его
  document.addEventListener('pointerdown', function (event) {
    if (mode.open && !mode.contains(event.target)) mode.open = false;
  });

  // Закрытие по Escape
  mode.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && mode.open) {
      event.preventDefault();
      mode.open = false;
      trigger.focus();
    }
  });

  // Закрытие при уходе фокуса за пределы дропдауна
  mode.addEventListener('focusout', function (event) {
    if (mode.open && event.relatedTarget && !mode.contains(event.relatedTarget)) {
      mode.open = false;
    }
  });

  // ─── Инициализация ──────────────────────────────────────────────────

  syncLocks();
  load();
  for (let i = 0; i < fields.length; i++) updateValidity(fields[i]);
  updateModeLabel();

  // Следим за изменением класса .is-locked на контейнерах опций
  const lockObserver = new MutationObserver(function () {
    if (syncLocks()) save();
  });
  for (let i = 0; i < options.length; i++) {
    lockObserver.observe(options[i].closest('.calculation-mode-option'), {
      attributes: true,
      attributeFilter: ['class']
    });
  }

  // ─── Публичный API ──────────────────────────────────────────────────
  return { getSettings: getSettings };
})();