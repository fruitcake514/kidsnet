const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const TILE_SIZE = 40;
const MAP_BASE_Y = 28;
const HUD_HEIGHT = 88;
const PLAYER_DISPLAY_HEIGHT = 150;
const PLAYER_HITBOX_WIDTH_RATIO = 0.3;
const PLAYER_HITBOX_HEIGHT_RATIO = 0.82;
const PLAYER_SPAWN_DROP_GAP = 40;
const EDGE_PLATFORM_SPAN = 5;
const KNIFE_START_MIN_X = -96;
const TEMP_DEBUG_PHYSICS = false;
const DEBUG_HITBOX_DEFAULT = false;
const HIGHSCORE_KEY = "pickle_panic_tastiness_highscore_v1";
const HIGHSCORE_CACHE = "pickle-panic-data-v1";
const HIGHSCORE_CACHE_KEY = "./__pickle_panic_highscore__";
const FONT_PIXEL = "'Press Start 2P', 'Courier New', monospace";
const FONT_UI = "'VT323', 'Courier New', monospace";

const COLLECTIBLE_TYPES = {
  2: "condiment",
  3: "meat",
  4: "cheese",
};

const TRAP_TYPES = {
  6: "trap_6",
  7: "trap_7",
  8: "trap_8",
  9: "trap_9",
};

const TASTINESS_GAIN = {
  condiment: 35,
  meat: 55,
  cheese: 70,
};

function getBestTastiness() {
  return Number(localStorage.getItem(HIGHSCORE_KEY) || 0);
}

async function getBestTastinessFromCache() {
  if (!("caches" in window)) {
    return 0;
  }

  try {
    const cache = await caches.open(HIGHSCORE_CACHE);
    const response = await cache.match(HIGHSCORE_CACHE_KEY);
    if (!response) {
      return 0;
    }
    const data = await response.json();
    return Number(data.score || 0);
  } catch {
    return 0;
  }
}

async function syncBestTastinessFromCache() {
  const localBest = getBestTastiness();
  const cacheBest = await getBestTastinessFromCache();
  const best = Math.max(localBest, cacheBest);
  if (best > localBest) {
    localStorage.setItem(HIGHSCORE_KEY, String(best));
  }
  return best;
}

async function saveBestTastinessToCache(score) {
  if (!("caches" in window)) {
    return;
  }

  try {
    const cache = await caches.open(HIGHSCORE_CACHE);
    await cache.put(
      HIGHSCORE_CACHE_KEY,
      new Response(JSON.stringify({ score }), {
        headers: { "content-type": "application/json" },
      })
    );
  } catch {
    // ignore cache write failures and keep localStorage fallback
  }
}

function saveBestTastiness(score) {
  const best = getBestTastiness();
  if (score > best) {
    localStorage.setItem(HIGHSCORE_KEY, String(score));
    void saveBestTastinessToCache(score);
  }
}

function normalizeMapRows(rows) {
  const maxLen = rows.reduce((acc, row) => Math.max(acc, row.length), 0);
  return rows.map((row) => row.padEnd(maxLen, "0"));
}

function cellAt(grid, row, col) {
  if (row < 0 || row >= grid.length || col < 0 || col >= grid[0].length) {
    return 0;
  }
  return Number(grid[row][col]);
}

class BootScene extends Phaser.Scene {
  constructor() {
    super("boot");
  }

  preload() {
    this.load.image("pickle", "public/assets/images/pickle.svg");
    this.load.image("knife", "public/assets/images/knife.svg");
    this.load.image("bread", "public/assets/images/bread.svg");
    this.load.image("sandwich", "public/assets/images/sandwich.svg");
    this.load.image("condiment", "public/assets/images/condiment.svg");
    this.load.image("meat", "public/assets/images/meat.svg");
    this.load.image("cheese", "public/assets/images/cheese.svg");
    this.load.image("ground", "public/assets/images/ground.svg");
    this.load.image("ground_w2", "public/assets/images/ground_w2.svg");
    this.load.image("ground_w3", "public/assets/images/ground_w3.svg");
    this.load.image("trap_6", "public/assets/images/trap_6.svg");
    this.load.image("trap_7", "public/assets/images/trap_7.svg");
    this.load.image("trap_8", "public/assets/images/trap_8.svg");
    this.load.image("trap_9", "public/assets/images/trap_9.svg");

    this.load.audio("music_w1", "public/assets/audio/music_world1.wav");
    this.load.audio("music_w2", "public/assets/audio/music_world2.wav");
    this.load.audio("music_w3", "public/assets/audio/music_world3.wav");
    this.load.audio("sfx_jump", "public/assets/audio/jump.wav");
    this.load.audio("sfx_collect", "public/assets/audio/collect.wav");
    this.load.audio("sfx_hit", "public/assets/audio/hit.wav");
    this.load.audio("sfx_bread", "public/assets/audio/bread.wav");
    this.load.audio("sfx_click", "public/assets/audio/click.wav");
  }

  create() {
    this.scene.start("menu");
  }
}

class MenuScene extends Phaser.Scene {
  constructor() {
    super("menu");
  }

  create() {
    const { width, height } = this.scale;
    this.add.rectangle(width / 2, height / 2, width, height, 0x13253f, 0.92);

    this.add.text(width / 2, 84, "PICKLE PANIC", {
      fontFamily: FONT_PIXEL,
      fontSize: "40px",
      color: "#f9edb9",
      stroke: "#21232d",
      strokeThickness: 10,
    }).setOrigin(0.5);

    this.add.text(width / 2, 146, "Production Runner Build", {
      fontFamily: FONT_UI,
      fontSize: "36px",
      color: "#ffd9a0",
    }).setOrigin(0.5);

    this.bestText = this.add.text(width / 2, 196, `Best Sandwich Tastiness: ${getBestTastiness()}`, {
      fontFamily: FONT_UI,
      fontSize: "40px",
      color: "#f7f3d6",
    }).setOrigin(0.5);

    void syncBestTastinessFromCache().then((best) => {
      if (this.bestText && this.bestText.active) {
        this.bestText.setText(`Best Sandwich Tastiness: ${best}`);
      }
    });

    this.add.text(width / 2, 284, [
      "Mobile: joystick + jump + pause in landscape",
    ].join("\n"), {
      fontFamily: FONT_UI,
      fontSize: "30px",
      color: "#d3e0f0",
      align: "center",
      lineSpacing: 8,
    }).setOrigin(0.5);

    this.makeButton(width / 2, 430, "NEW GAME", () => {
      this.scene.start("game", {
        levelIndex: 0,
        score: 0,
        ingredients: { condiment: 0, meat: 0, cheese: 0 },
      });
    });
  }

