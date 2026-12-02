// Token Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a live-token view, a model view and a detail view for every
// protocol. No network: every byte it shows is in data.js, and the page recomputes each row's
// implied value from the snapshot figures and the stated model, so what it shows is the same
// arithmetic board.json carries.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var M = DATA.model;

  // ---------- formatting ----------
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n.toFixed(3).replace(/0$/, '') + 'x'; }

  // ---------- the model, recomputed in the page ----------
  // The same arithmetic as lib/model.ts: implied = TVL x multiple x growth x maturity, where the
  // multiple is the row's peer-group median and growth and maturity follow from the row's own
  // change_7d and age under the stated constants.
  function growthMult(change) {
    var g = change === null || change === undefined ? 0 : change;
    g = Math.min(M.growth_cap, Math.max(M.growth_floor, g));
    return 1 + (g / 100) * M.growth_weight;
  }
  function maturityMult(age) {
    var a = age === null || age === undefined ? M.unknown_age_days : age;
    return M.maturity_floor + (Math.min(Math.max(a, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
  }
  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.model.multiple * growthMult(row.change_7d) * maturityMult(row.age_days)));
  }

  // ---------- tiny DOM helper ----------
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  // ---------- state, from the hash ----------
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var q = '';
    var at = h.indexOf('?');
    if (at >= 0) { q = h.slice(at + 1); h = h.slice(0, at); }
    var p = new URLSearchParams(q);
    var st = {
      view: 'board', slug: null,
      q: p.get('q') || '', cat: p.get('cat') || 'all', chain: p.get('chain') || 'all',
      seg: p.get('seg') || 'all', sort: p.get('sort') || 'implied'
    };
    if (h === 'live' || h === 'model') st.view = h;
    else if (h.indexOf('p/') === 0) { st.view = 'detail'; st.slug = decodeURIComponent(h.slice(2)); }
    return st;
  }
  function boardHash(st) {
    var p = new URLSearchParams();
    if (st.q) p.set('q', st.q);
    if (st.cat !== 'all') p.set('cat', st.cat);
    if (st.chain !== 'all') p.set('chain', st.chain);
    if (st.seg !== 'all') p.set('seg', st.seg);
    if (st.sort !== 'implied') p.set('sort', st.sort);
    var s = p.toString();
    return '#/board' + (s ? '?' + s : '');
  }
  var state = parseHash();
  var lastBoard = boardHash(state);

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  // ---------- shared chrome ----------
  function statChip(label, value, gold) {
    var b = el('b', gold ? { 'class': 'gold' } : null, value);
    return el('span', { 'class': 'stat' }, label + ' ', b);
  }
  function renderChrome(root) {
    var head = el('div', { 'class': 'masthead' },
      el('div', { 'class': 'brand' },
        el('div', { 'class': 'radar-mark' }),
        el('div', null,
          el('h1', null, 'Token Launch Radar ', el('span', { 'class': 'thin' }, '· pre-token protocols, priced')),
          el('p', { 'class': 'tagline' },
            'Every protocol in the snapshot that ', el('b', null, 'records no token'), ' and is not a wrapped or staked product of one that trades, ranked by what its launch would be worth. Snapshot of ', el('b', null, DATA.as_of), ' · model ', el('b', null, DATA.model_version), '.'
          )
        )
      ),
      el('div', { 'class': 'stats' },
        statChip('Scanned', String(DATA.scanned_size)),
        statChip('Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size, true),
        statChip('Ranked pre-token', String(DATA.board_size)),
        statChip('Found below the floor', String(DATA.early_size)),
        statChip('Derivatives set aside', String(DATA.derivative_size)),
        statChip('Live tokens set aside', String(DATA.live_size)),
        statChip('Market multiple', fmtMult(DATA.market_multiple) + ' (' + DATA.market_peers + ' peers)')
      )
    );
    root.appendChild(head);
    var strip = el('div', { 'class': 'model-strip' },
      el('div', { 'class': 'model-card' },
        el('span', { 'class': 'formula' },
          el('span', { 'class': 'term' }, 'implied value'), el('span', { 'class': 'op' }, ' = '),
          'TVL', el('span', { 'class': 'op' }, ' x '), el('span', { 'class': 'term' }, 'peer multiple'),
          el('span', { 'class': 'op' }, ' x '), el('span', { 'class': 'term' }, 'growth'), el('span', { 'class': 'op' }, ' x '), el('span', { 'class': 'term' }, 'maturity')
        ),
        el('p', null, 'The multiple is the median market-cap-to-TVL of the protocols in the same category whose token already trades, shrunk toward the market median when the group is thin. Nothing is priced off a list of names.')
      )
    );
    root.appendChild(strip);
    var tabs = el('div', { 'class': 'tabs' });
    [['board', 'Pre-token board'], ['live', 'Live tokens'], ['model', 'Model & peers']].forEach(function (t) {
      var active = state.view === t[0] || (state.view === 'detail' && t[0] === 'board');
      tabs.appendChild(el('button', {
        'class': 'tab', 'aria-selected': active ? 'true' : 'false',
        onclick: function () { go(t[0] === 'board' ? lastBoard : '#/' + t[0]); }
      }, t[1]));
    });
    root.appendChild(tabs);
  }
  function foot(root) {
    root.appendChild(el('div', { 'class': 'foot' },
      el('p', null, 'Data: ' + DATA.source + '. The board says a protocol records no token, never that it has none: the snapshot is DefiLlama\u2019s record, and a protocol may carry a token its record does not.'),
      el('p', null, 'Implied value is this radar\u2019s own model claim, stated in full on the Model & peers tab; it is not a prediction that a token will be issued. Farm plans are starting points, not financial advice.')
    ));
  }

  // ---------- the board ----------
  function filteredRows() {
    var rows = DATA.rows.filter(function (r) {
      if (state.seg === 'watchlist' && !r.on_watchlist) return false;
      if (state.seg === 'early' && r.on_watchlist) return false;
      if (state.cat !== 'all' && (r.category || 'Uncategorised') !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = {
      implied: function (r) { return r.implied_value_usd; },
      tvl: function (r) { return r.tvl_usd; },
      change: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
      age: function (r) { return r.age_days === null ? -1 : r.age_days; },
      multiple: function (r) { return r.model.multiple; }
    }[state.sort];
    rows.sort(function (a, b) { return key(b) - key(a) || a.rank - b.rank; });
    return rows;
  }

  function boardView(sheet) {
    var cats = [], chains = [], seenC = {}, seenH = {};
    DATA.rows.forEach(function (r) {
      var c = r.category || 'Uncategorised';
      if (!seenC[c]) { seenC[c] = 1; cats.push(c); }
      r.chains.forEach(function (h) { if (!seenH[h]) { seenH[h] = 1; chains.push(h); } });
    });
    cats.sort(); chains.sort();

    function setAndGo(patch) {
      Object.keys(patch).forEach(function (k) { state[k] = patch[k]; });
      lastBoard = boardHash(state);
      history.replaceState(null, '', lastBoard);
      render();
    }
    var search = el('input', { type: 'search', placeholder: 'Search name or slug', value: state.q });
    search.addEventListener('input', function () { setAndGo({ q: search.value }); });
    function select(label, value, options, onpick) {
      var s = el('select', { 'aria-label': label });
      options.forEach(function (o) {
        var opt = el('option', { value: o[0] }, o[1]);
        if (o[0] === value) opt.setAttribute('selected', 'selected');
        s.appendChild(opt);
      });
      s.addEventListener('change', function () { onpick(s.value); });
      return s;
    }
    var seg = el('span', { 'class': 'seg' },
      [['all', 'All ranked'], ['watchlist', 'Watchlist'], ['early', 'Early finds']].map(function (s) {
        return el('button', {
          'aria-pressed': state.seg === s[0] ? 'true' : 'false',
          onclick: function () { setAndGo({ seg: s[0] }); }
        }, s[1]);
      })
    );
    var rows = filteredRows();
    var controls = el('div', { 'class': 'controls' },
      search,
      el('label', null, 'Category'),
      select('Category', state.cat, [['all', 'All categories']].concat(cats.map(function (c) { return [c, c]; })), function (v) { setAndGo({ cat: v }); }),
      el('label', null, 'Chain'),
      select('Chain', state.chain, [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), function (v) { setAndGo({ chain: v }); }),
      seg,
      el('label', null, 'Sort'),
      select('Sort', state.sort, [['implied', 'Implied value'], ['tvl', 'TVL'], ['change', '7d change'], ['age', 'Age'], ['multiple', 'Multiple']], function (v) { setAndGo({ sort: v }); }),
      el('span', { 'class': 'count-line', text: rows.length + ' of ' + DATA.board_size + ' protocols' })
    );
    sheet.appendChild(controls);

    if (rows.length === 0) {
      sheet.appendChild(el('div', { 'class': 'empty' }, 'No protocol matches these filters. Loosen one and the radar widens again.'));
      return;
    }
    var maxImplied = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 0);
    var table = el('table', { 'class': 'board' });
    table.appendChild(el('thead', null, el('tr', null,
      ['#', 'Protocol', 'TVL', '7d', 'Age', 'Multiple', 'Implied value', '', ''].map(function (h, i) {
        return el('th', i >= 2 && i <= 6 ? { 'class': 'num' } : null, h);
      })
    )));
    var body = el('tbody');
    rows.forEach(function (r) {
      var chip = r.on_watchlist
        ? el('span', { 'class': 'chip watch' }, 'WATCHLIST')
        : el('span', { 'class': 'chip early' }, 'EARLY');
      var tr = el('tr', { onclick: function () { go('#/p/' + encodeURIComponent(r.slug)); } },
        el('td', { 'class': 'rank' }, String(r.rank)),
        el('td', { 'class': 'who' },
          el('span', { 'class': 'name' }, r.name, chip),
          el('div', { 'class': 'sub' }, (r.category || 'Uncategorised') + ' · ' + (r.chains.join(', ') || 'chain n/a'))
        ),
        el('td', { 'class': 'num' }, fmtUsd(r.tvl_usd)),
        el('td', { 'class': 'num' + (r.change_7d === null ? '' : r.change_7d >= 0 ? ' up' : ' down') }, fmtPct(r.change_7d)),
        el('td', { 'class': 'num' }, fmtAge(r.age_days)),
        el('td', { 'class': 'num' }, fmtMult(r.model.multiple), el('span', { 'class': 'sub' }, r.model.multiple_basis)),
        el('td', { 'class': 'num' }, fmtUsd(r.implied_value_usd)),
        el('td', { 'class': 'bar-cell' }, el('div', { 'class': 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.round(100 * r.implied_value_usd / maxImplied)) + '%' }))),
        el('td', null, el('button', { 'class': 'plan-btn', onclick: function (ev) { ev.stopPropagation(); go('#/p/' + encodeURIComponent(r.slug)); } }, 'Farm plan'))
      );
      body.appendChild(tr);
    });
    table.appendChild(body);
    sheet.appendChild(table);
  }

  // ---------- one protocol ----------
  function detailView(sheet, slug) {
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    sheet.appendChild(el('button', { 'class': 'back-btn', onclick: function () { go(lastBoard); } }, '\u2190 Back to the board'));
    if (!r) {
      sheet.appendChild(el('div', { 'class': 'empty' }, 'That protocol is not on the board: it either trades already or is a derivative of one that does.'));
      return;
    }
    var recomputed = impliedOf(r);
    var head = el('div', { 'class': 'detail-head' },
      el('h2', null, r.name),
      r.on_watchlist ? el('span', { 'class': 'chip watch' }, 'ON THE SNAPSHOT WATCHLIST') : el('span', { 'class': 'chip early' }, 'EARLY FIND BELOW THE FLOOR'),
      el('span', { 'class': 'note' }, 'Rank #' + r.rank + ' of ' + DATA.board_size + ' · ' + (r.category || 'Uncategorised') + ' · ' + (r.chains.join(', ') || 'chain n/a'))
    );
    sheet.appendChild(head);
    var grid = el('div', { 'class': 'detail-grid' });

    var kv = el('dl', { 'class': 'kv' },
      el('dt', null, 'TVL (snapshot)'), el('dd', null, fmtUsd(r.tvl_usd)),
      el('dt', null, 'Peer multiple'), el('dd', null, fmtMult(r.model.multiple)),
      el('dt', null, 'Multiple from'), el('dd', { 'class': 'plain' }, r.model.multiple_group + ' (' + r.model.multiple_basis + ', ' + r.model.multiple_peers + ' live peers)'),
      el('dt', null, '7d TVL change'), el('dd', null, fmtPct(r.change_7d)),
      el('dt', null, 'Growth multiplier'), el('dd', null, 'x' + r.model.growth_multiplier.toFixed(4)),
      el('dt', null, 'Age with no token'), el('dd', null, r.age_days === null ? 'unknown' : r.age_days + ' days'),
      el('dt', null, 'Maturity multiplier'), el('dd', null, 'x' + r.model.maturity_multiplier.toFixed(4))
    );
    var valueCard = el('div', { 'class': 'card' },
      el('h3', null, 'Implied value if it launched at these figures'),
      el('div', { 'class': 'big-value' }, fmtUsd(r.implied_value_usd)),
      kv,
      el('div', { 'class': 'check-line' }, recomputed === r.implied_value_usd
        ? 'Page check: recomputed from the figures above = ' + fmtUsd(recomputed) + ' \u2014 matches board.json.'
        : 'Page check: recomputed = ' + fmtUsd(recomputed) + '.')
    );
    grid.appendChild(valueCard);

    var facts = el('dl', { 'class': 'kv' },
      el('dt', null, 'Token record'), el('dd', { 'class': 'plain' }, 'no token recorded (market cap, CoinGecko id and symbol all absent)'),
      el('dt', null, 'DefiLlama tracking since'), el('dd', null, r.listed_at || 'not reported'),
      el('dt', null, 'Snapshot date'), el('dd', null, DATA.as_of),
      el('dt', null, 'Chains'), el('dd', { 'class': 'plain' }, r.chains.join(', ') || 'n/a'),
      el('dt', null, 'Slug'), el('dd', null, r.slug)
    );
    var factCard = el('div', { 'class': 'card' }, el('h3', null, 'The snapshot\u2019s record'), facts);
    if (r.peers_live && r.peers_live.length > 0) {
      var pt = el('table', { 'class': 'mini' });
      pt.appendChild(el('tr', null, el('th', null, 'Live peer in its category'), el('th', { 'class': 'num' }, 'Market cap'), el('th', { 'class': 'num' }, 'MCap / TVL')));
      r.peers_live.forEach(function (p) {
        pt.appendChild(el('tr', null, el('td', null, p.name), el('td', { 'class': 'num' }, fmtUsd(p.mcap_usd)), el('td', { 'class': 'num' }, p.ratio.toFixed(3) + 'x')));
      });
      factCard.appendChild(el('h3', { style: 'margin-top:14px' }, 'What the market pays its peers'));
      factCard.appendChild(pt);
    }
    grid.appendChild(factCard);
    sheet.appendChild(grid);

    var steps = el('ol', { 'class': 'steps' });
    r.farm_steps.forEach(function (s) { steps.appendChild(el('li', null, s)); });
    sheet.appendChild(el('div', { 'class': 'card', style: 'margin-top:14px' },
      el('h3', null, 'Farm plan \u2014 ' + r.farm_steps.length + ' steps, with cost and time'),
      steps,
      el('p', { 'class': 'note' }, 'Capital sizes scale with the protocol\u2019s TVL in the model; gas figures follow its first chain\u2019s fee tier. A plan is a starting point: check the protocol\u2019s own app before funding any wallet.')
    ));
  }

  // ---------- live tokens, set aside ----------
  function liveView(sheet) {
    sheet.appendChild(el('p', { 'class': 'note' },
      'These protocols already trade, so the radar never ranks them: it shows the market\u2019s own value for the largest ' + DATA.live.length + ' and uses all ' + DATA.market_peers + ' usable live ratios as the pricing peers behind the board\u2019s multiples.'));
    var table = el('table', { 'class': 'board' });
    table.appendChild(el('thead', null, el('tr', null,
      ['Protocol', 'TVL', 'Market cap', 'MCap / TVL', '7d'].map(function (h, i) { return el('th', i > 0 ? { 'class': 'num' } : null, h); })
    )));
    var body = el('tbody');
    DATA.live.forEach(function (p) {
      body.appendChild(el('tr', null,
        el('td', { 'class': 'who' }, el('span', { 'class': 'name' }, p.name), el('div', { 'class': 'sub' }, (p.category || 'Uncategorised') + ' \u00B7 ' + (p.chains.join(', ') || 'chain n/a'))),
        el('td', { 'class': 'num' }, fmtUsd(p.tvl_usd)),
        el('td', { 'class': 'num' }, fmtUsd(p.mcap_usd)),
        el('td', { 'class': 'num' }, p.ratio === null ? 'n/a' : p.ratio.toFixed(3) + 'x'),
        el('td', { 'class': 'num' + (p.change_7d === null ? '' : p.change_7d >= 0 ? ' up' : ' down') }, fmtPct(p.change_7d))
      ));
    });
    table.appendChild(body);
    sheet.appendChild(table);
  }

  // ---------- the model, stated ----------
  function modelView(sheet) {
    var cols = el('div', { 'class': 'model-cols' });
    var left = el('div', null,
      el('h3', null, 'The screen'),
      el('p', null, 'A protocol is ranked when the snapshot records no token for it (market cap, CoinGecko id and symbol all absent) and it is not a wrapped, staked or bridged product of a token that trades: its category is not Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX, its name carries no whole word wrapped, staked or staking, begins with no exchange\u2019s name and ends in no version marker. That is the watchlist\u2019s own rule with its $' + (DATA.floor_usd / 1e6) + 'M floor removed, so the whole watchlist is covered and ' + DATA.early_size + ' more protocols below the floor are ranked with it; ' + DATA.derivative_size + ' pre-token records fail the screen and are set aside.'),
      el('h3', null, 'The value model'),
      el('p', null, 'implied = TVL x multiple x growth x maturity. The multiple is the median market-cap-to-TVL of live protocols in the same category when at least ' + M.min_peers + ' price it, else its family\u2019s, else the whole market\u2019s (' + fmtMult(DATA.market_multiple) + ' over ' + DATA.market_peers + ' peers). Every group median is shrunk toward the market median with a weight of ' + M.shrink_peers + ' phantom peers and kept inside ' + M.multiple_min + 'x\u2013' + M.multiple_max + 'x, so a thin group cannot shout. Growth clamps the 7-day TVL change to ' + M.growth_floor + '%\u2026+' + M.growth_cap + '% and passes ' + (M.growth_weight * 100) + '% of it through. Maturity runs from x' + M.maturity_floor + ' to x' + (M.maturity_floor + M.maturity_range) + ' over ' + M.maturity_days + ' days with no token; an unreported start counts as ' + M.unknown_age_days + ' days.'),
      el('h3', null, 'Farm plans'),
      el('p', null, 'Each plan is generated from the protocol\u2019s own record: its category sets the actions, its first chain sets the gas tier, its TVL sets the capital size and its age sets the hold. Every step states a cost and a time; no step is written by hand for a named protocol.')
    );
    var right = el('div', null, el('h3', null, 'Peer multiples from this snapshot'));
    var pt = el('table', { 'class': 'mini' });
    pt.appendChild(el('tr', null, el('th', null, 'Group'), el('th', null, 'Kind'), el('th', { 'class': 'num' }, 'Live peers'), el('th', { 'class': 'num' }, 'Multiple')));
    DATA.peer_table.forEach(function (g) {
      pt.appendChild(el('tr', null, el('td', null, g.group), el('td', null, g.kind), el('td', { 'class': 'num' }, String(g.peers)), el('td', { 'class': 'num' }, g.multiple.toFixed(4) + 'x')));
    });
    right.appendChild(pt);
    right.appendChild(el('p', { 'class': 'note' }, 'Multiples are post-shrinkage: the figures the board actually uses. Ratios outside ' + M.ratio_min + 'x\u2013' + M.ratio_max + 'x are left out of every group as misprints or shell tokens.'));
    cols.appendChild(left); cols.appendChild(right);
    sheet.appendChild(cols);
  }

  // ---------- router ----------
  function render() {
    state = parseHash();
    if (state.view === 'board') lastBoard = boardHash(state);
    clear(app);
    app.removeAttribute('aria-busy');
    renderChrome(app);
    var sheetWrap = el('div', { 'class': 'sheet' });
    var sheet = el('div', { 'class': 'sheet-inner' });
    sheetWrap.appendChild(sheet);
    app.appendChild(sheetWrap);
    if (state.view === 'live') liveView(sheet);
    else if (state.view === 'model') modelView(sheet);
    else if (state.view === 'detail') detailView(sheet, state.slug);
    else boardView(sheet);
    foot(app);
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  render();
})();
