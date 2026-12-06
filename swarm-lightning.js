(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DriftSwarmLightning = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  // Lightning that runs through a crowd as a wave. The first enemy is struck at once; after every hop delay the whole
  // front moves on: each struck enemy passes the bolt to everyone touching it, and one with nobody in contact leaps to
  // the nearest enemy left. No jump limit and no damage loss, but a discharge strikes every enemy only once.
  // Simulation only: swarm-lightning-vfx.js draws the nodes, game.js owns enemies and damage.

  var HOP_DELAY = .08;
  var BOLT_LIFE = .26;

  // world: near(x, y, radius) returns a list that the next call may overwrite, reach(enemy) is the enemy's hull radius,
  // maxReach() the largest of them, strike(enemy, damage, source) deals the damage and may kill.
  function create(world) {
    var discharges = [];
    var seed = 0;

    function hullGap(node, enemy) {
      return Math.hypot(enemy.x - node.x, enemy.y - node.y) - node.reach - world.reach(enemy);
    }

    // Every struck enemy is one node; the bolt that reached it is the line from its parent.
    function createNode(enemy, parent, generation) {
      seed = (seed + 1) % 9973;
      return { enemy: enemy, id: enemy.id, x: enemy.x, y: enemy.y, reach: world.reach(enemy), parent: parent, generation: generation, age: 0, seed: seed };
    }

    function fire(anchor, target, def, damage, source) {
      var start = anchor();
      var origin = { enemy: null, id: 0, x: start.x, y: start.y, reach: 0, parent: null, generation: -1, age: 0, seed: 0 };
      var first = createNode(target, origin, 0);
      var discharge = {
        origin: origin, anchor: anchor, nodes: [first], front: [first], hit: new Set([target.id]),
        damage: damage, source: source, contactGap: def.contactGap, leapRange: def.leapRange, color: def.color, clock: HOP_DELAY
      };
      discharges.push(discharge);
      world.strike(target, damage, source);
      return discharge;
    }

    // An enemy several front nodes touch is taken by the closest one, so bolts never cross each other.
    function claimContacts(discharge, claims) {
      var leapers = [];
      discharge.front.forEach(function (node) {
        var touching = false;
        var candidates = world.near(node.x, node.y, node.reach + discharge.contactGap + world.maxReach());
        for (var i = 0; i < candidates.length; i += 1) {
          var enemy = candidates[i];
          if (enemy.dead || discharge.hit.has(enemy.id)) continue;
          var gap = hullGap(node, enemy);
          if (gap > discharge.contactGap) continue;
          touching = true;
          var claim = claims.get(enemy);
          if (!claim) claims.set(enemy, { node: node, gap: gap });
          else if (gap < claim.gap) { claim.node = node; claim.gap = gap; }
        }
        if (!touching) leapers.push(node);
      });
      return leapers;
    }

    function claimLeaps(discharge, leapers, claims) {
      leapers.forEach(function (node) {
        var best = null, bestGap = discharge.leapRange;
        var candidates = world.near(node.x, node.y, node.reach + discharge.leapRange + world.maxReach());
        for (var i = 0; i < candidates.length; i += 1) {
          var enemy = candidates[i];
          if (enemy.dead || discharge.hit.has(enemy.id) || claims.has(enemy)) continue;
          var gap = hullGap(node, enemy);
          if (gap <= bestGap) { best = enemy; bestGap = gap; }
        }
        if (best) claims.set(best, { node: node, gap: bestGap });
      });
    }

    function advance(discharge) {
      var claims = new Map();
      claimLeaps(discharge, claimContacts(discharge, claims), claims);
      discharge.front = [];
      // Striking can kill, spawn and reorder enemies, so the whole front is chosen before anything is hit.
      claims.forEach(function (claim, enemy) {
        discharge.hit.add(enemy.id);
        var node = createNode(enemy, claim.node, claim.node.generation + 1);
        discharge.nodes.push(node);
        discharge.front.push(node);
      });
      discharge.front.forEach(function (node) {
        if (!node.enemy.dead && node.enemy.id === node.id) world.strike(node.enemy, discharge.damage, discharge.source);
      });
    }

    // A dead enemy's object may already be a different enemy, so its node stays where it last was.
    function follow(node) {
      if (!node.enemy) return;
      if (node.enemy.dead || node.enemy.id !== node.id) { node.enemy = null; return; }
      node.x = node.enemy.x;
      node.y = node.enemy.y;
    }

    function update(dt) {
      var live = 0;
      for (var i = 0; i < discharges.length; i += 1) {
        var discharge = discharges[i];
        var start = discharge.anchor();
        discharge.origin.x = start.x;
        discharge.origin.y = start.y;
        var burning = false;
        for (var n = 0; n < discharge.nodes.length; n += 1) {
          var node = discharge.nodes[n];
          if (node.age >= BOLT_LIFE) continue;
          follow(node);
          node.age += dt;
          burning = burning || node.age < BOLT_LIFE;
        }
        discharge.clock -= dt;
        while (discharge.front.length && discharge.clock <= 0) {
          discharge.clock += HOP_DELAY;
          advance(discharge);
        }
        if (burning || discharge.front.length) discharges[live++] = discharge;
      }
      discharges.length = live;
    }

    return {
      discharges: discharges,
      fire: fire,
      update: update,
      clear: function () { discharges.length = 0; }
    };
  }

  return { create: create, HOP_DELAY: HOP_DELAY, BOLT_LIFE: BOLT_LIFE };
});
