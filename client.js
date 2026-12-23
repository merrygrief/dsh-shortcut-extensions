window.__ModuleLoader__.load({
  id: 'dsh-plan-toggle',
  factory(require) {
    const { createElement, useLayoutEffect, useRef, useState } = require('react');
    const slot = 'conversation.input.left';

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
            !(ctx.sessions.list.getSnapshot().byId[id]?.retainedBy.mainView > 0)) return;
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
          zh: { shortcut: '切换计划模式（消息输入框内）', failed: '未能确认计划模式切换，请查看当前状态。' },
          en: { shortcut: 'Toggle plan mode (message composer)', failed: 'Could not confirm plan mode. Check its current status.' }
        }));
        const translate = ctx.locale.bind('planToggle');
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
        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, id: 'plan-toggle', locale: 'planToggle' }, Seat));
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
