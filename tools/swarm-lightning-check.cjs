"use strict";

// Arc evolution: how the lightning spreads, then the card, the free module and the weapon inside the real game.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const Cards = require("../cards");
const Lightning = require("../swarm-lightning");

const DEF = { contactGap: 30, leapRange: 220, color: "#70ffc2" };
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, message + ": " + a + " vs " + b);

// A flat field of enemies; near() returns everything, as the game does when its grid is empty.
function field(positions) {
  const enemies = positions.map(([x, y], index) => ({ id: index + 1, x, y, radius: 10, dead: false, taken: 0, at: -1 }));
  const world = { time: 0, strikes: [], onStrike: null };
  const lightning = Lightning.create({
    near: () => enemies,
    reach: enemy => enemy.radius,
    maxReach: () => 10,
    strike: (enemy, damage, source) => {
      world.strikes.push({ id: enemy.id, damage, source, time: world.time });
      enemy.taken += 1;
      if (world.onStrike) world.onStrike(enemy);
    }
  });
  const run = (seconds, step = 1 / 30) => {
    for (let left = seconds; left > 1e-9; left -= step) { world.time += Math.min(step, left); lightning.update(Math.min(step, left)); }
  };
  return { enemies, world, lightning, run };
}
const fire = (scene, target, damage = 16) => scene.lightning.fire(() => ({ x: -200, y: 0 }), target, DEF, damage, "swarmArc");

// A touching row: one enemy per hop, every enemy once, full damage to the last one.
let scene = field(Array.from({ length: 40 }, (_, i) => [i * 45, 0]));
fire(scene, scene.enemies[0]);
assert.equal(scene.world.strikes.length, 1, "The first enemy is struck at once");
scene.run(.079);
assert.equal(scene.world.strikes.length, 1, "The wave waits for the hop delay");
scene.run(5);
assert.deepEqual(scene.world.strikes.map(strike => strike.id), scene.enemies.map(enemy => enemy.id), "The bolt runs along the row in order");
assert.ok(scene.world.strikes.every(strike => strike.damage === 16 && strike.source === "swarmArc"), "No damage loss, however far it runs");
assert.equal(scene.lightning.discharges.length, 0, "A finished discharge is forgotten");

// A crowd: the whole front moves at once, so a block of 400 takes 38 hops corner to corner, not 400.
scene = field(Array.from({ length: 400 }, (_, i) => [(i % 20) * 40, Math.floor(i / 20) * 40]));
fire(scene, scene.enemies[0]);
scene.run(38 * Lightning.HOP_DELAY + .1);
assert.equal(scene.world.strikes.length, 400, "Everyone in the crowd is struck, without a jump limit");
assert.ok(scene.enemies.every(enemy => enemy.taken === 1), "Nobody is struck twice by one discharge");

// The front takes everyone in contact before it leaps, and leaps only as far as its range.
scene = field([[0, 0], [45, 0], [-45, 0], [0, 190], [0, 640]]);
fire(scene, scene.enemies[0]);
scene.run(.1);
assert.deepEqual(scene.world.strikes.map(strike => strike.id).sort(), [1, 2, 3], "Both neighbours are struck together");
scene.run(1);
assert.equal(scene.enemies[3].taken, 1, "With nobody left in contact the bolt leaps");
assert.equal(scene.enemies[4].taken, 0, "It does not leap past its range");

// Ranges are measured between hulls: a gap of exactly 30 touches, 221 is out of reach.
scene = field([[0, 0], [50, 0], [271 + 20, 0]]);
fire(scene, scene.enemies[0]);
scene.run(.1);
assert.equal(scene.enemies[1].taken, 1, "A 30 px gap counts as touching");
scene.run(1);
assert.equal(scene.enemies[2].taken, 0, "A gap above the leap range is left alone");

// A kill does not stop the chain: it goes on from where the enemy was, and a recycled object is not mistaken for it.
scene = field([[0, 0], [45, 0], [90, 0]]);
scene.world.onStrike = enemy => { enemy.dead = true; if (enemy.id === 1) { Object.assign(enemy, { id: 99, x: 5000, y: 5000, dead: false }); } };
const discharge = fire(scene, scene.enemies[0]);
scene.run(.09);
assert.equal(discharge.nodes[0].x, 0, "A dead enemy's bolt stays where it died");
scene.run(1);
assert.deepEqual(scene.world.strikes.map(strike => strike.id), [1, 2, 3], "The chain goes on from a dead enemy");

