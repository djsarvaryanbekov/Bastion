(function (root) {
  "use strict";

  // Draws the nodes of swarm-lightning.js. Bolts of one age share a path, so a discharge through a whole crowd costs a
  // few strokes instead of a few per enemy.

  var BOLT_LIFE = root.DriftSwarmLightning.BOLT_LIFE;
  var SHAPE_INTERVAL = .09;
  // Alpha of a bolt in its first, second and third shape.
  var AGE_ALPHA = [1, .7, .36];
  var SEGMENT_LENGTH = 24;
  var MIN_SEGMENTS = 3;
  var MAX_SEGMENTS = 15;
  var SWAY = .17;
  var MAX_SWAY = 17;
  var FORK_MIN_LENGTH = 34;
  var FORK_LENGTH = .34;
  var FORK_ANGLE = .62;
  var FLASH_LIFE = .16;
  var FLASH_SPRITE_SIZE = 64;
  var CORE_COLOR = "#f2fffa";
  // Beyond this many bolts the picture is already solid; the rest are only left undrawn, they still strike.
  var MAX_DRAWN = 520;
  // Line widths are kept readable when a large ship zooms the camera out.
  var REFERENCE_ZOOM = .85;
  var CHARGE_SIZE = 46;

  var from = { x: 0, y: 0 }, to = { x: 0, y: 0 };
  var sprites = {};

  function hash(seed, shape, index) {
    var value = Math.sin(seed * 12.9898 + shape * 78.233 + index * 37.719) * 43758.5453;
    return value - Math.floor(value);
  }

  function flashSprite(color) {
    if (sprites[color]) return sprites[color];
    var sprite = document.createElement("canvas");
    sprite.width = sprite.height = FLASH_SPRITE_SIZE;
    var context = sprite.getContext("2d");
    var half = FLASH_SPRITE_SIZE / 2;
    var gradient = context.createRadialGradient(half, half, 0, half, half, half);
    gradient.addColorStop(0, CORE_COLOR);
    gradient.addColorStop(.28, color);
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, FLASH_SPRITE_SIZE, FLASH_SPRITE_SIZE);
    sprites[color] = sprite;
    return sprite;
  }

  function traceBolt(ctx, node, shape, length) {
    var dx = to.x - from.x, dy = to.y - from.y;
    var nx = -dy / length, ny = dx / length;
    var segments = Math.max(MIN_SEGMENTS, Math.min(MAX_SEGMENTS, Math.round(length / SEGMENT_LENGTH)));
    var sway = Math.min(MAX_SWAY, length * SWAY);
    ctx.moveTo(from.x, from.y);
    for (var i = 1; i < segments; i += 1) {
      var along = (i + (hash(node.seed, shape, i + 40) - .5) * .5) / segments;
      var offset = (hash(node.seed, shape, i) * 2 - 1) * sway * (.45 + .55 * Math.sin(Math.PI * i / segments));
      ctx.lineTo(from.x + dx * along + nx * offset, from.y + dy * along + ny * offset);
    }
    ctx.lineTo(to.x, to.y);
  }

  function traceFork(ctx, node, shape, length) {
    if (length < FORK_MIN_LENGTH || hash(node.seed, shape, 80) < .45) return;
    var side = hash(node.seed, shape, 81) < .5 ? -1 : 1;
    var start = .3 + hash(node.seed, shape, 82) * .4;
    var angle = Math.atan2(to.y - from.y, to.x - from.x) + side * FORK_ANGLE;
    var reach = length * FORK_LENGTH * (.6 + .4 * hash(node.seed, shape, 83));
    var x = from.x + (to.x - from.x) * start, y = from.y + (to.y - from.y) * start;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * reach * .5, y + Math.sin(angle) * reach * .5);
    ctx.lineTo(x + Math.cos(angle - side * .5) * reach, y + Math.sin(angle - side * .5) * reach);
  }

  // Calls visit(node, shape, length) for every visible bolt of one age group; from and to hold its ends on the screen.
  function eachBolt(discharge, age, view, visit) {
    for (var i = 0; i < discharge.nodes.length; i += 1) {
      var node = discharge.nodes[i];
      if (node.age >= BOLT_LIFE || Math.floor(node.age / SHAPE_INTERVAL) !== age) continue;
      view.toScreen(node.parent.x, node.parent.y, from);
      view.toScreen(node.x, node.y, to);
      if (!view.visible(from, 40) && !view.visible(to, 40)) continue;
      var length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length < 1) continue;
      visit(node, view.reducedFlash ? 0 : age, length);
    }
  }

  function strokeAge(ctx, discharge, age, view, budget) {
    var drawn = 0;
    ctx.beginPath();
    eachBolt(discharge, age, view, function (node, shape, length) {
      if (drawn >= budget) return;
      drawn += 1;
      traceBolt(ctx, node, shape, length);
    });
    if (!drawn) return 0;
    var alpha = AGE_ALPHA[age] * (view.reducedFlash ? .65 : 1);
    var width = Math.max(1, REFERENCE_ZOOM / view.zoom);
    ctx.strokeStyle = discharge.color;
    if (view.tier === 0) {
      ctx.globalAlpha = alpha * .18;
      ctx.lineWidth = 11 * width;
      ctx.stroke();
    }
    ctx.globalAlpha = alpha * .8;
    ctx.lineWidth = 3.8 * width;
    ctx.stroke();
    if (view.tier < 2) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.6 * width;
      ctx.strokeStyle = CORE_COLOR;
      ctx.stroke();
    }
    if (view.tier === 0) {
      ctx.beginPath();
      eachBolt(discharge, age, view, function (node, shape, length) { traceFork(ctx, node, shape, length); });
      ctx.globalAlpha = alpha * .55;
      ctx.lineWidth = 1.3 * width;
      ctx.strokeStyle = discharge.color;
      ctx.stroke();
    }
    return drawn;
  }

  function drawFlashes(ctx, discharge, view) {
    var sprite = flashSprite(discharge.color);
    for (var i = 0; i < discharge.nodes.length; i += 1) {
      var node = discharge.nodes[i];
      if (node.age >= FLASH_LIFE) continue;
      view.toScreen(node.x, node.y, to);
      if (!view.visible(to, 40)) continue;
      var fade = 1 - node.age / FLASH_LIFE;
      var size = (node.reach * 2.4 + 18) * (.7 + .3 * fade);
      ctx.globalAlpha = .7 * fade;
      ctx.drawImage(sprite, to.x - size / 2, to.y - size / 2, size, size);
    }
  }

  // The emitter's heart brightens while it reloads, so the next discharge can be read on the ship.
  function drawCharge(ctx, x, y, amount, color, view) {
    if (view.tier > 1) return;
    var size = CHARGE_SIZE * (.75 + .35 * amount);
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = (view.reducedFlash ? .3 : .55) * amount * amount;
    ctx.drawImage(flashSprite(color), x - size / 2, y - size / 2, size, size);
    ctx.restore();
  }

  // view: toScreen(x, y, out), visible(point, margin), tier (0 full, 1 simple, 2 minimal), zoom, reducedFlash
  function draw(ctx, discharges, view) {
    if (!discharges.length) return;
    var budget = MAX_DRAWN;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = view.tier > 0 ? "source-over" : "lighter";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (var i = 0; i < discharges.length; i += 1) {
      for (var age = AGE_ALPHA.length - 1; age >= 0; age -= 1) budget -= strokeAge(ctx, discharges[i], age, view, budget);
      if (view.tier === 0 && !view.reducedFlash) drawFlashes(ctx, discharges[i], view);
    }
    ctx.restore();
  }

  root.DriftSwarmLightningVfx = { draw: draw, drawCharge: drawCharge };
})(window);
