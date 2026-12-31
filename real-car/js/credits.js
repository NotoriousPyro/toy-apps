/* Real Car — js/credits.js: asset license attribution screen.
 *
 * RC.credits = { init() } — self-contained; creates its own DOM and
 * injects its own styles, so no other file (style.css in particular)
 * needs to change. index.html adds one script tag for this file.
 *
 * Reachable from the main menu via a "Credits" button injected next to
 * the existing menu buttons (same pattern hud.js enhanceMenu uses for
 * Controls). The overlay lists every external asset licence the project
 * ships under, with author, source URL and terms. Back returns to the
 * menu. All DOM is created from JS; works from file:// with no fetch.
 *
 * Licence source: ASSETS.md (packed assets), plus the vendored three.js.
 * Only what the game really ships is listed; Quaternius packs were looked
 * at (tools/asset-sources.md) but none is in the game.
 */
(function () {
  'use strict';

  window.RC = window.RC || {};

  var overlayEl = null;
  var menuBtn = null;

  var LICENSES = [
    {
      name: 'Kenney Car Kit 3.1',
      author: 'Kenney (www.kenney.nl)',
      source: 'https://kenney.nl/assets/car-kit',
      license: 'CC0 1.0 Universal (Public Domain Dedication)',
      terms: 'No attribution required. Free to use, modify and ' +
        'redistribute for any purpose.',
      url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      assets: 'Vehicle models: sedan, van, ambulance, firetruck, police'
    },
    {
      name: 'Mint (mint.gg) character models',
      author: 'Mint (mint.gg) — AI-generated',
      source: 'https://mint.gg/free-3d-models',
      license: 'CC0 1.0 Universal (Public Domain Dedication)',
      terms: 'No attribution required. Each model page states CC0 and ' +
        'links the license deed.',
      url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      assets: 'Character models: dad, dad-seated, driver, officer, ped-m, ' +
        'ped-f, kid-a, kid-b, kid-c'
    },
    {
      name: 'ambientCG textures',
      author: 'ambientCG (Lennart Demes)',
      source: 'https://ambientcg.com',
      license: 'CC0 1.0 Universal (Public Domain Dedication)',
      terms: 'No attribution required. All assets on ambientCG are CC0.',
      url: 'https://ambientcg.com/license',
      assets: 'Road, concrete, grass and facade textures'
    },
    {
      name: 'OpenGameArt sounds',
      author: 'domasx2, tinyworlds, qubodup, hingydunyas, ignasd',
      source: 'https://opengameart.org',
      license: 'CC0 1.0 Universal (Public Domain Dedication)',
      terms: 'No attribution required. Each sound page states CC0.',
      url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      assets: 'Engine loop, siren, crash, gunshot, road ambience'
    },
    {
      name: 'three.js',
      author: 'three.js authors',
      source: 'https://threejs.org',
      license: 'MIT License',
      terms: 'Copyright 2010-2023 Three.js Authors. Free to use, modify ' +
        'and redistribute as long as this notice is kept.',
      url: 'https://github.com/mrdoob/three.js/blob/dev/LICENSE',
      assets: '3D graphics library'
    }
  ];

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  function injectStyles() {
    if (document.getElementById('credits-styles')) return;
    var style = document.createElement('style');
    style.id = 'credits-styles';
    style.textContent =
      '#credits-overlay{position:fixed;inset:0;z-index:70;display:none;' +
      'align-items:center;justify-content:center;background:rgba(0,0,0,0.72);}' +
      '#credits-overlay.open{display:flex;}' +
      '.credits-box{background:rgba(10,12,16,0.95);color:#f2f2ee;' +
      'border-radius:12px;padding:24px 28px;max-width:640px;width:92%;' +
      'max-height:84vh;overflow-y:auto;font:14px/1.5 sans-serif;}' +
      '.credits-box h1{font:bold 22px sans-serif;margin:0 0 4px;}' +
      '.credits-box .credits-sub{opacity:0.7;font-size:12px;margin-bottom:16px;}' +
      '.credits-entry{border-top:1px solid rgba(242,242,238,0.15);' +
      'padding:12px 0;}' +
      '.credits-entry h2{font:bold 15px sans-serif;margin:0 0 2px;}' +
      '.credits-entry .credits-author{opacity:0.8;font-size:12px;}' +
      '.credits-entry .credits-license{font-weight:bold;color:#ffd479;' +
      'margin:4px 0 2px;}' +
      '.credits-entry .credits-terms{font-size:12px;opacity:0.85;}' +
      '.credits-entry .credits-assets{font-size:12px;opacity:0.6;' +
      'margin-top:4px;}' +
      '.credits-entry a{color:#8ecafc;}' +
      '.credits-foot{position:sticky;bottom:-24px;margin:0 -28px -24px;' +
      'padding:12px 28px 16px;background:#0a0c10;}';
    document.head.appendChild(style);
  }

  function buildOverlay() {
    if (overlayEl) return;
    injectStyles();

    overlayEl = el('div');
    overlayEl.id = 'credits-overlay';

    var box = el('div', 'credits-box');
    box.appendChild(el('h1', '', 'Credits'));
    box.appendChild(el('div', 'credits-sub',
      'Real Car is made with these works by others.'));

    LICENSES.forEach(function (lic) {
      var entry = el('div', 'credits-entry');
      entry.appendChild(el('h2', '', lic.name));
      entry.appendChild(el('div', 'credits-author', lic.author + ' — ' + lic.source));
      entry.appendChild(el('div', 'credits-license', lic.license));
      entry.appendChild(el('div', 'credits-terms', lic.terms));
      var link = el('a', '', lic.url);
      link.href = lic.url;
      link.target = '_blank';
      link.rel = 'noopener';
      entry.appendChild(el('div', 'credits-terms')).appendChild(link);
      entry.appendChild(el('div', 'credits-assets', lic.assets));
      box.appendChild(entry);
    });

    var backBtn = el('button', 'big-btn', 'Back');
    backBtn.id = 'btn-credits-back';
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () {
      if (RC.audio) { RC.audio.init(); RC.audio.click(); }
      close();
    });
    /* always in view, however long the list is */
    var foot = el('div', 'credits-foot');
    foot.appendChild(backBtn);
    box.appendChild(foot);

    overlayEl.appendChild(box);
    document.body.appendChild(overlayEl);
  }

  function open() {
    buildOverlay();
    overlayEl.classList.add('open');
    overlayEl.firstChild.scrollTop = 0;
    document.getElementById('btn-credits-back').focus({ preventScroll: true });
  }

  function close() {
    if (!overlayEl || !overlayEl.classList.contains('open')) return;
    overlayEl.classList.remove('open');
    if (menuBtn) menuBtn.focus();
  }

  function enhanceMenu() {
    var menu = document.getElementById('menu');
    if (!menu || menu.getAttribute('data-credits-enhanced')) return;
    var box = menu.querySelector('.menu-box');
    /* hud.js adds Controls first; Credits goes below it */
    if (!box || !document.getElementById('btn-controls')) return;
    menu.setAttribute('data-credits-enhanced', 'true');

    if (!menuBtn) {
      menuBtn = el('button', 'big-btn secondary', 'Credits');
      menuBtn.id = 'btn-credits';
      menuBtn.type = 'button';
      menuBtn.addEventListener('click', function () {
        if (RC.audio) { RC.audio.init(); RC.audio.click(); }
        open();
      });
    }
    var help = box.querySelector('.help');
    box.insertBefore(menuBtn, help || null);
  }

  function init() {
    window.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !overlayEl || !overlayEl.classList.contains('open')) return;
      e.stopPropagation();
      close();
    }, true);
    /* The menu is built by app.js during its init; this script loads
       after app.js (index.html order), so the menu may already exist.
       Poll briefly for it, then enhance once. */
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      var menu = document.getElementById('menu');
      if (menu && menu.querySelector('.menu-box')) {
        enhanceMenu();
        if (menu.getAttribute('data-credits-enhanced')) clearInterval(timer);
      } else if (tries > 100) {
        clearInterval(timer);
      }
    }, 50);

    /* Also enhance whenever the menu is re-shown (app.js rebuilds it
       on state changes in some paths). */
    var observer = new MutationObserver(function () {
      enhanceMenu();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  RC.credits = { init: init, open: open, close: close };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