// Bolts fade, follow living enemies and stay on the emitter.
scene = field([[0, 0]]);
let emitter = { x: -50, y: 0 };
const single = scene.lightning.fire(() => emitter, scene.enemies[0], DEF, 1, "swarmArc");
emitter = { x: -20, y: 8 };
scene.enemies[0].x = 30;
scene.run(1 / 30);
assert.deepEqual([single.origin.x, single.origin.y, single.nodes[0].x], [-20, 8, 30]);
scene.run(Lightning.BOLT_LIFE);
assert.equal(scene.lightning.discharges.length, 0);
fire(scene, scene.enemies[0]);
scene.lightning.clear();
assert.equal(scene.lightning.discharges.length, 0, "A cleared field has no bolts left");

// Card pool: only ready evolutions appear, once in the hand, in the middle, and for certain until passed up.
const offerOf = options => Cards.roll(Object.assign({ wave: 10, picks: [], installed: ["arc"], available: ["arc", "cannon"], weapons: ["arc", "cannon"], pairs: [] }, options));
for (let i = 0; i < 200; i += 1) {
  assert.ok(!offerOf({}).some(pick => pick.id === "evolveArc"), "An evolution that is not ready is never offered");
  const ready = offerOf({ evolutions: ["evolveArc"] });
  assert.equal(ready.length, 3);
  assert.equal(ready[1].id, "evolveArc", "A ready evolution is the middle card");
  assert.equal(ready.filter(pick => pick.id === "evolveArc").length, 1);
  assert.ok(!offerOf({ evolutions: ["evolveArc"], declinedEvolutions: ["evolveArc"] }).slice(3).length);
}
// Passed up, it is an ordinary epic: not right after an epic, often once commons pile up, always in a boss hand.
const passed = { evolutions: ["evolveArc"], declinedEvolutions: ["evolveArc"] };
for (let i = 0; i < 200; i += 1) assert.ok(!offerOf(passed).some(pick => pick.id === "evolveArc"), "Never right after an epic");
let again = 0;
for (let i = 0; i < 2000; i += 1) again += offerOf(Object.assign({ rareOffset: Cards.RARE_OFFSET_MIN }, passed)).some(pick => pick.id === "evolveArc") ? 1 : 0;
assert.ok(again > 1000, "With the offset at its cap it comes back often: " + again / 20 + "%");
for (let i = 0; i < 50; i += 1) assert.ok(offerOf(Object.assign({ boss: true }, passed)).some(pick => pick.id === "evolveArc"), "A boss hand holds it");
const info = Cards.describe({ id: "evolveArc" }, type => type);
assert.equal(info.kind, "evolution");
assert.equal(info.rarity, "epic");
assert.deepEqual(Cards.fold([{ id: "evolveArc" }]), Cards.emptyMods(), "The card carries no modifier of its own");

// ---- Real game
const harness = fs.readFileSync(".artifact_build/runtime-check.js", "utf8");
const marker = "    window.__driftBastion = {";
const source = fs.readFileSync("game.js", "utf8").replace(marker,
  "    window.__arcTest = { Game, save, MODULES, defaultSave, startRun, startNextWave, makeTile, keyOf, modulePrice, moduleAvailable, moduleCategory, isWeaponType, openBuild, closeBuild, placePurchasedModule, sellInstalledModule, runUpgrades," +
  " selected: function () { return selectedBuildModule; }, select: function (type) { selectedBuildModule = type; }, choose: function (index) { cardSelection = { offer: game.cardOffer, index: index }; }," +
  " current: function () { return game; }, activate: function (value) { game = value; } };\n" + marker);
