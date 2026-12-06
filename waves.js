(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DriftWaves = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  var WAVE_COUNT = 20;
  var ENDLESS_WAVE_DURATION = 60;
  var ENDLESS_PRESSURE_STEP = 90;
  var ENDLESS_BOSS_EVERY = 5;
  // A wave ramps half of the way toward the next wave's pressure so difficulty climbs inside it too.
  var IN_WAVE_RAMP = .5;

  // pressureAt reuses the endless spawner's clock (ENEMY_PHASES.at, seconds), so wave N fights the same
  // enemy mix the endless run reaches at that time. Boss waves end on the boss kill, not on duration.
  // The wave after each boss starts below that boss wave: a breather to enjoy the build before the climb resumes.
  // Waves 1-4 are short, so the first cards and Build come within about half a minute and the first boss after
  // about two. spawnRate packs a wave's arrivals into its shorter window: the swarm gets denser, not smaller.
  // Wave 1 is fought with the single starter gun, so packing it would only stretch its sweep; it is short instead,
  // and its clearBonus pays what its missing arrivals would have, so the first Build keeps its Matter.
  var WAVE_DEFS = [
    { duration: 15, pressureAt: 0, boss: null, clearBonus: 40 },
    { duration: 20, pressureAt: 30, boss: null, spawnRate: 1.75 },
    { duration: 25, pressureAt: 60, boss: null, spawnRate: 1.6 },
    { duration: 30, pressureAt: 100, boss: null, spawnRate: 1.5 },
    { duration: null, pressureAt: 140, boss: "mini" },
    { duration: 45, pressureAt: 120, boss: null },
    { duration: 50, pressureAt: 230, boss: null },
    { duration: 50, pressureAt: 280, boss: null },
    { duration: 55, pressureAt: 330, boss: null },
    { duration: null, pressureAt: 380, boss: "mini" },
    { duration: 55, pressureAt: 340, boss: null },
    { duration: 55, pressureAt: 520, boss: null },
    { duration: 60, pressureAt: 580, boss: null },
    { duration: 60, pressureAt: 650, boss: null },
    { duration: null, pressureAt: 720, boss: "mini" },
    { duration: 60, pressureAt: 640, boss: null },
    { duration: 60, pressureAt: 880, boss: null },
    { duration: 60, pressureAt: 960, boss: null },
    { duration: 60, pressureAt: 1080, boss: null },
    { duration: null, pressureAt: 1200, boss: "final" }
  ];

  function endlessDef(wave) {
    var extra = wave - WAVE_COUNT;
    return {
      duration: extra % ENDLESS_BOSS_EVERY === 0 ? null : ENDLESS_WAVE_DURATION,
      pressureAt: WAVE_DEFS[WAVE_COUNT - 1].pressureAt + extra * ENDLESS_PRESSURE_STEP,
      boss: extra % ENDLESS_BOSS_EVERY === 0 ? "mini" : null
    };
  }

  function get(wave) {
    var index = Math.max(1, Math.floor(wave));
    return index <= WAVE_COUNT ? WAVE_DEFS[index - 1] : endlessDef(index);
  }

  function pressureTime(wave, waveElapsed) {
    var def = get(wave);
    if (!def.duration) return def.pressureAt;
    var progress = Math.min(1, Math.max(0, waveElapsed) / def.duration);
    return def.pressureAt + (get(wave + 1).pressureAt - def.pressureAt) * IN_WAVE_RAMP * progress;
  }

  // How fast arrivals come compared with the endless spawner at the same pressure.
  function spawnRate(wave) {
    return get(wave).spawnRate || 1;
  }

  // While a boss lives, its support does not stream in: each time the boss's HP falls past a mark, one push of
  // `squads` assault squads arrives. A slow fight then gets no more enemies than a fast one. Squads grow with the
  // wave's enemy phase, so later pushes are bigger.
  var BOSS_SUPPORT = { marks: [.8, .6, .4, .2], squads: 1 };

  function bossSupport(wave) {
    return get(wave).bossSupport || BOSS_SUPPORT;
  }

  function isBossWave(wave) {
    return Boolean(get(wave).boss);
  }

  function isFinalWave(wave) {
    return get(wave).boss === "final";
  }

  function clearBonus(wave) {
    var bonus = get(wave).clearBonus;
    return bonus === undefined ? 5 + 2 * wave : bonus;
  }

  // Enemies grow with the run so the build has to keep up; rewards grow slower than toughness.
  var ENEMY_HP_PER_WAVE = .08;
  var ENEMY_DAMAGE_PER_WAVE = .04;
  var ENEMY_REWARD_PER_WAVE = .03;
  // By this wave a ship has the modules it wants and its Matter income doubles with the swarm, so from here
  // on enemies toughen about three times faster to keep the second half of the run a fight.
  var LATE_WAVES_START = 10;
  var LATE_ENEMY_HP_PER_WAVE = .25;
  var LATE_ENEMY_DAMAGE_PER_WAVE = .1;
  // Toughness moves in stages that end on a boss wave (every fifth wave, here and in endlessDef). An ordinary enemy
  // keeps one strength through a stage and steps up right after the boss, so the player feels the jump instead of a
  // creep. Waves 1-5 keep base stats, where the starter cannon kills drones and scouts in one shot; each later stage
  // plays at the ramp's value for its middle wave, so it is as hard on average as the old per-wave ramp.
  var STAGE_WAVES = ENDLESS_BOSS_EVERY;

  function toughnessRamp(wave) {
    var steps = Math.max(0, wave - 1);
    var earlySteps = Math.min(steps, LATE_WAVES_START - 1);
    var lateSteps = steps - earlySteps;
    return {
      hp: 1 + ENEMY_HP_PER_WAVE * earlySteps + LATE_ENEMY_HP_PER_WAVE * lateSteps,
      damage: 1 + ENEMY_DAMAGE_PER_WAVE * earlySteps + LATE_ENEMY_DAMAGE_PER_WAVE * lateSteps
    };
  }

  function stageOf(wave) {
    return Math.floor((Math.max(1, Math.floor(wave)) - 1) / STAGE_WAVES);
  }

  function enemyScale(wave) {
    var stage = stageOf(wave);
    var toughness = stage ? toughnessRamp(stage * STAGE_WAVES + Math.ceil(STAGE_WAVES / 2)) : { hp: 1, damage: 1 };
    return {
      hp: toughness.hp,
      damage: toughness.damage,
      reward: 1 + ENEMY_REWARD_PER_WAVE * Math.max(0, Math.floor(wave) - 1)
    };
  }

  return {
    WAVE_COUNT: WAVE_COUNT,
    get: get,
    pressureTime: pressureTime,
    spawnRate: spawnRate,
    bossSupport: bossSupport,
    isBossWave: isBossWave,
    isFinalWave: isFinalWave,
    clearBonus: clearBonus,
    stageOf: stageOf,
    enemyScale: enemyScale
  };
});
