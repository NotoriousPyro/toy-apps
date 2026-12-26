/* Meal Planner page. Talks only to window.MP (js/data.js + js/store.js).
   Classic script, no modules. */
(function () {
  'use strict';

  var UI_KEY = 'meal-planner-ui';

  var DAYS = [
    { n: 1, name: 'Monday' }, { n: 2, name: 'Tuesday' }, { n: 3, name: 'Wednesday' },
    { n: 4, name: 'Thursday' }, { n: 5, name: 'Friday' }, { n: 6, name: 'Saturday' },
    { n: 7, name: 'Sunday' }
  ];
  var TYPES = [
    { id: 'breakfast', name: 'Breakfast' },
    { id: 'lunch', name: 'Lunch' },
    { id: 'dinner', name: 'Dinner' }
  ];
  var TABS = [
    { id: 'likes', name: 'Likes' },
    { id: 'schedule', name: 'Schedule' },
    { id: 'plan', name: 'Plan' },
    { id: 'shopping', name: 'Shopping list' }
  ];

  var tabsBar = document.getElementById('tabs');
  var content = document.getElementById('content');

  function loadUI() {
    try {
      var raw = localStorage.getItem(UI_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          return { tab: saved.tab || 'likes', ticked: saved.ticked || {}, noIdea: saved.noIdea || {} };
        }
      }
    } catch (e) {}
    return { tab: 'likes', ticked: {}, noIdea: {} };
  }

  var ui = loadUI();

  function saveUI() {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) {}
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function button(label, className, id) {
    var b = el('button', className, label);
    b.type = 'button';
    if (id) b.id = id;
    return b;
  }

  function typeName(type) {
    for (var i = 0; i < TYPES.length; i++) {
      if (TYPES[i].id === type) return TYPES[i].name;
    }
    return type;
  }

  function mealById(id) {
    for (var i = 0; i < MP.meals.length; i++) {
      if (MP.meals[i].id === id) return MP.meals[i];
    }
    return null;
  }

  function slotId(day, type) {
    return 'd' + day + '-' + type;
  }

  function formatAmount(amount) {
    return String(Math.round(amount * 100) / 100);
  }

  /* Plural of one lowercase word: berry->berries, box->boxes,
   * potato->potatoes, egg->eggs. */
  function plural(word) {
    if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + 'ies';
    if (/(s|x|z|ch|sh)$/.test(word)) return word + 'es';
    if (/o$/.test(word)) return word + 'es';
    return word + 's';
  }

  function pluralName(name) {
    var parts = name.split(' ');
    parts[parts.length - 1] = plural(parts[parts.length - 1]);
    return parts.join(' ');
  }

  /* Shopping-line wording ("6 piece egg" read wrong):
   * "6 eggs", "1 egg", "4 slices of bread", "2 cans of tuna",
   * "3 cloves of garlic", "500 g flour", "4 tbsp soy sauce". */
  function formatLine(item) {
    var amount = formatAmount(item.amount);
    if (item.unit === 'piece') {
      return amount + ' ' + (item.amount === 1 ? item.name : pluralName(item.name));
    }
    if (item.unit === 'slice' || item.unit === 'can' || item.unit === 'clove') {
      var unit = item.amount === 1 ? item.unit : plural(item.unit);
      return amount + ' ' + unit + ' of ' + item.name;
    }
    return amount + ' ' + item.unit + ' ' + item.name;
  }

  /* ---- tabs ---- */

  function renderTabs() {
    tabsBar.innerHTML = '';
    TABS.forEach(function (t) {
      var b = button(t.name, 'tab tab-' + t.id + (ui.tab === t.id ? ' active' : ''), 'tab-' + t.id);
      b.setAttribute('data-tab', t.id);
      tabsBar.appendChild(b);
    });
  }

  tabsBar.addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-tab]');
    if (!b) return;
    ui.tab = b.getAttribute('data-tab');
    saveUI();
    render();
  });

  /* ---- Likes ---- */

  function renderLikes() {
    var state = MP.store.get();
    var wrap = el('div', 'panel');
    wrap.appendChild(el('h2', null, 'What does your family like?'));

    var row = el('div', 'like-add');
    var input = el('input');
    input.id = 'like-input';
    input.type = 'text';
    input.placeholder = 'e.g. chicken';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-label', 'A food your family likes');
    row.appendChild(input);
    row.appendChild(button('Add', 'big big-pink', 'like-add'));
    wrap.appendChild(row);

    var chips = el('div', 'chips');
    if (!state.likes.length) {
      chips.appendChild(el('p', 'hint', 'No likes yet. Add words like "chicken" or "peas" and the meal ideas will match them.'));
    }
    state.likes.forEach(function (like, i) {
      var chip = el('span', 'chip');
      chip.appendChild(el('span', 'chip-word', like));
      var x = button('\u00d7', 'chip-x', 'unlike-' + i);
      x.setAttribute('data-action', 'unlike');
      x.setAttribute('data-index', String(i));
      x.setAttribute('aria-label', 'Remove ' + like);
      chip.appendChild(x);
      chips.appendChild(chip);
    });
    wrap.appendChild(chips);
    return wrap;
  }

  function addLike() {
    var input = document.getElementById('like-input');
    if (!input) return;
    var word = input.value.trim().replace(/\s+/g, ' ');
    if (!word) return;
    var state = MP.store.get();
    // Same normalization the matching uses, so "chicken" and "CHICKENS" are one like.
    var exists = state.likes.some(function (l) {
      return likeKey(l) === likeKey(word);
    });
    if (!exists) {
      state.likes.push(word);
      MP.store.setLikes(state.likes);
    }
    render();
    var again = document.getElementById('like-input');
    if (again) again.focus();
  }

  /* Same word normalization the model's matching uses (js/data.js), so
   * duplicate variants like "tomato"/"Tomatoes" or "berry"/"berries"
   * are one like. */
  function singular(word) {
    if (word.length > 3 && /ies$/.test(word)) return word.slice(0, -3) + 'y';
    if (word.length > 3 && /oes$/.test(word)) return word.slice(0, -2);
    if (word.length > 1 && /s$/.test(word) && !/(ss|us)$/.test(word)) return word.slice(0, -1);
    return word;
  }

  function likeKey(word) {
    return String(word).toLowerCase().split(/[^a-z0-9]+/)
      .filter(function (w) { return w.length > 0; })
      .map(singular)
      .join(' ');
  }

  /* ---- Schedule ---- */

  function checkRow(kind, value, label, checked, id) {
    var row = el('label', 'check-row');
    var cb = el('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.id = id;
    cb.setAttribute('data-check', kind);
    cb.setAttribute('data-value', value);
    row.appendChild(cb);
    row.appendChild(el('span', 'check-label', label));
    return row;
  }

  function renderSchedule() {
    var state = MP.store.get();
    var wrap = el('div', 'panel');
    wrap.appendChild(el('h2', null, 'Which days and meals?'));

    wrap.appendChild(el('h3', null, 'Days'));
    var days = el('div', 'check-grid');
    DAYS.forEach(function (d) {
      days.appendChild(checkRow('day', String(d.n), d.name,
        state.schedule.days.indexOf(d.n) !== -1, 'day-' + d.n));
    });
    wrap.appendChild(days);

    wrap.appendChild(el('h3', null, 'Meals'));
    var types = el('div', 'check-grid');
    TYPES.forEach(function (t) {
      types.appendChild(checkRow('type', t.id, t.name,
        state.schedule.types.indexOf(t.id) !== -1, 'type-' + t.id));
    });
    wrap.appendChild(types);
    return wrap;
  }

  /* ---- Plan ---- */

  function slotButton(label, action, sid, colorClass, id) {
    var b = button(label, 'big ' + colorClass, id);
    b.setAttribute('data-action', action);
    b.setAttribute('data-slot', sid);
    return b;
  }

  function slotCard(sid, type) {
    var state = MP.store.get();
    var slot = state.slots[sid];
    var status = slot ? slot.status : 'suggested';
    var card = el('div', 'slot slot-' + status);
    card.appendChild(el('div', 'slot-type', typeName(type)));

    if (status === 'chosen') {
      var chosen = slot.mealId ? mealById(slot.mealId) : null;
      card.appendChild(el('div', 'slot-meal', chosen ? chosen.name : 'Chosen meal'));
      card.appendChild(el('div', 'slot-badge', 'Chosen'));
      // A mis-tapped Yes can be taken back.
      var undoRow = el('div', 'slot-buttons');
      undoRow.appendChild(slotButton('Undo', 'unchoose', sid, 'big-grey', 'undo-' + sid));
      card.appendChild(undoRow);
      return card;
    }

    if (status === 'skipped') {
      card.appendChild(el('div', 'slot-meal', 'Skipped'));
      card.appendChild(slotButton('Put back', 'unskip', sid, 'big-blue', 'back-' + sid));
      return card;
    }

    var suggestion = MP.store.suggestion(sid);
    if (!suggestion) {
      card.appendChild(el('div', 'slot-meal', 'No more ideas for this slot.'));
      return card;
    }
    card.appendChild(el('div', 'slot-meal', suggestion.name));
    // The store keeps the current meal when no unused meal is left; the
    // note is shown once New idea has said so for this slot and meal.
    if (ui.noIdea[sid] && (ui.noIdea[sid] === true || ui.noIdea[sid] === suggestion.id)) {
      card.appendChild(el('div', 'slot-note', 'No more ideas for this slot.'));
    }
    var buttons = el('div', 'slot-buttons');
    buttons.appendChild(slotButton('Yes', 'yes', sid, 'big-green', 'yes-' + sid));
    buttons.appendChild(slotButton('New idea', 'newidea', sid, 'big-blue', 'new-' + sid));
    buttons.appendChild(slotButton('Skip', 'skip', sid, 'big-grey', 'skip-' + sid));
    card.appendChild(buttons);
    return card;
  }

  function renderPlan() {
    var state = MP.store.get();
    var wrap = el('div', 'panel');
    wrap.appendChild(el('h2', null, 'The week'));

    var days = state.schedule.days.slice().sort(function (a, b) { return a - b; });
    var types = TYPES.filter(function (t) {
      return state.schedule.types.indexOf(t.id) !== -1;
    });
    if (!days.length || !types.length) {
      wrap.appendChild(el('p', 'hint', 'Nothing ticked yet. Go to Schedule and tick the days and meals you want.'));
      return wrap;
    }

    days.forEach(function (dayNum) {
      var day = DAYS[dayNum - 1];
      if (!day) return;
      var section = el('section', 'day');
      section.appendChild(el('h3', 'day-name', day.name));
      types.forEach(function (t) {
        section.appendChild(slotCard(slotId(dayNum, t.id), t.id));
      });
      wrap.appendChild(section);
    });
    return wrap;
  }

  /* ---- Shopping list ---- */

  function renderShopping() {
    var wrap = el('div', 'panel');
    wrap.appendChild(el('h2', null, 'Shopping list'));
    var chosen = MP.store.chosenMeals();
    if (!chosen.length) {
      wrap.appendChild(el('p', 'hint', 'No meals chosen yet. Go to Plan and tap Yes on the ideas you want.'));
      return wrap;
    }
    wrap.appendChild(el('p', 'hint', chosen.length === 1
      ? 'One list for the chosen meal. Tick things off as you shop.'
      : 'One list for all ' + chosen.length + ' chosen meals. Tick things off as you shop.'));
    var ids = chosen.map(function (m) { return m.id; });
    var list = MP.meals.shoppingList(ids);
    var ul = el('ul', 'shop-list');
    list.forEach(function (item) {
      var key = item.name.toLowerCase() + '|' + item.unit;
      var li = el('li', 'shop-item' + (ui.ticked[key] ? ' ticked' : ''));
      var row = el('label', 'check-row');
      var cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !!ui.ticked[key];
      cb.id = 'tick-' + key.replace(/[^a-z0-9]+/g, '-');
      cb.setAttribute('data-tick', key);
      row.appendChild(cb);
      row.appendChild(el('span', 'check-label', formatLine(item)));
      li.appendChild(row);
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    return wrap;
  }

  /* ---- events ---- */

  content.addEventListener('click', function (ev) {
    if (ev.target.closest('#like-add')) {
      addLike();
      return;
    }
    var b = ev.target.closest('button[data-action]');
    if (!b) return;
    var action = b.getAttribute('data-action');
    var sid = b.getAttribute('data-slot');
    if (action === 'unlike') {
      var state = MP.store.get();
      state.likes.splice(Number(b.getAttribute('data-index')), 1);
      MP.store.setLikes(state.likes);
    } else if (action === 'yes') {
      MP.store.choose(sid);
    } else if (action === 'unchoose') {
      MP.store.unchoose(sid);
    } else if (action === 'newidea') {
      var picked = MP.store.newIdea(sid);
      if (picked) {
        delete ui.noIdea[sid];
      } else {
        // No unused meal left: the store keeps the current meal, the page says so.
        var slotAfter = MP.store.get().slots[sid];
        ui.noIdea[sid] = slotAfter && slotAfter.mealId ? slotAfter.mealId : true;
      }
      saveUI();
    } else if (action === 'skip') {
      MP.store.skip(sid);
    } else if (action === 'unskip') {
      MP.store.unskip(sid);
    }
    render();
  });

  content.addEventListener('keydown', function (ev) {
    if (ev.target.id === 'like-input' && ev.key === 'Enter') {
      ev.preventDefault();
      addLike();
    }
  });

  content.addEventListener('change', function (ev) {
    var cb = ev.target;
    if (cb.matches('input[data-check]')) {
      var kind = cb.getAttribute('data-check');
      var state = MP.store.get();
      var days = state.schedule.days.slice();
      var types = state.schedule.types.slice();
      if (kind === 'day') {
        var n = Number(cb.getAttribute('data-value'));
        var at = days.indexOf(n);
        if (cb.checked && at === -1) days.push(n);
        if (!cb.checked && at !== -1) days.splice(at, 1);
        days.sort(function (a, b) { return a - b; });
      } else {
        var t = cb.getAttribute('data-value');
        var i = types.indexOf(t);
        if (cb.checked && i === -1) types.push(t);
        if (!cb.checked && i !== -1) types.splice(i, 1);
      }
      MP.store.setSchedule({ days: days, types: types });
      // Slots may have been dropped or recreated: forget exhaustion notes.
      ui.noIdea = {};
      saveUI();
    } else if (cb.matches('input[data-tick]')) {
      var key = cb.getAttribute('data-tick');
      if (cb.checked) ui.ticked[key] = true;
      else delete ui.ticked[key];
      saveUI();
      var item = cb.closest('.shop-item');
      if (item) item.classList.toggle('ticked', cb.checked);
    }
  });

  /* ---- render ---- */

  function render() {
    renderTabs();
    content.innerHTML = '';
    if (ui.tab === 'likes') content.appendChild(renderLikes());
    else if (ui.tab === 'schedule') content.appendChild(renderSchedule());
    else if (ui.tab === 'plan') content.appendChild(renderPlan());
    else content.appendChild(renderShopping());
  }

  render();
})();
