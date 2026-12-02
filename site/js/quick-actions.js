/**
 * Quick actions for static browse pages.
 *
 * The category pages link straight out to resources and do not load the
 * directory app, so they need a small controller for the Like button and the
 * shared 24-hour cooldown. Behaviour matches the directory: optimistic POST to
 * /api/likes, cooldown stored in localStorage, toast on failure.
 */
(function () {
  'use strict';

  var COOLDOWN_KEY = 'ac-like-cooldowns';
  var cooldowns = {};
  try { cooldowns = JSON.parse(localStorage.getItem(COOLDOWN_KEY) || '{}'); } catch (e) { cooldowns = {}; }

  function isLiked(url) { return Number(cooldowns[url]) > Date.now(); }
  function saveCooldowns() { try { localStorage.setItem(COOLDOWN_KEY, JSON.stringify(cooldowns)); } catch (e) { /* private mode */ } }

  var toastEl;
  function toast(message) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.classList.remove('show'); }, 4000);
  }

  function paint(btn) {
    var url = btn.dataset.url;
    var liked = isLiked(url);
    btn.classList.remove('busy');
    btn.classList.toggle('liked', liked);
    btn.setAttribute('aria-pressed', String(liked));
    btn.title = liked ? 'You liked this — thanks!' : 'Like this resource';
  }

  var buttons = Array.prototype.slice.call(document.querySelectorAll('.browse-actions .like-btn'));
  buttons.forEach(paint);

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.browse-actions .like-btn');
    if (!btn) return;
    e.preventDefault();
    var url = btn.dataset.url;
    if (btn.classList.contains('busy')) return;
    if (isLiked(url)) { toast('You already liked this — you can again tomorrow'); return; }
    btn.classList.add('busy');

    fetch('/api/likes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: url })
    })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { return { res: res, d: d }; }); })
      .then(function (out) {
        var d = out.d || {};
        if (out.res.ok && d.ok) {
          cooldowns[url] = d.nextEligibleAt;
          saveCooldowns();
          paint(btn);
          btn.classList.add('pulse');
          setTimeout(function () { btn.classList.remove('pulse'); }, 600);
        } else if (d.error === 'cooldown' && d.nextEligibleAt) {
          cooldowns[url] = d.nextEligibleAt;
          saveCooldowns();
          paint(btn);
          toast('Already counted — you liked this just now');
        } else {
          btn.classList.remove('busy');
          toast(d.error === 'rate_limited'
            ? 'Too many likes right now — try again in a bit'
            : 'Could not save your like — please try again');
        }
      })
      .catch(function () {
        btn.classList.remove('busy');
        toast('Could not save your like — check your connection');
      });
  });
})();
