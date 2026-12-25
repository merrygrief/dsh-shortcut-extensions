window.__ModuleLoader__.load({
  id: 'dsh-plan-toggle',
  factory(require) {
    const { createElement, useLayoutEffect, useRef, useState } = require('react');
    const slot = 'conversation.input.left';

    // Both bundles ship independently. Share the notice key, not a runtime dependency.
    function versionNotice(ctx, label) {
      const baseline = '0.3.0-rc.4';
      let version;
      try { version = ctx.modules?.manifest?.release?.version; } catch { return; }
      if (!version || typeof version !== 'string' || version === baseline) return;
      const key = `dsh.shortcuts.notice:${baseline}:${version}`;
      try { if (window.localStorage.getItem(key)) return; } catch {}
      if (document.getElementById(key)) return;
      const note = document.createElement('div');
      note.id = key;
      note.setAttribute('role', 'status');
      note.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:10000;pointer-events:none;background:#252830;color:white;padding:10px 16px;border-radius:8px;max-width:90vw;font-size:14px';
      note.textContent = `DSH ${version} · ${label} ${baseline}`;
      document.body.appendChild(note);
      try { window.localStorage.setItem(key, '1'); } catch {}
      const timer = setTimeout(() => note.remove(), 8000);
      return () => { clearTimeout(timer); note.remove(); };
    }

    function effective(plan) {
      if (typeof plan?.active !== 'boolean' || typeof plan.pending !== 'boolean') return undefined;
      return plan.pending ? !plan.active : plan.active;
    }

    function focusedCard(event) {
      const input = document.activeElement;
      if (!input?.matches('[data-composer-input][contenteditable="true"]') ||
          event.composedPath()[0] !== input ||
          input.closest('[data-composer-composing],[aria-disabled="true"],[inert],[hidden],[role="dialog"]')) return;
      const card = input.closest('[data-composer-card]');
      if (!card || card.querySelector('[data-composer-input]') !== input ||
          card.querySelector('[data-trigger-menu],[aria-expanded="true"],[aria-activedescendant]')) return;
      const overlays = document.querySelectorAll(
        '[data-menu-popup],[role="menu"],[aria-modal="true"],dialog[open],:popover-open');
      for (const overlay of overlays) {
        if (overlay.getClientRects().length && !overlay.closest('[inert],[aria-hidden="true"]')) return;
      }
      return card;
    }

    function controller(ctx, getCard) {
      const seats = new Map();
      const pending = new Map();

      function finish(id, request, failed) {
        if (pending.get(id) !== request) return;
        pending.delete(id);
        clearTimeout(request.timer);
        if (!failed) return;
        request.abort.abort();
        const seat = seats.get(request.card);
        if (seat?.id === id) seat.error(true);
        void ctx.sessions.refreshProjections(id).catch(() => {});
      }

      // RPC admission and projection delivery may happen in either order.
      function confirm(id) {
        const request = pending.get(id);
        if (request?.accepted && seats.get(request.card)?.id === id &&
            seats.get(request.card).mode === request.target) finish(id, request, false);
      }

      function bind(card, seat) {
        seats.set(card, seat);
        // Returning to the same session may mount a fresh main composer.
        const request = pending.get(seat.id);
        if (request && card.closest('[data-conversation-content]')?.dataset.conversationVariant === 'main') {
          request.card = card;
        }
        confirm(seat.id);
        return () => seats.delete(card);
      }

      function keydown(e) {
        if (e.key !== 'Tab' || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey ||
            e.defaultPrevented || !e.cancelable || e.isComposing || e.keyCode === 229) return;
        const card = getCard(e);
        const seat = seats.get(card);
        const id = seat?.id;
        const view = card?.closest('[data-conversation-content]')?.dataset;
        if (!id || view?.conversationVariant !== 'main' || view.conversationSession !== id ||
            !(ctx.sessions.list.getSnapshot()?.byId?.[id]?.retainedBy?.mainView > 0)) return;
        if (pending.has(id)) return e.preventDefault();
        if (!seat.allowed || seat.mode === undefined) return;
        e.preventDefault();
        if (e.repeat) return;

        const request = { card, target: !seat.mode, abort: new AbortController() };
        pending.set(id, request);
        seat.error(false);
        const fail = () => finish(id, request, true);
        request.timer = setTimeout(fail, 10000);
        try {
          const line = request.target ? '/plan' : '/plan off';
          ctx.remote.commands.execute(id, line, [], request.abort.signal).then(result => {
            if (pending.get(id) !== request) return;
            if (!result?.ok || result.value?.result?.kind !== 'success') return fail();
            request.accepted = true;
            confirm(id);
          }, fail);
        } catch { fail(); }
      }

      function dispose() {
        for (const request of pending.values()) {
          clearTimeout(request.timer);
          request.abort.abort();
        }
        pending.clear();
        seats.clear();
      }
      return { bind, keydown, dispose };
    }

    return {
      inject: ['slots', 'sessions', 'remote', 'remote.commands', 'locale', 'shortcuts'],
      apply(ctx) {
        const keys = controller(ctx, focusedCard);
        ctx.effect(() => ctx.locale.register('planToggle', {
          zh: { versionNotice: '快捷键插件尚未在此版本验证，参考版本：', missing: '计划模式快捷键不可用，缺少接口：', shortcut: '切换计划模式（消息输入框内）', failed: '未能确认计划模式切换，请查看当前状态。' },
          en: { versionNotice: 'Shortcut plugin not verified on this release. Reference:', missing: 'Plan shortcut unavailable. Missing API:', shortcut: 'Toggle plan mode (message composer)', failed: 'Could not confirm plan mode. Check its current status.' }
        }));
        const translate = ctx.locale.bind('planToggle');
        ctx.effect(() => versionNotice(ctx, translate('versionNotice')) || (() => {}));
        const missing = Object.entries({
          'sessions.list.getSnapshot': ctx.sessions?.list?.getSnapshot,
          'sessions.refreshProjections': ctx.sessions?.refreshProjections,
          'remote.commands.execute': ctx.remote?.commands?.execute,
          'shortcuts.registerFixed': ctx.shortcuts?.registerFixed,
          'slots.inject': ctx.slots?.inject,
          'slots.register': ctx.slots?.register
        }).filter(([, fn]) => typeof fn !== 'function').map(([name]) => name);
        if (missing.length) {
          const message = `${translate('missing')} ${missing.join(', ')}`;
          console.warn(message);
          ctx.effect(() => {
            const note = document.createElement('div');
            note.setAttribute('role', 'status');
            note.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:10000;pointer-events:none;background:#252830;color:white;padding:10px;border-radius:8px';
            note.textContent = message;
            document.body.appendChild(note);
            const timer = setTimeout(() => note.remove(), 10000);
            return () => { clearTimeout(timer); note.remove(); };
          });
          return;
        }
        // Metadata only. The scoped capture handler remains the sole executor.
        ctx.effect(() => ctx.shortcuts.registerFixed({
          id: 'plan-toggle.toggle', group: 'input', label: () => translate('shortcut'),
          keys: ['Shift', 'Tab'], bindings: [{ code: 'Tab', modifiers: ['shift'] }]
        }));
        function Seat({ sessionId, useProjection, useAccess, t }) {
          const ref = useRef(null);
          const [failed, setFailed] = useState(null);
          const mode = effective(useProjection('plan'));
          const allowed = useAccess('commands/execute');
          useLayoutEffect(() => { setFailed(null); }, [sessionId, mode]);
          useLayoutEffect(() => {
            if (!failed) return;
            const timer = setTimeout(() => setFailed(null), 5000);
            return () => clearTimeout(timer);
          }, [failed]);
          useLayoutEffect(() => {
            const card = ref.current?.closest('[data-composer-card]');
            if (card && sessionId) return keys.bind(card, {
              id: sessionId, mode, allowed, error: value => setFailed(value ? sessionId : null)
            });
          }, [sessionId, mode, allowed]);
          return createElement('span', { ref, role: 'status', hidden: failed !== sessionId },
            failed === sessionId ? t('failed') : null);
        }
        function CheckedSeat(props) {
          const absent = ['useProjection', 'useAccess'].filter(key => typeof props[key] !== 'function');
          return absent.length ? createElement('span', { role: 'status' },
            `${translate('missing')} ${absent.join(', ')}`) : createElement(Seat, props);
        }
        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, id: 'plan-toggle', locale: 'planToggle' }, CheckedSeat));
        ctx.effect(() => {
          window.addEventListener('keydown', keys.keydown, { capture: true, passive: false });
          return () => {
            window.removeEventListener('keydown', keys.keydown, true);
            keys.dispose();
          };
        });
      }
    };
  }
});
