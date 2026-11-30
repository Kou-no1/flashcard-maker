(() => {
  'use strict';

  let closePrevious = null;

  function start(cards, options, onExit) {
    if (!cards.length) return;
    if (closePrevious) closePrevious();

    const root = document.getElementById('player');
    root.innerHTML = `
      <div class="fp-stage">
        <div class="fp-copy" aria-live="polite" aria-atomic="true">
          <h1 class="fp-question"></h1>
          <div class="fp-answer" hidden>
            <span class="fp-answer-label">答え</span>
            <p class="fp-answer-text"></p>
          </div>
        </div>
      </div>
      <div class="fp-toolbar" role="group" aria-label="再生操作">
        <span class="fp-position"></span>
        <div class="fp-controls">
          <button type="button" data-action="prev" aria-keyshortcuts="ArrowLeft">前へ</button>
          <button type="button" data-action="pause" aria-keyshortcuts="Space">一時停止</button>
          <button type="button" data-action="reveal" class="fp-primary" aria-keyshortcuts="Enter">答えを出す</button>
          <button type="button" data-action="next" aria-keyshortcuts="ArrowRight">次へ</button>
          <button type="button" data-action="replay" class="fp-primary" hidden>もう一度</button>
        </div>
        <button type="button" data-action="exit" class="fp-exit">編集に戻る</button>
      </div>`;
    root.hidden = false;
    root.tabIndex = -1;
    root.setAttribute('aria-label', '教材の投影');
    const stage = root.querySelector('.fp-stage');
    const copy = root.querySelector('.fp-copy');
    const question = root.querySelector('.fp-question');
    const answer = root.querySelector('.fp-answer');
    const answerText = root.querySelector('.fp-answer-text');
    const position = root.querySelector('.fp-position');
    const buttons = Object.fromEntries(
      Array.from(root.querySelectorAll('[data-action]'), b => [b.dataset.action, b])
    );

    let deck, index, revealed, paused, finished;
    let timeout = null;
    let deadline = 0;
    let remaining = 0;
    let nextEvent = null;
    let active = true;
    let heldFullscreen = false;
    let frame = 0;

    function cancelTimer() {
      clearTimeout(timeout);
      timeout = null;
    }

    function runTimer() {
      if (paused || !nextEvent) return;
      deadline = performance.now() + remaining;
      timeout = setTimeout(() => {
        timeout = null;
        if (nextEvent === 'reveal') reveal();
        else go(index + 1);
      }, remaining);
    }

    function timerForCard() {
      cancelTimer();
      const waitingForAnswer = !revealed && deck[index].answer && options.answer !== 'hidden';
      const delay = waitingForAnswer ? options.answer : options.speed;
      nextEvent = delay === 'manual' ? null : (waitingForAnswer ? 'reveal' : 'next');
      remaining = nextEvent ? Number(delay) * 1000 : 0;
      runTimer();
    }

    function fit() {
      if (!active || !stage.clientHeight || !stage.clientWidth) return;
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      let low = 16;
      const maxSize = answer.hidden ? 220 : 300;
      let high = Math.max(low, Math.floor(Math.min(maxSize, width * 0.26, height * 0.56)));
      while (low < high) {
        const size = Math.ceil((low + high) / 2);
        copy.style.fontSize = size + 'px';
        if (copy.offsetHeight <= height && copy.scrollWidth <= width) low = size;
        else high = size - 1;
      }
      copy.style.fontSize = low + 'px';
    }

    function resize() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    }

    function render() {
      question.textContent = finished ? 'おわり' : deck[index].question;
      answer.hidden = finished || !revealed;
      copy.classList.toggle('fp-revealed', !answer.hidden);
      answerText.textContent = answer.hidden ? '' : deck[index].answer;
      position.textContent = (finished ? deck.length : index + 1) + ' / ' + deck.length;
      position.setAttribute('aria-label', deck.length + '枚中' + (finished ? deck.length : index + 1) + '枚目');
      buttons.prev.disabled = index === 0;
      buttons.prev.hidden = buttons.next.hidden = buttons.pause.hidden = finished;
      buttons.pause.textContent = paused ? '再開' : '一時停止';
      buttons.reveal.hidden = finished || revealed || !deck[index].answer || options.answer === 'hidden';
      buttons.replay.hidden = !finished;
      if (root.contains(document.activeElement) &&
          (document.activeElement.hidden || document.activeElement.disabled)) {
        root.focus({ preventScroll: true });
      }
      stage.scrollTop = 0;
      resize();
    }

    function go(target) {
      if (finished || target < 0) return;
      cancelTimer();
      if (target === deck.length) {
        finished = true;
        nextEvent = null;
      } else {
        index = target;
        revealed = false;
        timerForCard();
      }
      render();
    }

    function replay() {
      deck = cards.slice();
      if (options.order === 'random') {
        for (let i = deck.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [deck[i], deck[j]] = [deck[j], deck[i]];
        }
      }
      finished = false;
      paused = false;
      go(0);
      root.focus({ preventScroll: true });
    }

    function reveal() {
      if (finished || revealed || !deck[index].answer || options.answer === 'hidden') return;
      revealed = true;
      timerForCard();
      render();
    }

    function setPaused(value) {
      if (finished || paused === value) return;
      if (value && timeout !== null) {
        remaining = Math.max(0, deadline - performance.now());
        cancelTimer();
      }
      paused = value;
      if (!paused) runTimer();
      buttons.pause.textContent = paused ? '再開' : '一時停止';
    }

    function fullscreenElement() {
      return document.fullscreenElement || document.webkitFullscreenElement;
    }

    function fullscreenChanged() {
      if (fullscreenElement() === root) heldFullscreen = true;
      else if (heldFullscreen) {
        heldFullscreen = false;
        setPaused(true);
      }
      resize();
    }

    function keydown(e) {
      if (e.altKey || e.metaKey || e.ctrlKey || e.defaultPrevented) return;
      if (e.key === 'Tab') {
        const visible = Object.values(buttons).filter(button => !button.hidden && !button.disabled);
        const first = visible[0];
        const last = visible[visible.length - 1];
        const current = document.activeElement;
        if ((!e.shiftKey && current === last) ||
            (e.shiftKey && (current === first || !visible.includes(current)))) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
        return;
      }
      if (finished) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (!e.repeat) go(index + (e.key === 'ArrowLeft' ? -1 : 1));
      } else if (e.key === 'Escape') {
        setPaused(true);
      } else if (!e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (!e.repeat) {
          if (e.key === 'Enter') reveal();
          else setPaused(!paused);
        }
      }
    }

    const observer = window.ResizeObserver ? new ResizeObserver(resize) : null;
    function exit() {
      if (!active) return;
      active = false;
      closePrevious = null;
      cancelTimer();
      cancelAnimationFrame(frame);
      if (observer) observer.disconnect();
      root.removeEventListener('click', click);
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      document.removeEventListener('webkitfullscreenchange', fullscreenChanged);
      window.removeEventListener('resize', resize);
      if (fullscreenElement() === root) {
        const leave = document.exitFullscreen || document.webkitExitFullscreen;
        if (leave) Promise.resolve(leave.call(document)).catch(() => {});
      }
      root.hidden = true;
      root.replaceChildren();
      onExit();
    }

    function click(e) {
      const action = e.target.closest('button')?.dataset.action;
      switch (action) {
        case 'prev': go(index - 1); break;
        case 'next': go(index + 1); break;
        case 'pause': setPaused(!paused); break;
        case 'reveal': reveal(); break;
        case 'replay': replay(); break;
        case 'exit': exit(); break;
      }
    }

    closePrevious = exit;
    root.addEventListener('click', click);
    document.addEventListener('keydown', keydown);
    document.addEventListener('fullscreenchange', fullscreenChanged);
    document.addEventListener('webkitfullscreenchange', fullscreenChanged);
    window.addEventListener('resize', resize);
    if (observer) observer.observe(stage);
    replay();
    const enter = root.requestFullscreen || root.webkitRequestFullscreen;
    if (enter) {
      try {
        Promise.resolve(enter.call(root)).catch(() => {});
      } catch {
        // The viewport-sized player is already visible if the host disallows fullscreen.
      }
    }
  }

  window.FlashPlayer = { start, stop: () => closePrevious?.() };
})();
