/* Mount in the map's destination pane. Refresh when opening the map or
 * changing the origin. Selection requests a preview; guidance stays live. */
window.RC = window.RC || {};
RC.satnavSearch = (function () {
  'use strict';
  var serial = 0;

  function mount(parent, onSelect) {
    var id = 'destinations-' + (++serial);
    var root = document.createElement('section');
    root.className = 'satnav-search';
    root.setAttribute('aria-label', 'Destinations');
    root.innerHTML = [
      '<style>',
      '.satnav-search{display:flex;flex-direction:column;box-sizing:border-box;height:fit-content;',
      'min-height:0;max-height:min(100%,75vh);background:#101d2cf5;color:white;border-radius:14px;',
      'padding:10px;font:15px/1.3 system-ui,sans-serif;pointer-events:auto}',
      '.satnav-search header{display:flex;align-items:center;background:#24374a;',
      'border-radius:9px;padding-left:12px;color:#bdeaff}',
      '.satnav-search header:focus-within{box-shadow:0 0 0 2px #75e7dc}',
      '.satnav-search input{width:100%;min-width:0;outline:none;border:0;background:none;',
      'color:white;font:inherit;font-size:16px;padding:12px 8px;user-select:text;-webkit-user-select:text}',
      '.satnav-search input::placeholder{color:#c4d2df}',
      '.satnav-search button{min-width:44px;height:44px;border:0;background:none;',
      'color:white;font-size:24px;cursor:pointer;touch-action:manipulation}',
      '.satnav-search small{padding:10px 9px 6px;color:#b9cbde;font-size:12px}',
      '.satnav-search [role=listbox]{overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y}',
      '.satnav-search [role=option]{display:flex;align-items:center;justify-content:space-between;',
      'gap:6px;padding:7px 10px;min-height:46px;box-sizing:border-box;',
      'border-radius:8px;cursor:pointer;overflow-wrap:anywhere}',
      '.satnav-search [role=option]:hover{background:#24374a}',
      '.satnav-search [role=option] canvas{width:20px;height:20px;flex:none}',
      '.satnav-search [role=option] b{flex:1;font-weight:400}',
      '.satnav-search [aria-selected=true]{background:#175256;box-shadow:inset 3px 0 #75e7dc}',
      '.satnav-search span{color:#a8f4e8;font-size:13px;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '</style>',
      '<header><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"',
      ' fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="8" r="6"/>',
      '<path d="M12 12L18 18"/></svg>',
      '<input role="combobox" aria-label="Find a destination" placeholder="Find a destination"',
      ' aria-expanded="true" aria-autocomplete="list" autocomplete="off" spellcheck="false"',
      ' enterkeyhint="search" aria-controls="' + id + '">',
      '<button type="button" aria-label="Clear search" hidden>×</button></header>',
      '<small role="status"></small>',
      '<div role="listbox" aria-label="Destinations by road distance" id="' + id + '"></div>'
    ].join('');
    parent.appendChild(root);
    var input = root.querySelector('input'), reset = root.querySelector('button');
    var status = root.querySelector('small'), list = root.lastElementChild;
    var places = [], matches = [], current = -1;

    function highlight(i) {
      if (current >= 0) list.children[current].setAttribute('aria-selected', 'false');
      current = i;
      var row = list.children[i];
      if (!row) return;
      row.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    }

    function select(i) {
      if (!matches[i]) return;
      highlight(i);
      input.blur();
      onSelect(matches[i].id);
    }

    function filter() {
      var query = input.value.trim().toLowerCase();
      reset.hidden = !input.value;
      matches = places.filter(function (p) {
        return p.name.toLowerCase().indexOf(query) !== -1;
      });
      status.textContent = !matches.length ? 'No destinations found' :
        query ? matches.length + (matches.length === 1 ? ' result' : ' results') + ' · Nearest by road' : 'Nearest by road';
      list.textContent = '';
      input.removeAttribute('aria-activedescendant');
      current = -1;
      matches.forEach(function (p, i) {
        var row = document.createElement('div'), distance = document.createElement('span');
        row.id = id + '-' + i;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', 'false');
        var name = document.createElement('b');
        name.textContent = p.name;
        /* the sign the place wears on the map */
        var sign = document.createElement('canvas');
        sign.width = sign.height = 40;
        sign.setAttribute('aria-hidden', 'true');
        if (RC.minimap3d.badge) sign.getContext('2d').drawImage(RC.minimap3d.badge(p.kind), 0, 0, 40, 40);
        row.appendChild(sign);
        row.appendChild(name);
        distance.textContent = !isFinite(p.metres) ? 'No route' : p.metres >= 1000 ?
          (p.metres / 1000).toFixed(1) + ' km' : Math.round(p.metres) + ' m';
        row.appendChild(distance);
        row.onclick = function () { select(i); };
        list.appendChild(row);
      });
      list.scrollTop = 0;
      if (matches.length) highlight(0);
    }

    function refresh() {
      var me = RC.satnavPosition.state();
      var from = { x: me.pos.x, z: me.pos.z, heading: me.mode === 'foot' ? undefined : me.heading };
      places = RC.minimap3d.destinations().map(function (p) {
        var route = RC.satnav.route(from, p.id);
        return { id: p.id, name: p.name, kind: p.kind, metres: route.ok ? route.length + route.join : Infinity };
      });
      places.sort(function (a, b) { return a.metres - b.metres || a.name.localeCompare(b.name); });
      filter();
    }

    function clear() { input.value = ''; filter(); }
    function focus() { input.focus(); }
    reset.onclick = function () { clear(); focus(); };
    input.oninput = filter;
    root.onkeydown = function (e) {
      if (e.key === 'Escape' && !input.value) return;
      e.stopPropagation();
      if (e.isComposing || e.target !== input) return;
      if (e.key === 'Escape') clear();
      else if (e.key === 'ArrowDown') highlight(Math.min(matches.length - 1, current + 1));
      else if (e.key === 'ArrowUp' && matches.length) highlight(Math.max(0, current - 1));
      else if (e.key === 'Enter') select(current);
      else return;
      e.preventDefault();
    };
    refresh();
    return { refresh: refresh, focus: focus, clear: clear, destroy: function () { root.remove(); } };
  }

  return { mount: mount };
})();
