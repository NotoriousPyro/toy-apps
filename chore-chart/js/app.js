/* Chore Chart page. Talks only to window.CC (js/store.js + js/plan.js).
 * Classic script, no modules. */
(function () {
  'use strict';

  var UI_KEY = 'chore-chart-ui';

  var DAYS = [
    { n: 1, name: 'Monday' }, { n: 2, name: 'Tuesday' }, { n: 3, name: 'Wednesday' },
    { n: 4, name: 'Thursday' }, { n: 5, name: 'Friday' }, { n: 6, name: 'Saturday' },
    { n: 7, name: 'Sunday' }
  ];
  var TABS = [
    { id: 'setup', name: 'Setup' },
    { id: 'week', name: 'Week' },
    { id: 'earnings', name: 'Earnings' },
    { id: 'parent', name: 'Parent' }
  ];
  var STATUS = { open: 'Open', ticked: 'Waiting for parent', approved: 'Approved' };

  var tabsBar = document.getElementById('tabs');
  var content = document.getElementById('content');

  function loadUI() {
    try {
      var raw = localStorage.getItem(UI_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && typeof saved === 'object' && saved.tab) {
          return { tab: saved.tab };
        }
      }
    } catch (e) {}
    return { tab: 'setup' };
  }

  var ui = loadUI();
  var newMemberRole = 'kid';
  var swap = null; // {instanceId, memberId?} while the swap flow is open
  var confirmRemove = null; // {action, id} while a remove awaits its 2nd tap

  function saveUI() {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) {}
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function button(label, className, id, action, dataKey, dataValue) {
    var b = el('button', className, label);
    b.type = 'button';
    if (id) b.id = id;
    if (action) b.setAttribute('data-action', action);
    if (dataKey) b.setAttribute(dataKey, dataValue);
    return b;
  }

  function dayName(n) {
    for (var i = 0; i < DAYS.length; i++) if (DAYS[i].n === n) return DAYS[i].name;
    return 'Day ' + n;
  }

  function fmtAmount(a) {
    return String(Math.round(a * 100) / 100);
  }

  function money(amount, currency) {
    return currency + fmtAmount(amount);
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* Who chores belong to: the kids, or everybody when there are no kids. */
  function earners(state) {
    var kids = state.members.filter(function (m) { return m.role === 'kid'; });
    return kids.length ? kids : state.members;
  }

  function choreOf(state, instance) {
    return findById(state.chores, instance.choreId);
  }

  function memberOf(state, instance) {
    return findById(state.members, instance.memberId);
  }

  /* What an armed remove would destroy besides the row itself: the target's
   * ticked and approved instances. The confirm says so before the second
   * tap deletes them. Returns null when nothing would be lost. */
  function lossNote(state, action, id) {
    var ticked = 0;
    var approved = 0;
    state.instances.forEach(function (inst) {
      var own = action === 'remove-member' ? inst.memberId === id : inst.choreId === id;
      if (!own) return;
      if (inst.status === 'ticked') ticked++;
      else if (inst.status === 'approved') approved++;
    });
    var parts = [];
    if (ticked) parts.push(ticked + (ticked === 1 ? ' tick' : ' ticks'));
    if (approved) parts.push(approved + (approved === 1 ? ' approval' : ' approvals'));
    if (!parts.length) return null;
    return 'Also lost: ' + parts.join(' and ') +
      (approved ? ' \u2014 the approved money stops counting' : '');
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
    swap = null;
    confirmRemove = null;
    saveUI();
    render();
  });

  /* ---- Setup ---- */

  function renderSetup() {
    var state = CC.store.get();
    var wrap = el('div', 'panel');

    wrap.appendChild(el('h2', null, 'Who is in the family?'));
    var list = el('div', 'rows');
    state.members.forEach(function (m) {
      var row = el('div', 'row');
      row.appendChild(el('span', 'row-name', m.name));
      var armedM = confirmRemove && confirmRemove.action === 'remove-member' && confirmRemove.id === m.id;
      if (armedM) {
        /* Armed row: the confirm pill takes the badge's and x's place, so
         * the name column never shrinks on narrow screens. When the member
         * has ticked or approved chores, a full-width note under the pill
         * says what the second tap would lose. */
        row.appendChild(button('Sure?', 'row-confirm', 'rm-member-' + m.id, 'remove-member', 'data-id', m.id));
        var lossM = lossNote(state, 'remove-member', m.id);
        if (lossM) row.appendChild(el('span', 'row-loss', lossM));
      } else {
        row.appendChild(el('span', 'badge role-' + m.role, m.role === 'kid' ? 'Kid' : 'Parent'));
        row.appendChild(button('\u00d7', 'row-x', 'rm-member-' + m.id, 'remove-member', 'data-id', m.id));
      }
      list.appendChild(row);
    });
    if (!state.members.length) {
      list.appendChild(el('p', 'hint', 'No members yet. Add the kids and a parent below.'));
    }
    wrap.appendChild(list);

    var form = el('div', 'form');
    var nameInput = el('input');
    nameInput.id = 'member-name';
    nameInput.type = 'text';
    nameInput.placeholder = 'Name';
    nameInput.setAttribute('autocomplete', 'off');
    nameInput.setAttribute('aria-label', 'Member name');
    form.appendChild(nameInput);
    var roles = el('div', 'role-picker');
    roles.appendChild(button('Kid', 'role-btn role-kid' + (newMemberRole === 'kid' ? ' active' : ''), 'role-kid', 'role', 'data-role', 'kid'));
    roles.appendChild(button('Parent', 'role-btn role-parent' + (newMemberRole === 'parent' ? ' active' : ''), 'role-parent', 'role', 'data-role', 'parent'));
    form.appendChild(roles);
    form.appendChild(button('Add member', 'big big-purple', 'add-member', 'add-member'));
    wrap.appendChild(form);

    wrap.appendChild(el('h2', null, 'Chores'));
    var chores = el('div', 'rows');
    state.chores.forEach(function (c) {
      var row = el('div', 'row');
      row.appendChild(el('span', 'row-name', c.name));
      var armedC = confirmRemove && confirmRemove.action === 'remove-chore' && confirmRemove.id === c.id;
      if (armedC) {
        row.appendChild(button('Sure?', 'row-confirm', 'rm-chore-' + c.id, 'remove-chore', 'data-id', c.id));
        var lossC = lossNote(state, 'remove-chore', c.id);
        if (lossC) row.appendChild(el('span', 'row-loss', lossC));
      } else {
        row.appendChild(el('span', 'row-meta', c.perWeek + '\u00d7/week'));
        row.appendChild(el('span', 'row-meta', money(c.worth, state.currency)));
        row.appendChild(button('\u00d7', 'row-x', 'rm-chore-' + c.id, 'remove-chore', 'data-id', c.id));
      }
      chores.appendChild(row);
    });
    if (!state.chores.length) {
      chores.appendChild(el('p', 'hint', 'No chores yet. Add them below: how often and what they are worth.'));
    }
    wrap.appendChild(chores);

    var cform = el('div', 'form form-grid');
    var cname = el('input');
    cname.id = 'chore-name';
    cname.type = 'text';
    cname.placeholder = 'Chore';
    cname.setAttribute('autocomplete', 'off');
    cname.setAttribute('aria-label', 'Chore name');
    var cper = el('input');
    cper.id = 'chore-perweek';
    cper.type = 'number';
    cper.min = '1';
    cper.max = '7';
    cper.value = '1';
    cper.setAttribute('aria-label', 'Times per week');
    var cworth = el('input');
    cworth.id = 'chore-worth';
    cworth.type = 'number';
    cworth.min = '0';
    cworth.step = '0.5';
    cworth.value = '1';
    cworth.setAttribute('aria-label', 'Worth');
    cform.appendChild(cname);
    var perWrap = el('label', 'mini-field');
    perWrap.appendChild(el('span', 'mini-label', 'Times a week'));
    perWrap.appendChild(cper);
    var worthWrap = el('label', 'mini-field');
    worthWrap.appendChild(el('span', 'mini-label', 'Worth'));
    worthWrap.appendChild(cworth);
    cform.appendChild(perWrap);
    cform.appendChild(worthWrap);
    cform.appendChild(button('Add chore', 'big big-teal', 'add-chore', 'add-chore'));
    wrap.appendChild(cform);

    wrap.appendChild(el('h2', null, 'Money'));
    var cur = el('div', 'form');
    var curInput = el('input');
    curInput.id = 'currency';
    curInput.type = 'text';
    curInput.maxLength = 4;
    curInput.value = state.currency;
    curInput.setAttribute('aria-label', 'Currency symbol');
    cur.appendChild(el('span', 'row-name', 'Symbol'));
    cur.appendChild(curInput);
    wrap.appendChild(cur);
    return wrap;
  }

  /* ---- Week ---- */

  function instanceCard(state, inst) {
    var chore = choreOf(state, inst);
    var member = memberOf(state, inst);
    var card = el('div', 'inst st-' + inst.status);
    var top = el('div', 'inst-top');
    top.appendChild(el('span', 'inst-chore', chore ? chore.name : 'Chore'));
    top.appendChild(el('span', 'inst-worth', chore ? money(chore.worth, state.currency) : ''));
    card.appendChild(top);
    var mid = el('div', 'inst-mid');
    mid.appendChild(el('span', 'inst-member', member ? member.name : '?'));
    mid.appendChild(el('span', 'badge st-badge-' + inst.status, STATUS[inst.status] || inst.status));
    card.appendChild(mid);
    var buttons = el('div', 'inst-buttons');
    if (inst.status === 'open') {
      buttons.appendChild(button('Tick', 'big big-teal', 'tick-' + inst.id, 'tick', 'data-id', inst.id));
    } else if (inst.status === 'ticked') {
      buttons.appendChild(button('Un-tick', 'big big-grey', 'untick-' + inst.id, 'untick', 'data-id', inst.id));
    }
    buttons.appendChild(button('Swap', 'big big-blue', 'swap-' + inst.id, 'swap', 'data-id', inst.id));
    card.appendChild(buttons);
    return card;
  }

  function renderSwapPanel(state) {
    var inst = findById(state.instances, swap.instanceId);
    if (!inst) { swap = null; return null; }
    var chore = choreOf(state, inst);
    var panel = el('div', 'swap-panel');
    if (!swap.memberId) {
      var owner = memberOf(state, inst);
      panel.appendChild(el('p', 'swap-title',
        'Swap \u201c' + (chore ? chore.name : 'chore') + '\u201d' +
        (owner ? ' (' + owner.name + ')' : '') + ' \u2014 who takes it?'));
      panel.appendChild(el('p', 'swap-note', 'The chore and its worth move together.'));
      var targets = earners(state).filter(function (m) { return m.id !== inst.memberId; });
      if (!targets.length) {
        panel.appendChild(el('p', 'hint', 'Nobody else to swap with yet. Add another kid in Setup.'));
      }
      targets.forEach(function (m) {
        panel.appendChild(button(m.name, 'big big-blue swap-btn', 'swap-to-' + m.id, 'swap-to', 'data-member', m.id));
      });
    } else {
      var target = findById(state.members, swap.memberId);
      if (!target) { swap = null; return null; }
      panel.appendChild(el('p', 'swap-title', 'Pick one of ' + target.name + '\u2019s chores to swap for:'));
      var theirs = state.instances.filter(function (i) { return i.memberId === target.id; });
      if (!theirs.length) {
        panel.appendChild(el('p', 'hint', target.name + ' has no chores this week.'));
      }
      theirs.forEach(function (i) {
        var c = choreOf(state, i);
        panel.appendChild(button(
          (c ? c.name : 'Chore') + ' (' + dayName(i.day) + ')',
          'big big-blue swap-btn', 'swap-with-' + i.id, 'swap-with', 'data-instance', i.id));
      });
      panel.appendChild(button('Hand over (give without receiving)', 'big big-orange', 'swap-hand', 'swap-hand'));
    }
    panel.appendChild(button('Cancel', 'big big-grey', 'swap-cancel', 'swap-cancel'));
    return panel;
  }

  function renderWeek() {
    var state = CC.store.get();
    if (swap && !findById(state.instances, swap.instanceId)) swap = null;
    var wrap = el('div', 'panel');
    var head = el('div', 'week-head');
    head.appendChild(el('h2', null, 'This week'));
    head.appendChild(button('New plan', 'big big-orange', 'new-plan', 'rebalance'));
    wrap.appendChild(head);
    wrap.appendChild(el('p', 'hint', 'New plan re-assigns the open chores. Ticked and approved chores stay put. A ticked chore waits for a parent to approve it in the Parent tab.'));

    if (!state.members.length) {
      wrap.appendChild(el('p', 'hint', 'No members yet. Add the family in Setup first.'));
      return wrap;
    }
    if (!state.chores.length) {
      wrap.appendChild(el('p', 'hint', 'No chores yet. Add chores in Setup first.'));
      return wrap;
    }

    DAYS.forEach(function (d) {
      var section = el('section', 'day');
      var today = new Date().getDay(); // 0=Sun .. 6=Sat
      var todayN = today === 0 ? 7 : today;
      section.appendChild(el('h3', 'day-name', d.name + (d.n === todayN ? ' (today)' : '')));
      var mine = state.instances.filter(function (i) { return i.day === d.n; });
      if (!mine.length) {
        section.appendChild(el('p', 'day-empty', 'No chores planned'));
      }
      mine.forEach(function (inst) {
        section.appendChild(instanceCard(state, inst));
        if (swap && swap.instanceId === inst.id) {
          var panel = renderSwapPanel(state);
          if (panel) section.appendChild(panel);
        }
      });
      wrap.appendChild(section);
    });
    return wrap;
  }

  /* ---- Earnings ---- */

  function renderEarnings() {
    var state = CC.store.get();
    var totals = CC.store.earnings();
    var wrap = el('div', 'panel');
    wrap.appendChild(el('h2', null, 'Earnings this week'));
    var who = earners(state);
    if (!who.length) {
      wrap.appendChild(el('p', 'hint', 'No members yet. Add the family in Setup first.'));
      return wrap;
    }
    var list = el('div', 'rows');
    who.forEach(function (m) {
      var row = el('div', 'row');
      row.appendChild(el('span', 'row-name', m.name));
      row.appendChild(el('span', 'row-money', money(totals[m.id] || 0, state.currency)));
      if (state.paid[m.id]) row.appendChild(el('span', 'badge badge-paid', 'Paid'));
      list.appendChild(row);
    });
    wrap.appendChild(list);
    wrap.appendChild(el('p', 'hint', 'Money counts when a parent approves a chore in the Parent tab.'));
    return wrap;
  }

  /* ---- Parent ---- */

  function parentInstanceCard(state, inst, actions) {
    var chore = choreOf(state, inst);
    var member = memberOf(state, inst);
    var card = el('div', 'inst st-' + inst.status);
    var top = el('div', 'inst-top');
    top.appendChild(el('span', 'inst-chore', chore ? chore.name : 'Chore'));
    top.appendChild(el('span', 'inst-worth', chore ? money(chore.worth, state.currency) : ''));
    card.appendChild(top);
    var mid = el('div', 'inst-mid');
    mid.appendChild(el('span', 'inst-member', (member ? member.name : '?') + ' \u00b7 ' + dayName(inst.day)));
    mid.appendChild(el('span', 'badge st-badge-' + inst.status, STATUS[inst.status] || inst.status));
    card.appendChild(mid);
    var buttons = el('div', 'inst-buttons');
    actions.forEach(function (a) {
      buttons.appendChild(button(a.label, 'big ' + a.cls, a.id, a.action, 'data-id', inst.id));
    });
    card.appendChild(buttons);
    return card;
  }

  function renderParent() {
    var state = CC.store.get();
    var totals = CC.store.earnings();
    var wrap = el('div', 'panel');
    wrap.appendChild(el('h2', null, 'Parent area'));

    wrap.appendChild(el('h3', null, 'Waiting for approval'));
    var waiting = state.instances.filter(function (i) { return i.status === 'ticked'; });
    if (!waiting.length) {
      wrap.appendChild(el('p', 'hint', 'Nothing waiting for approval.'));
    }
    waiting.forEach(function (inst) {
      wrap.appendChild(parentInstanceCard(state, inst, [
        { label: 'Done well', cls: 'big-green', id: 'approve-' + inst.id, action: 'approve' },
        { label: 'Not done well', cls: 'big-grey', id: 'reject-' + inst.id, action: 'reject' }
      ]));
    });

    wrap.appendChild(el('h3', null, 'Approved'));
    var approved = state.instances.filter(function (i) { return i.status === 'approved'; });
    if (!approved.length) {
      wrap.appendChild(el('p', 'hint', 'Nothing approved yet.'));
    }
    approved.forEach(function (inst) {
      wrap.appendChild(parentInstanceCard(state, inst, [
        { label: 'Un-approve', cls: 'big-grey', id: 'unapprove-' + inst.id, action: 'unapprove' },
        { label: 'Not done well', cls: 'big-grey', id: 'reject-' + inst.id, action: 'reject' }
      ]));
    });

    wrap.appendChild(el('h3', null, 'Mark paid'));
    var who = earners(state);
    if (!who.length) {
      wrap.appendChild(el('p', 'hint', 'No members yet. Add the family in Setup first.'));
    }
    who.forEach(function (m) {
      var row = el('div', 'row');
      row.appendChild(el('span', 'row-name', m.name));
      row.appendChild(el('span', 'row-money', money(totals[m.id] || 0, state.currency)));
      if (state.paid[m.id]) {
        row.appendChild(el('span', 'badge badge-paid', 'Paid'));
        row.appendChild(button('Undo', 'big big-grey', 'unpaid-' + m.id, 'unpaid', 'data-member', m.id));
      } else {
        row.appendChild(button('Mark paid', 'big big-green', 'paid-' + m.id, 'paid', 'data-member', m.id));
      }
      wrap.appendChild(row);
    });
    return wrap;
  }

  /* ---- events ---- */

  content.addEventListener('click', function (ev) {
    var armedRemove = confirmRemove;
    confirmRemove = null;
    var roleBtn = ev.target.closest('button[data-role]');
    if (roleBtn) {
      newMemberRole = roleBtn.getAttribute('data-role');
      var kids = document.getElementById('role-kid');
      var parents = document.getElementById('role-parent');
      if (kids) kids.classList.toggle('active', newMemberRole === 'kid');
      if (parents) parents.classList.toggle('active', newMemberRole === 'parent');
      return;
    }
    var b = ev.target.closest('button[data-action]');
    if (!b) return;
    var action = b.getAttribute('data-action');
    var id = b.getAttribute('data-id');
    if (action === 'add-member') {
      var nameInput = document.getElementById('member-name');
      var name = nameInput ? nameInput.value : '';
      if (CC.store.addMember(name, newMemberRole)) {
        if (nameInput) nameInput.value = '';
      }
    } else if (action === 'remove-member' || action === 'remove-chore') {
      /* A mis-tapped × used to delete a member or chore and regenerate the
       * week (wiping ticks and approvals) with no warning. Now the first
       * tap arms a "Sure?" button; only the second tap on the same button
       * removes. Any other tap disarms. */
      if (armedRemove && armedRemove.action === action && armedRemove.id === id) {
        if (action === 'remove-member') CC.store.removeMember(id);
        else CC.store.removeChore(id);
      } else {
        confirmRemove = { action: action, id: id };
      }
    } else if (action === 'add-chore') {
      var cname = document.getElementById('chore-name');
      var cper = document.getElementById('chore-perweek');
      var cworth = document.getElementById('chore-worth');
      if (CC.store.addChore(cname ? cname.value : '', cper ? cper.value : 1, cworth ? cworth.value : 0)) {
        if (cname) cname.value = '';
        if (cper) cper.value = '1';
        if (cworth) cworth.value = '1';
      }
    } else if (action === 'rebalance') {
      CC.plan.rebalance();
      swap = null;
    } else if (action === 'tick') {
      CC.plan.tick(id);
    } else if (action === 'untick') {
      CC.plan.untick(id);
    } else if (action === 'swap') {
      swap = { instanceId: id };
    } else if (action === 'swap-to') {
      if (swap) swap.memberId = b.getAttribute('data-member');
    } else if (action === 'swap-with') {
      if (swap && swap.memberId) {
        CC.plan.swap(swap.instanceId, swap.memberId, b.getAttribute('data-instance'));
        swap = null;
      }
    } else if (action === 'swap-hand') {
      if (swap && swap.memberId) {
        CC.plan.swap(swap.instanceId, swap.memberId, null);
        swap = null;
      }
    } else if (action === 'swap-cancel') {
      swap = null;
    } else if (action === 'approve') {
      CC.plan.approve(id);
    } else if (action === 'unapprove') {
      CC.plan.unapprove(id);
    } else if (action === 'reject') {
      CC.plan.reject(id);
    } else if (action === 'paid') {
      CC.store.setPaid(b.getAttribute('data-member'), true);
    } else if (action === 'unpaid') {
      CC.store.setPaid(b.getAttribute('data-member'), false);
    }
    render();
  });

  content.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter') return;
    if (ev.target.id === 'member-name') {
      ev.preventDefault();
      var add = document.getElementById('add-member');
      if (add) add.click();
    } else if (ev.target.id === 'chore-name') {
      ev.preventDefault();
      var addChore = document.getElementById('add-chore');
      if (addChore) addChore.click();
    }
  });

  content.addEventListener('change', function (ev) {
    if (ev.target.id === 'currency') {
      CC.store.setCurrency(ev.target.value);
      render();
    }
  });

  /* ---- render ---- */

  function render() {
    renderTabs();
    content.innerHTML = '';
    if (ui.tab === 'setup') content.appendChild(renderSetup());
    else if (ui.tab === 'week') content.appendChild(renderWeek());
    else if (ui.tab === 'earnings') content.appendChild(renderEarnings());
    else content.appendChild(renderParent());
  }

  render();
})();