  makeButton(x, y, label, onClick) {
    const bg = this.add.rectangle(x, y, 250, 56, 0x2f6f58, 1).setStrokeStyle(3, 0xf7f3d6);
    this.add.text(x, y, label, {
      fontFamily: FONT_PIXEL,
      fontSize: "20px",
      color: "#fff9dd",
    }).setOrigin(0.5);

    const zone = this.add.zone(x, y, 250, 56).setInteractive({ useHandCursor: true });
    zone.on("pointerover", () => bg.setFillStyle(0x3b876a));
    zone.on("pointerout", () => bg.setFillStyle(0x2f6f58));
    zone.on("pointerdown", () => {
      this.sound.play("sfx_click", { volume: 0.25 });
      onClick();
    });
  }
}

class PauseScene extends Phaser.Scene {
  constructor() {
    super("pause");
  }

  create(data) {
    const { width, height } = this.scale;
    const gameScene = this.scene.get("game");
    this.add.rectangle(width / 2, height / 2, width, height, 0x0c111d, 0.78);

    this.add.text(width / 2, 116, "PAUSED", {
      fontFamily: FONT_PIXEL,
      fontSize: "42px",
      color: "#fff5c5",
      stroke: "#20262f",
      strokeThickness: 8,
    }).setOrigin(0.5);

    this.add.text(width / 2, 172, `Tastiness: ${Math.floor(data.score)}`, {
      fontFamily: FONT_UI,
      fontSize: "40px",
      color: "#f7f3d6",
    }).setOrigin(0.5);

    this.makeButton(width / 2, 252, "RESUME", () => {
      this.scene.stop();
      gameScene.resumePlay();
    });

    this.makeButton(width / 2, 324, "NEW GAME", () => {
      this.scene.stop("game");
      this.scene.stop();
      this.scene.start("game", {
        levelIndex: 0,
        score: 0,
        ingredients: { condiment: 0, meat: 0, cheese: 0 },
      });
    });

    this.makeButton(width / 2, 396, "QUIT TO MENU", () => {
      this.scene.stop("game");
      this.scene.stop();
      this.scene.start("menu");
    });
  }

  makeButton(x, y, label, onClick) {
    const bg = this.add.rectangle(x, y, 290, 54, 0x285272, 1).setStrokeStyle(2, 0xf3e7bf);
    this.add.text(x, y, label, {
      fontFamily: FONT_PIXEL,
      fontSize: "18px",
      color: "#fff7d6",
    }).setOrigin(0.5);
    const zone = this.add.zone(x, y, 290, 54).setInteractive({ useHandCursor: true });
    zone.on("pointerover", () => bg.setFillStyle(0x35759f));
    zone.on("pointerout", () => bg.setFillStyle(0x285272));
    zone.on("pointerdown", () => {
      this.sound.play("sfx_click", { volume: 0.22 });
      onClick();
    });
  }
}

class GameScene extends Phaser.Scene {
  constructor() {
    super("game");
  }

  create(data) {
    this.gameOver = false;
    this.levelDone = false;
    this.isPaused = false;

    this.levelIndex = data.levelIndex || 0;
    this.score = data.score || 0;
    this.ingredients = data.ingredients || { condiment: 0, meat: 0, cheese: 0 };

    this.levelDef = window.LEVEL_DEFS[this.levelIndex];
    if (!this.levelDef) {
      this.scene.start("menu");
      return;
    }

    this.isTouchDevice = this.sys.game.device.input.touch;
    this.isMobileLandscape = this.isTouchDevice && window.matchMedia("(orientation: landscape)").matches;

    this.physics.world.gravity.y = 1000;
    this.buildLevelFromMap();
    this.createBackground();
    this.createActors();
    this.createHud();
    this.createInputs();
    this.setupHitboxDebug();

    this.levelStartMs = this.time.now;
    this.knifeDelayMs = 2000;
    this.coyoteTimeMs = 90;
    this.jumpBufferMs = 120;
    this.lastGroundedAt = this.time.now;
    this.lastJumpPressedAt = -Infinity;
    this.currentMoveSpeed = 1;
    this.groundAccel = 0.5;
    this.airAccel = 0.5;

    this.music = this.pickWorldMusic(this.levelDef.world);
    if (this.music) {
      this.music.play({ loop: true, volume: 0.35 });
    }
  }

