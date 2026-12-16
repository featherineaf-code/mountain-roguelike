// When the Mountain Calls — browser shell around the pure engine.
(function () {
  'use strict';
  var E = window.MountainEngine;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var game = null;
  var soundOn = true;
  var audio = null;

  var WORDS = ['falcon', 'summit', 'ember', 'glacier', 'pine', 'storm', 'relic', 'pass', 'wolf', 'lantern'];
  function randomSeed() {
    return WORDS[Math.floor(Math.random() * WORDS.length)] + '-' +
      WORDS[Math.floor(Math.random() * WORDS.length)] + '-' + Math.floor(Math.random() * 900 + 100);
  }
  function beep(freq, dur) {
    if (!soundOn) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = freq; o.type = 'triangle';
      g.gain.setValueAtTime(0.05, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g).connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (err) { /* silence is also a mountain sound */ }
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function render() {
    if (!game) return;
    var st = game.status();
    $('region-name').textContent = st.region.toUpperCase() +
      '  ·  region ' + (st.regionIdx + 1) + '/9  ·  turn ' + st.turn +
      (st.returning ? '  ·  THE STORM RETURN' : '');
    $('quest-line').textContent =
      st.quest === 'relic' ? (st.questDone ? 'Bring the Sun Relic home to >' : 'Quest: recover the Sun Relic (&) at the Summit Shrine') :
      st.quest === 'curse' ? (st.questDone ? 'Curse broken — get home to >' : 'Quest: break the curse stones (C) — ' + st.curseStones + '/3') :
      (st.questDone ? 'The Beast is driven out — get home to >' : 'Quest: drive out the Beast (B) at the Summit Shrine');

    var html = game.view().map(function (row) {
      return row.map(function (c) {
        return '<span class="' + esc(c.cls) + '">' + esc(c.ch) + '</span>';
      }).join('');
    }).join('\n');
    $('map').innerHTML = html;

    $('log').innerHTML = game.log.slice(-5).map(function (line) {
      var cls = line.indexOf('***') === 0 ? ' class="quest"' : '';
      return '<div' + cls + '>' + esc(line) + '</div>';
    }).join('');

    function bar(cls, label, val, max) {
      var pct = Math.max(0, Math.min(100, Math.round(100 * val / max)));
      return '<div class="stat-label"><span>' + label + '</span><span>' + val + '/' + max +
        '</span></div><div class="bar ' + cls + '"><i style="width:' + pct + '%"></i></div>';
    }
    $('stats').innerHTML =
      bar('hp', 'Health', Math.max(0, st.hp), st.maxHp) +
      bar('warm', 'Warmth', st.warmth, 20) +
      bar('stam', 'Stamina', st.stamina, 10) +
      '<div class="stat-label"><span>Stones (T)</span><span>' + st.stones + '</span></div>' +
      '<div class="stat-label"><span>Kills</span><span>' + st.kills + '</span></div>' +
      '<div class="stat-label"><span>Score</span><span>' + st.score + '</span></div>' +
      '<div class="stat-label"><span>Seed</span><span>' + esc(game.seedText) + '</span></div>';

    // 3x3 pass minimap: @ here, o visited, . unseen, ^ summit.
    var mini = '';
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 3; c++) {
        var idx = r * 3 + c;
        mini += idx === st.regionIdx ? '@' : idx === 8 ? '^' : game.regions[idx].visited ? 'o' : '·';
        if (c < 2) mini += '─';
      }
      if (r < 2) mini += '\n│ ╲ │\n';
    }
    $('minimap').textContent = mini;
    $('minimap-names').textContent = E.REGION_NAMES.map(function (n, i) {
      return (i === st.regionIdx ? '▶ ' : '') + n;
    }).join(' · ');

    var pack = st.gear.length
      ? st.gear.map(function (g) { return '<div>◆ ' + esc(g) + '</div>'; }).join('')
      : '<div class="dim">No gear yet. The low regions hold the tools.</div>';
    pack += '<div class="dim" style="margin-top:8px">' +
      '[1] Potion ×' + st.items.potion + ' · [2] Ration ×' + st.items.ration +
      '<br>[3] Blast powder ×' + st.items.bomb + ' · [4] Wind scroll ×' + st.items.scroll + '</div>';
    $('pack').innerHTML = pack;

    var banner = $('end-banner');
    if (st.over) {
      banner.hidden = false;
      banner.innerHTML = (st.over === 'won'
        ? '🏔 You came down from the mountain alive. Score ' + st.score + ' in ' + st.turn + ' turns.'
        : '✝ Death ends the run at turn ' + st.turn + '. Score ' + st.score + '.') +
        '<br><span class="dim">Press Shift+R to retry this seed, Shift+N for a new mountain.</span>';
    } else banner.hidden = true;
  }

  function legend() {
    var rows = [
      ['@', 'you'], ['w g b s W B', 'wolf · goat · bandit · spider · wraith · Beast'],
      ['^ # T', 'peak · rock · pine (blocked)'], ['. , :', 'trail · snow · scree'],
      ['~ * % v', 'meltwater · blue ice · ash · chasm'], ['F > ! h', 'campfire · way home · signpost · hermit'],
      ['c r l k a /', 'crampons · rope · lantern · cloak · axe · blade'],
      ['& C O', 'relic · curse stone · shrine'], ['+ o x ? ;', 'potion · ration · blast powder · scroll · stones']
    ];
    $('legend').innerHTML = rows.map(function (r) {
      return '<div><span class="g">' + esc(r[0]) + '</span> ' + esc(r[1]) + '</div>';
    }).join('');
  }

  function start(seed) {
    game = new E.Game(seed);
    $('title-screen').hidden = true;
    $('help').hidden = true;
    $('game-screen').hidden = false;
    render();
    beep(392, 0.15);
  }

  var MOVES = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
    k: [0, -1], j: [0, 1], h: [-1, 0], l: [1, 0],
    y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1]
  };
  document.addEventListener('keydown', function (ev) {
    if (ev.target && ev.target.id === 'seed') {
      if (ev.key === 'Enter') start($('seed').value.trim() || randomSeed());
      return;
    }
    if (!game || $('game-screen').hidden) {
      if (ev.key === 'Enter') start($('seed').value.trim() || randomSeed());
      return;
    }
    var key = ev.key;
    var lower = key.length === 1 ? key.toLowerCase() : key;
    var before = game.log.length;
    if (key === 'R') { start(game.seedText); return; }
    if (key === 'N') { start(randomSeed()); return; }
    if (MOVES[key] || MOVES[lower]) {
      var d = MOVES[key] || MOVES[lower];
      game.act({ type: ev.shiftKey ? 'dash' : 'move', dx: d[0], dy: d[1] });
    } else if (key === '.' || key === ' ') game.act({ type: 'wait' });
    else if (lower === 't') game.act({ type: 'throw' });
    else if (lower === 'q') game.act({ type: 'shove' });
    else if (key === '1') game.act({ type: 'use', id: 'potion' });
    else if (key === '2') game.act({ type: 'use', id: 'ration' });
    else if (key === '3') game.act({ type: 'use', id: 'bomb' });
    else if (key === '4') game.act({ type: 'use', id: 'scroll' });
    else if (key === '?') { $('help').hidden = !$('help').hidden; return; }
    else if (lower === 'm') { soundOn = !soundOn; game.say('Sound ' + (soundOn ? 'on' : 'off') + '.'); }
    else return;
    ev.preventDefault();
    var fresh = game.log.slice(before).join(' ');
    if (/damage|hits you/.test(fresh)) beep(140, 0.18);
    else if (/Picked up|Relic|curse stone cracks/.test(fresh)) beep(784, 0.2);
    else if (game.over === 'won') beep(1046, 0.4);
    else if (game.over === 'dead') beep(98, 0.5);
    else beep(330, 0.05);
    render();
  });

  $('seed').value = params.get('seed') || randomSeed();
  $('start').addEventListener('click', function () { start($('seed').value.trim() || randomSeed()); });
  $('random-seed').addEventListener('click', function () { $('seed').value = randomSeed(); });
  $('close-help').addEventListener('click', function () { $('help').hidden = true; });
  legend();

  // Screenshot states: ?shot=title|play|summit|return (deterministic seed).
  var shot = params.get('shot');
  if (shot && shot !== 'title') {
    start(params.get('seed') || 'falcon-97');
    if (shot === 'summit' || shot === 'return') {
      // Stage the summit: teleport for the camera, grant the gear a real
      // run would have gathered, and reveal the shrine clearing.
      game.player.region = 8;
      game.player.x = 16; game.player.y = 10;
      ['crampons', 'rope', 'lantern', 'cloak', 'axe'].forEach(function (g) { game.player.gear[g] = true; });
      game.regions[8].visited = true;
      if (shot === 'return') {
        game.questDone = true;
        game.changeThePass();
        game.player.region = 5; game.player.x = 10; game.player.y = 10;
        game.say('The storm return: avalanches, dead fires, new teeth.');
      }
      render();
    } else {
      // A few honest steps east so the trailhead reads as played.
      for (var i = 0; i < 6; i++) game.act({ type: 'move', dx: 1, dy: 0 });
      render();
    }
  }
})();
