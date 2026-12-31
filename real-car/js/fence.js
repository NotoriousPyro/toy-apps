/* Real Car — fence: the corrupt shop buys everything the player stole.
 *
 * RC.fence = {
 *   offer()   dollars the shop pays now for all of it, 0 when there is none
 *   sell()    sells all of it: pays the wallet, empties RC.loot and returns
 *             the record of the sale; null when there is nothing to sell
 *   sales()   records of all sales, the oldest first:
 *             { items: [{ kind, name, count, value }], value, paid }
 * }
 *
 * The sale hides where the things came from, not who took them: wanted
 * stars stay and run out as always. The records are kept in the save
 * (save.js, `fenced`). */
window.RC = window.RC || {};
RC.fence = (function () {
  'use strict';

  var SHARE = 1 / 3;   /* of the full price; the shop takes the risk */

  function offer() {
    return Math.round(RC.loot.totalValue() * SHARE);
  }

  function sell() {
    var paid = offer();
    if (!(paid > 0)) return null;
    var data = RC.save.load();
    var record = { items: RC.loot.list(), value: RC.loot.totalValue(), paid: paid };
    data.fenced.push(record);
    data.loot.length = 0;
    /* addWallet writes the save: goods, record and money go in together */
    RC.save.addWallet(paid);
    return record;
  }

  function sales() {
    return RC.save.load().fenced.slice();
  }

  return { offer: offer, sell: sell, sales: sales };
})();