const bootstrap = {
  console, URLSearchParams, setTimeout() { return 0; }, clearTimeout() {},
  process: { env: { BALANCE_SECONDS: "1" } },
  require(name) {
    if (name === "fs") return { ...fs, readFileSync(file, encoding) { return file === "game.js" ? source : fs.readFileSync(file, encoding); } };
    return require(name);
  }
};
vm.runInNewContext(harness.slice(0, harness.indexOf("let installPromptCalls")) + "\nglobalThis.runtime = sandbox;", bootstrap);
const api = bootstrap.runtime.__arcTest;
const STEP = 1 / 30;

function freshRun() {
  api.activate(null);
  Object.assign(api.save, api.defaultSave());
  api.save.progression.purchasedModules = ["arc"];
  api.save.progression.branchLicenses = Object.keys(api.runUpgrades.trees).flatMap(type => api.runUpgrades.trees[type].branches.map(branch => type + ":" + branch.id));
  api.startRun("waves");
  const game = api.current();
  const core = game.ship.tiles.get("0,0");
  game.ship.tiles = new Map([["0,0", core]]);
  game.enemies.length = 0;
  game.projectiles.length = 0;
  game.compactEnemies();
  return game;
}
function place(game, type, x, y) {
  const tile = api.makeTile(type, x, y, false, game.coreDef.moduleHpMultiplier, false);
  game.applyFamilyTileStats(tile, true);
  game.ship.tiles.set(api.keyOf(x, y), tile);
  return tile;
}
// Buys the whole route one step at a time; onStep sees every state that still has something left to buy.
function completeArc(game, onStep) {
  let state;
  for (;;) {
    const options = api.runUpgrades.options("arc", state, 1, api.save.progression.branchLicenses);
    if (!options.length) break;
    game.upgrades.arc = state;
    if (onStep) onStep(state);
    state = api.runUpgrades.nextState("arc", state, options[0]);
  }
  game.upgrades.arc = state;
  game.weaponDefinitions.arc = game.resolveWeaponDefinition("arc");
}
function breakAfter(game, wave) {
  game.wave = wave;
  game.state = "playing";
  game.enterIntermission();
}

// Ready only with a maxed Arc on the ship.
let game = freshRun();
assert.equal(game.readyEvolutions().length, 0, "No Arc, no evolution");
completeArc(game);
assert.equal(game.readyEvolutions().length, 0, "Upgrades without an Arc on the ship are not enough");
place(game, "arc", 0, -1);
assert.deepEqual(Array.from(game.readyEvolutions()), ["evolveArc"]);
let shortSteps = 0;
completeArc(game, () => { shortSteps += 1; assert.equal(game.readyEvolutions().length, 0, "Anything short of MAX is not enough"); });
assert.equal(shortSteps, 5);
assert.equal(game.upgrades.arc.level, 5);
assert.deepEqual(Array.from(game.readyEvolutions()), ["evolveArc"]);

// The hand, rerolls, and passing it up.
breakAfter(game, 6);
assert.equal(game.cardOffer[1].id, "evolveArc");
game.matter = 500;
assert.equal(game.rerollCards(), true);
assert.equal(game.cardOffer[1].id, "evolveArc", "A reroll keeps an evolution that was not passed up yet");
api.choose(0);
api.startNextWave();
assert.equal(game.state, "playing");
assert.deepEqual(Array.from(game.declinedEvolutions), ["evolveArc"], "Starting the wave with another card passes it up");
assert.equal(game.ownsEvolution("swarmArc"), false);

