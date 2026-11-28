/*
 * BolerForAd — общие утилиты content scripts.
 */
(function (root) {
  'use strict';
  if (root.BFAContent) return;

  const api = root.browser;

  function send(msg) {
    try {
      return api.runtime.sendMessage(msg).catch(() => null);
    } catch (_) {
      return Promise.resolve(null); // контекст расширения уничтожен (обновление/выгрузка)
    }
  }

  // --- пакетная отправка счётчиков (не чаще раза в ~0.8 с) -------------------
  const pending = Object.create(null);
  let flushTimer = null;

  function flush() {
    flushTimer = null;
    const counts = {};
    let any = false;
    for (const k of Object.keys(pending)) {
      if (pending[k] > 0) {
        counts[k] = pending[k];
        any = true;
      }
      delete pending[k];
    }
    if (any) send({ type: 'count', counts });
  }

  function count(kind, n) {
    pending[kind] = (pending[kind] || 0) + (n || 1);
    if (!flushTimer) flushTimer = setTimeout(flush, 800);
  }

  /**
   * Планировщик с дебаунсом и максимальной задержкой: серия мутаций DOM
   * схлопывается в один вызов, но не позже maxWait мс от первой мутации.
   */
  const idle = typeof root.requestIdleCallback === 'function'
    ? (cb, timeout) => root.requestIdleCallback(cb, { timeout })
    : (cb) => setTimeout(cb, 0);

  function scheduler(fn, wait, maxWait) {
    let timer = null;
    let first = 0;
    let idlePending = false;
    const exec = () => {
      idlePending = false;
      try {
        fn();
      } catch (e) {
        console.warn('[BolerForAd]', e);
      }
    };
    // После дебаунса работа уходит в requestIdleCallback: скан не конкурирует
    // с отрисовкой кадров видео и анимациями страницы (но не позже 300 мс).
    const run = () => {
      timer = null;
      first = 0;
      if (idlePending) return;
      idlePending = true;
      idle(exec, 300);
    };
    const schedule = () => {
      const now = Date.now();
      if (!first) first = now;
      if (timer) clearTimeout(timer);
      const left = maxWait - (now - first);
      timer = setTimeout(run, Math.max(0, Math.min(wait, left)));
    };
    schedule.cancel = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      first = 0;
    };
    return schedule;
  }

  /**
   * MutationObserver, который зовёт cb только когда в DOM добавлены элементы.
   * Текстовые изменения (таймер плеера, счётчики) и удаления игнорируются —
   * это основная экономия CPU во время просмотра видео.
   */
  function observeAdded(cb) {
    const mo = new MutationObserver((records) => {
      for (let i = 0; i < records.length; i++) {
        const added = records[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          if (added[j].nodeType === 1) {
            cb();
            return;
          }
        }
      }
    });
    mo.observe(document, { childList: true, subtree: true });
    return mo;
  }

  function onReady(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }

  /**
   * Оставляет только селекторы, которые понимает текущий браузер, и склеивает
   * их в один список: один querySelectorAll вместо десятков обходов DOM.
   * Уже скрытые элементы отсекаются самим селектором.
   */
  function validSelectors(list) {
    const ok = list.filter((sel) => {
      try {
        document.createDocumentFragment().querySelector(sel);
        return true;
      } catch (_) {
        return false;
      }
    });
    return ok.length ? [ok.map((s) => s + ':not([' + HIDDEN_ATTR + '])').join(',')] : [];
  }

  const HIDDEN_ATTR = 'data-bfa-hidden';
  const OVERLAY_ATTR = 'data-bfa-overlay';

  /** Скрывает элемент inline-стилем (дублирует CSS на случай, если insertCSS не сработал). */
  function hideElement(el) {
    if (!el || el.hasAttribute(HIDDEN_ATTR)) return false;
    el.setAttribute(HIDDEN_ATTR, el.style.getPropertyValue('display') || '');
    el.style.setProperty('display', 'none', 'important');
    return true;
  }

  /** Отключает перехват кликов прозрачным оверлеем, не удаляя элемент. */
  function disarmOverlay(el) {
    if (!el || el.hasAttribute(OVERLAY_ATTR)) return false;
    el.setAttribute(OVERLAY_ATTR, el.style.getPropertyValue('pointer-events') || '');
    el.style.setProperty('pointer-events', 'none', 'important');
    return true;
  }

  /** Скрывает новые элементы по списку селекторов. Возвращает количество. */
  function hideBySelectors(selectors, scope) {
    let n = 0;
    const rootNode = scope || document;
    for (const sel of selectors) {
      let list;
      try {
        list = rootNode.querySelectorAll(sel);
      } catch (_) {
        continue;
      }
      for (const el of list) if (hideElement(el)) n++;
    }
    if (n) count('elements', n);
    return n;
  }

  /** Возвращает страницу в исходное состояние (при выключении защиты). */
  function restoreAll() {
    for (const el of document.querySelectorAll('[' + HIDDEN_ATTR + ']')) {
      const prev = el.getAttribute(HIDDEN_ATTR);
      el.removeAttribute(HIDDEN_ATTR);
      if (prev) el.style.setProperty('display', prev);
      else el.style.removeProperty('display');
    }
    for (const el of document.querySelectorAll('[' + OVERLAY_ATTR + ']')) {
      const prev = el.getAttribute(OVERLAY_ATTR);
      el.removeAttribute(OVERLAY_ATTR);
      if (prev) el.style.setProperty('pointer-events', prev);
      else el.style.removeProperty('pointer-events');
    }
  }

  function onSettingsChanged(cb) {
    try {
      api.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.settings) cb();
      });
    } catch (_) { /* noop */ }
  }

  root.BFAContent = {
    api,
    send,
    count,
    scheduler,
    onReady,
    validSelectors,
    observeAdded,
    hideElement,
    disarmOverlay,
    hideBySelectors,
    restoreAll,
    onSettingsChanged,
    HIDDEN_ATTR,
    OVERLAY_ATTR
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
