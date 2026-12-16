// When the Mountain Calls — pure game engine (no DOM).
// Runs in the browser (window.MountainEngine) and in Node (module.exports),
// so the exact rules that ship can be simulated headlessly in tests.
(function (global) {
  'use strict';

  var W = 44, H = 21;
  var REGION_NAMES = [
    'Trailhead', 'Pinewood', 'River Ford',
    'Scree Slope', 'The High Pass', 'The Icefield',
    'Ash Hollow', 'Wind Ridge', 'Summit Shrine'
  ];
  var REGION_FLAVOR = [
    'A weathered signpost and the last warm fire.',
    'Pines crowd close. Something moves between them.',
    'Meltwater runs fast and cold over smooth stone.',
    'Loose scree shifts under every careful step.',
    'The pass narrows. The wind has opinions here.',
    'Blue ice, old crevasses, older silence.',
    'Ash drifts like grey snow. It is not snow.',
    'The ridge sings. Hold on to your hat, and more.',
    'Prayer flags snap above a shrine of stacked stone.'
  ];
  // Terrain legend. pass: can the @ stand there. hazard handled in step().
  var TERRAIN = {
    '#': { name: 'rock wall', pass: false },
    '^': { name: 'peak', pass: false },
    'T': { name: 'pine', pass: false },
    '.': { name: 'trail', pass: true },
    ',': { name: 'snowfield', pass: true },
    ':': { name: 'scree', pass: true },
    '~': { name: 'meltwater', pass: true },
    '*': { name: 'blue ice', pass: true },
    '%': { name: 'ash drift', pass: true },
    'v': { name: 'chasm', pass: false },
    '=': { name: 'rope bridge', pass: true },
    'F': { name: 'campfire', pass: true },
    '>': { name: 'the way home', pass: true },
    '!': { name: 'signpost', pass: false },
    'O': { name: 'shrine stone', pass: false }
  };
  var GEAR = {
    crampons: { glyph: 'c', name: 'Crampons', desc: 'Blue ice no longer slides or bites.' },
    rope: { glyph: 'r', name: 'Climbing rope', desc: 'Cross chasms (v) hand over hand.' },
    lantern: { glyph: 'l', name: 'Storm lantern', desc: 'Pushes back dark and wraiths alike.' },
    cloak: { glyph: 'k', name: 'Ember cloak', desc: 'Ash drifts and cold winds lose their teeth.' },
    axe: { glyph: 'a', name: 'Ice axe', desc: '+2 damage. Also opens arguments with rock.' },
    blade: { glyph: '/', name: 'Summit blade', desc: '+4 damage, hums near the quest.' }
  };
  var CONSUMABLES = {
    potion: { glyph: '+', name: 'Potion', desc: 'Restore 10 HP. [1]' },
    ration: { glyph: 'o', name: 'Trail ration', desc: 'Restore warmth and stamina. [2]' },
    bomb: { glyph: 'x', name: 'Blast powder', desc: 'Blast every enemy beside you. [3]' },
    scroll: { glyph: '?', name: 'Wind scroll', desc: 'The wind carries you to a campfire. [4]' }
  };
  var ENEMY_KINDS = {
    w: { name: 'wolf', hp: 6, dmg: 2, speed: 1, pack: true },
    g: { name: 'mountain goat', hp: 8, dmg: 2, speed: 1, shoves: true },
    b: { name: 'pass bandit', hp: 10, dmg: 3, speed: 1, ranged: true },
    s: { name: 'cave spider', hp: 5, dmg: 2, speed: 1, poison: true },
    W: { name: 'frost wraith', hp: 12, dmg: 4, speed: 1, cold: true },
    B: { name: 'the Beast', hp: 34, dmg: 5, speed: 1, boss: true }
  };

  function hashSeed(str) {
    var h = 2166136261;
    str = String(str);
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function Game(seedText) {
    this.seedText = String(seedText || 'mountain');
    this.rng = mulberry32(hashSeed(this.seedText));
    this.turn = 0;
    this.log = [];
    this.over = null; // 'dead' | 'won'
    this.returning = false;
    this.quest = ['relic', 'curse', 'beast'][Math.floor(this.rng() * 3)];
    this.questDone = false;
    this.curseStones = 0;
    this.player = {
      region: 0, x: 4, y: Math.floor(H / 2), hp: 24, maxHp: 24,
      stamina: 10, warmth: 20, stones: 3, poison: 0,
      gear: {}, items: { potion: 1, ration: 1, bomb: 0, scroll: 0 },
      kills: 0, score: 0
    };
    this.regions = [];
    for (var i = 0; i < 9; i++) this.regions.push(this.makeRegion(i));
    this.placeQuest();
    this.say('The mountain calls. Seed "' + this.seedText + '".');
    this.say(this.questIntro());
    this.say('Read the signpost (!), then head east and north. Gear opens the way.');
  }

  Game.prototype.rand = function (n) { return Math.floor(this.rng() * n); };
  Game.prototype.pick = function (arr) { return arr[this.rand(arr.length)]; };
  Game.prototype.say = function (msg) {
    this.log.push(msg);
    if (this.log.length > 60) this.log.shift();
  };
  Game.prototype.questIntro = function () {
    if (this.quest === 'relic') return 'Quest: recover the Sun Relic (&) from the Summit Shrine, then bring it home.';
    if (this.quest === 'curse') return 'Quest: break the curse — shatter its 3 stones (C) in the high regions, then come home.';
    return 'Quest: drive out the Beast (B) that haunts the Summit Shrine, then come home.';
  };
  Game.prototype.clue = function () {
    var gearHint = {
      relic: 'Crampons for the ice, a rope for the chasms — the relic is guarded by both.',
      curse: 'The curse stones sit in ash, ice and wind. A lantern keeps wraiths honest.',
      beast: 'The Beast fears fire and blast powder. An ice axe helps your side of it.'
    }[this.quest];
    return 'The hermit nods north-east. "True clue, traveller: ' + gearHint +
      ' And mind this — once your work is done, the pass changes behind you. The way back is not the way up."';
  };

  Game.prototype.neighbors = function (i) {
    var col = i % 3, row = Math.floor(i / 3), out = {};
    if (col > 0) out.west = i - 1;
    if (col < 2) out.east = i + 1;
    if (row > 0) out.north = i - 3;
    if (row < 2) out.south = i + 3;
    return out;
  };

  Game.prototype.makeRegion = function (idx) {
    var self = this;
    var grid = [], x, y;
    var themes = [
      { floor: ',', wall: 'T', hazard: null, density: 0.10 },
      { floor: ',', wall: 'T', hazard: null, density: 0.22 },
      { floor: ',', wall: 'T', hazard: '~', density: 0.14 },
      { floor: ':', wall: '#', hazard: ':', density: 0.16 },
      { floor: ',', wall: '^', hazard: 'v', density: 0.18 },
      { floor: ',', wall: '^', hazard: '*', density: 0.20 },
      { floor: ',', wall: '#', hazard: '%', density: 0.18 },
      { floor: ':', wall: '^', hazard: 'v', density: 0.20 },
      { floor: ',', wall: '^', hazard: '*', density: 0.16 }
    ];
    var th = themes[idx];
    for (y = 0; y < H; y++) {
      var row = [];
      for (x = 0; x < W; x++) {
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) row.push(idx >= 3 ? '^' : '#');
        else if (this.rng() < th.density) row.push(th.wall);
        else if (th.hazard && this.rng() < 0.16) row.push(th.hazard);
        else row.push(this.rng() < 0.75 ? th.floor : '.');
      }
      grid.push(row);
    }
    // Exits at the middle of each shared edge, with a carved trail to centre.
    var exits = {};
    var nb = this.neighbors(idx);
    var midX = Math.floor(W / 2), midY = Math.floor(H / 2);
    if (nb.west !== undefined) exits.west = { x: 0, y: midY, to: nb.west };
    if (nb.east !== undefined) exits.east = { x: W - 1, y: midY, to: nb.east };
    if (nb.north !== undefined) exits.north = { x: midX, y: 0, to: nb.north };
    if (nb.south !== undefined) exits.south = { x: midX, y: H - 1, to: nb.south };
    Object.keys(exits).forEach(function (dir) {
      var e = exits[dir];
      grid[e.y][e.x] = '.';
      self.carve(grid, midX, midY, e.x, e.y);
    });
    // A wandering trail so the region never reads as a plain rectangle.
    this.carve(grid, 3, midY, W - 4, 3 + this.rand(H - 6));
    this.carve(grid, 3, 3 + this.rand(H - 6), W - 4, midY);

    var region = {
      idx: idx, name: REGION_NAMES[idx], flavor: REGION_FLAVOR[idx],
      grid: grid, exits: exits, enemies: [], items: [], seen: {}, visited: idx === 0
    };
    // Campfire in the safer half of the pass; the high regions are colder.
    if (idx <= 4 || idx === 7) {
      var fire = this.freeTile(region, 6);
      if (fire) grid[fire.y][fire.x] = 'F';
    }
    if (idx === 0) {
      grid[midY][2] = '>';
      grid[midY - 2][6] = '!';
      region.items.push({ kind: 'hermit', glyph: 'h', x: 8, y: midY - 2, name: 'old hermit' });
    }
    // Gear is seeded before the gates it opens: low regions hold the tools,
    // high regions hold the dangers they answer. Detour or brave it — your call.
    var gearPlan = { 1: 'rope', 2: 'crampons', 3: 'lantern', 4: 'axe', 5: 'cloak', 7: 'blade' };
    if (gearPlan[idx]) {
      var gp = this.freeTile(region, 8);
      if (gp) region.items.push({ kind: 'gear', id: gearPlan[idx], glyph: GEAR[gearPlan[idx]].glyph, x: gp.x, y: gp.y, name: GEAR[gearPlan[idx]].name });
    }
    // Consumables and stones, scattered but seeded.
    var loot = ['potion', 'ration', 'bomb', 'scroll', 'stones'];
    var nLoot = 1 + this.rand(3);
    for (var i = 0; i < nLoot; i++) {
      var lp = this.freeTile(region, 4);
      if (!lp) break;
      var id = this.pick(loot);
      if (id === 'stones') region.items.push({ kind: 'stones', glyph: ';', x: lp.x, y: lp.y, name: 'throwing stones' });
      else region.items.push({ kind: 'item', id: id, glyph: CONSUMABLES[id].glyph, x: lp.x, y: lp.y, name: CONSUMABLES[id].name });
    }
    // Enemies scale with altitude; region 0 stays safe so the clue lands.
    var kindsByRegion = [[], ['w'], ['w', 'g'], ['g', 'b'], ['b', 'w'], ['W', 'g'], ['s', 'W'], ['b', 'W'], ['W', 's']];
    var kinds = kindsByRegion[idx];
    var count = idx === 0 ? 0 : 1 + Math.floor(idx / 2) + this.rand(2);
    for (var e = 0; e < count; e++) {
      var ep = this.freeTile(region, 10);
      if (!ep) break;
      var kind = this.pick(kinds);
      var base = ENEMY_KINDS[kind];
      region.enemies.push({
        kind: kind, glyph: kind, name: base.name, x: ep.x, y: ep.y,
        hp: base.hp + Math.floor(idx / 3), maxHp: base.hp + Math.floor(idx / 3),
        dmg: base.dmg, awake: false, fleeing: false
      });
    }
    return region;
  };

  Game.prototype.carve = function (grid, x0, y0, x1, y1) {
    var x = x0, y = y0, guard = 0;
    while ((x !== x1 || y !== y1) && guard++ < 400) {
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1 && grid[y][x] !== 'F') grid[y][x] = '.';
      if (this.rng() < 0.62 && x !== x1) x += Math.sign(x1 - x);
      else if (y !== y1) y += Math.sign(y1 - y);
      else if (x !== x1) x += Math.sign(x1 - x);
    }
    if (x > 0 && y > 0 && x < W - 1 && y < H - 1) grid[y][x] = '.';
  };

  Game.prototype.freeTile = function (region, minDistFromWest) {
    for (var tries = 0; tries < 200; tries++) {
      var x = 2 + this.rand(W - 4), y = 2 + this.rand(H - 4);
      if (minDistFromWest && x < minDistFromWest) continue;
      var t = region.grid[y][x];
      if (!TERRAIN[t] || !TERRAIN[t].pass || t === 'F' || t === '>') continue;
      var occupied = region.items.some(function (i) { return i.x === x && i.y === y; }) ||
        region.enemies.some(function (e) { return e.x === x && e.y === y; });
      if (!occupied) return { x: x, y: y };
    }
    return null;
  };

  Game.prototype.placeQuest = function () {
    var summit = this.regions[8];
    var midX = Math.floor(W / 2), midY = Math.floor(H / 2);
    // Shrine clearing at the summit centre.
    for (var y = midY - 2; y <= midY + 2; y++)
      for (var x = midX - 3; x <= midX + 3; x++) summit.grid[y][x] = '.';
    summit.grid[midY - 2][midX - 3] = 'O';
    summit.grid[midY - 2][midX + 3] = 'O';
    summit.grid[midY + 2][midX - 3] = 'O';
    summit.grid[midY + 2][midX + 3] = 'O';
    if (this.quest === 'relic') {
      summit.items.push({ kind: 'relic', glyph: '&', x: midX, y: midY, name: 'the Sun Relic' });
      summit.enemies.push(this.makeEnemy('W', midX + 2, midY));
      summit.enemies.push(this.makeEnemy('b', midX - 2, midY));
    } else if (this.quest === 'beast') {
      summit.enemies.push(this.makeEnemy('B', midX, midY));
    } else {
      // Curse stones: ash, ice and wind — one per high region.
      var self = this;
      [5, 6, 7].forEach(function (idx) {
        var r = self.regions[idx];
        var p = self.freeTile(r, 14) || { x: midX, y: midY };
        r.items.push({ kind: 'curse', glyph: 'C', x: p.x, y: p.y, name: 'curse stone' });
        r.enemies.push(self.makeEnemy('W', Math.min(W - 2, p.x + 2), p.y));
      });
      summit.items.push({ kind: 'shrine', glyph: 'O', x: midX, y: midY, name: 'summit shrine' });
    }
  };
  Game.prototype.makeEnemy = function (kind, x, y) {
    var base = ENEMY_KINDS[kind];
    return { kind: kind, glyph: kind, name: base.name, x: x, y: y, hp: base.hp, maxHp: base.hp, dmg: base.dmg, awake: false, fleeing: false };
  };

  Game.prototype.region = function () { return this.regions[this.player.region]; };
  Game.prototype.tileAt = function (region, x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return '#';
    return region.grid[y][x];
  };
  Game.prototype.enemyAt = function (region, x, y) {
    for (var i = 0; i < region.enemies.length; i++)
      if (region.enemies[i].x === x && region.enemies[i].y === y) return region.enemies[i];
    return null;
  };
  Game.prototype.itemAt = function (region, x, y) {
    for (var i = 0; i < region.items.length; i++)
      if (region.items[i].x === x && region.items[i].y === y) return region.items[i];
    return null;
  };
  Game.prototype.playerDamage = function () {
    return 3 + (this.player.gear.axe ? 2 : 0) + (this.player.gear.blade ? 4 : 0);
  };
  Game.prototype.sightRadius = function () {
    var r = this.player.region;
    var base = (r === 6 && !this.player.gear.lantern) ? 2 : 7;
    if (this.player.gear.lantern) base += 2;
    if (this.returning) base -= 1; // storm light
    return Math.max(2, base);
  };

  // The pass changes behind you: once the quest is settled, the way home is
  // a different, meaner pass — avalanches, risen water, dead fires, new teeth.
  Game.prototype.changeThePass = function () {
    this.returning = true;
    var self = this;
    this.say('*** The mountain answers. A storm rolls over the pass — the way back is not the way up. ***');
    this.regions.forEach(function (region) {
      if (region.idx === 0 || region.idx === 8) return;
      var drops = 14 + self.rand(10);
      for (var i = 0; i < drops; i++) {
        var x = 2 + self.rand(W - 4), y = 2 + self.rand(H - 4);
        var t = region.grid[y][x];
        if (t === ',' || t === ':') region.grid[y][x] = self.rng() < 0.5 ? '#' : '*';
      }
      // Some campfires drown in the storm; the rest become precious.
      for (var yy = 0; yy < H; yy++) for (var xx = 0; xx < W; xx++)
        if (region.grid[yy][xx] === 'F' && self.rng() < 0.5) region.grid[yy][xx] = ',';
      var extra = 1 + self.rand(2);
      for (var e = 0; e < extra; e++) {
        var p = self.freeTile(region, 6);
        if (p) region.enemies.push(self.makeEnemy(self.pick(['w', 'W', 'b']), p.x, p.y));
      }
      region.seen = {}; // the storm redraws your memory of every region
    });
  };

  Game.prototype.completeQuest = function (msg) {
    if (this.questDone) return;
    this.questDone = true;
    this.player.score += 500;
    this.say(msg);
    this.changeThePass();
    this.say('Now get home: cross back to the Trailhead and step on >.');
  };

  Game.prototype.hurt = function (amount, why) {
    if (this.player.gear.cloak && (why === 'cold' || why === 'ash')) amount = Math.max(0, amount - 1);
    this.player.hp -= amount;
    if (amount > 0) this.say('You take ' + amount + ' damage (' + why + '). HP ' + Math.max(0, this.player.hp) + '/' + this.player.maxHp + '.');
    if (this.player.hp <= 0 && !this.over) {
      this.over = 'dead';
      this.say('Death ends the run. The mountain keeps another name. [R] retry this seed, [N] new seed.');
    }
  };

  // One keyboard turn. action: {type:'move',dx,dy} | {type:'wait'} |
  // {type:'use',id} | {type:'throw'} | {type:'shove'} | {type:'dash',dx,dy}
  Game.prototype.act = function (action) {
    if (this.over) return;
    var p = this.player, region = this.region();
    var spent = true;
    if (action.type === 'move' || action.type === 'dash') {
      var steps = action.type === 'dash' ? 2 : 1;
      if (action.type === 'dash') {
        if (p.stamina < 3) { this.say('Too winded to dash. Wait (.) or eat.'); return; }
        p.stamina -= 3;
      }
      for (var s = 0; s < steps; s++) {
        if (!this.step(action.dx, action.dy)) break;
        if (this.over) return;
        region = this.region();
      }
    } else if (action.type === 'wait') {
      p.stamina = Math.min(10, p.stamina + 2);
      if (this.tileAt(region, p.x, p.y) === 'F') {
        p.warmth = Math.min(20, p.warmth + 6);
        p.hp = Math.min(p.maxHp, p.hp + 1);
        this.say('You rest by the fire. Warmth and breath return.');
      } else this.say('You wait, listening to the mountain.');
    } else if (action.type === 'use') {
      spent = this.useItem(action.id);
      if (!spent) return;
    } else if (action.type === 'throw') {
      spent = this.throwStone();
      if (!spent) return;
    } else if (action.type === 'shove') {
      spent = this.shove();
      if (!spent) return;
    } else return;
    this.turn++;
    this.enemyTurn();
    this.upkeep();
  };

  Game.prototype.step = function (dx, dy) {
    var p = this.player, region = this.region();
    var nx = p.x + dx, ny = p.y + dy;
    if (dx !== 0 && dy !== 0 && (nx < 0 || ny < 0 || nx >= W || ny >= H)) {
      this.say('Cross between regions squarely, not corner-first.');
      return false;
    }
    // Crossing a region edge through an exit gap.
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) {
      var dir = nx < 0 ? 'west' : nx >= W ? 'east' : ny < 0 ? 'north' : 'south';
      var exit = region.exits[dir];
      if (!exit || p.x !== exit.x || p.y !== exit.y) { this.say('The mountain says no.'); return false; }
      var dest = this.regions[exit.to];
      var opp = { west: 'east', east: 'west', north: 'south', south: 'north' }[dir];
      var entry = dest.exits[opp];
      p.region = exit.to;
      p.x = entry.x; p.y = entry.y;
      // Step one tile in from the gap so you are inside the new region.
      p.x = Math.max(1, Math.min(W - 2, p.x + dx));
      p.y = Math.max(1, Math.min(H - 2, p.y + dy));
      if (!dest.visited) { dest.visited = true; p.score += 25; }
      this.say('— ' + dest.name + '. ' + dest.flavor);
      this.afterStep();
      return true;
    }
    var enemy = this.enemyAt(region, nx, ny);
    if (enemy) { this.attack(enemy); return true; }
    var item = this.itemAt(region, nx, ny);
    if (item && item.kind === 'hermit') { this.say(this.clue()); return true; }
    if (item && item.kind === 'curse') { this.breakCurseStone(region, item); return true; }
    var tile = this.tileAt(region, nx, ny);
    if (tile === 'v') {
      if (!p.gear.rope) { this.say('A chasm (v). Without a climbing rope, that is a one-way trip.'); return false; }
      p.x = nx; p.y = ny;
      this.say('Hand over hand on the rope, heart hammering.');
      this.afterStep();
      return true;
    }
    if (!TERRAIN[tile] || !TERRAIN[tile].pass) {
      if (tile === '!') this.say(this.clue());
      else this.say('Blocked by ' + (TERRAIN[tile] ? TERRAIN[tile].name : 'stone') + '.');
      return false;
    }
    p.x = nx; p.y = ny;
    this.afterStep();
    return true;
  };

  Game.prototype.afterStep = function () {
    var p = this.player, region = this.region();
    var tile = this.tileAt(region, p.x, p.y);
    // Hazards are where gear earns its keep: brave them or detour for tools.
    if (tile === '*' && !p.gear.crampons) {
      this.say('Blue ice! You slide and crack a knee.');
      this.hurt(2, 'ice');
      var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      var d = this.pick(dirs);
      var sx = p.x + d[0], sy = p.y + d[1];
      if (TERRAIN[this.tileAt(region, sx, sy)] && TERRAIN[this.tileAt(region, sx, sy)].pass && !this.enemyAt(region, sx, sy)) { p.x = sx; p.y = sy; }
    } else if (tile === '%' && !p.gear.cloak) {
      this.say('Ash drifts burn through your boots.');
      this.hurt(1, 'ash');
    } else if (tile === '~') {
      p.warmth = Math.max(0, p.warmth - 3);
      this.say('Meltwater numbs your legs. Warmth ' + p.warmth + '.');
    } else if (tile === 'F') {
      p.warmth = Math.min(20, p.warmth + 4);
      this.say('A campfire. Wait (.) here to rest and heal.');
    }
    var item = this.itemAt(region, p.x, p.y);
    if (item && item.kind !== 'hermit' && item.kind !== 'curse') this.pickUp(region, item);
    if (tile === '>' && p.region === 0) {
      if (this.questDone) {
        this.over = 'won';
        p.score += Math.max(0, 600 - this.turn) + p.hp * 10;
        this.say('*** You come down from the mountain alive, quest settled in ' + this.turn + ' turns. Score ' + p.score + '. ***');
      } else {
        this.say('The way home. Not yet — the quest is unsettled, and the mountain knows it.');
      }
    }
  };

  Game.prototype.pickUp = function (region, item) {
    var p = this.player;
    region.items.splice(region.items.indexOf(item), 1);
    if (item.kind === 'gear') {
      p.gear[item.id] = true;
      p.score += 50;
      this.say('Picked up: ' + item.name + '. ' + GEAR[item.id].desc);
    } else if (item.kind === 'item') {
      p.items[item.id]++;
      this.say('Picked up: ' + item.name + '. ' + CONSUMABLES[item.id].desc);
    } else if (item.kind === 'stones') {
      p.stones += 3;
      this.say('Picked up 3 throwing stones (T to throw at the nearest foe).');
    } else if (item.kind === 'relic') {
      this.completeQuest('*** The Sun Relic is warm in your pack. ***');
    } else if (item.kind === 'shrine') {
      this.say('The summit shrine. Prayer flags, stacked stone, thin bright air.');
      region.items.push(item); // scenery, stays
    }
  };

  Game.prototype.breakCurseStone = function (region, item) {
    region.items.splice(region.items.indexOf(item), 1);
    this.curseStones++;
    this.player.score += 100;
    this.say('The curse stone cracks like ice on a lake. (' + this.curseStones + '/3)');
    // The curse objects: a wraith condenses nearby.
    var p = this.freeTile(region, 2);
    if (p) { region.enemies.push(this.makeEnemy('W', p.x, p.y)); this.say('A frost wraith condenses out of the cold!'); }
    if (this.curseStones >= 3) this.completeQuest('*** The curse breaks. Somewhere below, bells that never rang fall silent. ***');
  };

  Game.prototype.attack = function (enemy) {
    var dmg = this.playerDamage() + this.rand(3);
    enemy.hp -= dmg;
    enemy.awake = true;
    this.say('You hit the ' + enemy.name + ' for ' + dmg + '.');
    if (enemy.hp <= 0) this.killEnemy(enemy);
    else if (enemy.hp <= enemy.maxHp / 4 && !ENEMY_KINDS[enemy.kind].boss && this.rng() < 0.6) {
      enemy.fleeing = true;
      this.say('The ' + enemy.name + ' breaks and flees!');
    }
  };
  Game.prototype.killEnemy = function (enemy) {
    var region = this.region();
    region.enemies.splice(region.enemies.indexOf(enemy), 1);
    this.player.kills++;
    this.player.score += ENEMY_KINDS[enemy.kind].boss ? 300 : 20;
    this.say('The ' + enemy.name + ' is down.');
    if (enemy.kind === 'B') this.completeQuest('*** The Beast flees howling into the high snows, driven out for good. ***');
    else if (this.rng() < 0.35) {
      var id = this.pick(['potion', 'ration', 'bomb']);
      region.items.push({ kind: 'item', id: id, glyph: CONSUMABLES[id].glyph, x: enemy.x, y: enemy.y, name: CONSUMABLES[id].name });
      this.say('It dropped a ' + CONSUMABLES[id].name.toLowerCase() + '.');
    }
  };

  Game.prototype.nearestEnemy = function (maxDist) {
    var p = this.player, region = this.region(), best = null, bestD = 1e9;
    region.enemies.forEach(function (e) {
      var d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
      if (d < bestD) { bestD = d; best = e; }
    });
    return bestD <= maxDist ? best : null;
  };
  Game.prototype.throwStone = function () {
    var p = this.player;
    if (p.stones <= 0) { this.say('No stones left. They litter the scree — look for ; piles.'); return false; }
    var target = this.nearestEnemy(6);
    if (!target) { this.say('No foe within stone range (6).'); return false; }
    p.stones--;
    target.awake = true;
    var dmg = 2 + this.rand(3);
    target.hp -= dmg;
    this.say('Your stone cracks the ' + target.name + ' for ' + dmg + '.');
    if (target.hp <= 0) this.killEnemy(target);
    return true;
  };
  Game.prototype.shove = function () {
    var p = this.player, region = this.region();
    var target = this.nearestEnemy(1);
    if (!target) { this.say('No one beside you to shove (Q).'); return false; }
    if (p.stamina < 2) { this.say('Too winded to shove.'); return false; }
    p.stamina -= 2;
    var dx = Math.sign(target.x - p.x), dy = Math.sign(target.y - p.y);
    var nx = target.x + dx, ny = target.y + dy;
    var tile = this.tileAt(region, nx, ny);
    target.awake = true;
    if (tile === 'v' || tile === '~' || tile === '%' || tile === '*') {
      target.hp -= 6;
      this.say('You shove the ' + target.name + ' into the ' + TERRAIN[tile].name + '! (6 damage)');
      if (TERRAIN[tile].pass && !this.enemyAt(region, nx, ny)) { target.x = nx; target.y = ny; }
    } else if (TERRAIN[tile] && TERRAIN[tile].pass && !this.enemyAt(region, nx, ny)) {
      target.x = nx; target.y = ny;
      this.say('You shove the ' + target.name + ' back a step. Breathing room.');
    } else {
      target.hp -= 3;
      this.say('You slam the ' + target.name + ' against the ' + (TERRAIN[tile] ? TERRAIN[tile].name : 'rock') + ' (3 damage).');
    }
    if (target.hp <= 0) this.killEnemy(target);
    return true;
  };
  Game.prototype.useItem = function (id) {
    var p = this.player, region = this.region();
    if (!p.items[id]) { this.say('You have no ' + CONSUMABLES[id].name.toLowerCase() + '.'); return false; }
    if (id === 'potion') {
      if (p.hp >= p.maxHp) { this.say('Already at full health. Save it.'); return false; }
      p.hp = Math.min(p.maxHp, p.hp + 10);
      this.say('Warmth spreads. HP ' + p.hp + '/' + p.maxHp + '.');
    } else if (id === 'ration') {
      p.warmth = Math.min(20, p.warmth + 10);
      p.stamina = 10;
      this.say('Salt, fat, dried berries. The mountain feels smaller.');
    } else if (id === 'bomb') {
      var hit = 0, self = this;
      region.enemies.slice().forEach(function (e) {
        if (Math.abs(e.x - p.x) <= 1 && Math.abs(e.y - p.y) <= 1) {
          e.hp -= 8; e.awake = true; hit++;
          if (e.hp <= 0) self.killEnemy(e);
        }
      });
      this.say(hit ? 'Blast powder roars — ' + hit + ' foe(s) caught!' : 'Blast powder roars at nobody. The echo is impressive, though.');
      this.hurt(1, 'your own blast');
    } else if (id === 'scroll') {
      // The wind carries you to the nearest campfire region you have visited.
      var best = null, bestD = 1e9;
      this.regions.forEach(function (r) {
        if (!r.visited) return;
        for (var y = 0; y < H; y++) for (var x = 0; x < W; x++)
          if (r.grid[y][x] === 'F') {
            var d = Math.abs(r.idx % 3 - p.region % 3) + Math.abs(Math.floor(r.idx / 3) - Math.floor(p.region / 3));
            if (d < bestD) { bestD = d; best = { region: r.idx, x: x, y: y }; }
          }
      });
      if (!best) { this.say('The wind finds no campfire to carry you to.'); return false; }
      p.region = best.region; p.x = best.x; p.y = best.y;
      this.say('The wind takes you — and sets you down by a fire in ' + REGION_NAMES[best.region] + '.');
    }
    p.items[id]--;
    return true;
  };

  Game.prototype.enemyTurn = function () {
    var p = this.player, region = this.region(), self = this;
    region.enemies.slice().forEach(function (e) {
      if (self.over) return;
      var dist = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
      var sight = (ENEMY_KINDS[e.kind].cold && p.gear.lantern) ? 3 : 8;
      if (dist <= sight) e.awake = true;
      if (!e.awake) {
        // Idle wander, seeded.
        if (self.rng() < 0.4) self.enemyStep(e, self.pick([[1, 0], [-1, 0], [0, 1], [0, -1]]));
        return;
      }
      if (e.fleeing) {
        self.enemyStep(e, [Math.sign(e.x - p.x) || 1, 0]) || self.enemyStep(e, [0, Math.sign(e.y - p.y) || 1]);
        if (dist > 9) e.fleeing = false;
        return;
      }
      if (dist === 1) {
        var dmg = e.dmg + self.rand(2);
        self.say('The ' + e.name + ' hits you.');
        self.hurt(dmg, e.name);
        if (ENEMY_KINDS[e.kind].poison && self.rng() < 0.5) { p.poison = 3; self.say('Venom burns in the wound!'); }
        if (ENEMY_KINDS[e.kind].cold) p.warmth = Math.max(0, p.warmth - 2);
        if (ENEMY_KINDS[e.kind].shoves && self.rng() < 0.4) {
          var sx = p.x + Math.sign(p.x - e.x), sy = p.y + Math.sign(p.y - e.y);
          var t = self.tileAt(region, sx, sy);
          if (TERRAIN[t] && TERRAIN[t].pass && !self.enemyAt(region, sx, sy)) {
            p.x = sx; p.y = sy;
            self.say('The goat butts you backward!');
            self.afterStep();
          }
        }
        return;
      }
      if (ENEMY_KINDS[e.kind].ranged && dist <= 5 && (e.x === p.x || e.y === p.y) && self.rng() < 0.55) {
        self.say('The bandit looses a stone at you.');
        self.hurt(2, 'bandit stone');
        return;
      }
      // Chase: greedy step that closes distance, with a sidestep if blocked.
      var dx = Math.sign(p.x - e.x), dy = Math.sign(p.y - e.y);
      var options = Math.abs(p.x - e.x) > Math.abs(p.y - e.y) ? [[dx, 0], [0, dy]] : [[0, dy], [dx, 0]];
      for (var i = 0; i < options.length; i++) if (self.enemyStep(e, options[i])) break;
      // Wolves hunt in packs: a second step when a packmate is near.
      if (ENEMY_KINDS[e.kind].pack && region.enemies.some(function (o) { return o !== e && o.kind === 'w' && Math.abs(o.x - e.x) + Math.abs(o.y - e.y) <= 3; })) {
        var d2 = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
        if (d2 > 1 && self.rng() < 0.5) self.enemyStep(e, options[0]);
      }
    });
  };
  Game.prototype.enemyStep = function (e, d) {
    var region = this.region();
    var nx = e.x + d[0], ny = e.y + d[1];
    if (nx === this.player.x && ny === this.player.y) return false;
    var tile = this.tileAt(region, nx, ny);
    if (!TERRAIN[tile] || !TERRAIN[tile].pass) return false;
    if (this.enemyAt(region, nx, ny)) return false;
    e.x = nx; e.y = ny;
    return true;
  };

  Game.prototype.upkeep = function () {
    var p = this.player;
    if (this.over) return;
    // Cold is the clock: high regions and the return storm drain warmth.
    var altitude = p.region;
    if (this.turn % 6 === 0 && altitude >= 4) p.warmth = Math.max(0, p.warmth - 1);
    if (this.returning && this.turn % 8 === 0) p.warmth = Math.max(0, p.warmth - 1);
    if (p.warmth <= 0 && this.turn % 4 === 0) {
      this.say('The cold is eating you. Find fire, eat, or descend.');
      this.hurt(1, 'cold');
    }
    if (p.poison > 0) {
      p.poison--;
      this.hurt(1, 'venom');
    }
    p.stamina = Math.min(10, p.stamina + 1);
  };

  // Render the current region as ASCII rows with fog of war.
  // Returns rows of {ch, cls} cells; cls drives colour in the UI.
  Game.prototype.view = function () {
    var p = this.player, region = this.region();
    var radius = this.sightRadius();
    var rows = [];
    for (var y = 0; y < H; y++) {
      var row = [];
      for (var x = 0; x < W; x++) {
        var dist = Math.max(Math.abs(x - p.x), Math.abs(y - p.y));
        var visible = dist <= radius;
        var key = x + ',' + y;
        if (visible) region.seen[key] = true;
        var ch = ' ', cls = 'fog';
        if (visible || region.seen[key]) {
          ch = region.grid[y][x];
          cls = visible ? 'tile-' + ch : 'memory';
          var item = visible ? this.itemAt(region, x, y) : null;
          if (item) { ch = item.glyph; cls = 'item-' + item.kind; }
          var enemy = visible ? this.enemyAt(region, x, y) : null;
          if (enemy) { ch = enemy.glyph; cls = enemy.kind === 'B' ? 'boss' : 'enemy'; }
          if (x === p.x && y === p.y) { ch = '@'; cls = 'player'; }
        }
        row.push({ ch: ch, cls: cls });
      }
      rows.push(row);
    }
    return rows;
  };
  Game.prototype.ascii = function () {
    return this.view().map(function (row) {
      return row.map(function (c) { return c.ch; }).join('');
    }).join('\n');
  };
  Game.prototype.status = function () {
    var p = this.player;
    var gear = Object.keys(p.gear).filter(function (g) { return p.gear[g]; })
      .map(function (g) { return GEAR[g].name; });
    return {
      region: REGION_NAMES[p.region], regionIdx: p.region, turn: this.turn,
      hp: p.hp, maxHp: p.maxHp, stamina: p.stamina, warmth: p.warmth,
      stones: p.stones, gear: gear, items: p.items, kills: p.kills,
      score: p.score, quest: this.quest, questDone: this.questDone,
      curseStones: this.curseStones, returning: this.returning, over: this.over
    };
  };

  var api = {
    Game: Game, W: W, H: H, REGION_NAMES: REGION_NAMES,
    GEAR: GEAR, CONSUMABLES: CONSUMABLES, ENEMY_KINDS: ENEMY_KINDS, TERRAIN: TERRAIN
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MountainEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
