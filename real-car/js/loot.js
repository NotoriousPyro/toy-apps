/* Real Car — loot: what the player has stolen and still carries.
 *
 * RC.loot = {
 *   add(kind, from?) take one thing; false when the kind is unknown or the
 *                    thing is gone already. Cash goes straight into the
 *                    wallet, all else into the bag. from, all optional:
 *                      item   which one of its kind: the valuable's name
 *                      house  the house it stood in, and
 *                      index  its place in the valuables of that house
 *                      at     where it happened, handed on to onTheft
 *   remove(kind)     take one out, by kind or item; false when there is none
 *   taken(house)     indexes of the valuables that are gone from that house
 *   gone(house, index, keep)  somebody else took it: false when it was gone
 *                    already. keep writes it into this save (the LAN host's),
 *                    else it is gone only until forget()
 *   all()            every house's taken indexes
 *   emptied(house, valuables)   true when none of them is left
 *   list()           [{ kind, item, name, count, value }], value is for one,
 *                    item is its key in RC.lootIcons
 *   totalValue()     dollars for all of it, at full price
 *   onTheft(fn)      fn({ kind, item, value, at }) after each add; returns a
 *                    function that ends it. Witnesses, alarms and wanted
 *                    stars belong to whoever listens here
 * }
 *
 * A kind is a factory name of RC.models.loot, the same word as `kind` in
 * the valuables of a house (js/models/interiors.js). Never pass the `name`
 * there ("Television"): an unknown word is refused with a warning.
 * A house is any word that is the same after a reload, such as "-426,-474".
 * The save (save.js) keeps the things as a list of items in `loot`, and
 * what is gone from each house in `robbed`, until a new game. */
window.RC = window.RC || {};
RC.loot = (function () {
  'use strict';

  /* Dollars new. All a house holds is worth about two cars from the
     dealer; the shop that buys stolen goods pays only a part of it. */
  var GOODS = {
    camera: { name: 'Camera', value: 50 },
    jewellery: { name: 'Jewellery', value: 90 },
    cash: { name: 'Cash', value: 40 },
    tv: { name: 'Television', value: 75 },
    electronics: { name: 'Electronics', value: 30 },
    microwave: { name: 'Microwave', value: 30, kind: 'electronics' },
    console: { name: 'Game console', value: 30, kind: 'electronics' },
    phone: { name: 'Phone', value: 30, kind: 'electronics' },
    radio: { name: 'Radio', value: 30, kind: 'electronics' },
    laptop: { name: 'Laptop', value: 60 },
    wristwatch: { name: 'Wristwatch', value: 45 },
    necklace: { name: 'Necklace', value: 60 }
  };
  var listeners = [];
  var elsewhere = {};        /* gone in the LAN game we joined, not saved */

  function has(object, key) {
    return !!object && Object.prototype.hasOwnProperty.call(object, key);
  }

  function kindOf(item) {
    return GOODS[item].kind || item;
  }

  function known(kind) {
    var ok = has(GOODS, kind) && has(RC.models && RC.models.loot, kind);
    if (!ok) {
      console.warn('RC.loot: unknown kind "' + kind + '". Use one of: ' +
        Object.keys(GOODS).filter(function (k) { return !GOODS[k].kind; }).join(', ') + '.');
    }
    return ok;
  }

  /* the item of a kind by its name or key; the kind itself when it has none */
  function itemOf(kind, name) {
    var items = Object.keys(GOODS).filter(function (k) { return GOODS[k].kind === kind; });
    if (!name || !items.length) return kind;
    var found = items.filter(function (k) { return k === name || GOODS[k].name === name; })[0];
    if (!found) {
      console.warn('RC.loot: unknown item "' + name + '" of ' + kind + '. Use one of: ' +
        items.map(function (k) { return GOODS[k].name; }).join(', ') + '.');
    }
    return found || kind;
  }

  function add(kind, from) {
    if (!known(kind)) return false;
    from = from || {};
    var data = RC.save.load(), item = itemOf(kind, from.item);
    if (from.house) {
      if (!(Number.isInteger(from.index) && from.index >= 0)) {
        console.warn('RC.loot: a thing from house "' + from.house + '" needs its index.');
        return false;
      }
      if (taken(from.house).indexOf(from.index) >= 0) return false;
      data.robbed[from.house] = (has(data.robbed, from.house) ? data.robbed[from.house] : []).concat(from.index);
    }
    /* addWallet writes the save too */
    if (kind === 'cash') RC.save.addWallet(GOODS.cash.value);
    else {
      data.loot.push(item);
      RC.save.save();
    }
    /* the thing is taken, whatever happens to those who listen */
    listeners.slice().forEach(function (fn) {
      try {
        fn({ kind: kind, item: item, value: GOODS[item].value, at: from.at || null });
      } catch (e) {
        console.error('RC.loot: an onTheft listener failed.', e);
      }
    });
    return true;
  }

  function remove(kind) {
    if (!has(GOODS, kind) && !known(kind)) return false;
    var kept = RC.save.load().loot, i = kept.indexOf(kind);
    if (i < 0) i = kept.findIndex(function (k) { return has(GOODS, k) && kindOf(k) === kind; });
    if (i < 0) return false;
    kept.splice(i, 1);
    RC.save.save();
    return true;
  }

  function taken(house) {
    var robbed = RC.save.load().robbed;
    var list = has(robbed, house) ? robbed[house].slice() : [];
    return has(elsewhere, house) ? list.concat(elsewhere[house]) : list;
  }

  function gone(house, index, keep) {
    if (taken(house).indexOf(index) >= 0) return false;
    if (keep) {
      var data = RC.save.load();
      data.robbed[house] = (has(data.robbed, house) ? data.robbed[house] : []).concat(index);
      RC.save.save();
    } else elsewhere[house] = (has(elsewhere, house) ? elsewhere[house] : []).concat(index);
    return true;
  }

  function all() {
    var out = {};
    Object.keys(RC.save.load().robbed).concat(Object.keys(elsewhere)).forEach(function (house) {
      out[house] = taken(house);
    });
    return out;
  }

  function forget() { elsewhere = {}; }

  function emptied(house, valuables) {
    var gone = taken(house);
    return valuables.every(function (v, i) { return gone.indexOf(i) >= 0; });
  }

  function list() {
    var kept = RC.save.load().loot;
    return Object.keys(GOODS).map(function (item) {
      return { kind: kindOf(item), item: item, name: GOODS[item].name, value: GOODS[item].value,
        count: kept.filter(function (k) { return k === item; }).length };
    }).filter(function (item) { return item.count > 0; });
  }

  function totalValue() {
    return list().reduce(function (sum, item) { return sum + item.count * item.value; }, 0);
  }

  function onTheft(fn) {
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (other) { return other !== fn; });
    };
  }

  return { add: add, remove: remove, taken: taken, gone: gone, all: all, forget: forget, emptied: emptied, list: list,
    totalValue: totalValue, onTheft: onTheft };
})();
