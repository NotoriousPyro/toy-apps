/* Real Car — what the jobs (js/jobs.js) and a giver's offer (js/missions.js)
 * share about the interact key: its presses and the line that names it.
 *
 * RC.interactPrompt = {
 *   watch(playing)  -> pressed(): the key pressed since the last call;
 *                      playing() says whether a tap counts now
 *   buttons()          true on a phone that shows its buttons
 *   words(prompt)      how the line reads for { text, button }
 *   line(id)        -> show(text): the line, made when first needed and
 *                      hidden for ''
 * } */
window.RC = window.RC || {};
RC.interactPrompt = (function () {
  'use strict';

  function code() {
    var keys = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    return (keys && keys.interact && keys.interact[0]) || 'KeyE';
  }

  function watch(playing) {
    var held = false, tapped = false;
    window.addEventListener('keydown', function (e) {
      /* a tap between two frames counts; a key held in a menu does not */
      if (e.repeat || e.code !== code()) return;
      if (playing()) tapped = true;
      else held = true;
    });
    return function () {
      var keys = RC.core && RC.core.input && RC.core.input.keys;
      var down = !!(keys && keys[code()]);
      var edge = tapped || (down && !held);
      held = down;
      tapped = false;
      return edge;
    };
  }

  /* a touch screen played with the keyboard shows no buttons (keys-play) */
  function buttons() {
    var touch = RC.player && typeof RC.player.touch === 'function' && RC.player.touch();
    var keysPlay = document.body.classList && document.body.classList.contains('keys-play');
    return !!touch && !keysPlay;
  }

  /* on a phone the button beside the line already names the action */
  function words(prompt) {
    if (!prompt.button) return prompt.text;
    return buttons() ? prompt.text.charAt(0).toUpperCase() + prompt.text.slice(1) :
      'Press E: ' + prompt.text;
  }

  function line(id) {
    var el = null;
    return function (text) {
      if (!el) {
        if (!text) return;
        el = document.createElement('div');
        el.className = 'shop-msg burglary-msg';
        el.id = id;
        el.setAttribute('role', 'status');
        document.body.appendChild(el);
      }
      if (el.textContent !== text) el.textContent = text;
      el.style.display = text ? '' : 'none';
    };
  }

  return { watch: watch, buttons: buttons, words: words, line: line };
})();