  buildLevelFromMap() {
    const rows = normalizeMapRows(this.levelDef.map);
    const cols = rows[0].length;
    this.mapGrid = rows;
    this.mapOffsetY = MAP_BASE_Y;
    this.worldWidth = cols * TILE_SIZE;
    this.worldHeight = GAME_HEIGHT;
    this.fallDeathY = this.mapOffsetY + Math.max(0, rows.length - 1) * TILE_SIZE;
    this.physics.world.setBounds(0, 0, this.worldWidth, GAME_HEIGHT + 520);

    this.platforms = this.physics.add.staticGroup();
    this.collectibles = this.physics.add.group({ allowGravity: false, immovable: true });
    this.breadGoals = this.physics.add.staticGroup();
    this.traps = this.physics.add.staticGroup();
    this.spawnPoint = { x: TILE_SIZE * 2, y: TILE_SIZE * 5 };

    for (let row = 0; row < rows.length; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const id = Number(rows[row][col]);
        const x = col * TILE_SIZE + TILE_SIZE / 2;
        const y = this.mapOffsetY + row * TILE_SIZE + TILE_SIZE / 2;

        if (id === 1) {
          this.createPlatformTile(x, y);

        } else if (id >= 2 && id <= 4) {
          const key = COLLECTIBLE_TYPES[id];
          const floatBaseY = this.getCollectibleBaseY(rows, row, col, y);
          const c = this.collectibles.create(x, floatBaseY, key).setOrigin(0.5, 1);
          c.collectibleType = key;
          c.setScale(0.5);
          c.body.setSize(c.displayWidth, c.displayHeight, true);
          this.tweens.add({
            targets: c,
            y: floatBaseY - 4,
            duration: 620,
            yoyo: true,
            repeat: -1,
            ease: "Sine.easeInOut",
          });
        } else if (id === 5) {
          const goalBread = this.breadGoals.create(x, y, "bread");
          goalBread.setDisplaySize(TILE_SIZE * 3, TILE_SIZE);
          goalBread.setDepth(9);
          goalBread.refreshBody();

        } else if (id >= 6 && id <= 9) {
          const trapKey = TRAP_TYPES[id];
          const trap = this.traps.create(x, y, trapKey);
          trap.setDisplaySize(TILE_SIZE, TILE_SIZE);
          trap.setDepth(9);
          trap.body.setSize(TILE_SIZE, TILE_SIZE);
          trap.refreshBody();
        }
      }
    }

    this.addStartingPlatform(rows, cols);