// Taking it opens Build with the free module in hand; the wave starts only on the next press.
game.declinedEvolutions = [];
breakAfter(game, 7);
const picksBefore = game.cardPicks.length;
assert.equal(api.moduleAvailable("swarmArc"), false, "The module is not for sale");
api.choose(1);
api.startNextWave();
assert.equal(game.state, "building");
assert.equal(game.wave, 7);
assert.equal(game.cardPicks.length, picksBefore, "The card is a module, not a modifier");
assert.equal(api.moduleAvailable("swarmArc"), true);
assert.equal(api.modulePrice("swarmArc"), 0);
assert.equal(api.moduleCategory("swarmArc"), "evolution");
assert.equal(api.selected(), "swarmArc", "The module is already in hand");
game.matter = 0;
assert.equal(api.placePurchasedModule(1, 0), true, "Attaching it costs nothing");
assert.equal(game.ship.tiles.get("1,0").type, "swarmArc");
assert.equal(game.pendingModules.swarmArc, 0);
assert.equal(api.moduleAvailable("swarmArc"), false, "One card gives one module");
assert.equal(api.selected(), "arc");
assert.equal(api.placePurchasedModule(2, 0), false, "The next copy would be an ordinary Arc and has to be paid for");
assert.equal(api.sellInstalledModule("1,0"), true);
assert.equal(api.moduleAvailable("swarmArc"), true, "A removed evolution goes back to the catalog");
api.select("swarmArc");
assert.equal(api.placePurchasedModule(1, 0), true);
assert.equal(game.readyEvolutions().length, 0, "An owned evolution is not offered again");
api.closeBuild();
assert.equal(game.state, "intermission");
api.startNextWave();
assert.equal(game.state, "playing");
assert.equal(game.wave, 8);
assert.equal(game.declinedEvolutions.length, 0);

// An unplaced module waits in the catalog; a lost one is offered again for certain.
breakAfter(game, 8);
assert.ok(!game.cardOffer.some(pick => pick.id === "evolveArc"));
game.ship.tiles.delete("1,0");
breakAfter(game, 9);
assert.equal(game.cardOffer[1].id, "evolveArc", "A lost evolution comes back");
api.choose(1);
api.startNextWave();
api.closeBuild();
api.startNextWave();
assert.equal(game.wave, 10);
assert.equal(game.pendingModules.swarmArc, 1, "The module waits until it is attached");
breakAfter(game, 10);
assert.ok(!game.cardOffer.some(pick => pick.id === "evolveArc"), "An evolution waiting in the catalog is not offered twice");

// Arc cards strengthen it; ordinary Arc stays as it was.
game = freshRun();
const before = game.weaponDefinitions.swarmArc.damage;
game.addCardPick({ id: "calibration", family: "arc" });
near(game.weaponDefinitions.swarmArc.damage, before * 1.2, "An Arc card also strengthens its evolution");
game.addCardPick({ id: "calibration", family: "cannon" });
near(game.weaponDefinitions.swarmArc.damage, before * 1.2, "Other families do not");
assert.equal(api.MODULES.arc.chains, 4);
assert.equal(api.MODULES.arc.damage, 14);
assert.equal(api.isWeaponType("swarmArc"), true);

// In combat: a block of 60 is struck by one discharge, an ordinary Arc reaches four.
function crowd(type) {
  const run = freshRun();
  const tile = place(run, type, 0, -1);
  tile.cooldown = 0;
  run.upgrades = {};
  for (let i = 0; i < 60; i += 1) {
    const enemy = run.spawnEnemy("brute", run.ship.x + 200 + (i % 10) * 55, run.ship.y - 150 + Math.floor(i / 10) * 55);
    enemy.hp = enemy.maxHp = 5000;
    enemy.shield = 0;
  }
  run.rebuildEnemyGrid();
  run.updateWeapons(STEP);
  for (let elapsed = 0; elapsed < 1.3; elapsed += STEP) run.updateSwarmLightning(STEP);
  return { run, hit: run.enemies.filter(enemy => enemy.hp < 5000) };
}
const ordinary = crowd("arc");
assert.equal(ordinary.hit.length, 4, "An ordinary Arc still strikes four");
const evolved = crowd("swarmArc");
assert.equal(evolved.hit.length, 60, "The evolution strikes the whole crowd");
const damage = evolved.run.weaponDefinitions.swarmArc.damage * evolved.run.cardDamageScale();
evolved.hit.forEach(enemy => near(5000 - enemy.hp, damage, "Equal damage for everyone"));

// Bolts never outlive the fight.
evolved.run.updateWeapons(STEP);
evolved.run.ship.tiles.forEach(tile => { tile.cooldown = 0; });
evolved.run.updateWeapons(STEP);
assert.ok(evolved.run.swarmLightning.discharges.length > 0);
breakAfter(evolved.run, 5);
assert.equal(evolved.run.swarmLightning.discharges.length, 0, "A break clears the field");

console.log("Swarm lightning checks passed.");