    this.spawnPoint = {
      x: this.startSpawn.col * TILE_SIZE + TILE_SIZE / 2,
      y: this.mapOffsetY + this.startSpawn.row * TILE_SIZE - 46,
    };
  }

  createPlatformTile(x, y) {
    const groundKey = this.levelDef.world === 2 ? "ground_w2" : this.levelDef.world === 3 ? "ground_w3" : "ground";
    const tile = this.platforms.create(x, y, groundKey);
    tile.setDisplaySize(TILE_SIZE, TILE_SIZE);
    tile.body.setSize(TILE_SIZE, TILE_SIZE);
    tile.refreshBody();
    return tile;
  }

  getCollectibleBaseY(rows, row, col, fallbackY) {
    for (let checkRow = row + 1; checkRow < rows.length; checkRow += 1) {
      if (Number(rows[checkRow][col]) === 1) {
        const platformCenterY = this.mapOffsetY + checkRow * TILE_SIZE + TILE_SIZE / 2;
        const platformTop = platformCenterY - TILE_SIZE / 2;
        return platformTop + 1;
      }
    }
    return fallbackY;
  }

  addStartingPlatform(rows, cols) {
    const startRow = Phaser.Math.Clamp(rows.length - 5, 1, rows.length - 2);
    const startLeftCol = 0;
    const startRightCol = Phaser.Math.Clamp(EDGE_PLATFORM_SPAN, 0, cols - 1);
    const spawnCol = Phaser.Math.Clamp(2, startLeftCol, startRightCol);
    this.startSpawn = { row: startRow, col: spawnCol };

    for (let col = startLeftCol; col <= startRightCol; col += 1) {
      const x = col * TILE_SIZE + TILE_SIZE / 2;
      const y = this.mapOffsetY + startRow * TILE_SIZE + TILE_SIZE / 2;
      this.createPlatformTile(x, y);
    }
  }

  createBackground() {
    const palette = [
      { base: 0x2c4360, wall: 0x456287, tile: 0x7f9fbb, counter: 0x9f8561, cabinet: 0x3f5f7e, metal: 0xdbe8f3 },
      { base: 0x4f5a2a, wall: 0x6f7b46, tile: 0xa0ad7a, counter: 0xa58a63, cabinet: 0x516436, metal: 0xd7dfd6 },
      { base: 0x4f2d2d, wall: 0x714545, tile: 0xa87979, counter: 0xa18467, cabinet: 0x673939, metal: 0xe4d7d1 },
    ][this.levelDef.world - 1] || { base: 0x2c4360, wall: 0x456287, tile: 0x7f9fbb, counter: 0x9f8561, cabinet: 0x3f5f7e, metal: 0xdbe8f3 };

    const bgWidth = Math.max(this.worldWidth + 320, GAME_WIDTH * 2);
    this.add.rectangle(0, 0, bgWidth, GAME_HEIGHT, palette.base).setOrigin(0, 0).setScrollFactor(0).setDepth(-6);
    this.add.rectangle(0, 0, bgWidth, 340, palette.wall).setOrigin(0, 0).setScrollFactor(0).setDepth(-5);

    for (let x = 0; x <= bgWidth; x += 64) {
      this.add.rectangle(x, 168, 2, 336, palette.tile, 0.35).setOrigin(0, 0).setScrollFactor(0).setDepth(-4);
    }
    for (let y = 0; y <= 336; y += 56) {
      this.add.rectangle(0, y, bgWidth, 2, palette.tile, 0.35).setOrigin(0, 0).setScrollFactor(0).setDepth(-4);
    }

    this.add.rectangle(0, 340, bgWidth, 34, palette.metal, 0.9).setOrigin(0, 0).setScrollFactor(0.08).setDepth(-3);
    this.add.rectangle(0, 374, bgWidth, GAME_HEIGHT - 374, palette.counter).setOrigin(0, 0).setScrollFactor(0.12).setDepth(-2);

    for (let i = 0; i < 10; i += 1) {
      const cx = i * 220 + 80;
      this.add.rectangle(cx, GAME_HEIGHT - 76, 160, 96, palette.cabinet, 0.92).setScrollFactor(0.2).setDepth(-1);
      this.add.rectangle(cx - 22, GAME_HEIGHT - 76, 3, 40, palette.metal, 0.8).setScrollFactor(0.2).setDepth(0);
      this.add.rectangle(cx + 22, GAME_HEIGHT - 76, 3, 40, palette.metal, 0.8).setScrollFactor(0.2).setDepth(0);
    }

    this.add.rectangle(0, 70, bgWidth, 8, palette.metal, 0.75).setOrigin(0, 0).setScrollFactor(0.02).setDepth(-1);
    for (let i = 0; i < 12; i += 1) {
      const rackX = 70 + i * 120;
      this.add.rectangle(rackX, 84, 6, 32, palette.metal, 0.75).setScrollFactor(0.03).setDepth(-1);
      this.add.ellipse(rackX + 10, 104, 8, 18, palette.metal, 0.65).setScrollFactor(0.03).setDepth(-1);
    }

    if (this.levelDef.world === 2) {
      this.createWorld2SinkOverflow(bgWidth);
    } else if (this.levelDef.world === 3) {
      this.createWorld3KitchenFire(bgWidth);
    }
  }

  createWorld2SinkOverflow(bgWidth) {
    const sinkY = 262;
    for (let sinkX = 260; sinkX <= bgWidth - 140; sinkX += 680) {
      this.add.rectangle(sinkX, sinkY - 8, 196, 54, 0x6e7f8e, 0.26).setScrollFactor(0.04).setDepth(-3);
      this.add.rectangle(sinkX, sinkY, 178, 34, 0x8fa0ae, 0.62).setScrollFactor(0.06).setDepth(-2);
      this.add.rectangle(sinkX, sinkY - 6, 170, 6, 0xbec9d1, 0.58).setScrollFactor(0.06).setDepth(-2);
      this.add.rectangle(sinkX - 48, sinkY - 22, 16, 16, 0xa7b3bb, 0.52).setScrollFactor(0.05).setDepth(-2);
      this.add.rectangle(sinkX - 40, sinkY - 30, 6, 12, 0x8996a0, 0.52).setScrollFactor(0.05).setDepth(-2);

      const waterTop = this.add.rectangle(sinkX, sinkY + 3, 160, 8, 0x7fd9ff, 0.42)
        .setScrollFactor(0.06)
        .setDepth(-1);
      this.tweens.add({
        targets: waterTop,
        alpha: { from: 0.3, to: 0.56 },
        duration: 700,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });

      const stream = this.add.rectangle(sinkX + 66, sinkY + 36, 10, 92, 0x5ccfff, 0.34)
        .setScrollFactor(0.06)
        .setDepth(-1);
      this.tweens.add({
        targets: stream,
        alpha: { from: 0.24, to: 0.46 },
        scaleX: { from: 0.86, to: 1.08 },
        duration: 360,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });

      for (let i = 0; i < 9; i += 1) {
        const drop = this.add.rectangle(sinkX + 66 + (i % 3) * 6 - 6, sinkY + 54 + i * 6, 3, 3, 0xa7ebff, 0.56)
          .setScrollFactor(0.06)
          .setDepth(-1);
        this.tweens.add({
          targets: drop,
          y: sinkY + 104 + (i % 2) * 10,
          alpha: { from: 0.58, to: 0.12 },
          duration: 340 + i * 42,
          yoyo: false,
          repeat: -1,
          repeatDelay: 90 + (i % 4) * 40,
          ease: "Sine.easeIn",
          onRepeat: () => {
            drop.y = sinkY + 56 + (i % 3) * 5;
            drop.alpha = 0.56;
          },
        });
      }

      for (let i = 0; i < 4; i += 1) {
        const splash = this.add.rectangle(sinkX + 56 + i * 8, sinkY + 118, 6, 2, 0xc7f2ff, 0.44)
          .setScrollFactor(0.06)
          .setDepth(-1);
        this.tweens.add({
          targets: splash,
          scaleX: { from: 0.8, to: 1.2 },
          alpha: { from: 0.46, to: 0.16 },
          duration: 390 + i * 40,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
      }
    }
  }

  createWorld3KitchenFire(bgWidth) {
    const stoveY = 272;

    for (let stoveX = 320; stoveX <= bgWidth - 160; stoveX += 740) {
      this.add.rectangle(stoveX, stoveY - 6, 244, 68, 0x2a2020, 0.26).setScrollFactor(0.04).setDepth(-3);
      this.add.rectangle(stoveX, stoveY, 220, 44, 0x3b3232, 0.58).setScrollFactor(0.06).setDepth(-2);
      this.add.rectangle(stoveX, stoveY - 18, 206, 8, 0x5a4c4c, 0.54).setScrollFactor(0.06).setDepth(-2);
      this.add.rectangle(stoveX - 58, stoveY - 20, 36, 6, 0x252020, 0.5).setScrollFactor(0.06).setDepth(-2);
      this.add.rectangle(stoveX + 58, stoveY - 20, 36, 6, 0x252020, 0.5).setScrollFactor(0.06).setDepth(-2);

      const smoke = [];
      for (let i = 0; i < 7; i += 1) {
        const puff = this.add.rectangle(stoveX - 70 + i * 24, stoveY - 50 - (i % 2) * 6, 18, 10, 0x2f1e1e, 0.34)
          .setScrollFactor(0.08)
          .setDepth(-1);
        smoke.push(puff);
      }
      this.tweens.add({
        targets: smoke,
        y: "-=12",
        alpha: { from: 0.34, to: 0.1 },
        duration: 760,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
        stagger: 60,
      });

      for (let i = 0; i < 8; i += 1) {
        const fx = stoveX - 84 + i * 24;
        const base = this.add.rectangle(fx, stoveY - 16, 12, 10, 0x8f231d, 0.64)
          .setScrollFactor(0.06)
          .setDepth(-1);
        const mid = this.add.rectangle(fx, stoveY - 23, 8, 10, 0xd84a23, 0.66)
          .setScrollFactor(0.06)
          .setDepth(-1);
        const core = this.add.rectangle(fx, stoveY - 28, 4, 6, 0xffb33f, 0.68)
          .setScrollFactor(0.06)
          .setDepth(-1);

        this.tweens.add({
          targets: [base, mid, core],
          y: "-=7",
          duration: 280 + (i % 3) * 70,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });

        this.tweens.add({
          targets: base,
          scaleX: { from: 0.9, to: 1.24 },
          alpha: { from: 0.88, to: 1 },
          duration: 260 + (i % 4) * 60,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });

        this.tweens.add({
          targets: [mid, core],
          scaleY: { from: 0.76, to: 1.32 },
          duration: 220 + (i % 5) * 54,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
      }
    }
  }

  createActors() {
    this.player = this.physics.add.sprite(this.spawnPoint.x, this.spawnPoint.y, "pickle");
    const playerFrame = this.textures.getFrame("pickle");
    const playerScale = PLAYER_DISPLAY_HEIGHT / playerFrame.height;
    this.player.setScale(playerScale);
    this.player.setDepth(8);
    this.player.setCollideWorldBounds(true);
    this.player.setMaxVelocity(430, 760);
    this.player.setDragX(0);

    const hitboxWidth = Math.round(playerFrame.width * PLAYER_HITBOX_WIDTH_RATIO);
    const hitboxHeight = Math.round(playerFrame.height * PLAYER_HITBOX_HEIGHT_RATIO);
    const hitboxOffsetX = Math.round((playerFrame.width - hitboxWidth) / 2);
    const hitboxOffsetY = Math.round(playerFrame.height - hitboxHeight - 2);
    this.player.body.setSize(hitboxWidth, hitboxHeight, false);
    this.player.body.setOffset(hitboxOffsetX, hitboxOffsetY);
    this.player.body.reset(this.spawnPoint.x, this.spawnPoint.y);
    this.alignPlayerToSpawnPlatform();

    const knifeStartX = Math.min(this.spawnPoint.x - 150, KNIFE_START_MIN_X);
    this.knife = this.physics.add.sprite(knifeStartX, this.spawnPoint.y - 10, "knife").setScale(0.8);
    this.knifeBaseY = this.spawnPoint.y - 10;
    this.knife.setFlipX(true);
    this.knife.setDepth(8);
    this.knife.body.allowGravity = false;
    this.knife.setImmovable(true);

    this.knifeBlade = this.add.rectangle(this.knife.x - 20, this.knife.y, 42, 14, 0xff0000, 0);
    this.physics.add.existing(this.knifeBlade);
    this.knifeBlade.body.allowGravity = false;
    this.knifeBlade.body.immovable = true;

    this.tweens.add({
      targets: this.knife,
      angle: { from: -36, to: 36 },
      duration: 150,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });

    this.physics.add.collider(this.player, this.platforms);
    this.physics.add.overlap(this.player, this.collectibles, this.collectItem, undefined, this);
    this.physics.add.overlap(this.player, this.knifeBlade, () => this.failLevel("SLICED!"), undefined, this);
    this.physics.add.overlap(this.player, this.traps, () => this.failLevel("TRAPPED!"), undefined, this);

    this.physics.add.collider(this.player, this.breadGoals, this.handleBreadLanding, undefined, this);

    this.cameras.main.startFollow(this.player, true, 0.16, 0.16);
    this.cameras.main.setBounds(0, 0, this.worldWidth, GAME_HEIGHT);
    this.cameras.main.setZoom(1);
    this.cameras.main.roundPixels = true;
  }

  alignPlayerToSpawnPlatform() {
    const platformTop = this.mapOffsetY + this.startSpawn.row * TILE_SIZE;
    const targetBottom = platformTop - PLAYER_SPAWN_DROP_GAP;
    const currentBottom = this.player.body.bottom;
    const deltaY = targetBottom - currentBottom;
    this.player.body.reset(this.player.x, this.player.y + deltaY);
    this.player.setVelocity(0, 0);
  }

  createHud() {
    this.hud = this.add.container(0, 0).setScrollFactor(0).setDepth(20);
    this.hudBg = this.add.rectangle(0, 0, GAME_WIDTH, HUD_HEIGHT, 0x101722, 0.82).setOrigin(0);
    this.hud.add(this.hudBg);

    this.levelText = this.add.text(16, 12, `World ${this.levelDef.world} - Level ${this.levelDef.level}`, {
      fontFamily: FONT_PIXEL,
      fontSize: "14px",
      color: "#ffebaf",
    });
    this.scoreText = this.add.text(GAME_WIDTH / 2, 12, `Tastiness: ${Math.floor(this.score)}`, {
      fontFamily: FONT_PIXEL,
      fontSize: "14px",
      color: "#f6f6e3",
    }).setOrigin(0.5, 0);
    this.meterText = this.add.text(16, 47, this.meterLabel(), {
      fontFamily: FONT_UI,
      fontSize: "28px",
      color: "#bfe3ff",
    });

    const pauseX = GAME_WIDTH - 30;
    const hitboxX = pauseX - 52;
    const controlY = 31;

    const pauseBg = this.add.circle(pauseX, controlY, 20, 0x375f88, 1)
      .setStrokeStyle(2, 0xe8e2ba)
      .setInteractive({ useHandCursor: true });
    const pauseIcon = this.add.text(pauseX, controlY, "II", {
      fontFamily: FONT_PIXEL,
      fontSize: "14px",
      color: "#fff3c8",
    }).setOrigin(0.5);
    pauseBg.on("pointerover", () => pauseBg.setFillStyle(0x4a7ab0));
    pauseBg.on("pointerout", () => pauseBg.setFillStyle(0x375f88));
    pauseBg.on("pointerdown", () => this.pauseGame());

    this.hitboxToggleBg = this.add.circle(hitboxX, controlY, 20, 0x375f88, 1)
      .setStrokeStyle(2, 0xe8e2ba)
      .setInteractive({ useHandCursor: true });
    this.hitboxToggleIcon = this.add.text(hitboxX, controlY, "HB", {
      fontFamily: FONT_PIXEL,
      fontSize: "10px",
      color: "#fff3c8",
    }).setOrigin(0.5);
    this.hitboxToggleBg.on("pointerover", () => {
      if (this.hitboxDebugEnabled) {
        this.hitboxToggleBg.setFillStyle(0x2d9b66);
      } else {
        this.hitboxToggleBg.setFillStyle(0x4a7ab0);
      }
    });
    this.hitboxToggleBg.on("pointerout", () => {
      if (this.hitboxDebugEnabled) {
        this.hitboxToggleBg.setFillStyle(0x2a7c56);
      } else {
        this.hitboxToggleBg.setFillStyle(0x375f88);
      }
    });
    this.hitboxToggleBg.on("pointerdown", () => this.toggleHitboxDebug());

    this.hud.add([
      this.levelText,
      this.scoreText,
      this.meterText,
      this.hitboxToggleBg,
      this.hitboxToggleIcon,
      pauseBg,
      pauseIcon,
    ]);
  }

  createInputs() {
    this.keys = this.input.keyboard.addKeys("SPACE,UP,W,LEFT,RIGHT,A,D,ESC,P,H");
    this.input.keyboard.on("keydown-ESC", () => this.pauseGame());
    this.input.keyboard.on("keydown-P", () => this.pauseGame());
    this.input.keyboard.on("keydown-H", () => this.toggleHitboxDebug());

    this.joystickX = 0;
    this.joystickTargetX = 0;
    this.touchJumpQueued = false;
    this.touchJumpHeld = false;
    this.touchJumpPointerId = null;
    this.showRotateHint = this.isTouchDevice && !this.isMobileLandscape;

    if (this.showRotateHint) {
      this.rotateHint = this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, "Rotate device to landscape\nfor joystick controls", {
        fontFamily: "Verdana",
        fontSize: "28px",
        color: "#fff7d0",
        align: "center",
        stroke: "#20262f",
        strokeThickness: 6,
      }).setOrigin(0.5).setScrollFactor(0).setDepth(25);
    }

    if (this.isMobileLandscape) {
      this.createMobileOverlayControls();
    }
  }

  setupHitboxDebug() {
    this.hitboxDebugEnabled = TEMP_DEBUG_PHYSICS || DEBUG_HITBOX_DEFAULT;
    this.hitboxGraphics = this.add.graphics().setDepth(35);

    this.hitboxStatusText = this.add.text(16, HUD_HEIGHT - 21, "", {
      fontFamily: FONT_UI,
      fontSize: "16px",
      color: "#c8dfff",
    }).setScrollFactor(0).setDepth(26);

    this.updateHitboxDebugLabel();
  }

  toggleHitboxDebug() {
    this.hitboxDebugEnabled = !this.hitboxDebugEnabled;
    this.updateHitboxDebugLabel();
    if (!this.hitboxDebugEnabled) {
      this.hitboxGraphics.clear();
    }
  }

  updateHitboxDebugLabel() {
    if (!this.hitboxStatusText) {
      return;
    }
    this.hitboxStatusText.setText(`H: HITBOX ${this.hitboxDebugEnabled ? "ON" : "OFF"}`);
    this.hitboxStatusText.setColor(this.hitboxDebugEnabled ? "#84ffbd" : "#c8dfff");

    if (this.hitboxToggleBg) {
      this.hitboxToggleBg.setFillStyle(this.hitboxDebugEnabled ? 0x2a7c56 : 0x375f88);
    }
    if (this.hitboxToggleIcon) {
      this.hitboxToggleIcon.setColor(this.hitboxDebugEnabled ? "#e8ffe9" : "#fff3c8");
    }
  }

  drawDebugHitboxes() {
    if (!this.hitboxGraphics) {
      return;
    }

    this.hitboxGraphics.clear();
    if (!this.hitboxDebugEnabled) {
      return;
    }

    const drawBody = (body, color) => {
      if (!body || !body.enable) {
        return;
      }
      this.hitboxGraphics.lineStyle(2, color, 1);
      this.hitboxGraphics.strokeRect(body.x, body.y, body.width, body.height);
    };

    drawBody(this.player?.body, 0x59e7ff);
    drawBody(this.knife?.body, 0xffd166);
    drawBody(this.knifeBlade?.body, 0xff6b6b);
    this.breadGoals.children.iterate((goalBread) => {
      if (goalBread && goalBread.active) {
        drawBody(goalBread.body, 0x8cff9b);
      }
    });

    this.traps.children.iterate((trap) => {
      if (trap && trap.active) {
        drawBody(trap.body, 0xff7f7f);
      }
    });

    this.collectibles.children.iterate((item) => {
      if (item && item.active) {
        drawBody(item.body, 0xfff58a);
      }
    });

    this.platforms.children.iterate((tile) => {
      if (tile && tile.active) {
        drawBody(tile.body, 0x8eb2ff);
      }
    });
  }

  createMobileOverlayControls() {
    const baseX = 108;
    const baseY = GAME_HEIGHT - 92;
    const maxRadius = 44;
    this.joystick = { pointerId: null, baseX, baseY, maxRadius, deadzone: 0.2 };

    this.joyBase = this.add.circle(baseX, baseY, 56, 0x0b1119, 0.42).setScrollFactor(0).setDepth(24);
    this.joyThumb = this.add.circle(baseX, baseY, 24, 0x7ba3c6, 0.9).setScrollFactor(0).setDepth(25);

    const jumpX = GAME_WIDTH - 102;
    const jumpY = GAME_HEIGHT - 94;

    this.jumpButton = this.add.circle(jumpX, jumpY, 58, 0x3b7651, 0.88)
      .setScrollFactor(0)
      .setDepth(24)
      .setInteractive({ useHandCursor: true });
    this.jumpButtonHitArea = this.add.zone(jumpX, jumpY, 156, 156)
      .setScrollFactor(0)
      .setDepth(23)
      .setInteractive({ useHandCursor: true });

    this.add.text(jumpX, jumpY, "JUMP", {
      fontFamily: "Verdana",
      fontSize: "20px",
      color: "#fff7d0",
    }).setOrigin(0.5).setScrollFactor(0).setDepth(25);

    this.mobilePause = this.add.circle(GAME_WIDTH - 58, HUD_HEIGHT + 18, 34, 0x2f4e6e, 0.85)
      .setScrollFactor(0)
      .setDepth(24)
      .setInteractive({ useHandCursor: true });
    this.add.text(GAME_WIDTH - 58, HUD_HEIGHT + 18, "II", {
      fontFamily: "Verdana",
      fontSize: "26px",
      color: "#fff7d0",
    }).setOrigin(0.5).setScrollFactor(0).setDepth(25);

    const queueTouchJump = (pointer) => {
      this.touchJumpQueued = true;
      this.touchJumpHeld = true;
      this.touchJumpPointerId = pointer.id;
    };

    this.jumpButton.on("pointerdown", queueTouchJump);
    this.jumpButtonHitArea.on("pointerdown", queueTouchJump);

    this.input.on("pointerup", (pointer) => {
      if (pointer.id === this.touchJumpPointerId) {
        this.touchJumpHeld = false;
        this.touchJumpPointerId = null;
      }
    });
    this.mobilePause.on("pointerdown", () => this.pauseGame());

    this.input.on("pointerdown", (pointer) => {
      if (pointer.x > GAME_WIDTH * 0.45 || this.joystick.pointerId !== null) {
        return;
      }
      this.joystick.pointerId = pointer.id;
      this.updateJoystick(pointer);
    });

    this.input.on("pointermove", (pointer) => {
      if (pointer.id !== this.joystick.pointerId) {
        return;
      }
      this.updateJoystick(pointer);
    });

    this.input.on("pointerup", (pointer) => {
      if (pointer.id !== this.joystick.pointerId) {
        return;
      }
      this.joystick.pointerId = null;
      this.joystickTargetX = 0;
      this.joystickX = 0;
      this.joyThumb.setPosition(this.joystick.baseX, this.joystick.baseY);
    });
  }

  updateJoystick(pointer) {
    const dx = pointer.x - this.joystick.baseX;
    const dy = pointer.y - this.joystick.baseY;
    const dist = Math.min(this.joystick.maxRadius, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);
    this.joyThumb.setPosition(
      this.joystick.baseX + Math.cos(angle) * dist,
      this.joystick.baseY + Math.sin(angle) * dist,
    );

    const nx = Phaser.Math.Clamp(dx / this.joystick.maxRadius, -1, 1);
    if (Math.abs(nx) <= this.joystick.deadzone) {
      this.joystickTargetX = 0;
    } else {
      const scaled = (Math.abs(nx) - this.joystick.deadzone) / (1 - this.joystick.deadzone);
      this.joystickTargetX = Math.sign(nx) * scaled;
    }
  }

  pickWorldMusic(world) {
    const key = world === 1 ? "music_w1" : world === 2 ? "music_w2" : "music_w3";
    return this.sound.get(key) || this.sound.add(key);
  }

  meterLabel() {
    return `METER C:${this.ingredients.condiment} M:${this.ingredients.meat} CH:${this.ingredients.cheese}`;
  }

  refreshHud() {
    this.scoreText.setText(`Tastiness: ${Math.floor(this.score)}`);
    this.meterText.setText(this.meterLabel());
  }

  collectItem(_player, item) {
    if (!item.active) {
      return;
    }
    item.disableBody(true, true);
    this.ingredients[item.collectibleType] += 1;
    this.score += TASTINESS_GAIN[item.collectibleType];
    this.refreshHud();
    this.sound.play("sfx_collect", { volume: 0.35, rate: Phaser.Math.FloatBetween(0.95, 1.06) });
  }

  pauseGame() {
    if (this.isPaused || this.gameOver || this.levelDone || this.scene.isActive("pause")) {
      return;
    }
    this.isPaused = true;
    this.physics.pause();
    if (this.music && this.music.isPlaying) {
      this.music.pause();
    }
    this.scene.launch("pause", { score: this.score });
  }

  resumePlay() {
    if (!this.isPaused) {
      return;
    }
    this.isPaused = false;
    this.physics.resume();
    if (this.music && this.music.isPaused) {
      this.music.resume();
    }
  }

  failLevel(label) {
    if (this.gameOver || this.levelDone) {
      return;
    }
    this.gameOver = true;
    this.physics.pause();
    this.sound.play("sfx_hit", { volume: 0.45 });
    this.player.setTint(0xff7777);
    saveBestTastiness(Math.floor(this.score));

    this.add.text(this.player.x, this.player.y - 76, label, {
      fontFamily: "Verdana",
      fontSize: "34px",
      color: "#ffd9cc",
      stroke: "#390000",
      strokeThickness: 6,
    }).setOrigin(0.5);

    this.time.delayedCall(1350, () => {
      if (this.music && this.music.isPlaying) {
        this.music.stop();
      }
      this.scene.start("menu");
    });
  }

  completeLevel() {
    const grounded = this.player.body.blocked.down || this.player.body.touching.down;
    if (this.levelDone || this.gameOver || !grounded) {
      return;
    }

    this.levelDone = true;
    this.physics.pause();
    this.sound.play("sfx_bread", { volume: 0.5 });
    this.player.setScale(1.3, 0.62).setTint(0xffe780);

    this.score += 240 + this.levelDef.world * 120 + this.levelDef.level * 42;
    this.refreshHud();
    saveBestTastiness(Math.floor(this.score));

    const topBread = this.add.image(this.player.x, -40, "bread")
      .setDisplaySize(TILE_SIZE * 3, TILE_SIZE)
      .setDepth(19);

    this.tweens.add({
      targets: topBread,
      y: this.player.y - 34,
      duration: 260,
      ease: "Cubic.easeIn",
      onComplete: () => {
        this.cameras.main.shake(120, 0.005);
        this.player.setVisible(false);
        topBread.setVisible(false);

        this.add.image(this.player.x, this.player.y - 28, "sandwich")
          .setDisplaySize(130, 92)
          .setDepth(20);

        this.add.text(this.player.x, this.player.y - 92, "SANDWICHED!", {
          fontFamily: "Verdana",
          fontSize: "32px",
          color: "#fff2bf",
          stroke: "#4a2a00",
          strokeThickness: 6,
        }).setOrigin(0.5).setDepth(21);
      },
    });

    this.time.delayedCall(1300, () => {
      if (this.music && this.music.isPlaying) {
        this.music.stop();
      }
      const next = this.levelIndex + 1;
      if (next >= window.LEVEL_DEFS.length) {
        this.scene.start("menu");
      } else {
        this.scene.start("game", {
          levelIndex: next,
          score: this.score,
          ingredients: this.ingredients,
        });
      }
    });
  }

  handleBreadLanding(player, bread) {
    if (this.levelDone || this.gameOver) {
      return;
    }

    const body = player.body;
    const grounded = body.blocked.down || body.touching.down;
    const nearBreadTop = body.bottom <= bread.body.top + 12;
    const horizontallyOnBread = body.right > bread.body.left + 4 && body.left < bread.body.right - 4;
    const descendingOrStanding = body.velocity.y >= -20;
    const landedOnTop = grounded && nearBreadTop && horizontallyOnBread && descendingOrStanding;
    if (landedOnTop) {
      this.completeLevel();
    }
  }

  update(time, delta) {
    if (this.gameOver || this.levelDone || this.isPaused) {
      return;
    }

    if (this.isMobileLandscape) {
      this.joystickX = Phaser.Math.Linear(this.joystickX, this.joystickTargetX, 0.35);
    }

    const leftDown = this.keys.LEFT.isDown || this.keys.A.isDown || this.joystickX < -0.15;
    const rightDown = this.keys.RIGHT.isDown || this.keys.D.isDown || this.joystickX > 0.15;

    let steer = 0;
    if (leftDown && !rightDown) {
      steer = -1;
    } else if (rightDown && !leftDown) {
      steer = 1;
    }

    const baseRun = this.levelDef.runSpeed;
    const grounded = this.player.body.blocked.down || this.player.body.touching.down;
    if (grounded) {
      this.lastGroundedAt = time;
    }

    const targetMoveSpeed = steer * baseRun;
    const accel = grounded ? this.groundAccel : this.airAccel;
    this.currentMoveSpeed = Phaser.Math.Linear(this.currentMoveSpeed, targetMoveSpeed, accel);
    if (grounded && steer === 0) {
      this.currentMoveSpeed = Phaser.Math.Linear(this.currentMoveSpeed, 0, 0.45);
    }
    this.player.setVelocityX(this.currentMoveSpeed);
    this.player.setFlipX(this.currentMoveSpeed < -12);

    const wantsJump = Phaser.Input.Keyboard.JustDown(this.keys.SPACE)
      || Phaser.Input.Keyboard.JustDown(this.keys.UP)
      || Phaser.Input.Keyboard.JustDown(this.keys.W)
      || this.touchJumpQueued;
    this.touchJumpQueued = false;
    if (wantsJump) {
      this.lastJumpPressedAt = time;
    }

    const hasJumpBuffered = time - this.lastJumpPressedAt <= this.jumpBufferMs;
    const canUseCoyote = time - this.lastGroundedAt <= this.coyoteTimeMs;
    if (hasJumpBuffered && canUseCoyote) {
      this.player.setVelocityY(-(this.levelDef.jumpBoost + 46));
      this.lastJumpPressedAt = -Infinity;
      this.lastGroundedAt = -Infinity;
      this.sound.play("sfx_jump", { volume: 0.3 });
    }

    const jumpHeld = this.keys.SPACE.isDown || this.keys.UP.isDown || this.keys.W.isDown || this.touchJumpHeld;
    if (!jumpHeld && this.player.body.velocity.y < -90) {
      this.player.setVelocityY(this.player.body.velocity.y * 0.55);
    }

    const knifeCanMove = time - this.levelStartMs >= this.knifeDelayMs;
    this.knife.setVelocityX(knifeCanMove ? this.levelDef.knifeSpeed : 0);
    if (knifeCanMove) {
      this.knife.y = this.knifeBaseY + Math.sin(time * 0.018) * 6;
    } else {
      this.knife.y = this.knifeBaseY;
    }

    const bladeRad = Phaser.Math.DegToRad(this.knife.angle);
    const bladeOffsetX = Math.cos(bladeRad) * 5;
    const bladeOffsetY = -Math.sin(bladeRad) * 5;
    this.knifeBlade.setPosition(
      Math.round(this.knife.x + bladeOffsetX),
      Math.round(this.knife.y + bladeOffsetY),
    );
    this.knifeBlade.body.updateFromGameObject();

    this.cameras.main.scrollX = Math.round(this.cameras.main.scrollX);
    this.cameras.main.scrollY = Math.round(this.cameras.main.scrollY);

    if (knifeCanMove && this.knifeBlade.body.left > this.player.body.right + 4) {
      this.failLevel("OUTRUN!");
    }

    if (this.player.body.bottom >= this.fallDeathY) {
      this.failLevel("FELL!");
    }

    this.drawDebugHitboxes();
  }
}

const config = {
  type: Phaser.AUTO,
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  parent: "game-shell",
  backgroundColor: "#1d2b3a",
  physics: {
    default: "arcade",
    arcade: {
      gravity: { y: 1000 },
      fps: 120,
      debug: TEMP_DEBUG_PHYSICS,
    },
  },
  pixelArt: true,
  antialias: false,
  roundPixels: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  input: {
    activePointers: 4,
  },
  scene: [BootScene, MenuScene, GameScene, PauseScene],
};

new Phaser.Game(config);
