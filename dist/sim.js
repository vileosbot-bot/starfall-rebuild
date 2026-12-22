// Original deterministic simulation for the Starfall web recreation.
// Numeric rules were independently transcribed from the public reference.

import { movementAim } from './controls.js';

const MOBILITY_SLOTS = { tank: [0, 2], fighter: [1], marksman: [1], assassin: [0, 2] };

export const HEROES = [
  {
    "id": "tank",
    "name": "樊哙",
    "role": "坦克",
    "title": "鸿门闯帐",
    "color": "#ffcf70",
    "palette": {
      "primary": "#5f6b78",
      "secondary": "#7a4e30",
      "accent": "#d9a441",
      "glow": "#ffcf70"
    },
    "description": "持盾守护队友，以冲撞和击飞打开战局。",
    "lane": "bot",
    "difficulty": 1,
    "radius": 0.75,
    "stats": {
      "hp": 3650,
      "mp": 440,
      "ad": 158,
      "armor": 120,
      "mr": 70,
      "attackSpeed": 0.8,
      "speed": 5.6,
      "range": 2.3,
      "hpRegen": 11,
      "manaRegen": 3.2
    },
    "growth": {
      "hp": 330,
      "mana": 100,
      "ad": 9.5,
      "armor": 24,
      "mr": 9,
      "attackSpeedPct": 0.015
    },
    "skills": [
      {
        "name": "侧盾闯帐",
        "key": "Q",
        "description": "向前冲撞，击飞落点附近的敌人。",
        "cooldown": 9,
        "mana": 50,
        "range": 7.5,
        "radius": 0,
        "width": 2.2,
        "castType": "direction",
        "angle": 0,
        "cooldowns": [
          9,
          8.6,
          8.2,
          7.8,
          7.4,
          7
        ],
        "manaCosts": [
          50,
          55,
          60,
          65,
          70,
          75
        ],
        "values": {
          "damage": [
            240,
            300,
            360,
            420,
            480,
            540
          ],
          "adRatio": 0.6,
          "knockup": 0.75,
          "dashSpeed": 22,
          "impactRadius": 2.6
        },
        "castTime": 0.1
      },
      {
        "name": "拥盾怒目",
        "key": "E",
        "description": "获得护盾，同时伤害并减速身边的敌人。",
        "cooldown": 11,
        "mana": 60,
        "range": 4.5,
        "radius": 4.5,
        "width": 0,
        "castType": "self",
        "angle": 0,
        "cooldowns": [
          11,
          10.6,
          10.2,
          9.8,
          9.4,
          9
        ],
        "manaCosts": [
          60,
          65,
          70,
          75,
          80,
          85
        ],
        "values": {
          "shield": [
            300,
            390,
            480,
            570,
            660,
            750
          ],
          "hpRatio": 0.09,
          "duration": 4,
          "damage": [
            120,
            160,
            200,
            240,
            280,
            320
          ],
          "slow": 0.35,
          "slowDur": 2
        },
        "castTime": 0.2
      },
      {
        "name": "跃盾砸阵",
        "key": "R",
        "description": "跃向目标区域，击飞敌人并留下减速区域。",
        "cooldown": 50,
        "mana": 100,
        "range": 9.5,
        "radius": 4.5,
        "width": 0,
        "castType": "position",
        "angle": 0,
        "cooldowns": [
          50,
          45,
          40
        ],
        "manaCosts": [
          100,
          110,
          120
        ],
        "values": {
          "damage": [
            400,
            600,
            800
          ],
          "hpRatio": 0.06,
          "knockup": 1,
          "leapTime": 0.65,
          "zoneDur": 3,
          "slow": 0.4
        },
        "castTime": 0.65
      }
    ],
    "passive": {
      "name": "覆盾震地",
      "desc": "每第三次普攻改用大盾砸地，对目标额外造成自身 4% 最大生命的法术伤害并减速 30%，持续 1 秒。",
      "tags": [
        "slow"
      ],
      "values": {
        "hits": 3,
        "hpRatio": 0.04,
        "slow": 0.3,
        "slowDur": 1
      }
    },
    "build": [
      "boots",
      "guardian_plate",
      "boots_guard",
      "starweave_cloak",
      "undying_heart",
      "thorn_mail",
      "winter_scepter"
    ],
    "attackType": "melee",
    "damageType": "physical",
    "projectileSpeed": 0,
    "attackWindup": 0.38
  },
  {
    "id": "fighter",
    "name": "程咬金",
    "role": "战士",
    "title": "混世魔王",
    "color": "#ff7a2a",
    "palette": {
      "primary": "#cc3a26",
      "secondary": "#3a3436",
      "accent": "#e2a13a",
      "glow": "#ff7a2a"
    },
    "description": "近身缠斗，技能接普攻恢复生命，持续压制。",
    "lane": "top",
    "difficulty": 2,
    "radius": 0.62,
    "stats": {
      "hp": 3450,
      "mp": 430,
      "ad": 172,
      "armor": 104,
      "mr": 55,
      "attackSpeed": 0.9,
      "speed": 6.3,
      "range": 2.3,
      "hpRegen": 9,
      "manaRegen": 3
    },
    "growth": {
      "hp": 310,
      "mana": 95,
      "ad": 12.5,
      "armor": 21,
      "mr": 8,
      "attackSpeedPct": 0.022
    },
    "skills": [
      {
        "name": "拦腰一斧",
        "key": "Q",
        "description": "横扫前方扇形区域，造成伤害并减速。",
        "cooldown": 6.5,
        "mana": 40,
        "range": 5.5,
        "radius": 0,
        "width": 0,
        "castType": "cone",
        "angle": 1.9198621771937625,
        "cooldowns": [
          6.5,
          6.2,
          5.9,
          5.6,
          5.3,
          5
        ],
        "manaCosts": [
          40,
          44,
          48,
          52,
          56,
          60
        ],
        "values": {
          "damage": [
            220,
            275,
            330,
            385,
            440,
            495
          ],
          "adRatio": 0.8,
          "slow": 0.3,
          "slowDur": 1.5
        },
        "castTime": 0.25
      },
      {
        "name": "半路杀出",
        "key": "E",
        "description": "向前疾冲并提高攻速。",
        "cooldown": 10,
        "mana": 50,
        "range": 5.5,
        "radius": 0,
        "width": 2,
        "castType": "direction",
        "angle": 0,
        "cooldowns": [
          10,
          9.5,
          9,
          8.5,
          8,
          7.5
        ],
        "manaCosts": [
          50,
          54,
          58,
          62,
          66,
          70
        ],
        "values": {
          "damage": [
            150,
            190,
            230,
            270,
            310,
            350
          ],
          "adRatio": 0.5,
          "asBonus": [
            0.4,
            0.44,
            0.48,
            0.52,
            0.56,
            0.6
          ],
          "asDur": 4,
          "dashSpeed": 24
        },
        "castTime": 0.05
      },
      {
        "name": "抡圆了砍",
        "key": "R",
        "description": "持续旋转攻击周围目标，同时减少所受伤害。",
        "cooldown": 42,
        "mana": 100,
        "range": 4.2,
        "radius": 4.2,
        "width": 0,
        "castType": "self",
        "angle": 0,
        "cooldowns": [
          42,
          38,
          34
        ],
        "manaCosts": [
          100,
          110,
          120
        ],
        "values": {
          "duration": 3,
          "tick": 0.3,
          "damage": [
            100,
            150,
            200
          ],
          "adRatio": 0.45,
          "reduction": 0.3
        },
        "castTime": 0.1
      }
    ],
    "passive": {
      "name": "越砍越勇",
      "desc": "施放技能后，4 秒内的下一次普攻变为重斧：额外造成 80(+50%物攻) 点物理伤害，并回复自身 5% 最大生命。",
      "tags": [
        "heal"
      ],
      "values": {
        "damage": 80,
        "adRatio": 0.5,
        "healHpRatio": 0.05,
        "window": 4
      }
    },
    "build": [
      "boots",
      "blood_scythe",
      "boots_guard",
      "starfall_blade",
      "guardian_plate",
      "piercing_spear",
      "starweave_cloak"
    ],
    "attackType": "melee",
    "damageType": "physical",
    "projectileSpeed": 0,
    "attackWindup": 0.33
  },
  {
    "id": "mage",
    "name": "王昭君",
    "role": "法师",
    "title": "落雁出塞",
    "color": "#a9d4ff",
    "palette": {
      "primary": "#3d4c9e",
      "secondary": "#f6f0e6",
      "accent": "#c8324a",
      "glow": "#a9d4ff"
    },
    "description": "在远处拨动琴弦，以穿透音波与范围控制支援。",
    "lane": "mid",
    "difficulty": 2,
    "radius": 0.58,
    "stats": {
      "hp": 3100,
      "mp": 520,
      "ad": 150,
      "armor": 80,
      "mr": 50,
      "attackSpeed": 0.85,
      "speed": 5.5,
      "range": 7.5,
      "hpRegen": 7,
      "manaRegen": 4.2
    },
    "growth": {
      "hp": 225,
      "mana": 125,
      "ad": 8,
      "armor": 14,
      "mr": 6,
      "attackSpeedPct": 0.01
    },
    "skills": [
      {
        "name": "一弦穿云",
        "key": "Q",
        "description": "发射穿透音波，伤害沿途敌人。",
        "cooldown": 6.3,
        "mana": 50,
        "range": 12,
        "radius": 0,
        "width": 1.3,
        "castType": "direction",
        "angle": 0,
        "cooldowns": [
          6.3,
          6,
          5.7,
          5.4,
          5.1,
          4.8
        ],
        "manaCosts": [
          50,
          55,
          60,
          65,
          70,
          75
        ],
        "values": {
          "damage": [
            280,
            350,
            420,
            490,
            560,
            630
          ],
          "apRatio": 0.55,
          "speed": 26
        },
        "castTime": 0.2
      },
      {
        "name": "回环收弦",
        "key": "E",
        "description": "短暂延迟后将区域内敌人拉向中心。",
        "cooldown": 11,
        "mana": 70,
        "range": 9,
        "radius": 3.4,
        "width": 0,
        "castType": "position",
        "angle": 0,
        "cooldowns": [
          11,
          10.6,
          10.2,
          9.8,
          9.4,
          9
        ],
        "manaCosts": [
          70,
          75,
          80,
          85,
          90,
          95
        ],
        "values": {
          "damage": [
            260,
            325,
            390,
            455,
            520,
            585
          ],
          "apRatio": 0.5,
          "delay": 0.6,
          "pull": 1.6,
          "slow": 0.45,
          "slowDur": 2
        },
        "castTime": 0.25
      },
      {
        "name": "雁落平沙",
        "key": "R",
        "description": "在目标区域连续落下五波琴音，造成伤害和减速。",
        "cooldown": 48,
        "mana": 120,
        "range": 11,
        "radius": 5.2,
        "width": 0,
        "castType": "position",
        "angle": 0,
        "cooldowns": [
          48,
          43,
          38
        ],
        "manaCosts": [
          120,
          130,
          140
        ],
        "values": {
          "damage": [
            160,
            230,
            300
          ],
          "apRatio": 0.3,
          "waves": 5,
          "duration": 2.5,
          "delay": 0.5,
          "slow": 0.3,
          "slowDur": 1
        },
        "castTime": 0.4
      }
    ],
    "passive": {
      "name": "余音三叠",
      "desc": "技能命中敌人会留下一层余音(持续 5 秒)。叠满 3 层时弦音共振：造成目标 6% 最大生命的法术伤害(对非英雄上限 300)并眩晕 0.75 秒。",
      "tags": [
        "control"
      ],
      "values": {
        "stacks": 3,
        "duration": 5,
        "hpRatio": 0.06,
        "cap": 300,
        "stun": 0.75
      }
    },
    "build": [
      "boots",
      "astral_staff",
      "boots_arcane",
      "void_crown",
      "sage_codex",
      "winter_scepter",
      "starweave_cloak"
    ],
    "attackType": "ranged",
    "damageType": "magic",
    "projectileSpeed": 24,
    "attackWindup": 0.3
  },
  {
    "id": "marksman",
    "name": "李广",
    "role": "射手",
    "title": "汉之飞将",
    "color": "#9df5d2",
    "palette": {
      "primary": "#2f7a78",
      "secondary": "#e9e2cf",
      "accent": "#c99a45",
      "glow": "#9df5d2"
    },
    "description": "连续射击积累攻速，用翻跃保持安全距离。",
    "lane": "bot",
    "difficulty": 2,
    "radius": 0.58,
    "stats": {
      "hp": 2900,
      "mp": 440,
      "ad": 168,
      "armor": 78,
      "mr": 50,
      "attackSpeed": 0.95,
      "speed": 5.5,
      "range": 8.2,
      "hpRegen": 7,
      "manaRegen": 3
    },
    "growth": {
      "hp": 205,
      "mana": 100,
      "ad": 13,
      "armor": 14,
      "mr": 6,
      "attackSpeedPct": 0.03
    },
    "skills": [
      {
        "name": "白羽没石",
        "key": "Q",
        "description": "发射穿透兵线的重箭，命中英雄后停止并减速。",
        "cooldown": 8,
        "mana": 50,
        "range": 14,
        "radius": 0,
        "width": 1.3,
        "castType": "direction",
        "angle": 0,
        "cooldowns": [
          8,
          7.6,
          7.2,
          6.8,
          6.4,
          6
        ],
        "manaCosts": [
          50,
          55,
          60,
          65,
          70,
          75
        ],
        "values": {
          "damage": [
            280,
            350,
            420,
            490,
            560,
            630
          ],
          "adRatio": 1,
          "slow": 0.3,
          "slowDur": 1.5,
          "speed": 32,
          "minionRatio": 0.6
        },
        "castTime": 0.3
      },
      {
        "name": "飞将腾身",
        "key": "E",
        "description": "向指定方向翻跃，强化下一次普攻为必定暴击。",
        "cooldown": 9,
        "mana": 40,
        "range": 5,
        "radius": 0,
        "width": 1.2,
        "castType": "direction",
        "angle": 0,
        "cooldowns": [
          9,
          8.5,
          8,
          7.5,
          7,
          6.5
        ],
        "manaCosts": [
          40,
          42,
          44,
          46,
          48,
          50
        ],
        "values": {
          "haste": 0.2,
          "hasteDur": 2,
          "critWindow": 4,
          "dashSpeed": 26
        },
        "castTime": 0.05
      },
      {
        "name": "箭锁阴山",
        "key": "R",
        "description": "在目标区域降下箭雨，持续造成伤害和减速。",
        "cooldown": 50,
        "mana": 110,
        "range": 11.5,
        "radius": 5,
        "width": 0,
        "castType": "position",
        "angle": 0,
        "cooldowns": [
          50,
          45,
          40
        ],
        "manaCosts": [
          110,
          120,
          130
        ],
        "values": {
          "damage": [
            95,
            140,
            185
          ],
          "adRatio": 0.4,
          "duration": 3,
          "tick": 0.5,
          "delay": 0.5,
          "slow": 0.35,
          "slowDur": 0.8
        },
        "castTime": 0.4
      }
    ],
    "passive": {
      "name": "猿臂连射",
      "desc": "普攻命中获得一层连射(最多 5 层，持续 3 秒)，每层提高 6% 攻速。满层时移速提高 10%，且普攻额外造成 20(+每级 4) 点物理伤害。",
      "tags": [
        "buff"
      ],
      "values": {
        "maxStacks": 5,
        "duration": 3,
        "asPerStack": 0.06,
        "haste": 0.1,
        "bonus": 20,
        "bonusPerLevel": 4
      }
    },
    "build": [
      "boots",
      "sunchaser_bow",
      "boots_fury",
      "phantom_edge",
      "blood_scythe",
      "piercing_spear",
      "starfall_blade"
    ],
    "attackType": "ranged",
    "damageType": "physical",
    "projectileSpeed": 30,
    "attackWindup": 0.28
  },
  {
    "id": "assassin",
    "name": "荆轲",
    "role": "刺客",
    "title": "易水壮士",
    "color": "#a886ff",
    "palette": {
      "primary": "#3a3156",
      "secondary": "#ece8de",
      "accent": "#b48cff",
      "glow": "#a886ff"
    },
    "description": "从野区寻找机会，以突进和斩杀收割残血目标。",
    "lane": "jungle",
    "difficulty": 3,
    "radius": 0.58,
    "stats": {
      "hp": 3050,
      "mp": 440,
      "ad": 178,
      "armor": 88,
      "mr": 52,
      "attackSpeed": 0.92,
      "speed": 6,
      "range": 2.2,
      "hpRegen": 8,
      "manaRegen": 3
    },
    "growth": {
      "hp": 250,
      "mana": 100,
      "ad": 13.5,
      "armor": 16,
      "mr": 6.5,
      "attackSpeedPct": 0.022
    },
    "skills": [
      {
        "name": "风萧易水",
        "key": "Q",
        "description": "向前穿刺，命中英雄可返还部分冷却。",
        "cooldown": 7,
        "mana": 40,
        "range": 6.5,
        "radius": 0,
        "width": 2,
        "castType": "direction",
        "angle": 0,
        "cooldowns": [
          7,
          6.7,
          6.4,
          6.1,
          5.8,
          5.5
        ],
        "manaCosts": [
          40,
          44,
          48,
          52,
          56,
          60
        ],
        "values": {
          "damage": [
            200,
            255,
            310,
            365,
            420,
            475
          ],
          "adRatio": 1,
          "refund": 0.4,
          "dashSpeed": 30
        },
        "castTime": 0.05
      },
      {
        "name": "引匕一掷",
        "key": "E",
        "description": "掷出三把扇形匕首，命中目标后减速。",
        "cooldown": 8,
        "mana": 50,
        "range": 9,
        "radius": 0,
        "width": 1,
        "castType": "direction",
        "angle": 0,
        "cooldowns": [
          8,
          7.6,
          7.2,
          6.8,
          6.4,
          6
        ],
        "manaCosts": [
          50,
          54,
          58,
          62,
          66,
          70
        ],
        "values": {
          "damage": [
            165,
            210,
            255,
            300,
            345,
            390
          ],
          "adRatio": 0.65,
          "slow": 0.35,
          "slowDur": 1.5,
          "blades": 3,
          "spread": 0.2792526803190927,
          "speed": 26,
          "repeatRatio": 0.5
        },
        "castTime": 0.15
      },
      {
        "name": "卷尽匕现",
        "key": "R",
        "description": "突进至指定敌方英雄身边，根据其已损生命追加伤害。",
        "cooldown": 40,
        "mana": 100,
        "range": 8,
        "radius": 0,
        "width": 0,
        "castType": "target",
        "angle": 0,
        "cooldowns": [
          40,
          35,
          30
        ],
        "manaCosts": [
          100,
          105,
          110
        ],
        "values": {
          "damage": [
            340,
            510,
            680
          ],
          "adRatio": 1.2,
          "missingRatio": 0.2,
          "vanish": 0.35
        },
        "castTime": 0.35
      }
    ],
    "passive": {
      "name": "一去不还",
      "desc": "抱定死志：对生命值低于 40% 的敌人造成的伤害提高 18%。参与击杀英雄后，立即刷新一、二技能冷却并回复 8% 最大生命。对野怪造成的伤害提高 25%。",
      "tags": [
        "burst"
      ],
      "values": {
        "threshold": 0.4,
        "bonus": 0.18,
        "healHpRatio": 0.08,
        "monsterBonus": 0.25
      }
    },
    "build": [
      "boots",
      "starfall_blade",
      "boots_arcane",
      "piercing_spear",
      "phantom_edge",
      "blood_scythe",
      "starweave_cloak"
    ],
    "attackType": "melee",
    "damageType": "physical",
    "projectileSpeed": 0,
    "attackWindup": 0.3
  }
];

export const ITEMS = [
  {
    "id": "boots",
    "name": "移速草鞋",
    "price": 250,
    "category": "boots",
    "tier": 1,
    "description": "移动速度 +0.5",
    "icon": "靴",
    "color": "#a8794f",
    "stats": {
      "moveSpeed": 0.5
    },
    "passive": null
  },
  {
    "id": "boots_guard",
    "name": "护甲铁靴",
    "price": 710,
    "category": "boots",
    "tier": 2,
    "description": "移动速度 +0.6，护甲 +110",
    "icon": "靴",
    "color": "#8d99a8",
    "stats": {
      "moveSpeed": 0.6,
      "armor": 110
    },
    "passive": null
  },
  {
    "id": "boots_arcane",
    "name": "减冷却布靴",
    "price": 710,
    "category": "boots",
    "tier": 2,
    "description": "移动速度 +0.6，冷却缩减 +15%",
    "icon": "靴",
    "color": "#7f8cff",
    "stats": {
      "moveSpeed": 0.6,
      "cdr": 0.15
    },
    "passive": null
  },
  {
    "id": "boots_fury",
    "name": "攻速皮靴",
    "price": 710,
    "category": "boots",
    "tier": 2,
    "description": "移动速度 +0.6，攻击速度 +25%",
    "icon": "靴",
    "color": "#56c7a0",
    "stats": {
      "moveSpeed": 0.6,
      "attackSpeedPct": 0.25
    },
    "passive": null
  },
  {
    "id": "starfall_blade",
    "name": "收割斩马剑",
    "price": 2100,
    "category": "attack",
    "tier": 2,
    "description": "物攻 +110，冷却缩减 +10%；对半血以下单位伤害提高。",
    "icon": "刃",
    "color": "#ffb44d",
    "stats": {
      "ad": 110,
      "cdr": 0.1
    },
    "passive": {
      "id": "execute_bonus",
      "name": "收割",
      "value": 0.15,
      "value2": 0.5
    }
  },
  {
    "id": "sunchaser_bow",
    "name": "攻速角弓",
    "price": 1900,
    "category": "attack",
    "tier": 2,
    "description": "攻速 +35%，暴击 +15%，移速 +0.25；普攻附加法术伤害。",
    "icon": "刃",
    "color": "#ffd76a",
    "stats": {
      "attackSpeedPct": 0.35,
      "critChance": 0.15,
      "moveSpeed": 0.25
    },
    "passive": {
      "id": "onhit_magic",
      "name": "附带法伤",
      "value": 45
    }
  },
  {
    "id": "blood_scythe",
    "name": "吸血环首刀",
    "price": 1800,
    "category": "attack",
    "tier": 2,
    "description": "物攻 +85，普攻吸血 +20%。",
    "icon": "刃",
    "color": "#d8433f",
    "stats": {
      "ad": 85,
      "lifesteal": 0.2
    },
    "passive": null
  },
  {
    "id": "piercing_spear",
    "name": "破甲长戟",
    "price": 2000.0,
    "category": "attack",
    "tier": 2,
    "description": "物攻 +75，无视目标 35% 护甲。",
    "icon": "刃",
    "color": "#9fb4c9",
    "stats": {
      "ad": 75,
      "armorPen": 0.35
    },
    "passive": null
  },
  {
    "id": "phantom_edge",
    "name": "暴击吴钩",
    "price": 2150,
    "category": "attack",
    "tier": 2,
    "description": "物攻 +60，暴击 +30%，暴击伤害 +30%。",
    "icon": "刃",
    "color": "#b48cff",
    "stats": {
      "ad": 60,
      "critChance": 0.3,
      "critDamage": 0.3
    },
    "passive": null
  },
  {
    "id": "astral_staff",
    "name": "减冷却法杖",
    "price": 2000.0,
    "category": "magic",
    "tier": 2,
    "description": "法强 +180，法力 +300，冷却缩减 +10%。",
    "icon": "法",
    "color": "#6aa8ff",
    "stats": {
      "ap": 180,
      "mana": 300,
      "cdr": 0.1
    },
    "passive": null
  },
  {
    "id": "void_crown",
    "name": "法穿玉冠",
    "price": 2100,
    "category": "magic",
    "tier": 2,
    "description": "法强 +150，无视目标 35% 魔抗。",
    "icon": "法",
    "color": "#9b6bff",
    "stats": {
      "ap": 150,
      "magicPen": 0.35
    },
    "passive": null
  },
  {
    "id": "winter_scepter",
    "name": "减速权杖",
    "price": 2000.0,
    "category": "magic",
    "tier": 2,
    "description": "法强 +110，生命 +800；技能使目标减速。",
    "icon": "法",
    "color": "#8fe3ff",
    "stats": {
      "ap": 110,
      "hp": 800
    },
    "passive": {
      "id": "spell_slow",
      "name": "技能减速",
      "value": 0.2,
      "value2": 1
    }
  },
  {
    "id": "sage_codex",
    "name": "法强竹简",
    "price": 2300,
    "category": "magic",
    "tier": 2,
    "description": "法强 +220，总法强再提高 30%。",
    "icon": "法",
    "color": "#f1d27a",
    "stats": {
      "ap": 220,
      "apPct": 0.3
    },
    "passive": null
  },
  {
    "id": "guardian_plate",
    "name": "护甲重铠",
    "price": 1900,
    "category": "defense",
    "tier": 2,
    "description": "生命 +1000，护甲 +210；降低普攻攻击者的攻速。",
    "icon": "盾",
    "color": "#7f8ea3",
    "stats": {
      "hp": 1000.0,
      "armor": 210
    },
    "passive": {
      "id": "cripple_aura",
      "name": "减攻速",
      "value": 0.2,
      "value2": 2
    }
  },
  {
    "id": "starweave_cloak",
    "name": "魔抗狐裘",
    "price": 1850,
    "category": "defense",
    "tier": 2,
    "description": "生命 +1000，魔抗 +200；低生命时获得护盾。",
    "icon": "盾",
    "color": "#6fd0c5",
    "stats": {
      "hp": 1000.0,
      "mr": 200
    },
    "passive": {
      "id": "spell_shield",
      "name": "保命盾",
      "value": 600,
      "value2": 60
    }
  },
  {
    "id": "undying_heart",
    "name": "回血护心镜",
    "price": 2000.0,
    "category": "defense",
    "tier": 2,
    "description": "生命 +2000；离开战斗后持续恢复生命。",
    "icon": "盾",
    "color": "#e0566f",
    "stats": {
      "hp": 2000.0
    },
    "passive": {
      "id": "regen_ooc",
      "name": "脱战回血",
      "value": 0.02
    }
  },
  {
    "id": "thorn_mail",
    "name": "反伤钉盾",
    "price": 1750,
    "category": "defense",
    "tier": 2,
    "description": "生命 +500，护甲 +170；反弹一部分普攻伤害。",
    "icon": "盾",
    "color": "#7da36b",
    "stats": {
      "hp": 500,
      "armor": 170
    },
    "passive": {
      "id": "thorns",
      "name": "反伤",
      "value": 0.18
    }
  }
];

export const MAP = {
  "bound": 57.5,
  "lanes": {
    "top": [
      {
        "x": -52,
        "y": 42
      },
      {
        "x": -52,
        "y": -45
      },
      {
        "x": -51,
        "y": -49
      },
      {
        "x": -49,
        "y": -51
      },
      {
        "x": -45,
        "y": -52
      },
      {
        "x": 42,
        "y": -52
      }
    ],
    "mid": [
      {
        "x": -43,
        "y": 43
      },
      {
        "x": -36,
        "y": 36
      },
      {
        "x": 0,
        "y": 0
      },
      {
        "x": 36,
        "y": -36
      },
      {
        "x": 43,
        "y": -43
      }
    ],
    "bot": [
      {
        "x": -42,
        "y": 52
      },
      {
        "x": 45,
        "y": 52
      },
      {
        "x": 49,
        "y": 51
      },
      {
        "x": 51,
        "y": 49
      },
      {
        "x": 52,
        "y": 45
      },
      {
        "x": 52,
        "y": -42
      }
    ]
  },
  "laneWidth": 10,
  "river": [
    {
      "x": -52,
      "y": -52
    },
    {
      "x": 0,
      "y": 0
    },
    {
      "x": 52,
      "y": 52
    }
  ],
  "riverWidth": 10.6,
  "fountains": {
    "blue": {
      "x": -54,
      "y": 54
    },
    "red": {
      "x": 54,
      "y": -54
    }
  },
  "fountainRadius": 4.5,
  "cores": {
    "blue": {
      "x": -47,
      "y": 47
    },
    "red": {
      "x": 47,
      "y": -47
    }
  },
  "towers": [
    {
      "lane": "top",
      "tier": 1,
      "team": "blue",
      "x": -48.6,
      "y": -24
    },
    {
      "lane": "top",
      "tier": 1,
      "team": "red",
      "x": -24,
      "y": -48.6
    },
    {
      "lane": "top",
      "tier": 2,
      "team": "blue",
      "x": -55.4,
      "y": 4
    },
    {
      "lane": "top",
      "tier": 2,
      "team": "red",
      "x": 4,
      "y": -55.4
    },
    {
      "lane": "top",
      "tier": 3,
      "team": "blue",
      "x": -48.6,
      "y": 27
    },
    {
      "lane": "top",
      "tier": 3,
      "team": "red",
      "x": 27,
      "y": -48.6
    },
    {
      "lane": "mid",
      "tier": 1,
      "team": "blue",
      "x": -12.9,
      "y": 8.1
    },
    {
      "lane": "mid",
      "tier": 1,
      "team": "red",
      "x": 8.1,
      "y": -12.9
    },
    {
      "lane": "mid",
      "tier": 2,
      "team": "blue",
      "x": -18.6,
      "y": 23.4
    },
    {
      "lane": "mid",
      "tier": 2,
      "team": "red",
      "x": 23.4,
      "y": -18.6
    },
    {
      "lane": "mid",
      "tier": 3,
      "team": "blue",
      "x": -32.4,
      "y": 27.6
    },
    {
      "lane": "mid",
      "tier": 3,
      "team": "red",
      "x": 27.6,
      "y": -32.4
    },
    {
      "lane": "bot",
      "tier": 1,
      "team": "blue",
      "x": 24,
      "y": 48.6
    },
    {
      "lane": "bot",
      "tier": 1,
      "team": "red",
      "x": 48.6,
      "y": 24
    },
    {
      "lane": "bot",
      "tier": 2,
      "team": "blue",
      "x": -4,
      "y": 55.4
    },
    {
      "lane": "bot",
      "tier": 2,
      "team": "red",
      "x": 55.4,
      "y": -4
    },
    {
      "lane": "bot",
      "tier": 3,
      "team": "blue",
      "x": -27,
      "y": 48.6
    },
    {
      "lane": "bot",
      "tier": 3,
      "team": "red",
      "x": 48.6,
      "y": -27
    }
  ],
  "walls": [
    [
      {
        "x": -46.5,
        "y": 35
      },
      {
        "x": -42.5,
        "y": 35
      },
      {
        "x": -30.5,
        "y": 23
      },
      {
        "x": -34,
        "y": 17.5
      },
      {
        "x": -46.5,
        "y": 19
      }
    ],
    [
      {
        "x": -35,
        "y": 46.5
      },
      {
        "x": -35,
        "y": 42.5
      },
      {
        "x": -23,
        "y": 30.5
      },
      {
        "x": -17.5,
        "y": 34
      },
      {
        "x": -19,
        "y": 46.5
      }
    ],
    [
      {
        "x": 35,
        "y": -46.5
      },
      {
        "x": 35,
        "y": -42.5
      },
      {
        "x": 23,
        "y": -30.5
      },
      {
        "x": 17.5,
        "y": -34
      },
      {
        "x": 19,
        "y": -46.5
      }
    ],
    [
      {
        "x": 46.5,
        "y": -35
      },
      {
        "x": 42.5,
        "y": -35
      },
      {
        "x": 30.5,
        "y": -23
      },
      {
        "x": 34,
        "y": -17.5
      },
      {
        "x": 46.5,
        "y": -19
      }
    ],
    [
      {
        "x": -46.5,
        "y": 13
      },
      {
        "x": -41.5,
        "y": 12.5
      },
      {
        "x": -41,
        "y": -11.5
      },
      {
        "x": -46.5,
        "y": -12
      }
    ],
    [
      {
        "x": -13,
        "y": 46.5
      },
      {
        "x": -12.5,
        "y": 41.5
      },
      {
        "x": 11.5,
        "y": 41
      },
      {
        "x": 12,
        "y": 46.5
      }
    ],
    [
      {
        "x": 13,
        "y": -46.5
      },
      {
        "x": 12.5,
        "y": -41.5
      },
      {
        "x": -11.5,
        "y": -41
      },
      {
        "x": -12,
        "y": -46.5
      }
    ],
    [
      {
        "x": 46.5,
        "y": -13
      },
      {
        "x": 41.5,
        "y": -12.5
      },
      {
        "x": 41,
        "y": 11.5
      },
      {
        "x": 46.5,
        "y": 12
      }
    ],
    [
      {
        "x": -46.5,
        "y": -18
      },
      {
        "x": -40.5,
        "y": -18.5
      },
      {
        "x": -34,
        "y": -19.5
      },
      {
        "x": -30.5,
        "y": -23
      },
      {
        "x": -46.5,
        "y": -39
      }
    ],
    [
      {
        "x": 18,
        "y": 46.5
      },
      {
        "x": 18.5,
        "y": 40.5
      },
      {
        "x": 19.5,
        "y": 34
      },
      {
        "x": 23,
        "y": 30.5
      },
      {
        "x": 39,
        "y": 46.5
      }
    ],
    [
      {
        "x": -18,
        "y": -46.5
      },
      {
        "x": -18.5,
        "y": -40.5
      },
      {
        "x": -19.5,
        "y": -34
      },
      {
        "x": -23,
        "y": -30.5
      },
      {
        "x": -39,
        "y": -46.5
      }
    ],
    [
      {
        "x": 46.5,
        "y": 18
      },
      {
        "x": 40.5,
        "y": 18.5
      },
      {
        "x": 34,
        "y": 19.5
      },
      {
        "x": 30.5,
        "y": 23
      },
      {
        "x": 46.5,
        "y": 39
      }
    ],
    [
      {
        "x": -26,
        "y": 18.5
      },
      {
        "x": -14,
        "y": 6.5
      },
      {
        "x": -17.5,
        "y": 3
      },
      {
        "x": -29.5,
        "y": 15
      }
    ],
    [
      {
        "x": -18.5,
        "y": 26
      },
      {
        "x": -6.5,
        "y": 14
      },
      {
        "x": -3,
        "y": 17.5
      },
      {
        "x": -15,
        "y": 29.5
      }
    ],
    [
      {
        "x": 18.5,
        "y": -26
      },
      {
        "x": 6.5,
        "y": -14
      },
      {
        "x": 3,
        "y": -17.5
      },
      {
        "x": 15,
        "y": -29.5
      }
    ],
    [
      {
        "x": 26,
        "y": -18.5
      },
      {
        "x": 14,
        "y": -6.5
      },
      {
        "x": 17.5,
        "y": -3
      },
      {
        "x": 29.5,
        "y": -15
      }
    ],
    [
      {
        "x": -14,
        "y": -6.5
      },
      {
        "x": -25,
        "y": -17.5
      },
      {
        "x": -28.5,
        "y": -14
      },
      {
        "x": -17.5,
        "y": -3
      }
    ],
    [
      {
        "x": 6.5,
        "y": 14
      },
      {
        "x": 17.5,
        "y": 25
      },
      {
        "x": 14,
        "y": 28.5
      },
      {
        "x": 3,
        "y": 17.5
      }
    ],
    [
      {
        "x": -6.5,
        "y": -14
      },
      {
        "x": -17.5,
        "y": -25
      },
      {
        "x": -14,
        "y": -28.5
      },
      {
        "x": -3,
        "y": -17.5
      }
    ],
    [
      {
        "x": 14,
        "y": 6.5
      },
      {
        "x": 25,
        "y": 17.5
      },
      {
        "x": 28.5,
        "y": 14
      },
      {
        "x": 17.5,
        "y": 3
      }
    ],
    [
      {
        "x": -36,
        "y": 6
      },
      {
        "x": -30,
        "y": 7
      },
      {
        "x": -24.5,
        "y": 1.5
      },
      {
        "x": -25,
        "y": -3
      },
      {
        "x": -31,
        "y": -7.5
      },
      {
        "x": -36,
        "y": -6.5
      }
    ],
    [
      {
        "x": -6,
        "y": 36
      },
      {
        "x": -7,
        "y": 30
      },
      {
        "x": -1.5,
        "y": 24.5
      },
      {
        "x": 3,
        "y": 25
      },
      {
        "x": 7.5,
        "y": 31
      },
      {
        "x": 6.5,
        "y": 36
      }
    ],
    [
      {
        "x": 6,
        "y": -36
      },
      {
        "x": 7,
        "y": -30
      },
      {
        "x": 1.5,
        "y": -24.5
      },
      {
        "x": -3,
        "y": -25
      },
      {
        "x": -7.5,
        "y": -31
      },
      {
        "x": -6.5,
        "y": -36
      }
    ],
    [
      {
        "x": 36,
        "y": -6
      },
      {
        "x": 30,
        "y": -7
      },
      {
        "x": 24.5,
        "y": -1.5
      },
      {
        "x": 25,
        "y": 3
      },
      {
        "x": 31,
        "y": 7.5
      },
      {
        "x": 36,
        "y": 6.5
      }
    ]
  ],
  "bushes": [
    [
      {
        "x": -57.3,
        "y": -40
      },
      {
        "x": -54.6,
        "y": -40
      },
      {
        "x": -54.6,
        "y": -31
      },
      {
        "x": -57.3,
        "y": -31
      }
    ],
    [
      {
        "x": 40,
        "y": 57.3
      },
      {
        "x": 40,
        "y": 54.6
      },
      {
        "x": 31,
        "y": 54.6
      },
      {
        "x": 31,
        "y": 57.3
      }
    ],
    [
      {
        "x": -40,
        "y": -57.3
      },
      {
        "x": -40,
        "y": -54.6
      },
      {
        "x": -31,
        "y": -54.6
      },
      {
        "x": -31,
        "y": -57.3
      }
    ],
    [
      {
        "x": 57.3,
        "y": 40
      },
      {
        "x": 54.6,
        "y": 40
      },
      {
        "x": 54.6,
        "y": 31
      },
      {
        "x": 57.3,
        "y": 31
      }
    ],
    [
      {
        "x": -46.3,
        "y": 13.6
      },
      {
        "x": -42.2,
        "y": 13.4
      },
      {
        "x": -42.2,
        "y": 18.6
      },
      {
        "x": -46.3,
        "y": 18.6
      }
    ],
    [
      {
        "x": -13.6,
        "y": 46.3
      },
      {
        "x": -13.4,
        "y": 42.2
      },
      {
        "x": -18.6,
        "y": 42.2
      },
      {
        "x": -18.6,
        "y": 46.3
      }
    ],
    [
      {
        "x": 13.6,
        "y": -46.3
      },
      {
        "x": 13.4,
        "y": -42.2
      },
      {
        "x": 18.6,
        "y": -42.2
      },
      {
        "x": 18.6,
        "y": -46.3
      }
    ],
    [
      {
        "x": 46.3,
        "y": -13.6
      },
      {
        "x": 42.2,
        "y": -13.4
      },
      {
        "x": 42.2,
        "y": -18.6
      },
      {
        "x": 46.3,
        "y": -18.6
      }
    ],
    [
      {
        "x": -30,
        "y": 22.5
      },
      {
        "x": -26.5,
        "y": 19
      },
      {
        "x": -29,
        "y": 16.5
      },
      {
        "x": -32,
        "y": 20
      }
    ],
    [
      {
        "x": -22.5,
        "y": 30
      },
      {
        "x": -19,
        "y": 26.5
      },
      {
        "x": -16.5,
        "y": 29
      },
      {
        "x": -20,
        "y": 32
      }
    ],
    [
      {
        "x": 22.5,
        "y": -30
      },
      {
        "x": 19,
        "y": -26.5
      },
      {
        "x": 16.5,
        "y": -29
      },
      {
        "x": 20,
        "y": -32
      }
    ],
    [
      {
        "x": 30,
        "y": -22.5
      },
      {
        "x": 26.5,
        "y": -19
      },
      {
        "x": 29,
        "y": -16.5
      },
      {
        "x": 32,
        "y": -20
      }
    ],
    [
      {
        "x": -25.5,
        "y": -18
      },
      {
        "x": -30,
        "y": -22.5
      },
      {
        "x": -32,
        "y": -20.5
      },
      {
        "x": -27.5,
        "y": -16
      }
    ],
    [
      {
        "x": 18,
        "y": 25.5
      },
      {
        "x": 22.5,
        "y": 30
      },
      {
        "x": 20.5,
        "y": 32
      },
      {
        "x": 16,
        "y": 27.5
      }
    ],
    [
      {
        "x": -18,
        "y": -25.5
      },
      {
        "x": -22.5,
        "y": -30
      },
      {
        "x": -20.5,
        "y": -32
      },
      {
        "x": -16,
        "y": -27.5
      }
    ],
    [
      {
        "x": 25.5,
        "y": 18
      },
      {
        "x": 30,
        "y": 22.5
      },
      {
        "x": 32,
        "y": 20.5
      },
      {
        "x": 27.5,
        "y": 16
      }
    ],
    [
      {
        "x": -14,
        "y": 4
      },
      {
        "x": -10.5,
        "y": 1.2
      },
      {
        "x": -10.5,
        "y": -1.2
      },
      {
        "x": -14,
        "y": -4
      }
    ],
    [
      {
        "x": -4,
        "y": 14
      },
      {
        "x": -1.2,
        "y": 10.5
      },
      {
        "x": 1.2,
        "y": 10.5
      },
      {
        "x": 4,
        "y": 14
      }
    ],
    [
      {
        "x": 4,
        "y": -14
      },
      {
        "x": 1.2,
        "y": -10.5
      },
      {
        "x": -1.2,
        "y": -10.5
      },
      {
        "x": -4,
        "y": -14
      }
    ],
    [
      {
        "x": 14,
        "y": -4
      },
      {
        "x": 10.5,
        "y": -1.2
      },
      {
        "x": 10.5,
        "y": 1.2
      },
      {
        "x": 14,
        "y": 4
      }
    ],
    [
      {
        "x": -57.3,
        "y": -57.3
      },
      {
        "x": -51,
        "y": -57.3
      },
      {
        "x": -57.3,
        "y": -51
      }
    ],
    [
      {
        "x": 57.3,
        "y": 57.3
      },
      {
        "x": 57.3,
        "y": 51
      },
      {
        "x": 51,
        "y": 57.3
      }
    ]
  ],
  "camps": [
    {
      "id": 0,
      "variant": "frost_golem",
      "x": -36.5,
      "y": 12.5,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 90,
      "side": "blue",
      "radius": 3.6
    },
    {
      "id": 1,
      "variant": "glimwing",
      "x": -35,
      "y": -13,
      "count": 2,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "blue",
      "radius": 2.8
    },
    {
      "id": 2,
      "variant": "mossback",
      "x": -20.5,
      "y": 0,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "blue",
      "radius": 2.8
    },
    {
      "id": 3,
      "variant": "ember_golem",
      "x": -12.5,
      "y": 36.5,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 90,
      "side": "blue",
      "radius": 3.6
    },
    {
      "id": 4,
      "variant": "glimwing",
      "x": 13,
      "y": 35,
      "count": 2,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "blue",
      "radius": 2.8
    },
    {
      "id": 5,
      "variant": "mossback",
      "x": 0,
      "y": 20.5,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "blue",
      "radius": 2.8
    },
    {
      "id": 6,
      "variant": "frost_golem",
      "x": 12.5,
      "y": -36.5,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 90,
      "side": "red",
      "radius": 3.6
    },
    {
      "id": 7,
      "variant": "glimwing",
      "x": -13,
      "y": -35,
      "count": 2,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "red",
      "radius": 2.8
    },
    {
      "id": 8,
      "variant": "mossback",
      "x": 0,
      "y": -20.5,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "red",
      "radius": 2.8
    },
    {
      "id": 9,
      "variant": "ember_golem",
      "x": 36.5,
      "y": -12.5,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 90,
      "side": "red",
      "radius": 3.6
    },
    {
      "id": 10,
      "variant": "glimwing",
      "x": 35,
      "y": 13,
      "count": 2,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "red",
      "radius": 2.8
    },
    {
      "id": 11,
      "variant": "mossback",
      "x": 20.5,
      "y": 0,
      "count": 1,
      "firstSpawn": 25,
      "respawn": 55,
      "side": "red",
      "radius": 2.8
    },
    {
      "id": 12,
      "variant": "abyss_drake",
      "x": -24,
      "y": -24,
      "count": 1,
      "firstSpawn": 120,
      "respawn": 150,
      "side": "neutral",
      "radius": 5.2
    },
    {
      "id": 13,
      "variant": "star_colossus",
      "x": 24,
      "y": 24,
      "count": 1,
      "firstSpawn": 270,
      "respawn": 210,
      "side": "neutral",
      "radius": 5.2
    }
  ]
};

const HERO_BY_ID = new Map(HEROES.map(h => [h.id, h]));
const ITEM_BY_ID = new Map(ITEMS.map(i => [i.id, i]));
const TEAMS = ['blue', 'red'];
const OTHER = { blue: 'red', red: 'blue' };
const MULTI_KILL_KEYS = [null, null, 'double_kill', 'triple_kill', 'quadra_kill', 'penta_kill'];
const STREAK_KEYS = { 3: 'killing_spree', 5: 'unstoppable', 7: 'legendary' };
const ANNOUNCE_LABELS = {
  first_blood: '首杀', double_kill: '双杀', triple_kill: '三杀', quadra_kill: '四杀',
  penta_kill: '五杀·星陨降临', killing_spree: '星芒乍现', unstoppable: '星火燎原', legendary: '星陨传说',
};
const XP_SHARES = [1, .7, .52, .42, .36];
const START_GOLD = 300; // orig-ref/game-only.js: va.startGold
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const point = (x, y) => ({ x, y });
const sign = team => team === 'blue' ? 1 : -1;

const MINIONS = {
  melee: { name: '近战兵', hp: 1100, hpGrowth: 75, ad: 58, adGrowth: 4, armor: 40, range: 1.9, speed: 4, attackSpeed: .8, radius: .5, gold: 56, xp: 95, towerMult: .6 },
  ranged: { name: '远程兵', hp: 720, hpGrowth: 45, ad: 84, adGrowth: 6, armor: 20, range: 6.5, speed: 4, attackSpeed: .75, radius: .45, gold: 45, xp: 70, towerMult: .6 },
  siege: { name: '攻城兵', hp: 2000, hpGrowth: 140, ad: 150, adGrowth: 10, armor: 80, range: 8, speed: 3.8, attackSpeed: .5, radius: .8, gold: 104, xp: 160, towerMult: 1.6 },
  super: { name: '超级兵', hp: 4500, hpGrowth: 300, ad: 220, adGrowth: 14, armor: 120, range: 2.3, speed: 4, attackSpeed: .85, radius: .9, gold: 118, xp: 180, towerMult: 1.2 }
};
const MONSTERS = {
  mossback: { name: '苔背獾', hp: 2200, hpGrowth: 150, ad: 70, adGrowth: 5, armor: 60, mr: 40, attackSpeed: .7, range: 2, speed: 4.6, radius: .9, gold: 54, xp: 77 },
  glimwing: { name: '荧翅蛾', hp: 1250, hpGrowth: 85, ad: 55, adGrowth: 4, armor: 30, mr: 30, attackSpeed: .9, range: 5, speed: 4.8, radius: .6, gold: 31, xp: 45 },
  frost_golem: { name: '霜晶巨鹿 · 蓝', hp: 4200, hpGrowth: 280, ad: 110, adGrowth: 7, armor: 90, mr: 60, attackSpeed: .65, range: 2.4, speed: 4.4, radius: 1.3, gold: 97, xp: 138 },
  ember_golem: { name: '炽焰巨熊 · 红', hp: 4200, hpGrowth: 280, ad: 110, adGrowth: 7, armor: 90, mr: 60, attackSpeed: .65, range: 2.4, speed: 4.4, radius: 1.3, gold: 97, xp: 138 },
  abyss_drake: { name: '河道巨龙', hp: 9000, hpGrowth: 600, ad: 190, adGrowth: 12, armor: 120, mr: 100, attackSpeed: .6, range: 3.2, speed: 4, radius: 2, gold: 80, xp: 120 },
  star_colossus: { name: '星陨巨灵', hp: 16000, hpGrowth: 900, ad: 260, adGrowth: 16, armor: 160, mr: 140, attackSpeed: .55, range: 3.6, speed: 3.8, radius: 2.4, gold: 120, xp: 180 }
};

// ---------------------------------------------------------------------------
// PACING: every match-length tuning number lives here (target: core falls at 12-20 min).
// Building max HP, hero stats, items, economy and win logic are NOT pacing levers and are untouched.
// ---------------------------------------------------------------------------
const PACING = {
  // GAP-103 (orig-ref/index.html Bo @1896761, Qd @8479): backdoor and late ramp only.
  unaccompaniedMult: .4,        // structure damage multiplier with no attacking minion within 10 units (unchanged)
  structureRampStart: 660,      // s: structures take increasing damage after 11 minutes
  structureRampPerMin: .2,      // +x structure damage per minute after structureRampStart
  minionOvertimeStart: 660,     // s: minion growth begins after 11 minutes
  minionOvertimePerMin: .22,    // +22% minion hp and ad per overtime minute
  coreRegenPerSec: 40,          // core hp regen when not hit for coreRegenDelay seconds (unchanged)
  coreRegenDelay: 8,            // (unchanged)
  // hero respawn = min(respawnMax, respawnBase + level * respawnPerLevel + max(0, t - respawnLateStart) / respawnLateDivisor) (all unchanged)
  respawnBase: 6, respawnPerLevel: 1.5, respawnLateStart: 600, respawnLateDivisor: 20, respawnMax: 60
};

function contains(p, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, den = dx * dx + dy * dy;
  const t = den ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / den, 0, 1) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}
const wallBounds = MAP.walls.map(wall => ({
  wall, left: Math.min(...wall.map(p => p.x)), right: Math.max(...wall.map(p => p.x)),
  top: Math.min(...wall.map(p => p.y)), bottom: Math.max(...wall.map(p => p.y))
}));
function terrainFree(x, y, r = .58) {
  if (Math.abs(x) > MAP.bound - r || Math.abs(y) > MAP.bound - r) return false;
  const p = { x, y };
  for (const { wall, left, right, top, bottom } of wallBounds) {
    if (x+r < left || x-r > right || y+r < top || y-r > bottom) continue;
    if (contains(p, wall)) return false;
    for (let i = 0; i < wall.length; i++) if (segmentDistance(p, wall[i], wall[(i + 1) % wall.length]) < r) return false;
  }
  return true;
}
// GAP-084 (orig-ref/index.html nu @1908192, YV @1867226, findPath @1856414).
const navRadius = radius => Math.min(radius, .8);
const pathClearance = radius => navRadius(radius) + .06;
// Signed distance to the nearest terrain boundary; negative inside solid terrain.
function terrainClearance(x, y) {
  let gap = MAP.bound - Math.max(Math.abs(x), Math.abs(y));
  const p = { x, y };
  for (const { wall, left, right, top, bottom } of wallBounds) {
    const lower = Math.hypot(Math.max(left-x, 0, x-right), Math.max(top-y, 0, y-bottom));
    if (lower > Math.max(0, gap)) continue;
    let edge = Infinity;
    for (let i = 0; i < wall.length; i++) edge = Math.min(edge, segmentDistance(p, wall[i], wall[(i+1)%wall.length]));
    gap = Math.min(gap, contains(p, wall) ? -edge : edge);
  }
  return gap;
}
// Original hW uses 85% of the combat radius for mobile body contact.
const BODY_SCALE = .85;
function hasBody(e) {
  return e.alive && e.type !== 'tower' && e.type !== 'core' && !e._roll && !e._dash && !e._leap;
}
function bodyWeight(e) {
  if (e.type === 'hero') return 2;
  if (e.type === 'minion') return e.variant === 'siege' || e.variant === 'super' ? 2 : 1;
  return e.variant === 'abyss_drake' || e.variant === 'star_colossus' ? 0 : 3;
}
function blockingStructure(a, b, radius, buildings) {
  for (const tower of buildings) {
    if (!tower.alive) continue;
    // GAP-384: orig-ref/index.html addObstacle/stepOnce @1938245/@1854612.
    const r = navRadius(radius) + tower.radius;
    if (tower.x + r < Math.min(a.x, b.x) || tower.x - r > Math.max(a.x, b.x) ||
        tower.y + r < Math.min(a.y, b.y) || tower.y - r > Math.max(a.y, b.y)) continue;
    if (segmentDistance(tower, a, b) < r) return tower;
  }
  return null;
}
function structuresClear(a, b, radius, buildings) {
  return !blockingStructure(a, b, radius, buildings);
}
function lineAim(h, units, length, halfWidth, minCount, maxDist) {
  let best = null;
  for (const m of units) {
    const d = distance(h, m);
    if (!d || d > maxDist) continue;
    const ux = (m.x - h.x) / d, uy = (m.y - h.y) / d;
    const counted = units.filter(o => {
      const x = o.x - h.x, y = o.y - h.y, along = x * ux + y * uy;
      return along >= 0 && along <= length && Math.abs(x * uy - y * ux) <= halfWidth + o.radius;
    });
    if (counted.length < minCount) continue;
    const aim = counted.reduce((a, b) => distance(h, a) >= distance(h, b) ? a : b);
    if (!best || counted.length > best.hits ||
        counted.length === best.hits && distance(h, aim) < distance(h, best.aim))
      best = { aim: { x: aim.x, y: aim.y }, hits: counted.length };
  }
  return best?.aim || null;
}
function clearLine(a, b, r, buildings, bodyRadius) {
  if (!structuresClear(a, b, bodyRadius, buildings)) return false;
  // GAP-087 (orig-ref/index.html trace/segmentFree @1895375): clearance-adaptive trace.
  const length = distance(a, b);
  let travel = 0;
  for (;;) {
    const t = length ? travel / length : 0;
    const gap = terrainClearance(a.x + (b.x-a.x)*t, a.y + (b.y-a.y)*t);
    if (gap < r) return false;
    if (travel >= length) return true;
    travel = Math.min(length, travel + Math.max(.2, (gap-r)*.9));
  }
}

// Conservative, display-only linear clearance for the co-op thin client.
// No pathfinding, sliding, or hidden entities; authoritative World is unchanged.
export function coopDisplayPathClear(actor, from, to, buildings, visibleBodies = []) {
  const radius = actor.radius;
  if (!(radius > 0) || !clearLine(from, to, navRadius(radius), buildings, radius)) return false;
  return !visibleBodies.some(e => e.id !== actor.id && e.alive && e.radius > 0 &&
    distance(e, to) < (radius + e.radius)*BODY_SCALE &&
    distance(e, to) <= distance(e, from));
}

// Guest presentation only. A real authoritative shove or skill can leave
// the last visible pose slightly inside the conservative navigation margin.
// A normal clear-line query can't start there. Recover only outward from
// that existing overlap, without relaxing normal walking/forecast checks.
export function coopDisplayEscapeOverlap(actor, from, toward, budget, buildings) {
  if (!(actor.radius>0) || !(budget>0)) return null;
  const r=navRadius(actor.radius), travel=Math.min(budget,distance(from,toward));
  if(travel<.001) return null;
  // Prove clearance for each barrier, not just the minimum. Clearing an
  // overlap with obstacle A must not create a lesser overlap with B.
  const nearbyWalls=wallBounds.filter(({left,right,top,bottom})=>
    Math.hypot(Math.max(left-from.x,0,from.x-right),Math.max(top-from.y,0,from.y-bottom))<=r+travel);
  const nearbyBuildings=buildings.filter(b=>b.alive&&distance(from,b)<=r+b.radius+travel);
  const gaps=p=>{
    const values=[MAP.bound-Math.max(Math.abs(p.x),Math.abs(p.y))-r];
    for(const {wall} of nearbyWalls) {
      let edge=Infinity;
      for(let i=0;i<wall.length;i++)edge=Math.min(edge,segmentDistance(p,wall[i],wall[(i+1)%wall.length]));
      values.push((contains(p,wall)?-edge:edge)-r);
    }
    for(const b of nearbyBuildings) values.push(distance(p,b)-b.radius-r);
    return values;
  };
  const origin=gaps(from), originGap=Math.min(...origin);
  if(originGap>=0) return null; // never invent a route across a legal corner
  const aim=Math.atan2(toward.y-from.y,toward.x-from.x), checks=Math.ceil(travel/.05);
  let best=null,bestGap=originGap+.0001;
  for (const offset of [0,Math.PI/4,-Math.PI/4,Math.PI/2,-Math.PI/2,Math.PI*3/4,-Math.PI*3/4,Math.PI]) {
    const dx=Math.cos(aim+offset)*travel,dy=Math.sin(aim+offset)*travel;
    let previous=origin;
    for(let i=1;i<=checks;i++) {
      const point={x:from.x+dx*i/checks,y:from.y+dy*i/checks}, next=gaps(point);
      if(next.some((value,j)=>value<Math.min(0,previous[j])-.00001)) break;
      previous=next;
      const closest=Math.min(...next);
      if(closest>bestGap) {best=point;bestGap=closest;}
      if(closest>=0) break; // once free, return to the ordinary checked path
    }
    if(offset===0&&best) return best; // take the visible authority direction if it exits safely
  }
  return best;
}

// A small deterministic A* grid is shared across matches; no DOM or graphics API.
let navigation = null;
function getNavigation() {
  if (navigation) return navigation;
  // GAP-083 (orig-ref/index.html Vi=.5, ss=58 @1851465): inclusive [-58, 58].
  const cell = .5, origin = -58, n = Math.round(-2 * origin / cell) + 1;
  const clearance = new Float64Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) clearance[y*n+x] = terrainClearance(origin+x*cell, origin+y*cell);
  navigation = { cell, origin, n, clearance };
  return navigation;
}
// GAP-530: octile distance matches the costs of an eight-neighbour grid.
const octile = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy)) +
  (Math.SQRT2 - 1) * Math.min(Math.abs(dx), Math.abs(dy));
const zonesClear = (a, b, zones) => !zones.some(z => segmentDistance(z, a, b) < z.r);
function findPath(start, finish, radius, buildings, walkable, zones = []) {
  const lineFree = (a, b) => clearLine(a, b, pathClearance(radius), buildings, radius) && zonesClear(a, b, zones);
  const safeFinish = { x: clamp(finish.x, -56.5, 56.5), y: clamp(finish.y, -56.5, 56.5) };
  if (lineFree(start, safeFinish)) return { path: [safeFinish], incomplete: false };
  const g = getNavigation(), { n, origin, cell } = g;
  // Strategic danger zones are temporary: never stamp the shared building grid.
  if (zones.length) {
    walkable = walkable.slice();
    for (const z of zones) {
      for (let y = Math.max(0, Math.ceil((z.y-z.r-origin)/cell)); y < n && origin+y*cell <= z.y+z.r; y++) {
        for (let x = Math.max(0, Math.ceil((z.x-z.r-origin)/cell)); x < n && origin+x*cell <= z.x+z.r; x++) {
          if (Math.hypot(origin+x*cell-z.x, origin+y*cell-z.y) < z.r) walkable[y*n+x] = 0;
        }
      }
    }
  }
  const index = p => clamp(Math.round((p.y - origin) / cell), 0, n - 1) * n + clamp(Math.round((p.x - origin) / cell), 0, n - 1);
  const pos = i => ({ x: origin + (i % n) * cell, y: origin + Math.floor(i / n) * cell });
  // GAP-085 (orig-ref/index.html findPath @1856414): different search limits.
  const nearest = (p, limit) => {
    const at = index(p); if (walkable[at]) return at;
    const ax = at % n, ay = Math.floor(at / n);
    let best = -1, score = Infinity;
    for (let rad = 1; rad <= limit; rad++) {
      for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
        if (Math.abs(dx) !== rad && Math.abs(dy) !== rad) continue;
        const x = ax + dx, y = ay + dy, id = y * n + x;
        if (x < 0 || x >= n || y < 0 || y >= n || !walkable[id]) continue;
        const d = distance(pos(id), p);
        if (d < score) { best = id; score = d; }
      }
      if (score < Infinity) return best;
    }
    return best;
  };
  const first = nearest(start, 8), last = nearest(safeFinish, 40);
  if (first < 0 || last < 0) return { path: [], incomplete: true };
  if (first === last) return { path: [pos(last)], incomplete: false };
  const costs = new Float64Array(n * n).fill(Infinity), parents = new Int32Array(n * n).fill(-1), closed = new Uint8Array(n * n);
  const heap = [];
  const push = (id, cost) => {
    let i = heap.length; heap.push({ id, cost });
    while (i) { const p = (i - 1) >> 1; if (heap[p].cost <= cost) break; heap[i] = heap[p]; i = p; } heap[i] = { id, cost };
  };
  const pop = () => {
    const root = heap[0], tail = heap.pop();
    if (heap.length) { let i = 0; while (i * 2 + 1 < heap.length) { let c = i * 2 + 1; if (c + 1 < heap.length && heap[c + 1].cost < heap[c].cost) c++; if (heap[c].cost >= tail.cost) break; heap[i] = heap[c]; i = c; } heap[i] = tail; }
    return root.id;
  };
  // GAP-530: orig-ref/index.html findPath @1856414, PV @1851478.
  const lx = last % n, ly = Math.floor(last / n);
  const estimate = (x, y) => octile(x-lx, y-ly);
  const weight = 1.12;
  costs[first] = 0; push(first, weight * estimate(first % n, Math.floor(first / n)));
  let found = first, closest = Infinity, expanded = 0;
  // GAP-086: orig-ref/index.html DV @1851465, on the existing .5-unit grid.
  while (heap.length && expanded < 40000) {
    const at = pop(); if (closed[at]) continue; closed[at] = 1; expanded++;
    const ax = at % n, ay = Math.floor(at / n);
    const heuristic = estimate(ax, ay); // partial endpoint minimises distance, not weighted f
    if (heuristic < closest) { closest = heuristic; found = at; }
    if (at === last) break;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = ax + dx, y = ay + dy, next = y * n + x;
      if (x < 0 || x >= n || y < 0 || y >= n || !walkable[next] || closed[next]) continue;
      if (dx && dy && (!walkable[ay * n + x] || !walkable[y * n + ax])) continue;
      // GAP-384: exact node clearance no longer implies a clear edge.
      if (!structuresClear(pos(at), pos(next), radius, buildings) || (zones.length && !zonesClear(pos(at), pos(next), zones))) continue;
      const nc = costs[at] + (dx && dy ? Math.SQRT2 : 1);
      if (nc >= costs[next]) continue;
      costs[next] = nc; parents[next] = at; push(next, nc + weight * estimate(x, y));
    }
  }
  const path = [];
  for (let at = found; at !== first && at >= 0; at = parents[at]) path.push(pos(at));
  path.reverse();
  if (found === last && structuresClear(safeFinish, safeFinish, radius, buildings) && terrainFree(safeFinish.x, safeFinish.y, pathClearance(radius)) && zonesClear(pos(last), safeFinish, zones)) path.push(safeFinish);
  if (!path.length) return { path: [], incomplete: found !== last };
  const smooth = []; let anchor = start;
  for (let i = 0; i < path.length;) {
    // GAP-421: orig-ref/index.html findPath @1856414: scan until the first blocked node.
    let end = i;
    if (lineFree(anchor, path[i])) {
      while (end + 1 < path.length && lineFree(anchor, path[end + 1])) end++;
    }
    smooth.push(path[end]); anchor = path[end]; i = end + 1;
  }
  return { path: smooth, incomplete: found !== last };
}
function laneProjection(p, lane) {
  const pts = MAP.lanes[lane]; let total = 0, nearest = Infinity, progress = 0, projected = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len), 0, 1);
    const q = { x: a.x + dx * t, y: a.y + dy * t }, d = distance(p, q);
    if (d < nearest) { nearest = d; progress = total + len * t; projected = q; }
    total += len;
  }
  return { progress, total, distance: nearest, point: projected };
}
function lanePoint(lane, progress) {
  const pts = MAP.lanes[lane]; let left = Math.max(0, progress);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = distance(a, b);
    if (left <= len) return { x: a.x + (b.x - a.x) * left / len, y: a.y + (b.y - a.y) * left / len };
    left -= len;
  }
  return { ...pts[pts.length - 1] };
}
function skillRanks(level) {
  const ranks = [0, 0, 0]; let ordinary = 0;
  for (let i = 1; i <= level; i++) {
    if (i === 4 || i === 8 || i === 12) ranks[2]++;
    else ranks[(ordinary++) % 2]++;
  }
  return ranks;
}
function skillValue(def, name, rank) {
  const value = def.values[name];
  return Array.isArray(value) ? value[clamp(rank - 1, 0, value.length - 1)] : (value ?? 0);
}

const BOT = {
  novice: { lastHitError: .22, lastHitSkip: .3, orbwalk: false, focus: 0, flashKill: 0, aimLead: 0, idleRate: .07, idleMin: 1, idleMax: 2.5, think: .4, reaction: .9, aggression: .72, harass: .1, dive: false, escapeSense: .75, teamwork: .25, gankCooldown: 100, aimError: .3, dodge: .05, awareness: 0, comboGap: .9 },
  easy: { lastHitError: .22, lastHitSkip: .3, orbwalk: false, focus: 0, flashKill: 0, aimLead: 0, idleRate: .035, idleMin: .7, idleMax: 1.8, think: .3, reaction: .6, aggression: .8, harass: .2, dive: false, escapeSense: .75, teamwork: .4, gankCooldown: 70, aimError: .2, dodge: .15, awareness: 0, comboGap: .6 },
  normal: { lastHitError: .1, lastHitSkip: .1, orbwalk: true, focus: .6, flashKill: .45, aimLead: .8, idleRate: 0, idleMin: 0, idleMax: 0, think: .16, reaction: .28, aggression: 1, harass: .55, dive: true, escapeSense: 1, teamwork: .7, gankCooldown: 34, aimError: .09, dodge: .6, awareness: .4, comboGap: .22 },
  // GAP-209: .9 is the confirmed emergency threshold; exact original hard profile is unverified.
  hard: { lastHitError: .04, lastHitSkip: 0, orbwalk: true, focus: 1, flashKill: .9, aimLead: 1, idleRate: 0, idleMin: 0, idleMax: 0, think: .1, reaction: .12, aggression: 1.06, harass: .75, dive: true, escapeSense: 1.1, teamwork: 1, gankCooldown: 30, aimError: .03, dodge: .9, awareness: .7, comboGap: .08 }
};
const STYLE = {
  tank: { flee: .22, recall: .33, engage: .9, backline: .2, initiator: true },
  fighter: { flee: .23, recall: .34, engage: .82, backline: .5, initiator: true },
  assassin: { flee: .28, recall: .38, engage: .94, backline: 1.2 },
  mage: { flee: .30, recall: .38, engage: 1.05, backline: 0 },
  marksman: { flee: .30, recall: .38, engage: 1.05, backline: 0 }
};
function laneProgress(unit, lane, team) {
  const p = laneProjection(unit, lane);
  return team === 'blue' ? p.progress : p.total - p.progress;
}

function botSkillDamage(h, slot, target, forecast = false, singleHit = false) {
  const skill = HERO_BY_ID.get(h.heroId).skills[slot], rank = h.skillLevels[slot];
  if (!rank || !skill.values.damage) return 0;
  const v = key => skillValue(skill, key, rank);
  const hits = singleHit ? 1 : v('waves') || v('blades') || (v('tick') ? Math.round(v('duration') / v('tick')) : 1);
  let damage = v('damage') + v('adRatio') * h.ad + v('apRatio') * h.ap;
  if (h.heroId === 'tank' && slot === 2) damage += v('hpRatio') * h.maxHp;
  if (target) {
    damage += v('missingRatio') * (target.maxHp - target.hp);
    const magic = h.heroId === 'mage' || h.heroId === 'tank' && slot === 1;
    const defense = magic ? target.mr * (1 - h.magicPen) : target.armor * (1 - h.armorPen);
    damage *= 600 / (600 + Math.max(0, defense));
  }
  damage *= 1 + (hits - 1) * (v('repeatRatio') || 1);
  return forecast ? damage * (hits >= 5 ? .55 : hits > 1 ? .75 : .85) : damage;
}
function botOutput(h, seconds, target, readyAt, time) {
  const magic = h.heroId === 'mage';
  const resist = target ? 600 / (600 + (magic ? target.mr * (1 - h.magicPen) : target.armor * (1 - h.armorPen))) : 1;
  const burst = seconds === 2;
  let damage = seconds * h.ad * (burst ? 1 : h.attackSpeed) * resist * (1 + h.critChance * (h.critDamage - 1));
  if (!burst && h.range < 4) damage *= .8;
  let mana = h.mp;
  for (const [slot, skill] of HERO_BY_ID.get(h.heroId).skills.entries()) {
    const rank = h.skillLevels[slot];
    if (!rank || !skill.values.damage) continue;
    const cost = skill.manaCosts[rank - 1];
    const ready = readyAt ? readyAt[slot] <= time : h.cooldowns[slot] <= (burst ? 0 : .3) && mana >= cost;
    if (burst && !ready) continue;
    if (burst) mana -= cost;
    damage += botSkillDamage(h, slot, target, !burst || !!readyAt) * (ready ? 1 : .2);
  }
  return damage;
}

// Save format v1: preserve shared references, Maps/Sets and non-JSON scalars.
export const WORLD_SAVE_VERSION = 1;
export function saveChecksum(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
function encodeSaveGraph(root) {
  const nodes = [], seen = new Map();
  function visit(value) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0) ? value : ['n', Object.is(value, -0) ? '-0' : String(value)];
    if (value === undefined) return ['u'];
    if (typeof value !== 'object') throw new Error('对局包含不能保存的数据');
    if (seen.has(value)) return ['r', seen.get(value)];
    const id = nodes.length; seen.set(value, id); nodes.push(null);
    if (Array.isArray(value)) nodes[id] = ['a', Array.from(value, visit)];
    else if (value instanceof Map) nodes[id] = ['m', [...value].map(([k, v]) => [visit(k), visit(v)])];
    else if (value instanceof Set) nodes[id] = ['s', [...value].map(visit)];
    else if (Object.getPrototypeOf(value) === Object.prototype) nodes[id] = ['o', Object.entries(value).map(([k, v]) => [k, visit(v)])];
    else throw new Error('对局包含不能保存的对象');
    return ['r', id];
  }
  visit(root);
  return nodes;
}
function decodeSaveGraph(nodes) {
  const invalid = () => { throw new Error('存档数据损坏'); };
  if (!Array.isArray(nodes) || !nodes.length || nodes.length > 200000) invalid();
  const values = nodes.map(node => {
    if (!Array.isArray(node) || node.length !== 2 || !Array.isArray(node[1])) invalid();
    switch (node[0]) {
      case 'a': return [];
      case 'm': return new Map();
      case 's': return new Set();
      case 'o': return {};
      default: return invalid();
    }
  });
  function read(token) {
    if (token === null || typeof token === 'string' || typeof token === 'boolean' || Number.isFinite(token)) return token;
    if (!Array.isArray(token)) return invalid();
    if (token.length === 1 && token[0] === 'u') return undefined;
    if (token.length === 2 && token[0] === 'r' && Number.isInteger(token[1]) && token[1] >= 0 && token[1] < values.length) return values[token[1]];
    if (token.length === 2 && token[0] === 'n' && ['NaN', 'Infinity', '-Infinity', '-0'].includes(token[1])) return Number(token[1]);
    return invalid();
  }
  function pair(entry) { if (!Array.isArray(entry) || entry.length !== 2) invalid(); return entry; }
  nodes.forEach(([kind, entries], i) => {
    const target = values[i];
    for (const entry of entries) {
      if (kind === 'a') target.push(read(entry));
      else if (kind === 's') target.add(read(entry));
      else if (kind === 'm') { const [k, v] = pair(entry); target.set(read(k), read(v)); }
      else {
        const [k, v] = pair(entry);
        if (typeof k !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(k) || Object.hasOwn(target, k)) invalid();
        target[k] = read(v);
      }
    }
  });
  return values[0];
}

// Transient, bounded audio mailbox. Save data contains gameplay, not past cues.
const playerHealthEvents = new WeakMap();
const PLAYER_HEALTH_EVENT_LIMIT = 16;

export class World {
  constructor(options = {}) {
    this.options = { difficulty: 'normal', heroId: 'mage', seed: 1122, demo: false, ...options };
    this.time = 0; this.entities = []; this.effects = []; this.events = []; this.hitShakes = []; this.winner = null; this.endTime = null;
    this.score = { blue: 0, red: 0 }; this.input = { x: 0, y: 0 }; this.paused = false;
    this.wave = 0; this.nextWave = 10; this.nextWaveIn = 10;
    this._superAnnounced = new Set();
    this._teams = { blue: { nextUpdate: 0 }, red: { nextUpdate: 0 } }; this._teamAt = 0;
    this._id = 1; this._effectId = 1; this._eventId = 1; this._seed = (this.options.seed >>> 0) || 1;
    this._pending = []; this._zones = []; this._grid = new Map(); this._firstBlood = false;
    this._camps = MAP.camps.map(c => ({ ...c, spawnAt: c.firstSpawn, members: [] }));
    this._blessing = { blue: 0, red: 0 }; this._timeSinceGrid = 0;
    const selected = HERO_BY_ID.get(this.options.heroId) || HEROES[0];
    const order = [selected, ...HEROES.filter(h => h !== selected)];
    const offsets = [[0, 0], [1.8, .6], [-.6, -1.8], [1.6, -1.6], [2.8, -2.8]];
    for (const team of TEAMS) order.forEach((def, i) => {
      const base = MAP.fountains[team], o = offsets[i];
      const hero = this._unit('hero', team, base.x + (team === 'blue' ? o[0] : o[1]), base.y + (team === 'blue' ? o[1] : o[0]), def.name);
      Object.assign(hero, { heroId: def.id, role: def.role, color: def.color, lane: def.lane, radius: def.radius,
        level: 1, xp: 0, xpToNext: 160, gold: START_GOLD, goldEarned: START_GOLD, _goldFraction: 0, kills: 0, deaths: 0, assists: 0, cs: 0,
        heroDamage: 0, damageTaken: 0, structureDamage: 0,
        items: [null, null, null, null, null, null], cooldowns: [0, 0, 0], skillLevels: [1, 0, 0], flashCooldown: 0, healCooldown: 0, recallCooldown: 0, recallTimer: 0,
        respawnTimer: 0, isPlayer: team === 'blue' && i === 0, autoBuy: team === 'blue' && i === 0 ? this.options.autoBuy !== false : false, _aiAutoBuy: (this.options.aiAutoBuy ?? this.options.autoBuy) !== false, spawn: { x: hero.x, y: hero.y },
        // GAP-513: orig-ref/index.html setBotControl @1940285.
        _think: .5 + i * .04, _buyTimer: .5 - i / 30, _attackOrder: false, _retreating: false, _castAt: [-999,-999,-999], _streak: 0, _deathStreak: 0,
        _damagers: new Map(), _marks: new Map(), _towerFocus: new Map(), _lastCombat: -100, _lastSupportCombat: -100, _lastKill: -100, _multiKill: 0,
        _passiveHits: 0, _passiveStacks: 0, _passiveUntil: 0, _empoweredUntil: 0, _critUntil: 0, _starBlessed: false,
        _burnUntil: 0, _frostUntil: 0, _fountainUntil: 0, _shieldProcAt: -100, _gankAt: this.options.noBots ? 55+i*5 : 55+this.random()*25 });
      this._recalculate(hero, true); this.entities.push(hero);
      if (hero.isPlayer) this.player = hero;
    });
    for (const spec of MAP.towers) {
      const values = [[7200, 420, 80], [8500, 480, 110], [12000, 540, 140]][spec.tier - 1];
      const tower = this._unit('tower', spec.team, spec.x, spec.y, `${{top:'上路',mid:'中路',bot:'下路'}[spec.lane]}${spec.tier === 3 ? '高地塔' : `${spec.tier}塔`}`);
      Object.assign(tower, spec, { id: tower.id, type: 'tower', hp: values[0], maxHp: values[0], ad: values[1], armor: values[2], mr: values[2], range: 8.5, attackSpeed: 1, radius: 1.6, protected: spec.tier > 1 });
      this.entities.push(tower);
    }
    for (const team of TEAMS) {
      const p = MAP.cores[team], core = this._unit('core', team, p.x, p.y, team === 'blue' ? '我方水晶' : '敌方水晶');
      Object.assign(core, { hp: 19000, maxHp: 19000, ad: 560, armor: 150, mr: 150, range: 9, attackSpeed: 1, radius: 2.6, protected: true });
      this.entities.push(core);
    }
    this._buildings = this.entities.filter(e => e.type === 'tower' || e.type === 'core');
    this._buildGrid(); this._updateVisibility();
    this._event('start', '星陨战场 · 战斗开始', 'blue');
    this._event('announce', '对战开始', 'neutral', { key: 'match_start' });
  }

  serialize() {
    // Navigation grids are derived solely from terrain and live buildings. Keep
    // the actual spatial grid: it may deliberately contain pre-move positions.
    const { _navGrids, _buildingMask, ...state } = this;
    const nodes = encodeSaveGraph(state);
    return { version: WORLD_SAVE_VERSION, nodes, checksum: saveChecksum(JSON.stringify(nodes)) };
  }

  static deserialize(snapshot) {
    if (!snapshot || snapshot.version !== WORLD_SAVE_VERSION) throw new Error('存档版本不兼容');
    if (!Array.isArray(snapshot.nodes) || snapshot.checksum !== saveChecksum(JSON.stringify(snapshot.nodes))) throw new Error('存档数据损坏');
    const state = decodeSaveGraph(snapshot.nodes);
    const bad = () => { throw new Error('存档对局状态无效'); };
    if (!state || Object.getPrototypeOf(state) !== Object.prototype || Object.keys(state).some(k => k in World.prototype || k === '_navGrids' || k === '_buildingMask')) bad();
    if (!state.options || !HERO_BY_ID.has(state.options.heroId) || !['easy', 'normal', 'hard'].includes(state.options.difficulty) ||
        !Number.isFinite(state.time) || state.time < 0 || !Number.isInteger(state._seed) || state._seed < 0 || state._seed > 0xffffffff ||
        ![state._id, state._effectId, state._eventId].every(n => Number.isSafeInteger(n) && n > 0) ||
        !['entities', 'effects', 'events', 'hitShakes', '_pending', '_zones', '_camps', '_buildings'].every(k => Array.isArray(state[k])) ||
        !(state._grid instanceof Map) || !(state._superAnnounced instanceof Set) ||
        !state._teams?.blue || !state._teams?.red || !state._blessing || !state.score || !state.input ||
        typeof state.paused !== 'boolean' || ![null, 'blue', 'red'].includes(state.winner)) bad();
    const ids = new Set();
    for (const e of state.entities) {
      if (!e || !Number.isSafeInteger(e.id) || ids.has(e.id) || !['hero', 'minion', 'monster', 'tower', 'core'].includes(e.type) ||
          ![e.x, e.y, e.hp, e.maxHp].every(Number.isFinite) || typeof e.alive !== 'boolean') bad();
      ids.add(e.id);
      if (e.type === 'hero' && (!HERO_BY_ID.has(e.heroId) || !Array.isArray(e.items) || !Array.isArray(e.cooldowns) ||
          !Array.isArray(e.skillLevels) || !(e._damagers instanceof Map) || !(e._marks instanceof Map) || !(e._towerFocus instanceof Map))) bad();
      if (e._dash && (!(e._dash.hit instanceof Set) || !['tank', 'piercing'].includes(e._dash.impact?.kind) || !e._dash.castFx || !e._dash.beam)) bad();
      // GAP-257: migrate saves made before personal blessing was tracked.
      if (e.type === 'hero' && e._starBlessed === undefined) e._starBlessed = e.alive && state._blessing[e.team] > state.time;
    }
    if (!state.entities.includes(state.player) || state.player.type !== 'hero' || !state.player.isPlayer ||
        state.player.heroId !== state.options.heroId || state.entities.filter(e => e.isPlayer).length !== 1 ||
        !state._buildings.every(e => state.entities.includes(e) && ['tower', 'core'].includes(e.type))) bad();
    // GAP-403: old saves already freeze time when a winner exists.
    if (state.endTime === undefined) state.endTime = state.winner ? state.time : null;
    return Object.setPrototypeOf(state, World.prototype);
  }

  random() { this._seed = (Math.imul(this._seed, 1664525) + 1013904223) >>> 0; return this._seed / 4294967296; }
  _unit(type, team, x, y, name) {
    return { id: this._id++, type, team, x, y, name, hp: 1, maxHp: 1, mp: 0, maxMp: 0, ad: 0, armor: 0, mr: 0,
      radius: .6, alive: true, facing: team === 'red' ? Math.PI * .75 : -Math.PI * .25, attackTimer: 0, attackFlash: 0,
      range: 0, speed: 0, attackSpeed: 1, shield: 0, shieldTimer: 0, stunTimer: 0, slowTimer: 0, slowAmount: 0,
      hasteTimer: 0, hasteAmount: 0, attackBuffTimer: 0, attackBuff: 0, reductionTimer: 0, reduction: 0,
      invulnerableTimer: 0, invisibleTimer: 0, lastHitTime: -100, targetId: null, moveTarget: null, moving: false,
      _path: [], _pathIndex: 0, _navAt: 0, _think: 0, _deadAt: -1, visible: true, visibleTo: { blue: true, red: true } };
  }
  getEntity(id) { if (id === null || id === undefined) return undefined; return this.entities.find(e => e.id === id); }
  /** Read-only jungle camp status for HUD/minimap: seconds until (re)spawn, 0 while alive. */
  get camps() { return this._camps.map(c => ({ id: c.id, variant: c.variant, x: c.x, y: c.y, side: c.side, radius: c.radius, alive: c.members.length > 0, respawnIn: c.members.length ? 0 : Math.max(0, c.spawnAt - this.time) })); }
  _event(type, text, team, extra = {}) {
    this.events.push({ id: this._eventId++, time: this.time, type, text, team, ...extra });
    if (this.events.length > 200) this.events.splice(0, this.events.length - 200);
  }
  get playerHealthEvents() { return playerHealthEvents.get(this); }
  _recordPlayerHealth(kind, amount, maxHp) {
    let events = playerHealthEvents.get(this);
    if (!events) playerHealthEvents.set(this, events = []);
    const event = { kind, amount, maxHp, time: this.time };
    for (let i = events.length - 1; i >= 0 && events[i].time === this.time; i--) {
      if (events[i].kind !== kind) continue;
      if (amount / maxHp > events[i].amount / events[i].maxHp) events[i] = event;
      return;
    }
    events.push(event);
    if (events.length > PLAYER_HEALTH_EVENT_LIMIT) events.shift();
  }
  _effect(kind, e, details = {}) {
    const effect = { id: this._effectId++, kind, x: e.x, y: e.y, team: e.team || 'neutral', life: .45, maxLife: .45, radius: e.radius || 1, ...details };
    effect.maxLife = effect.life; this.effects.push(effect);
    if (this.effects.length > 400) this.effects.splice(0, this.effects.length - 400);
    return effect;
  }
  _buildGrid() {
    this._grid.clear();
    for (const e of this.entities) if (e.alive) {
      const key = `${Math.floor(e.x / 12)},${Math.floor(e.y / 12)}`;
      let cell = this._grid.get(key); if (!cell) this._grid.set(key, cell = []); cell.push(e);
    }
  }
  _near(x, y, radius) {
    const list = [], minX = Math.floor((x - radius) / 12), maxX = Math.floor((x + radius) / 12), minY = Math.floor((y - radius) / 12), maxY = Math.floor((y + radius) / 12);
    const rr = radius * radius;
    for (let yy = minY; yy <= maxY; yy++) for (let xx = minX; xx <= maxX; xx++) {
      const cell = this._grid.get(`${xx},${yy}`); if (!cell) continue;
      for (const e of cell) if (e.alive && (e.x - x) ** 2 + (e.y - y) ** 2 <= rr) list.push(e);
    }
    return list;
  }
  _recalculate(h, initial = false) {
    const def = HERO_BY_ID.get(h.heroId), b = def.stats, g = def.growth, level = h.level - 1;
    const oldHp = h.maxHp, oldMp = h.maxMp;
    const sum = { hp: 0, mana: 0, ad: 0, ap: 0, apPct: 0, armor: 0, mr: 0, attackSpeedPct: 0, moveSpeed: 0, cdr: 0, critChance: 0, critDamage: 0, armorPen: 0, magicPen: 0, lifesteal: 0 };
    for (const id of h.items) { const item = ITEM_BY_ID.get(id); if (item) for (const [k, v] of Object.entries(item.stats)) sum[k] = (sum[k] || 0) + v; }
    const levelAttackSpeed = b.attackSpeed * (1 + g.attackSpeedPct * level);
    const equippedAttackSpeed = levelAttackSpeed * Math.max(.2, 1 + sum.attackSpeedPct);
    Object.assign(h, { maxHp: b.hp + g.hp * level + sum.hp, maxMp: b.mp + g.mana * level + sum.mana,
      ad: b.ad + g.ad * level + sum.ad, ap: sum.ap * (1 + sum.apPct), armor: b.armor + g.armor * level + sum.armor,
      mr: b.mr + g.mr * level + sum.mr, attackSpeed: Math.min(2.5, equippedAttackSpeed),
      speed: b.speed + sum.moveSpeed, range: b.range, cdr: Math.min(.4, sum.cdr + (h._frostUntil > this.time ? .2 : 0)),
      critChance: Math.min(1, sum.critChance), critDamage: 2 + sum.critDamage, armorPen: Math.min(.8, sum.armorPen), magicPen: Math.min(.8, sum.magicPen),
      lifesteal: sum.lifesteal, hpRegen: b.hpRegen + level * .6, manaRegen: b.manaRegen + level * .2 });
    if (initial) { h.hp = h.maxHp; h.mp = h.maxMp; }
    else if (h.alive) { h.hp = clamp(h.hp + Math.max(0, h.maxHp - oldHp), 0, h.maxHp); h.mp = clamp(h.mp + Math.max(0, h.maxMp - oldMp), 0, h.maxMp); }
    else { h.hp = 0; h.mp = clamp(h.mp, 0, h.maxMp); }
  }
  isStructureVulnerable(e) {
    if (e.type !== 'tower' && e.type !== 'core') return true;
    if (e.type === 'tower') return !this.entities.some(t => t.type === 'tower' && t.alive && t.team === e.team && t.lane === e.lane && t.tier < e.tier);
    return ['top', 'mid', 'bot'].some(lane => !this.entities.some(t => t.type === 'tower' && t.alive && t.team === e.team && t.lane === lane && t.tier === 3));
  }
  _buildingGrid(radius) {
    const mask = this._buildings.reduce((bits, b) => bits * 2 + Number(b.alive), 0);
    if (mask !== this._buildingMask) {
      this._buildingMask = mask;
      this._navGrids = new Map();
    }
    if (this._navGrids.has(radius)) return this._navGrids.get(radius);
    const { n, cell, origin, clearance } = getNavigation();
    const grid = new Uint8Array(n*n), threshold = pathClearance(radius);
    for (let i = 0; i < grid.length; i++) grid[i] = clearance[i] >= threshold ? 1 : 0;
    for (const b of this._buildings) {
      if (!b.alive) continue;
      // GAP-384: stamp building radius plus capped navR; A* checks edges separately.
      const r = navRadius(radius) + b.radius;
      for (let y = Math.max(0, Math.ceil((b.y - r - origin) / cell)); y < n && origin + y * cell <= b.y + r; y++) {
        for (let x = Math.max(0, Math.ceil((b.x - r - origin) / cell)); x < n && origin + x * cell <= b.x + r; x++) {
          if (Math.hypot(origin + x * cell - b.x, origin + y * cell - b.y) < r) grid[y * n + x] = 0;
        }
      }
    }
    this._navGrids.set(radius, grid);
    return grid;
  }
  _setGoal(e, x, y, force = false, laneSlide = false) {
    // GAP-480: orig-ref/index.html oW/Ph @1872428, findPath @1856414.
    // Keep the raw order separate from the legacy collision/fallback target.
    const requested = { x, y }; e._requestedGoal = requested;
    x = clamp(x, -56.6, 56.6); y = clamp(y, -56.6, 56.6);
    const minion = e.type === 'minion', wasSliding = minion && e._laneSliding;
    const active = e.moveTarget && e._pathIndex < e._path.length;
    // A fresh order starts a new stuck interval; repeated force clicks do not.
    if (!active || laneSlide || wasSliding) e._stuckTime = 0;
    e.moveTarget = { x, y };
    if (minion) {
      e._dodgeDir = null;
      e._laneSliding = laneSlide;
      // GAP-041/043: on-lane advance uses collision slide only, never A*.
      if (laneSlide) {
        e._navIncomplete = false;
        e._path = [e.moveTarget]; e._pathIndex = 0;
        return;
      }
    }
    // GAP-088/089/090 (orig-ref/index.html dy @1914502): compare against
    // the last actual plan, not the most recent request; keep direct endpoints live.
    const expired = !Number.isFinite(e._navPlannedAt) || this.time-e._navPlannedAt > 2;
    const shifted = !e._navGoal || distance(e._navGoal, e.moveTarget) > .6;
    // GAP-091: orig-ref/index.html Ph @1912881. Failed/partial plans add 1s
    // to the existing .25s retry interval; explicit force orders may replace a plan.
    if (!force && !wasSliding && e._navIncomplete && this.time+1e-8 < e._navAt) return;
    if (!force && !wasSliding && !e._navIncomplete && active && !expired && !(shifted && this.time+1e-8 >= e._navAt)) {
      if (e._path.length === 1 && e._pathIndex === 0) {
        const finish = { x: clamp(requested.x, -56.5, 56.5), y: clamp(requested.y, -56.5, 56.5) };
        if (clearLine(e, finish, pathClearance(e.radius), this._buildings, e.radius)) e._path[0] = finish;
      }
      return;
    }
    this._planGoal(e);
  }
  _planGoal(e, via = null) {
    const { x, y } = e.moveTarget;
    e._dodgeDir = null;
    e._navPlannedAt = this.time; e._navGoal = { x, y };
    const plan = findPath(via || e, e._requestedGoal || e.moveTarget, e.radius, this._buildings, this._buildingGrid(e.radius));
    e._navIncomplete = plan.incomplete;
    e._navAt = this.time + .25 + (plan.incomplete ? 1 : 0); e._path = plan.path;
    if (!e._path.length) e._path = [{ x, y }];
    if (via) e._path.unshift(via);
    e._pathIndex = 0;
  }
  // GAP-519: strategic bot travel is a separate cache above ordinary movement.
  // orig-ref/index.html travel @1833300, safePath @1863109.
  _safePath(h, destination, margin = 1) {
    const zones = [];
    const addZone = (center, range, minimum) => {
      const r = Math.min(range + margin, distance(h, center)-.4, distance(destination, center)-.4);
      if (r > minimum) zones.push({ x: center.x, y: center.y, r });
    };
    for (const structure of this._buildings) {
      if (structure.alive && structure.team !== h.team) addZone(structure, structure.range, structure.radius+1);
    }
    addZone(MAP.fountains[OTHER[h.team]], MAP.fountainRadius, 1);
    if (clearLine(h, destination, pathClearance(h.radius), this._buildings, h.radius) && zonesClear(h, destination, zones)) {
      return [{ x: destination.x, y: destination.y }];
    }
    const plan = findPath(h, destination, h.radius, this._buildings, this._buildingGrid(h.radius), zones);
    // A nonempty partial route is useful; discard any unsafe initial connector.
    if (plan.path.length && zonesClear(h, plan.path[0], zones)) return plan.path;
    return null;
  }
  _travel(h, x, y, threshold = 5, diving = false) {
    // Keep normal movement for explicit player orders, even in direct helper calls.
    if (h.type !== 'hero' || (h.isPlayer && !this.options.demo)) {
      this._setGoal(h, x, y);
      return;
    }
    const destination = { x, y };
    if (!h._trip || distance(destination, h._trip) > threshold || distance(h, h._trip) < 3 ||
        !h._route?.length || this.time-h._routeAt > 4) {
      h._trip = destination;
      h._routeAt = this.time;
      h._routeIdx = 0;
      h._route = diving ? null : this._safePath(h, destination);
    }
    if (h._route?.length) {
      while (h._routeIdx < h._route.length-1 && distance(h, h._route[h._routeIdx]) < 1.8) h._routeIdx++;
      const point = h._route[h._routeIdx];
      this._setGoal(h, point.x, point.y);
    } else this._setGoal(h, h._trip.x, h._trip.y);
  }
  _stop(e) {
    e._dodgeDir = null; e.moveTarget = null; e._requestedGoal = null; e._path = []; e._pathIndex = 0; e.moving = false;
    e._stuckTime = 0; e._navIncomplete = false;
    if (e.type === 'minion') e._laneSliding = false;
  }
  // GAP-082 (orig-ref/index.html _o @1878530): each source/effect keeps
  // its own remaining lifetime. The public pair remains a HUD/legacy projection.
  _slowEntries(e) {
    const list = e._slows || [];
    let amount = 0, timer = 0;
    for (const slow of list) if (slow.remaining > 0) {
      amount = Math.max(amount, slow.amount); timer = Math.max(timer, slow.remaining);
    }
    // Older saves and direct assignments to the public fields are still legal.
    if ((e.slowTimer || 0) !== timer || (e.slowAmount || 0) !== amount) {
      return e._slows = e.slowTimer > 0 && e.slowAmount > 0
        ? [{ sourceId: null, kind: 'legacy', amount: e.slowAmount, remaining: e.slowTimer }] : [];
    }
    return list;
  }
  _syncSlow(e, list) {
    e._slows = list;
    e.slowAmount = 0; e.slowTimer = 0;
    for (const slow of list) {
      e.slowAmount = Math.max(e.slowAmount, slow.amount);
      e.slowTimer = Math.max(e.slowTimer, slow.remaining);
    }
  }
  _applySlow(e, source, kind, amount, duration) {
    if (!(amount > 0 && duration > 0)) return;
    const list = this._slowEntries(e), sourceId = source?.id ?? null;
    const previous = list.find(s => s.sourceId === sourceId && s.kind === kind && s.amount === amount);
    if (previous) previous.remaining = Math.max(previous.remaining, duration);
    else list.push({ sourceId, kind, amount, remaining: duration });
    this._syncSlow(e, list);
  }
  // GAP-481: orig-ref/index.html _o @1878154 sums active movePct buffs.
  // Keep the public pair as an aggregate for HUD/VFX and legacy save/test callers.
  _hasteEntries(e) {
    const list = e._hastes || [];
    let amount = 0, timer = 0;
    for (const haste of list) if (haste.remaining > 0) {
      amount += haste.amount; timer = Math.max(timer, haste.remaining);
    }
    if ((e.hasteTimer || 0) !== timer || (e.hasteAmount || 0) !== amount) {
      return e.hasteTimer > 0 && e.hasteAmount > 0
        ? [{ sourceId: null, kind: 'legacy', amount: e.hasteAmount, remaining: e.hasteTimer }] : [];
    }
    return list;
  }
  _syncHaste(e, list) {
    e._hastes = list; e.hasteAmount = 0; e.hasteTimer = 0;
    for (const haste of list) {
      e.hasteAmount += haste.amount; e.hasteTimer = Math.max(e.hasteTimer, haste.remaining);
    }
  }
  _applyHaste(e, source, kind, amount, duration) {
    if (!(amount > 0 && duration > 0)) return;
    const list = this._hasteEntries(e), sourceId = source?.id ?? null;
    const previous = list.find(h => h.sourceId === sourceId && h.kind === kind);
    if (previous) { previous.amount = amount; previous.remaining = duration; }
    else list.push({ sourceId, kind, amount, remaining: duration });
    this._syncHaste(e, list);
  }
  _moveSpeed(e) {
    const shieldSlow = e._shieldSlowUntil > this.time ? HERO_BY_ID.get('tank').passive.values.slow : 0;
    const slow = e._spinUntil > this.time ? 0 : Math.max(shieldSlow, e.slowTimer > 0 ? e.slowAmount : 0);
    const haste = e.hasteTimer > 0 ? e.hasteAmount : 0;
    const gale = e.heroId === 'marksman' && e._passiveUntil > this.time && e._passiveStacks >= 5 ? .1 : 0;
    // GAP-080/081: orig-ref/index.html _o @1879971. No nonzero resistance
    // producer is introduced here; missing/legacy fields are neutral.
    const resist = clamp(e.slowResist || 0, 0, 1);
    const effectiveSlow = Math.min(.9, slow * (1 - resist));
    return Math.max(1.2, e.speed * (1 - effectiveSlow) * Math.max(.1, 1 + haste + gale));
  }
  _offset(e, dx, dy) {
    const end = { x: e.x + dx, y: e.y + dy };
    if (!terrainFree(end.x, end.y, navRadius(e.radius)) ||
        !structuresClear(e, end, e.radius, this._buildings)) return false;
    e.x = end.x; e.y = end.y; return true;
  }
  _walk(e, dx, dy, direct = false) {
    // GAP-095 (orig-ref/index.html moveWithCollision/stepOnce @1895375).
    const slices = Math.max(1, Math.ceil(Math.hypot(dx, dy)/.3));
    let full = true;
    for (let i = 0; i < slices; i++) {
      if (!this._walkStep(e, dx/slices, dy/slices, direct)) full = false;
    }
    return full;
  }
  _walkStep(e, dx, dy, direct) {
    if (this._offset(e, dx, dy)) return true;
    // Every fallback uses the same clearance checks; only a full step consumes a waypoint.
    const end = { x: e.x + dx, y: e.y + dy };
    const building = blockingStructure(e, end, e.radius, this._buildings);
    let tx = 0, ty = 0;
    if (building) {
      tx = building.y - e.y; ty = e.x - building.x;
    } else {
      // Remove the inward component of motion using the clearance gradient.
      // Finite differences approximate the gradient of the local polygon distance field.
      const delta = .05;
      const gx = terrainClearance(end.x+delta, end.y)-terrainClearance(end.x-delta, end.y);
      const gy = terrainClearance(end.x, end.y+delta)-terrainClearance(end.x, end.y-delta);
      const norm = Math.hypot(gx, gy);
      if (norm > 1e-8) {
        const nx = gx/norm, ny = gy/norm, inward = Math.min(0, dx*nx+dy*ny);
        const sx = dx-inward*nx, sy = dy-inward*ny;
        if (Math.hypot(sx, sy) > 1e-8 && this._offset(e, sx, sy)) return false;
      }
    }
    if (direct && building && dx && dy) {
      if (this._offset(e, dx, 0) || this._offset(e, 0, dy)) return false;
      // A centred diagonal stick still steers around a round structure.
      const length = Math.hypot(tx, ty);
      if (length) {
        const along = dx*tx + dy*ty;
        const side = Math.abs(along) > 1e-8*length ? Math.sign(along) : Math.sign(dx*tx);
        const stride = side*Math.hypot(dx, dy)/length;
        this._offset(e, tx*stride, ty*stride);
      }
      return false;
    }
    const lengthSq = tx*tx + ty*ty;
    const along = lengthSq && (dx*tx + dy*ty) / lengthSq;
    if (Math.abs(along) > 1e-9 && this._offset(e, tx*along, ty*along)) return false;
    if (dx && dy && !this._offset(e, dx, 0)) this._offset(e, 0, dy);
    return false;
  }
  _separateBodies() {
    const bodies = this.entities.filter(hasBody).sort((a, b) => a.x - b.x || a.id - b.id);
    let largest = 0;
    for (const e of bodies) {
      e._pushX = 0; e._pushY = 0;
      largest = Math.max(largest, e.radius);
    }
    for (let i = 0; i < bodies.length; i++) {
      const first = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const second = bodies[j];
        if (second.x - first.x >= (first.radius + largest)*BODY_SCALE) break;
        const a = first.id < second.id ? first : second;
        const b = a === first ? second : first;
        let dx = a.x - b.x, dy = a.y - b.y;
        const contact = (a.radius + b.radius)*BODY_SCALE, squared = dx*dx + dy*dy;
        if (squared >= contact*contact) continue;
        const wa = bodyWeight(a), wb = bodyWeight(b);
        if (!wa && !wb) continue;
        let dist = Math.sqrt(squared);
        if (dist < 1e-4) {
          const angle = (a.id*2.399963 + b.id) % (2*Math.PI);
          dx = Math.cos(angle); dy = Math.sin(angle); dist = 1;
        }
        const scale = (contact - dist)*.5 / dist;
        const shareA = !wa ? 0 : !wb ? 1 : wb/(wa+wb);
        const shareB = !wb ? 0 : !wa ? 1 : wa/(wa+wb);
        a._pushX += dx*scale*shareA; a._pushY += dy*scale*shareA;
        b._pushX -= dx*scale*shareB; b._pushY -= dy*scale*shareB;
      }
    }
    for (const e of bodies) {
      const dx = e._pushX, dy = e._pushY;
      if (!dx && !dy) continue;
      e._pushX = 0; e._pushY = 0;
      const scale = Math.min(1, .12 / Math.hypot(dx, dy));
      this._separationStep(e, dx*scale, dy*scale);
    }
  }
  _separationStep(e, dx, dy) {
    if (this._offset(e, dx, dy)) return true;
    // GAP-232 (orig-ref/index.html stepOnce @1854612): correct the
    // proposed endpoint along the clearance normal, not along the tangent.
    const r = navRadius(e.radius), p = { x: e.x + dx, y: e.y + dy };
    for (let i = 0; i < 3; i++) {
      const gap = terrainClearance(p.x, p.y);
      if (gap >= r) break;
      const delta = .05;
      const gx = terrainClearance(p.x+delta, p.y)-terrainClearance(p.x-delta, p.y);
      const gy = terrainClearance(p.x, p.y+delta)-terrainClearance(p.x, p.y-delta);
      const norm = Math.hypot(gx, gy);
      if (norm <= 1e-8) break;
      const correction = r-gap+.004;
      p.x += gx/norm*correction; p.y += gy/norm*correction;
      if (this._offset(e, p.x-e.x, p.y-e.y)) return true;
    }
    // Preserve the building clearance check, including single-axis pushes.
    return !!((dx && this._offset(e, dx, 0)) || (dy && this._offset(e, 0, dy)));
  }
  // r307: measure net travel after body separation, across repeated AI orders.
  _checkBotProgress(h, start, dt) {
    if (!h.alive || !h.moveTarget || h._walkAttemptAt !== this.time) {
      h._walkWatch = null;
      return;
    }
    const watch = h._walkWatch ??= { x: start.x, y: start.y, elapsed: 0 };
    if (distance(h, watch) >= .25) { h._walkWatch = null; return; }
    watch.elapsed += dt;
    if (watch.elapsed + 1e-8 < 1) return;
    h._walkWatch = null;
    h._trip = h._route = null;
    // A* ignores mobile bodies. Break head-on symmetry with a short, checked
    // side step, then resume the order. Prefer room away from nearby bodies.
    const next = h._path[h._pathIndex] || h.moveTarget;
    const heading = Math.atan2(next.y-h.y, next.x-h.x);
    const nearby = this.entities.filter(b => b !== h && hasBody(b) && distance(h, b) < 5);
    let best = null, score = -Infinity;
    for (const turn of [2, -2, 3, -3, 1, -1, 4]) {
      const angle = heading + turn*Math.PI/4;
      const p = { x: h.x + 1.5*Math.cos(angle), y: h.y + 1.5*Math.sin(angle) };
      if (!clearLine(h, p, navRadius(h.radius), this._buildings, h.radius)) continue;
      let room = 1;
      for (const b of nearby) room = Math.min(room, distance(p, b)-(h.radius+b.radius)*BODY_SCALE);
      const value = room - .3*Math.abs(Math.abs(turn)-2);
      if (value > score) { best = p; score = value; }
    }
    this._planGoal(h, best);
  }
  _move(e, dt) {
    if (e.stunTimer > 0 || e.recallTimer > 0 || e._castingUntil > this.time) return;
    if (e._dodgeDir) return this._directMove(e, e._dodgeDir.x, e._dodgeDir.y, dt);
    if (!e.moveTarget) return;
    // GAP-089: a stationary click destination also ages, without a new _setGoal call.
    const retryReady = !e._navIncomplete || this.time+1e-8 >= e._navAt;
    if (!e._laneSliding && retryReady && (
        (e._navIncomplete && e._pathIndex >= e._path.length) ||
        (Number.isFinite(e._navPlannedAt) && this.time-e._navPlannedAt > 2))) {
      const requested = e._requestedGoal || e.moveTarget;
      this._setGoal(e, requested.x, requested.y, true);
    }
    if (!e._path[e._pathIndex]) {
      if (e._navIncomplete) e.moving = false; else this._stop(e);
      return;
    }
    const startX = e.x, startY = e.y;
    // GAP-092 (orig-ref/index.html Yk @1913244): consume the frame budget across waypoints.
    const frameBudget = this._moveSpeed(e)*dt;
    if (frameBudget > 1e-9 && e.type === 'hero' && (!e.isPlayer || this.options.demo)) e._walkAttemptAt = this.time;
    let budget = frameBudget;
    while (budget > 1e-9 && e._pathIndex < e._path.length) {
      const goal = e._path[e._pathIndex];
      const dx = goal.x-e.x, dy = goal.y-e.y, dist = Math.hypot(dx, dy);
      if (dist <= 1e-9) { e._pathIndex++; continue; }
      const step = Math.min(budget, dist), ratio = step/dist;
      const arrived = this._walk(e, dx*ratio, dy*ratio);
      budget -= step;
      if (!arrived) break;
      if (step >= dist) e._pathIndex++;
    }
    const moved = Math.hypot(e.x-startX, e.y-startY);
    // GAP-093 (orig-ref/index.html Yk @1913244, b6=.35, eW=.35):
    // count poor actual progress, even after repeated force orders.
    // GAP-041: on-lane collision slides never enter A*.
    if (!e._laneSliding && frameBudget > 1e-9 && e._pathIndex < e._path.length) {
      e._stuckTime = moved < frameBudget*.35 ? (e._stuckTime || 0)+dt : 0;
      if (e._stuckTime > .35+1e-8 && (!e._navIncomplete || this.time+1e-8 >= e._navAt)) {
        e._stuckTime = 0;
        const requested = e._requestedGoal || e.moveTarget;
        this._setGoal(e, requested.x, requested.y, true);
      }
    }
    if (moved > 1e-5) e.facing = Math.atan2(e.y-startY, e.x-startX);
    e.moving = e.x !== startX || e.y !== startY;
    if (e._pathIndex >= e._path.length && (!e._navIncomplete || distance(e, e.moveTarget) <= 1e-8)) this._stop(e);
  }
  _directMove(e, x, y, dt) {
    const len = Math.hypot(x, y); if (len <= .05) return;
    const budget = this._moveSpeed(e)*dt, scale = budget/len;
    const dx = x*scale, dy = y*scale;
    const startX = e.x, startY = e.y;
    const end = { x: startX+dx, y: startY+dy };
    this._walk(e, dx, dy, true);
    const moved = Math.hypot(e.x-startX, e.y-startY);
    // GAP-096 (orig-ref/index.html cW/lW @1913244): when terrain blocks
    // most progress, compare clearance .6 to either side and spend only the
    // remaining budget on a side that improves clearance. Keep structure contact separate.
    if (!e._dodgeDir && moved < budget*.35 &&
        !blockingStructure({ x: startX, y: startY }, end, e.radius, this._buildings)) {
      const px = -y/len, py = x/len;
      const left = terrainClearance(e.x+px*.6, e.y+py*.6);
      const right = terrainClearance(e.x-px*.6, e.y-py*.6);
      const side = left >= right ? 1 : -1;
      let remaining = budget-moved;
      while (remaining > 1e-9) {
        const stride = Math.min(.3, remaining), sx = px*side*stride, sy = py*side*stride;
        const here = terrainClearance(e.x, e.y);
        if (terrainClearance(e.x+sx, e.y+sy)-here < .02 || !this._offset(e, sx, sy)) break;
        remaining -= stride;
      }
    }
    e.facing = Math.atan2(y, x);
    e.moving = e.x !== startX || e.y !== startY;
  }
  _nearestFreeLanding(e, point) {
    // GAP-100/234 (orig-ref/index.html nearestFree @1895375, fy=24).
    // Search around the requested endpoint, not around the caster or along its ray.
    // A .25-unit local lattice is a deterministic approximation of the distance field.
    const r = navRadius(e.radius), limit = 24, cell = .25;
    const valid = p => terrainFree(p.x, p.y, r) && structuresClear(p, p, e.radius, this._buildings);
    if (valid(point)) return point;
    let best = null, bestError = limit*limit+1e-8;
    const consider = (x, y) => {
      const error = (x-point.x)**2+(y-point.y)**2;
      if (error > bestError || (best && error >= bestError)) return;
      const p = { x, y };
      if (valid(p)) { best = p; bestError = error; }
    };
    // Include the exact map-edge projection rather than rounding it to a grid node.
    const bound = MAP.bound-r;
    consider(clamp(point.x, -bound, bound), clamp(point.y, -bound, bound));
    for (let ring = 1; ring <= limit/cell; ring++) {
      if (best && (ring*cell)**2 >= bestError) break;
      for (let i = -ring; i <= ring; i++) {
        consider(point.x+i*cell, point.y-ring*cell);
        consider(point.x+i*cell, point.y+ring*cell);
        if (Math.abs(i) < ring) {
          consider(point.x-ring*cell, point.y+i*cell);
          consider(point.x+ring*cell, point.y+i*cell);
        }
      }
    }
    return best;
  }
  _correctLanding(e, point) {
    // GAP-234 (orig-ref/index.html fW @1875181 / Zk @1875871).
    if (terrainClearance(point.x, point.y) >= navRadius(e.radius)-.05 &&
        structuresClear(point, point, e.radius, this._buildings)) return point;
    return this._nearestFreeLanding(e, point);
  }
  _dashEnd(e, x, y, maxRange, passWalls, clearance = Math.min(e.radius, .7)) {
    const dx = x - e.x, dy = y - e.y, length = Math.hypot(dx, dy);
    const start = { x: e.x, y: e.y };
    if (length < 1e-8) return passWalls ? this._nearestFreeLanding(e, start) || start : start;
    const travel = Math.min(length, maxRange);
    if (passWalls) {
      const desired = { x: start.x+dx/length*travel, y: start.y+dy/length*travel };
      return this._nearestFreeLanding(e, desired) || start;
    }
    // GAP-099 (orig-ref/index.html moveStraight @1895375): <= .2-unit slices.
    const end = { ...start }, steps = Math.ceil(travel / .2);
    for (let i = 1; i <= steps; i++) {
      const p = { x: start.x + dx / length * travel * i / steps, y: start.y + dy / length * travel * i / steps };
      if (terrainFree(p.x, p.y, clearance) && structuresClear(end, p, e.radius, this._buildings)) { end.x = p.x; end.y = p.y; } else break;
    }
    return end;
  }
  // GAP-469: orig-ref/index.html hy @1874286 / Rj @1914069 sync prevPos on teleport.
  _teleport(e, x, y) {
    e.x = x; e.y = y;
    e._vx = e._vy = 0;
    e._teleportedAt = this.time;
  }
  _blink(e, x, y, maxRange, vfx = null, resolvedEnd = null) {
    const start = { x: e.x, y: e.y }, end = resolvedEnd ?? this._dashEnd(e, x, y, maxRange, true);
    if (Math.hypot(x - e.x, y - e.y) >= .01) e.facing = Math.atan2(y - e.y, x - e.x);
    this._teleport(e, end.x, end.y); this._stop(e);
    this._effect('beam', start, { team: e.team, toX: end.x, toY: end.y, color: e.color, life: .3, radius: .7, ...(vfx ? { vfx, heroId: e.heroId, unitId: e.id } : {}) });
    return { start, end };
  }

  _dash(h, def, castFx, vfx, impact) {
    const start = { x: h.x, y: h.y }, dx = Math.cos(h.facing), dy = Math.sin(h.facing);
    const speed = def.values.dashSpeed;
    // Only the visual preview uses the full path. Recheck terrain and units every tick.
    const end = this._dashEnd(h, h.x + dx * def.range, h.y + dy * def.range, def.range, false);
    Object.assign(castFx, { toX: end.x, toY: end.y, dashSpeed: speed });
    const beam = this._effect('beam', start, { team: h.team, toX: end.x, toY: end.y, color: h.color, life: .3, radius: .7, vfx, heroId: h.heroId, unitId: h.id });
    this._stop(h);
    h._dash = { dx, dy, speed, remaining: def.range, width: def.width, hit: new Set(), impact, castFx, beam };
  }

  _tickDash(h, dt) {
    const d = h._dash;
    if (!h.alive || h.stunTimer > 0) return this._finishDash(h, 'interrupted');
    const step = Math.min(d.remaining, d.speed * dt);
    const end = this._dashEnd(h, h.x + d.dx * step, h.y + d.dy * step, step, false);
    let travel = distance(h, end), reason = travel < step - 1e-8 ? 'wall' : null;
    // Sort by first contact with the swept circle, including off-axis targets.
    const contacts = [];
    for (const e of this._lineTargets(h, h, end, d.width)) {
      if (d.hit.has(e.id)) continue;
      const x = e.x - h.x, y = e.y - h.y, r = d.width / 2 + e.radius;
      const along = x * d.dx + y * d.dy, across = x * d.dy - y * d.dx;
      contacts.push({ e, at: Math.max(0, along - Math.sqrt(Math.max(0, r * r - across * across))) });
    }
    contacts.sort((a, b) => a.at - b.at);
    const x = h.x, y = h.y;
    for (const { e, at } of contacts) {
      d.hit.add(e.id);
      h.x = x + d.dx * at; h.y = y + d.dy * at;
      if (this._dashHit(h, d, e)) { travel = at; reason = 'hit'; break; }
    }
    h.x = x + d.dx * travel; h.y = y + d.dy * travel; h.moving = true;
    d.remaining -= travel;
    if (!reason && d.remaining > 1e-8) return;
    this._finishDash(h, reason || 'arrived');
  }

  _finishDash(h, reason) {
    // GAP-099 (orig-ref/index.html Zk): keep end dispatch serializable
    // instead of storing function callbacks in the active dash/save graph.
    const d = h._dash;
    if (!d) return;
    h._dash = null;
    for (const fx of [d.castFx, d.beam]) { fx.toX = h.x; fx.toY = h.y; fx.endReason = reason; }
    if (reason === 'interrupted') {
      if (h._pendingCast?.type) h._pendingCast = null;
      h.moving = false; return;
    }
    if (d.impact.kind === 'tank') {
      const { radius, damage, knockup, dashSpeed } = d.impact;
      this._circleDamage(h, h, radius, damage, 'physical', { stun: knockup });
      this._effect('ring', h, { team: h.team, color: h.color, radius, life: .55, vfx: 'tank_s1_impact', heroId: 'tank', slot: 0, unitId: h.id, facing: h.facing, startX: d.castFx.startX, startY: d.castFx.startY, dashSpeed });
    }
    if (d.next && h.alive && h.stunTimer <= 0) this._flash(h, h.x + d.next.dx, h.y + d.next.dy);
    this._runPendingCast(h, true);
  }

  _finishRoll(h, reason) {
    // GAP-529 (orig-ref/index.html A6 @1903719 / iu): non-forced roll stops in place on interrupt without landing buffs.
    const roll = h._roll;
    if (!roll) return;
    h._roll = null;
    if (roll.castFx) { roll.castFx.toX = h.x; roll.castFx.toY = h.y; roll.castFx.endReason = reason; }
    if (reason === 'interrupted') {
      this._clearPendingCast(h); h.moving = false;
      this._cancelRecall(h);
      return;
    }
    this._applyHaste(h, h, 'marksman_s2', roll.haste, roll.hasteDur); h._critUntil = this.time + roll.critWindow;
    this._effect('ring', h, { team: h.team, radius: 1.4, color: '#7ef6be', life: .4, vfx: 'marksman_s2_land', heroId: 'marksman', slot: 1, unitId: h.id, facing: h.facing, critWindow: roll.critWindow });
    // GAP-473: all roll follow-ups use the same expiry and execution gates.
    this._runPendingCast(h);
  }

  _dashHit(h, d, e) {
    if (d.impact.kind === 'tank') return e.type === 'hero';
    const { damage, refund } = d.impact, castFx = d.castFx;
    const isHero = e.type === 'hero';
    castFx.hitPts.push({ x: e.x, y: e.y, d: Math.hypot(e.x - castFx.startX, e.y - castFx.startY), isHero });
    this._skillHit(h, e, damage, 'physical');
    if (refund && isHero && !castFx.refunded) {
      h.cooldowns[castFx.slot] = Math.max(0, h.cooldowns[castFx.slot] - refund);
      castFx.refunded = true;
    }
    return false;
  }

  _piercingDash(h, def, castFx, damage, refund = 0) {
    castFx.hitPts = [];
    if (refund) castFx.refunded = false;
    this._dash(h, def, castFx, h.heroId + '_s' + (castFx.slot + 1) + '_dash', { kind: 'piercing', damage, refund });
    if (h.isPlayer) this.hitShakes.push({ x: castFx.toX, y: castFx.toY, kind: 'dash', heroId: h.heroId, amount: .08, critical: false, sourceId: h.id, targetId: h.id });
  }

  command(command) {
    if (this.winner) return { ok: false, message: '本局已经结束' };
    if (!command || typeof command.type !== 'string') return { ok: false, message: '无效指令' };
    const h = this.player;
    if (command.type === 'purchase') return this._purchase(h, command.itemId);
    if (command.type === 'sell') return this._sell(h, command.slot);
    if (command.type === 'autoBuy') { h.autoBuy = !!command.enabled; return { ok: true }; }
    if (this.paused) return { ok: false, message: '对局已暂停' };
    if (!h.alive) return { ok: false, message: '等待复活' };
    // GAP-397 (orig-ref/index.html Aj @1913424 / Cj @1914655):
    // movement and attack orders may be edited during control; execution waits.
    if (h.stunTimer > 0 && !['move', 'stop', 'attack'].includes(command.type)) return { ok: false, message: '当前受到控制' };
    switch (command.type) {
      case 'stop': {
        if (h._basicWindup) this._cancelBasicWindup(h);
        this._stop(h); h._attackOrder = false; h.targetId = null; this._clearPendingCast(h);
        return { ok: true };
      }
      case 'move': {
        if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) return { ok: false, message: '无效位置' };
        if (h._basicWindup) this._cancelBasicWindup(h);
        this._cancelRecall(h); h._attackOrder = false; h.targetId = null; this._setGoal(h, command.x, command.y, true);
        const adopted = h._path.at(-1) || h.moveTarget;
        this._effect('ring', { x: adopted.x, y: adopted.y, team: h.team }, { radius: .7, life: .45, color: '#b4f3c5' });
        return { ok: true };
      }
      case 'attack': {
        this._cancelRecall(h);
        const target = command.targetId != null ? this.getEntity(command.targetId) : this._selectTarget(h, h.range + 6);
        if (!this._validTarget(h, target)) return { ok: false, message: '附近没有可攻击目标' };
        h.targetId = target.id; h._attackOrder = true; return { ok: true };
      }
      case 'cast': {
        const { slot } = command;
        if (!MOBILITY_SLOTS[h.heroId]?.includes(slot)) return this._cast(h, slot, command.x, command.y);
        // GAP-472: orig-ref/index.html hS @1911874 validates readiness before target resolution.
        const rejection = this._castRejection(h, slot);
        if (rejection) return rejection;
        const range = HERO_BY_ID.get(h.heroId).skills[slot].range;
        const aim = movementAim(this, slot, command.x, command.y, range);
        if (!aim) return { ok: false, message: '移动方向上没有敌方英雄' };
        return this._cast(h, slot, aim.x, aim.y);
      }
      case 'recall': return this._recall(h, 2.1, '#81d7ff');
      case 'heal': return this._healAbility(h);
      case 'flash': {
        const aim = movementAim(this, 'flash', command.x, command.y, 5);
        return this._flash(h, aim.x, aim.y);
      }
      default: return { ok: false, message: '未知指令' };
    }
  }
  _validTarget(source, target, includeHidden = false) {
    // Vanish prevents new locks, but area effects and incoming hits can still deal damage.
    return !(target?._untargetableUntil > this.time + 1e-8) && this._canHit(source, target, includeHidden);
  }
  _canHit(source, target, includeHidden = false) {
    return !!target && target.alive && target.team !== source.team && target.invulnerableTimer <= 0 && target.invisibleTimer <= 0 &&
      (includeHidden || target.type === 'monster' || target.visibleTo[source.team] !== false) && this.isStructureVulnerable(target);
  }
  _selectTarget(h, radius) {
    let best = null, bestScore = Infinity;
    for (const e of this._near(h.x, h.y, radius)) {
      if (!this._validTarget(h, e)) continue;
      let priority = e.type === 'hero' ? 0 : e.type === 'minion' ? 5 : e.type === 'monster' ? 8 : 12;
      const score = distance(h, e) + priority + e.hp / e.maxHp * 2;
      if (score < bestScore) { best = e; bestScore = score; }
    }
    return best;
  }
  _recall(h, radius, color) {
    if (h._leap) return { ok: false, message: '跳跃中无法回城' };
    if (h.recallCooldown > 0) return { ok: false, message: `回城还有 ${Math.ceil(h.recallCooldown)} 秒` };
    if (h.recallTimer > 0) return { ok: false, message: '正在回城' };
    if (h._basicWindup) this._cancelBasicWindup(h);
    this._stop(h); h._attackOrder = false; h.targetId = null;
    h.recallCooldown = 1; h.recallTimer = 5;
    this._effect('ring', h, { radius, life: 5, color, followId: h.id });
    return { ok: true, message: '保持原地 5 秒以回城' };
  }
  _cancelRecall(h) { if (h.recallTimer > 0) { h.recallTimer = 0; for (const fx of this.effects) if (fx.followId === h.id && fx.kind === 'ring') fx.life = Math.min(fx.life, .1); } }
  // GAP-392/473: orig-ref/index.html hS @1911800/@1911874, single .6s pending-cast window.
  _clearPendingCast(h) {
    h._pendingCast = null;
    if (h._roll) delete h._roll.next;
  }
  _queueSummoner(h, action) {
    if (h._roll) delete h._roll.next;
    if (h._dash) delete h._dash.next;
    h._pendingCast = { ...action, until: this.time + .6 };
    return { ok: true, queued: true };
  }
  _runPendingCast(h, summonerOnly = false) {
    const p = h._pendingCast;
    if (!p || (summonerOnly && !p.type)) return;
    if (!h.alive || this.time > p.until || h.stunTimer > 0) { this._clearPendingCast(h); return; }
    if (h._castingUntil > this.time || h._roll || h._dash || h._leap) return;
    this._clearPendingCast(h);
    if (p.type === 'heal') this._healAbility(h);
    else if (p.type === 'flash') this._flash(h, h.x + p.dx, h.y + p.dy);
    else this._cast(h, p.slot, p.x, p.y);
  }
  _healAbility(h) {
    if (!h.alive || h.stunTimer > 0) return { ok: false, message: '当前无法施放' };
    if (h.healCooldown > 0) return { ok: false, message: `疗伤还有 ${Math.ceil(h.healCooldown)} 秒` };
    if (h._castingUntil > this.time || h._roll || h._dash || h._leap)
      return this._queueSummoner(h, { type: 'heal' });
    this._cancelRecall(h);
    h.healCooldown = 60;
    h._restore = { nextTick: this.time + .5, ticksLeft: 10 };
    this._effect('heal', h, { life: 1, radius: 1.8, color: '#72f2a3' }); return { ok: true };
  }
  _heal(h, amount, restore = null) {
    const before = h.hp;
    h.hp = Math.min(h.maxHp, before + amount);
    if (h !== this.player) return;
    const effective = Math.min(amount, h.maxHp - before);
    if (!(effective > 0)) return;
    // GAP-546: one Restore application heals in 3% ticks. Count only its
    // actual recovery, not the fountain/regen between ticks, and cue once.
    if (restore) {
      if (restore.healCueSent) return;
      restore.healCueAmount = (restore.healCueAmount ?? 0) + effective;
      if (restore.healCueAmount < h.maxHp * .04) return;
      restore.healCueSent = true;
      this._recordPlayerHealth('heal', restore.healCueAmount, h.maxHp);
    } else if (effective >= h.maxHp * .04) {
      this._recordPlayerHealth('heal', effective, h.maxHp);
    }
  }
  _mobilityAngle(h, x, y) {
    if (Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x - h.x, y - h.y) > 1e-8)
      return Math.atan2(y - h.y, x - h.x);
    if (h.isPlayer && !this.options.demo && Math.hypot(this.input.x, this.input.y) > .05)
      return Math.atan2(this.input.y, this.input.x);
    return h.facing;
  }
  _flashEnd(h, x, y) {
    // GAP-100 (orig-ref/index.html ly("flash") @1922187 / hy @1914749).
    return this._nearestFreeLanding(h, { x, y });
  }
  _flash(h, x, y) {
    if (!h.alive || h.stunTimer > 0) return { ok: false, message: '当前无法施放' };
    if (h._leap) return { ok: false, message: '跳跃中无法闪现' };
    if (h.flashCooldown > 0) return { ok: false, message: `闪现还有 ${Math.ceil(h.flashCooldown)} 秒` };
    const angle = this._mobilityAngle(h, x, y);
    x = h.x + Math.cos(angle) * 5; y = h.y + Math.sin(angle) * 5;
    if (h._castingUntil > this.time || h._roll || h._dash)
      return this._queueSummoner(h, { type: 'flash', dx: x - h.x, dy: y - h.y });
    const end = this._flashEnd(h, x, y);
    if (!end) return { ok: false, message: '该方向没有可用的闪现落点' };
    // GAP-523: orig-ref/index.html Ga @1899204: cancel only an active windup.
    if (h._basicWindup) this._cancelBasicWindup(h);
    this._cancelRecall(h); h.flashCooldown = 110;
    this._effect('ring', h, { life: .4, radius: 2.2, color: '#fff2b8' }); this._blink(h, end.x, end.y, 5, null, end);
    h.facing = angle; // A corrected landing can be off the aim axis.
    if (h.isPlayer) this.hitShakes.push({ x: end.x, y: end.y, kind: 'flash', amount: .08, critical: false, sourceId: h.id, targetId: h.id });
    this._effect('ring', h, { life: .4, radius: 2.2, color: '#fff2b8' }); return { ok: true };
  }
  _purchase(h, id, auto = false) {
    const item = ITEM_BY_ID.get(id);
    if (!item) {
      // unknown is a local extension to the original rejection categories.
      const reason = 'unknown', message = '没有这件装备';
      if (h.isPlayer && !auto) this._event('reject', message, h.team, { itemId: id, reason, auto: false });
      return { ok: false, reason, message };
    }
    let replacement = -1, price = item.price;
    if (item.category === 'boots') {
      replacement = h.items.findIndex(other => ITEM_BY_ID.get(other)?.category === 'boots');
      if (replacement >= 0) {
        const previous = ITEM_BY_ID.get(h.items[replacement]);
        if (previous.id === id || item.tier === 1) {
          const reason = previous.id === id ? 'boots_same' : 'boots_owned', message = '已拥有鞋类装备';
          if (h.isPlayer && !auto) this._event('reject', message, h.team, { itemId: id, reason, auto: false });
          return { ok: false, reason, message };
        }
        price -= Math.floor(previous.price * .6);
      }
    }
    if (replacement < 0 && h.items.filter(Boolean).length >= 6) {
      const reason = 'full', message = '装备栏已满';
      if (h.isPlayer && !auto) this._event('reject', message, h.team, { itemId: id, reason, auto: false });
      return { ok: false, reason, message };
    }
    if (h.gold + 1e-7 < price) {
      const reason = 'gold', message = `还差 ${Math.ceil(price - h.gold)} 金币`;
      if (h.isPlayer && !auto) this._event('reject', message, h.team, { itemId: id, reason, auto: false });
      return { ok: false, reason, message };
    }
    h.gold -= price;
    if (replacement >= 0) h.items[replacement] = id;
    else {
      const empty = h.items.indexOf(null);
      if (empty >= 0) h.items[empty] = id; else h.items.push(id);
    }
    this._recalculate(h);
    const message = `${auto ? (replacement >= 0 ? '已自动升级' : '已自动购买') : '已购买'} ${item.name}`;
    if (h.isPlayer) this._event('purchase', message, h.team, { itemId: id, auto });
    return { ok: true, message };
  }
  _sell(h, slot) {
    if (!Number.isInteger(slot) || slot < 0 || slot > 5 || !h.items[slot]) return { ok: false, message: '请选择已装备的物品' };
    const item = ITEM_BY_ID.get(h.items[slot]), value = Math.floor(item.price * .6);
    h.items[slot] = null; h.gold += value;
    if (h.isPlayer && HERO_BY_ID.get(h.heroId).build.includes(item.id)) h.autoBuy = false;
    this._recalculate(h); this._event('sell', `已出售 ${item.name}，获得 ${value} 金币`, h.team);
    return { ok: true, message: `出售获得 ${value} 金币` };
  }
  _autoPurchase(h) {
    if (h.isPlayer ? !h.autoBuy : !h._aiAutoBuy) return;
    for (const id of HERO_BY_ID.get(h.heroId).build) {
      const item = ITEM_BY_ID.get(id), boot = h.items.find(i => ITEM_BY_ID.get(i)?.category === 'boots');
      if (item.category === 'boots') { if (boot && (ITEM_BY_ID.get(boot).tier === 2 || item.tier === 1)) continue; }
      else if (h.items.includes(id)) continue;
      if (h.items.filter(Boolean).length >= 6 && !(item.category === 'boots' && boot && item.tier === 2 && ITEM_BY_ID.get(boot).tier === 1)) continue;
      this._purchase(h, id, true); break;
    }
  }

  // GAP-474: orig-ref/index.html Ej/a5/P6 @1909495.
  // Keep basic-attack selection separate from automatic skill targeting.
  _autoCastTarget(h, range, heroesOnly = false) {
    let hero = null, other = null;
    for (const e of this._near(h.x, h.y, range)) {
      if (!this._validTarget(h, e)) continue;
      if (e.type === 'hero') {
        if (!hero || e.hp/e.maxHp < hero.hp/hero.maxHp ||
            (e.hp/e.maxHp === hero.hp/hero.maxHp && distance(h,e) < distance(h,hero))) hero = e;
      } else if (!heroesOnly && (!other || distance(h,e) < distance(h,other))) other = e;
    }
    return hero || other;
  }
  _castRejection(h, slot) {
    if (![0, 1, 2].includes(slot)) return { ok: false, message: '无效技能' };
    const rank = h.skillLevels[slot], def = HERO_BY_ID.get(h.heroId).skills[slot];
    if (rank <= 0) return { ok: false, message: slot === 2 ? '大招在 4 级解锁' : '二技能在 2 级解锁' };
    if (h.cooldowns[slot] > 0) return { ok: false, message: `技能还有 ${Math.ceil(h.cooldowns[slot])} 秒` };
    if (h.stunTimer > 0) return { ok: false, message: '当前无法施放' };
    if (h.mp < def.manaCosts[rank - 1]) return { ok: false, message: '法力不足' };
    return null;
  }
  _cast(h, slot, x, y) {
    const rejection = this._castRejection(h, slot);
    if (rejection) return rejection;
    const rank = h.skillLevels[slot], def = HERO_BY_ID.get(h.heroId).skills[slot];
    const cost = def.manaCosts[rank - 1];
    if (h._castingUntil > this.time || h._dash || h._leap) {
      if (h._dash) delete h._dash.next;
      if (h._roll) delete h._roll.next;
      h._pendingCast = { slot, x, y, until: this.time + .6 };
      return { ok: true, queued: true };
    }
    if (h._roll) {
      // GAP-473: roll.next is only a compatibility view of the authoritative pending slot.
      h._pendingCast = { type: 'cast', slot, x, y, until: this.time + .6 };
      h._roll.next = h._pendingCast;
      return { ok: true, queued: true };
    }
    let chosen = null;
    const roll = h.heroId === 'marksman' && slot === 1;
    const lockTime = (h.heroId === 'tank' && slot === 0) || (h.heroId === 'assassin' && slot === 0) || roll ? 0 : def.castTime;
    if (roll) {
      const angle = this._mobilityAngle(h, x, y);
      x = h.x + Math.cos(angle) * def.range; y = h.y + Math.sin(angle) * def.range;
    } else if (!Number.isFinite(x) || !Number.isFinite(y)) {
      if (def.castType === 'target') {
        chosen = this._autoCastTarget(h, def.range + .5, true);
        if (!chosen) return { ok: false, message: '瞄准范围内没有敌方英雄' };
        x = chosen.x; y = chosen.y;
      } else if (['direction', 'cone', 'position'].includes(def.castType)) {
        const target = this._autoCastTarget(h, def.aimRange ?? (def.range + .5));
        const positional = def.castType === 'position';
        if (target) {
          // Positional default is confirmed (.3s). Do not invent missing
          // per-skill directional aimLead/aimSpeed values.
          const lead = Math.min(.8, (def.aimLead ?? (positional ? .3 : 0)) +
            (def.aimSpeed > 0 ? distance(h,target)/def.aimSpeed : 0));
          x = target.x + (Number.isFinite(target._vx) ? target._vx : 0) * lead;
          y = target.y + (Number.isFinite(target._vy) ? target._vy : 0) * lead;
        } else {
          const range = def.range * (positional ? .6 : 1);
          x = h.x + Math.cos(h.facing) * range;
          y = h.y + Math.sin(h.facing) * range;
        }
      } else {
        const target = this._selectTarget(h, def.range + 2);
        x = target ? target.x : h.x + Math.cos(h.facing) * def.range;
        y = target ? target.y : h.y + Math.sin(h.facing) * def.range;
      }
    }
    let dx = x - h.x, dy = y - h.y, length = Math.hypot(dx, dy);
    if (length < .01) { dx = Math.cos(h.facing); dy = Math.sin(h.facing); length = 1; }
    const aim = { x: h.x + dx / length * Math.min(length, def.range), y: h.y + dy / length * Math.min(length, def.range) };
    if (def.castType === 'target' && !chosen) {
      let best = 1.75;
      for (const e of this._near(h.x, h.y, def.range + 1)) {
        if (e.type !== 'hero' || !this._validTarget(h, e) || distance(h, e) > def.range + e.radius) continue;
        const d = Math.hypot(e.x - x, e.y - y); if (d < best) { chosen = e; best = d; }
      }
      if (!chosen) return { ok: false, message: '瞄准范围内没有敌方英雄' };
    }
    if (h._basicWindup) this._cancelBasicWindup(h);
    h.mp -= cost; h.cooldowns[slot] = def.cooldowns[rank - 1] * (1 - h.cdr); this._cancelRecall(h);
    (h._castAt ??= [-999,-999,-999])[slot] = this.time;
    h._revealedUntil = this.time + 1.5;
    // GAP-475: orig-ref/index.html Ej / hS @1911874: self casts preserve facing.
    if (def.castType !== 'self') h.facing = Math.atan2(dy, dx);
    h._castingUntil = this.time + lockTime;
    const castFx = this._effect('cast', h, { life: .45, color: h.color, radius: Math.max(1.5, def.radius || 1.5), slot, heroId: h.heroId, unitId: h.id, team: h.team, facing: h.facing, startX: h.x, startY: h.y, toX: aim.x, toY: aim.y, range: def.range, width: def.width || 0, angle: def.angle || 0, castType: def.castType });
    const v = name => skillValue(def, name, rank);
    const damage = v('damage') + v('adRatio') * h.ad + v('apRatio') * h.ap + v('hpRatio') * h.maxHp;
    if (h.heroId === 'fighter') h._empoweredUntil = this.time + HERO_BY_ID.get('fighter').passive.values.window;
    if (h.heroId === 'tank') {
      if (slot === 0) {
        castFx.impactRadius = v('impactRadius');
        this._dash(h, def, castFx, 'tank_s1_dash', {
          kind: 'tank', radius: v('impactRadius'), damage, knockup: v('knockup'), dashSpeed: v('dashSpeed')
        });
      } else if (slot === 1) {
        castFx.duration = v('duration');
        this._addShield(h, 'tank_s2', v('shield') + v('hpRatio') * h.maxHp, v('duration'));
        this._circleDamage(h, h, def.radius, v('damage'), 'magic', { slow: v('slow'), slowDur: v('slowDur') });
        this._effect('ring', h, { radius: def.radius, color: '#e6bf73', life: .65, vfx: 'tank_s2_burst', heroId: 'tank', slot: 1, unitId: h.id, followId: h.id });
      } else {
        // fW @1925012: travel first, then resolve the impact at the fixed endpoint.
        const end = this._dashEnd(h, aim.x, aim.y, def.range, true);
        const leapTime = v('leapTime'), at = this.time + leapTime;
        this._stop(h);
        h._unstoppableUntil = at;
        Object.assign(castFx, { toX: end.x, toY: end.y, leapTime, zoneDur: v('zoneDur') });
        this._effect('beam', h, { team: h.team, toX: end.x, toY: end.y, color: h.color, life: .3, radius: .7, vfx: 'tank_ult_leap', heroId: h.heroId, unitId: h.id });
        h._leap = { kind: 'tank_ult_land', at, sourceId: h.id, x: end.x, y: end.y, radius: def.radius,
          damage, knockup: v('knockup'), zoneDur: v('zoneDur'), slow: v('slow'), leapTime, startX: h.x, startY: h.y };
        this._pending.push(h._leap);
      }
    } else if (h.heroId === 'fighter') {
      if (slot === 0) {
        // GAP-383: yq/Pr @1935813/@1920535; candidate radius covers every hittable body.
        for (const e of this._near(h.x, h.y, def.range + MONSTERS.star_colossus.radius)) if (this._canHit(h, e) && e.type !== 'tower' && e.type !== 'core') {
          const a = Math.atan2(e.y - h.y, e.x - h.x), delta = Math.atan2(Math.sin(a - h.facing), Math.cos(a - h.facing));
          if (Math.abs(delta) <= def.angle / 2 && distance(h, e) <= def.range + e.radius) {
            // orig-ref/index.html Wm @1922367, UG @1788098: .25 * .4 = .1s.
            this._pending.push({ kind: 'skill_hit', at: this.time + .1, sourceId: h.id, targetId: e.id,
              amount: damage, dtype: 'physical', status: { slow: v('slow'), slowDur: v('slowDur') },
              fan: { facing: h.facing, range: def.range, angle: def.angle } });
          }
        }
        this._effect('slash', h, { radius: def.range, facing: h.facing, angle: def.angle, color: '#ffb468', life: .4, vfx: 'fighter_s1_slash', heroId: 'fighter', slot: 0, unitId: h.id, team: h.team });
      } else if (slot === 1) {
        this._piercingDash(h, def, castFx, damage);
        h.attackBuff = v('asBonus'); h.attackBuffTimer = v('asDur');
      } else {
        h._spinUntil = this.time + v('duration'); h.reductionTimer = v('duration'); h.reduction = v('reduction');
        this._syncSlow(h, []);
        h._disarmUntil = h._spinUntil;
        castFx.duration = v('duration'); castFx.tick = v('tick');
        const playerInRange = this._near(h.x, h.y, def.radius + 2).some(e => e.isPlayer && this._canHit(h, e) && distance(e, h) <= def.radius + e.radius);
        this.hitShakes.push({ x: h.x, y: h.y, kind: 'ult', heroId: 'fighter', critical: false, sourceId: h.id, targetId: playerInRange ? this.player.id : h.id });
        this._addZone(h, h, def.radius, v('duration'), v('tick'), damage, 'physical', {}, 'spin', true, 0.1);
      }
    } else if (h.heroId === 'mage') {
      if (slot === 0) {
        const end = { x: h.x + dx / length * def.range, y: h.y + dy / length * def.range };
        castFx.toX = end.x; castFx.toY = end.y; castFx.speed = v('speed');
        const hits = this._lineTargets(h, h, end, def.width);
        for (const e of hits) this._pending.push({ kind: 'skill_hit', at: this.time + .08 + distance(h, e) / (v('speed') || 26),
          sourceId: h.id, targetId: e.id, amount: damage, dtype: 'magic',
          line: { x1: h.x, y1: h.y, x2: end.x, y2: end.y, width: def.width } });
        const travel = def.range / (v('speed') || 26);
        this._trackProjectileDodge(h, end, def.width, v('speed') || 26, .08);
        this._effect('beam', h, { toX: end.x, toY: end.y, radius: def.width, color: '#8cc4ff', life: travel, vfx: 'mage_s1_wave', heroId: 'mage', slot: 0, unitId: h.id, facing: h.facing, speed: v('speed'), hitPts: hits.map(e => ({ x: e.x, y: e.y, d: distance(h, e) })) });
      } else if (slot === 1) {
        castFx.delay = v('delay');
        this._effect('ring', aim, { team: h.team, radius: def.radius, color: '#8cc4ff', life: v('delay'), vfx: 'mage_s2_well', heroId: 'mage', slot: 1, unitId: h.id, delay: v('delay'), telegraph: true });
        this._pending.push({ at: this.time + v('delay'), kind: 'circle', started: this.time, team: h.team, sourceId: h.id, x: aim.x, y: aim.y, radius: def.radius, damage, dtype: 'magic', status: { slow: v('slow'), slowDur: v('slowDur'), pull: v('pull') }, vfx: 'mage_s2_burst', heroId: 'mage' });
      } else {
        castFx.delay = v('delay'); castFx.duration = v('duration'); castFx.waves = v('waves');
        this._addZone(h, aim, def.radius, v('duration') + v('delay'), v('duration') / v('waves'), damage, 'magic', { slow: v('slow'), slowDur: v('slowDur') }, 'mage', false, v('delay'));
      }
    } else if (h.heroId === 'marksman') {
      if (slot === 0) {
        const end = { x: h.x + dx / length * def.range, y: h.y + dy / length * def.range };
        const hits = this._lineTargets(h, h, end, def.width).sort((a, b) => distance(h, a) - distance(h, b));
        let stopHero = null;
        const hitPts = [];
        for (const e of hits) {
          this._pending.push({ kind: 'skill_hit', at: this.time + .12 + distance(h, e) / (v('speed') || 32),
            sourceId: h.id, targetId: e.id, amount: damage * (e.type === 'hero' ? 1 : v('minionRatio')), dtype: 'physical',
            status: { slow: v('slow'), slowDur: v('slowDur') },
            line: { x1: h.x, y1: h.y, x2: end.x, y2: end.y, width: def.width } });
          hitPts.push({ x: e.x, y: e.y, d: distance(h, e), isHero: e.type === 'hero' });
          if (e.type === 'hero') { stopHero = e; break; }
        }
        const stopPt = stopHero ? { x: stopHero.x, y: stopHero.y } : end;
        const speed = v('speed') || 32, travelDist = Math.max(.5, distance(h, stopPt));
        this._trackProjectileDodge(h, end, def.width, speed, .12, distance(h, stopPt));
        castFx.toX = stopPt.x; castFx.toY = stopPt.y; castFx.speed = speed; castFx.stoppedOnHero = !!stopHero;
        this._effect('beam', h, { toX: stopPt.x, toY: stopPt.y, color: '#edecb2', radius: .65, life: Math.max(.08, travelDist / speed), vfx: 'marksman_s1_arrow', heroId: 'marksman', slot: 0, unitId: h.id, team: h.team, facing: h.facing, speed, stoppedOnHero: !!stopHero, hitPts });
      } else if (slot === 1) {
        this._stop(h);
        // GAP-236: orig-ref/index.html fengling_s2/Hm/py/moveStraight.
        // The effect previews the static trace; movement itself owns the live trace.
        const rollEnd = this._dashEnd(h, x, y, def.range, false, navRadius(h.radius)-.05);
        const requested = Math.hypot(x-h.x, y-h.y);
        const fraction = requested > 1e-8 ? Math.min(1, def.range/requested) : 0;
        const goal = { x: h.x+(x-h.x)*fraction, y: h.y+(y-h.y)*fraction };
        castFx.toX = rollEnd.x; castFx.toY = rollEnd.y; castFx.dashSpeed = v('dashSpeed'); castFx.critWindow = v('critWindow'); castFx.hasteDur = v('hasteDur');
        h._roll = { end: goal, speed: v('dashSpeed'),
          haste: v('haste'), hasteDur: v('hasteDur'), critWindow: v('critWindow'), castFx };
        if (h.isPlayer) this.hitShakes.push({ x: rollEnd.x, y: rollEnd.y, kind: 'dash', heroId: 'marksman', amount: .08, critical: false, sourceId: h.id, targetId: h.id });
      } else {
        castFx.delay = v('delay'); castFx.duration = v('duration'); castFx.tick = v('tick');
        this._addZone(h, aim, def.radius, v('duration') + v('delay'), v('tick'), damage, 'physical', { slow: v('slow'), slowDur: v('slowDur') }, 'arrows', false, v('delay'), { startX: h.x, startY: h.y, facing: h.facing });
      }
    } else if (h.heroId === 'assassin') {
      if (slot === 0) {
        this._piercingDash(h, def, castFx, damage, h.cooldowns[slot] * v('refund'));
      } else if (slot === 1) {
        const counts = new Map();
        const speed = v('speed') || 26;
        castFx.spread = v('spread'); castFx.speed = speed;
        let bladeIdx = 0;
        for (const turn of [-v('spread'), 0, v('spread')]) {
          const a = h.facing + turn, end = { x: h.x + Math.cos(a) * def.range, y: h.y + Math.sin(a) * def.range };
          const e = this._lineTargets(h, h, end, def.width).sort((a, b) => distance(h, a) - distance(h, b))[0];
          if (e) {
            this._pending.push({ kind: 'skill_hit', at: this.time + .06 + distance(h, e) / speed,
              sourceId: h.id, targetId: e.id, amount: damage * (counts.has(e.id) ? v('repeatRatio') : 1), dtype: 'physical',
              status: { slow: v('slow'), slowDur: v('slowDur') },
              line: { x1: h.x, y1: h.y, x2: end.x, y2: end.y, width: def.width } });
            counts.set(e.id, true);
          }
          const stopPt = e ? { x: e.x, y: e.y } : end;
          const travelDist = Math.max(.4, distance(h, stopPt));
          this._trackProjectileDodge(h, end, def.width, speed, .06, distance(h, stopPt));
          this._effect('beam', h, { toX: stopPt.x, toY: stopPt.y, radius: .35, color: '#ccacff', life: Math.max(.06, travelDist / speed), vfx: 'assassin_s2_dagger', heroId: 'assassin', slot: 1, unitId: h.id, team: h.team, facing: a, speed, bladeIdx: bladeIdx++, hitTarget: !!e, targetId: e?.id ?? null });
        }
      } else {
        h._untargetableUntil = this.time + v('vanish');
        this._stop(h);
        castFx.startX = h.x; castFx.startY = h.y; castFx.toX = chosen.x; castFx.toY = chosen.y;
        castFx.targetX = chosen.x; castFx.targetY = chosen.y; castFx.targetId = chosen.id; castFx.vanish = v('vanish'); castFx.facing = h.facing;
        this._pending.push({ kind: 'assassin_ult_strike', at: h._untargetableUntil, sourceId: h.id, targetId: chosen.id, damage, missingRatio: v('missingRatio'), vanish: v('vanish'), startX: h.x, startY: h.y });
      }
    }
    // GAP-526: orig-ref/index.html Oj @1918300 does not evict scheduled jobs.
    return { ok: true, message: def.name };
  }
  _lineTargets(h, start, end, width) {
    const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    return this._near(middle.x, middle.y, distance(start, end) / 2 + width + 2).filter(e => this._canHit(h, e) && e.type !== 'tower' && e.type !== 'core' && segmentDistance(e, start, end) <= width / 2 + e.radius);
  }
  _lineDamage(h, start, end, width, amount, dtype) { for (const e of this._lineTargets(h, start, end, width)) this._skillHit(h, e, amount, dtype); }
  _circleDamage(h, center, radius, amount, dtype, status = {}) {
    // GAP-383: widen candidates, not the exact hit predicate below.
    for (const e of this._near(center.x, center.y, radius + MONSTERS.star_colossus.radius)) {
      if (!this._canHit(h, e) || e.type === 'tower' || e.type === 'core' || distance(e, center) > radius + e.radius) continue;
      this._skillHit(h, e, amount, dtype, status);
      if (status.pull && e.alive && !this._controlImmune(e) && !this._isEpicMonster(e)) {
        const d = distance(e, center);
        if (d > .1) {
          const step = Math.min(status.pull, d);
          const x = e.x + (center.x - e.x) / d * step, y = e.y + (center.y - e.y) / d * step;
          if (terrainFree(x, y, .5) && structuresClear(e, { x, y }, e.radius, this._buildings)) {
            // GAP-420: orig-ref/index.html dW @1875590 interrupts dash and clears path.
            if (e._dash) this._finishDash(e, 'interrupted');
            this._stop(e);
            e.x = x; e.y = y;
          }
        }
      }
    }
  }
  // orig-ref/index.html iS @1902619: epic monsters reject non-slow crowd control.
  _isEpicMonster(e) { return e.type === 'monster' && (e.variant === 'abyss_drake' || e.variant === 'star_colossus'); }
  _controlImmune(e) { return e._unstoppableUntil > this.time + 1e-8 || e._untargetableUntil > this.time + 1e-8; }
  // GAP-390: orig-ref/index.html A6 @1904066, Hm @1930626.
  // A normal roll is interrupted, not completed; its queued action is discarded.
  _interruptRoll(h) {
    if (!h._roll || h._roll.forced) return;
    this._finishRoll(h, 'interrupted');
  }
  _skillHit(h, e, amount, dtype, status = {}) {
    if (amount > 0) this._damage(h, e, amount, dtype, 'skill');
    if (!e.alive || this._controlImmune(e)) return;
    // orig-ref/index.html iS @1902619: stun (including knockup) is non-slow control.
    if (status.stun && !this._isEpicMonster(e)) {
      e.stunTimer = Math.max(e.stunTimer, status.stun);
      if (e.stunTimer > 0) this._interruptRoll(e);
    }
    const slowImmune = e._spinUntil > this.time;
    if (!slowImmune && status.slow) this._applySlow(e, h, 'skill', status.slow, status.slowDur || 1);
    if (!slowImmune && h.items?.includes('winter_scepter')) this._applySlow(e, h, 'winter_scepter', .2, 1);
  }
  _markResonance(h, e) {
    const v = HERO_BY_ID.get('mage').passive.values;
    e._marks ||= new Map();
    const previous = e._marks.get(h.id);
    const count = (previous && previous.until > this.time ? previous.count : 0) + 1;
    if (count < v.stacks) {
      e._marks.set(h.id, { count, until: this.time + v.duration });
      return;
    }
    e._marks.delete(h.id);
    // orig-ref/index.html iS @1902619: use the same epic immunity predicate for resonance.
    if (!this._controlImmune(e) && !this._isEpicMonster(e)) {
      e.stunTimer = Math.max(e.stunTimer, v.stun);
      if (e.stunTimer > 0) this._interruptRoll(e);
    }
    const damage = e.maxHp * v.hpRatio;
    this._damage(h, e, e.type === 'hero' ? damage : Math.min(v.cap, damage), 'magic', 'passive');
    this._effect('ring', e, { team: h.team, color: '#ffd98a', radius: 2.3, life: .6, vfx: 'mage_passive_burst', heroId: 'mage', unitId: e.id, sourceId: h.id });
    if (h.isPlayer || e.isPlayer) this.hitShakes.push({ x: e.x, y: e.y, kind: 'skill', critical: false, sourceId: h.id, targetId: e.id });
  }
  _addZone(h, center, radius, duration, interval, amount, dtype, status, style, follow = false, delay = 0, extra = null) {
    this._zones.push({ kind: 'circle', at: this.time + delay, started: this.time, sourceId: h.id, startX: h.x, startY: h.y, x: center.x, y: center.y, radius, until: this.time + duration, next: this.time + delay, interval, amount, dtype, status, style, follow, remaining: Math.max(1, Math.round((duration - delay) / interval)), team: h.team });
    this._effect('ring', center, { team: h.team, radius, life: duration, color: h.color, zone: style, followId: follow ? h.id : undefined, delay, telegraph: delay > 0, heroId: h.heroId, unitId: h.id, ...(extra || {}) });
    if (this._zones.length > 64) this._zones.shift();
  }
  _damage(source, target, amount, dtype = 'physical', reason = 'attack', reflected = false, critical = false, bonusMagic = 0, basicSeq) {
    // GAP-533: orig-ref/index.html Bo @1896100: over blocks all unit damage.
    if (this.winner) return 0;
    if (!target.alive || target.invulnerableTimer > 0 || target.invisibleTimer > 0 || !this.isStructureVulnerable(target) || !(amount > 0)) return 0;
    const structure = target.type === 'tower' || target.type === 'core';
    const baseAmount = amount;
    if (source) {
      if (!structure && source.heroId === 'assassin') {
        const v = HERO_BY_ID.get('assassin').passive.values;
        if (target.hp < target.maxHp * v.threshold) amount *= 1 + v.bonus;
        if (target.type === 'monster') amount *= 1 + v.monsterBonus;
      }
      if (!structure && source.items?.includes('starfall_blade') && target.hp / target.maxHp < .5) amount *= 1.15;
      // GAP-257: orig-ref/index.html Bo @1896516: team timer AND personal star_blessing.
      if (source.type === 'hero' && source.alive && source._starBlessed && this._blessing[source.team] > this.time) amount *= 1.15;
    }
    if (structure) {
      const accompanied = this._near(target.x, target.y, 10).some(e => e.type === 'minion' && e.team !== target.team && e.team !== 'neutral');
      if (!accompanied) amount *= PACING.unaccompaniedMult;
      if (this.time > PACING.structureRampStart) amount *= 1 + (this.time - PACING.structureRampStart) / 60 * PACING.structureRampPerMin;
    }
    if (target.reductionTimer > 0) amount *= Math.max(.2, 1 - target.reduction);
    // GAP-413 (orig-ref/index.html modifyBasicAttack @1934951): apply common
    // modifiers to both components, then their own resistance before one settlement.
    const magic = !structure && bonusMagic > 0
      ? bonusMagic * (amount / baseAmount) * 600 / (600 + Math.max(0, target.mr * (1 - (source?.magicPen || 0)))) : 0;
    if (dtype !== 'true') {
      const resist = dtype === 'magic' ? target.mr : target.armor, pen = source ? (dtype === 'magic' ? source.magicPen || 0 : source.armorPen || 0) : 0;
      amount *= 600 / (600 + Math.max(0, resist * (1 - pen)));
    }
    amount += magic;
    if (target._shields?.length) this._syncShield(target);
    const prevShield = target.shield;
    const shield = Math.min(target.shield, amount);
    if (target._shields?.length) {
      let remaining = shield;
      target._shields.sort((a, b) => a.until - b.until);
      for (const pool of target._shields) {
        const used = Math.min(pool.amount, remaining);
        pool.amount -= used; remaining -= used;
        if (remaining <= 0) break;
      }
      this._syncShield(target);
    } else target.shield -= shield;
    if (prevShield > 0 && target.shield <= 0 && target.heroId === 'tank') {
      this._effect('ring', target, { team: target.team, color: '#ffc44e', radius: 2.2, life: .45, vfx: 'tank_shield_break', heroId: 'tank', unitId: target.id });
    }
    const hpDamage = Math.min(target.hp, Math.max(0, amount - shield)); target.hp = Math.max(0, target.hp - (amount - shield));
    // GAP-544: receive audio uses actual HP lost, not shield loss or overkill.
    if (target === this.player && hpDamage / target.maxHp >= .008) this._recordPlayerHealth('hurt', hpDamage, target.maxHp);
    // Track actual HP lost after mitigation, shields and the overkill cap.
    if (target.type === 'hero') {
      target.damageTaken += hpDamage;
      if (source?.type === 'hero') source.heroDamage += hpDamage;
    } else if (structure && source?.type === 'hero') source.structureDamage += hpDamage;
    const skillHit = reason === 'skill' && source?.type === 'hero';
    if (skillHit || (reason === 'attack' && source && (critical || target.isPlayer))) {
      const kind = skillHit ? 'skill' : source.type === 'tower' ? 'tower' : 'basic';
      this.hitShakes.push({ x: target.x, y: target.y, kind, critical: kind === 'basic' && critical, sourceId: source.id, targetId: target.id });
    }
    // GAP-070 (NW @1888290): keep hero reward attribution separate from the aggro attacker.
    if (target.type === 'monster') {
      const lastHero = source?.type === 'hero' ? source : this.getEntity(target._lastAttackerId);
      if (lastHero?.type === 'hero') target._lastHeroAttackerId = lastHero.id;
    }
    target.lastHitTime = this.time; target._lastAttackerId = source?.id;
    if (target.type === 'hero') {
      this._cancelRecall(target);
      if (reason !== 'fountain') target._lastCombat = this.time;
      // Hero/structure combat ignores farming; keep the broader AI timer separate.
      // GAP-414: regen_ooc @1934951 also checks this combat clock and lastHitTime.
      if (source?.type === 'hero' || source?.type === 'tower' || source?.type === 'core') {
        target._restore = null;
        target._lastSupportCombat = this.time;
        if (source.type === 'hero') source._lastSupportCombat = this.time;
      }
      // orig-ref/index.html @1897395: every hostile attacker can draw minion aggro.
      if (source && source.team !== target.team) {
        source._hitHeroAt = this.time;
        source._hitHeroTeam = target.team;
      }
      if (source?.type === 'hero') target._damagers.set(source.id, this.time);
    }
    if (target.type === 'monster' && source?.alive && source.team !== 'neutral') this._wakeCamp(target, source);
    if (source?.type === 'hero') source._lastCombat = this.time;
    if (basicSeq !== undefined) this._recordCoopBasic?.('hit', source, target, basicSeq);
    const hitType = critical ? 'crit' : dtype === 'magic' ? 'magic' : 'physical';
    const dirAngle = source ? Math.atan2(target.y - source.y, target.x - source.x) : 0;
    this._effect('hit', target, { life: critical ? .26 : .2, color: critical ? '#ffcf5c' : dtype === 'magic' ? '#8cc4ff' : '#ffb866', radius: critical ? 1.15 : .75, hitType, dtype, critical, dirAngle, sourceId: source?.id ?? null, targetId: target.id, heroId: source?.heroId || null, isHeroTarget: target.type === 'hero' || target.type === 'monster', ...(basicSeq === undefined ? {} : { atkSeq: basicSeq }) });
    if ((source?.isPlayer || target.isPlayer) && amount >= 1) this._effect('text', target, { life: .75, text: String(Math.round(amount)), amount: Math.round(amount), color: target.isPlayer ? '#ff9c9c' : critical ? '#ffd866' : dtype === 'magic' ? '#8cc4ff' : '#ffb866', radius: .1, critical, dtype, sourceId: source?.id ?? null, targetId: target.id, createdAt: this.time, ...(basicSeq === undefined ? {} : { atkSeq: basicSeq }) });
    if (reason === 'attack' && source && !reflected) {
      // GAP-415: orig-ref/index.html thorns/cripple_aura exclude structure attackers.
      if (source.type !== 'tower' && source.type !== 'core') {
        if (target.items?.includes('guardian_plate') && !this._isEpicMonster(source)) { source._crippledUntil = this.time + 2; }
        // GAP-525: orig-ref/index.html thorns onDamageTaken @1935033 uses actual damage taken.
        if (target.items?.includes('thorn_mail')) this._damage(target, source, (shield + hpDamage) * .18, 'magic', 'reflect', true);
      }
      // GAP-524: orig-ref/index.html Bo @1896146: absorbed shield + capped HP loss;
      // reflection may already have killed the attacker.
      if (source.alive && source.lifesteal > 0 && !structure) this._heal(source, (shield + hpDamage) * source.lifesteal);
    }
    if (target.type === 'hero' && target.alive && target.hp > 0 && target.hp / target.maxHp < .35 && target.items.includes('starweave_cloak') && this.time >= target._shieldProcAt) {
      this._addShield(target, 'starweave', 600 + target.level * 60, 4); target._shieldProcAt = this.time + 60;
    }
    if (target.hp <= 0) this._kill(target, source);
    else if (!structure && reason === 'skill' && source?.heroId === 'mage') this._markResonance(source, target);
    return hpDamage;
  }
  _addShield(h, key, amount, duration) {
    h._shields ||= [];
    h._shields = h._shields.filter(pool => pool.key !== key);
    h._shields.push({ key, amount, until: this.time + duration });
    this._syncShield(h);
  }
  _syncShield(h) {
    h._shields = h._shields.filter(pool => pool.amount > 0 && pool.until > this.time);
    h.shield = h._shields.reduce((sum, pool) => sum + pool.amount, 0);
    h.shieldTimer = h._shields.length ? Math.max(...h._shields.map(pool => pool.until)) - this.time : 0;
  }
  _earnGold(h, amount, reason = null, pos = null) {
    const value = Math.round(amount); if (!(value > 0)) return;
    h.gold += value; h.goldEarned += value;
    if (value > 0 && reason) {
      this._event('gold', '', h.team, { unitId: h.id, amount: value, reason, x: pos?.x ?? h.x, y: pos?.y ?? h.y, isPlayer: !!h.isPlayer });
      if (h.isPlayer) this._effect('text', pos ?? h, { team: h.team, life: .9, text: '+' + value, amount: value, color: '#ffd866', radius: .1, critical: false, dtype: 'gold', sourceId: null, targetId: h.id, createdAt: this.time });
    }
  }
  _gainXp(h, amount) {
    if (h.level >= 15 || amount <= 0) return;
    h.xp += amount;
    while (h.level < 15 && h.xp >= h.xpToNext) {
      h.xp -= h.xpToNext; h.level++; h.xpToNext = h.level >= 15 ? 0 : 160 + 60 * (h.level - 1);
      this._recalculate(h); if (h.alive) { h.hp += (h.maxHp - h.hp) * .2; h.mp += (h.maxMp - h.mp) * .2; } h.skillLevels = skillRanks(h.level);
      this._effect('ring', h, { radius: 2.4, life: .7, color: '#fff2a8' });
      this._event('level', `等级提升 · Lv.${h.level}${h.level === 4 ? ' · 大招解锁' : ''}`, h.team, { unitId: h.id, level: h.level, isPlayer: !!h.isPlayer });
    }
    if (h.level >= 15) h.xp = 0;
  }
  _kill(target, source) {
    target.alive = false; target.hp = 0; target._deadAt = this.time; target.shield = 0; target._shields = []; this._stop(target);
    if (target._basicWindup || target._minionWindup) this._cancelBasicWindup(target);
    target._marks?.clear();
    target._shieldSlowUntil = 0;
    // GAP-476: orig-ref/index.html nj @1898464, minion dead animDur=1.5.
    // Extend the independent death FX; the renderer's body fade is unchanged.
    this._effect('death', target, { life: target.type === 'minion' ? 1.5 : 1, radius: target.radius * 3, color: target.team === 'blue' ? '#86bdff' : target.team === 'red' ? '#ff9d98' : '#dcd094' });
    if (target.type === 'hero') {
      target._starBlessed = false; // GAP-257: death removes the personal status, not the team timer.
      // GAP-255 (orig-ref/index.html dj @1898612): clear buffs at death, not respawn.
      this._syncHaste(target, []);
      const hadFrost = target._frostUntil > 0;
      target._frostUntil = target._burnUntil = 0;
      if (hadFrost) this._recalculate(target);
      if (target._dash) this._finishDash(target, 'interrupted');
      target._dash = null;
      if (target._roll) this._finishRoll(target, 'interrupted');
      target._leap = null;
      target._passiveHits = target._empoweredUntil = 0;
      if (target.heroId === 'assassin') this.effects = this.effects.filter(fx => !(fx.shadow && fx.followId === target.id));
      if (target.heroId === 'marksman') {
        target._roll = null;
        target._passiveStacks = target._passiveUntil = target._critUntil = 0;
      }
      target.deaths++; target.recallTimer = 0; target._restore = null; target.targetId = null; target._attackOrder = false; target._campId = null;
      target.respawnTimer = Math.min(PACING.respawnMax, PACING.respawnBase + target.level * PACING.respawnPerLevel + Math.max(0, this.time - PACING.respawnLateStart) / PACING.respawnLateDivisor);
      let killer = source?.type === 'hero' && source.team !== target.team ? source : null;
      if (!killer) { let recent = -Infinity; for (const [id, at] of target._damagers) if (this.time - at <= 10 && at >= recent) { const h = this.getEntity(id); if (h && h.team !== target.team) { killer = h; recent = at; } } }
      const assists = [];
      for (const [id, at] of target._damagers) { const h = this.getEntity(id); if (h && h !== killer && h.team !== target.team && this.time - at <= 10) assists.push(h); }
      let bounty = 0, first = false;
      if (killer) {
        bounty = clamp(220 + 60 * target._streak - 40 * target._deathStreak, 110, 520);
        first = !this._firstBlood; if (first) { this._firstBlood = true; bounty += 100; }
        killer.kills++; killer._streak++; killer._deathStreak = 0; this.score[killer.team]++; this._earnGold(killer, bounty, 'kill', target);
        // GAP-470: orig-ref/index.html wW @1881695 caps the internal count as well.
        killer._multiKill = this.time - killer._lastKill <= 10 ? Math.min(5, killer._multiKill + 1) : 1; killer._lastKill = this.time;
        for (const h of assists) { h.assists++; h._deathStreak = 0; this._earnGold(h, bounty * .8 / assists.length, 'assist', target); }
      }
      // GAP-385: orig-ref/index.html wW @1881880: assists join the XP pool independently of killer.
      const xpHeroes = [...new Set([...(killer ? [killer] : []), ...assists, ...this._near(target.x, target.y, 12).filter(h => h.type === 'hero' && h.alive && (killer ? h.team === killer.team : h.team !== target.team))])];
      for (const h of xpHeroes) this._gainXp(h, (140 + 28 * target.level) * XP_SHARES[Math.min(5, xpHeroes.length) - 1]);
      if (killer) {
        for (const h of [killer, ...assists]) if (h.heroId === 'assassin') {
          h.cooldowns[0] = h.cooldowns[1] = 0;
          if (h.alive) {
            this._heal(h, h.maxHp * HERO_BY_ID.get('assassin').passive.values.healHpRatio);
            const shadow = this.effects.find(fx => fx.shadow && fx.followId === h.id);
            if (shadow) shadow.life = shadow.maxLife;
            else this._effect('heal', h, { followId: h.id, shadow: true, life: 3, color: h.color });
          }
        }
        const prefix = first ? '首杀 · ' : killer._multiKill >= 2 ? `${['', '', '双杀', '三杀', '四杀', '五杀'][Math.min(5, killer._multiKill)]} · ` : '';
        this._event('kill', `${prefix}${killer.name} 击败 ${target.name}`, killer.team, { killerId: killer.id, victimId: target.id, bounty, firstBlood: first, assists: assists.map(h => h.id) });
        const key = first ? 'first_blood' : MULTI_KILL_KEYS[Math.min(5, killer._multiKill)]
          ?? (target._streak >= 3 ? 'shutdown' : STREAK_KEYS[killer._streak]);
        if (key) {
          const text = key === 'shutdown' ? `${killer.name} 终结了 ${target.name} 的连杀` : `${killer.name} · ${ANNOUNCE_LABELS[key]}`;
          this._event('announce', text, killer.team, { key });
        }
      } else this._event('kill', `${target.name} 阵亡`, OTHER[target.team], { victimId: target.id, assists: [] });
      if (!this.entities.some(unit => unit.type === 'hero' && unit.team === target.team && unit.alive)) {
        this._event('announce', '团灭', OTHER[target.team], { key: 'ace' });
      }
      target._streak = 0; target._deathStreak++; target._damagers.clear();
    } else if (target.type === 'minion') {
      // GAP-386 (orig-ref/index.html MW @1883400): no friendly last-hit credit.
      const def = MINIONS[target.variant], killer = source?.type === 'hero' && source.team !== target.team ? source : null;
      if (killer) { killer.cs++; this._earnGold(killer, def.gold, 'lastHit', target); }
      const recipients = this._near(target.x, target.y, 12).filter(h => h.type === 'hero' && h.alive && h.team !== target.team && h.team !== 'neutral');
      if (killer && !recipients.includes(killer)) recipients.push(killer);
      for (const h of recipients) { if (h !== killer) this._earnGold(h, def.gold * .35, 'share', target); this._gainXp(h, def.xp * XP_SHARES[Math.min(5, recipients.length) - 1]); }
    } else if (target.type === 'tower') {
      const team = OTHER[target.team], rewards = [120, 140, 160][target.tier - 1];
      for (const h of this.entities) if (h.type === 'hero' && h.team === team) this._earnGold(h, rewards + (h === source ? 100 : 0), 'tower', target);
      // GAP-401 (orig-ref/index.html qW @1894666): team identifies the fallen tower.
      this._event('towerDestroyed', '', target.team, { unitId: target.id, lane: target.lane, tier: target.tier, pos: { x: target.x, y: target.y }, x: target.x, y: target.y });
      this._event('tower', `${team === 'blue' ? '我方' : '敌方'}摧毁${target.name}`, team, { lane: target.lane, tier: target.tier });
      this._event('announce', '摧毁防御塔', team, {
        key: 'tower_destroyed', killerId: source?.type === 'hero' ? source.id : null,
        lane: target.lane, tier: target.tier, towerName: target.name
      });
      for (const e of this.entities) if (e.type === 'tower' || e.type === 'core') e.protected = !this.isStructureVulnerable(e);
    } else if (target.type === 'core') {
      this.winner = OTHER[target.team];
      // GAP-403 (orig-ref/index.html XW @1895233): record the frozen finish time.
      this.endTime = this.time;
      this._event('gameOver', '', this.winner, { winner: this.winner });
      const key = this.winner === 'blue' ? 'victory' : 'defeat';
      const text = key === 'victory' ? '胜利 · 敌方水晶已摧毁' : '失败 · 我方水晶已摧毁';
      this._event('victory', text, this.winner);
      this._event('announce', text, this.winner, { key });
      for (const e of this.entities) this._stop(e);
    } else if (target.type === 'monster') {
      const camp = this._camps.find(c => c.id === target.campId);
      if (camp) { camp.members = camp.members.filter(id => id !== target.id); if (!camp.members.length) camp.spawnAt = this.time + camp.respawn; }
      // GAP-077 (orig-ref Jk): cancel queued breath damage and its telegraph on death.
      if (target.variant === 'abyss_drake') {
        target._breathUntil = 0;
        this._pending = this._pending.filter(job => job.kind !== 'breath' || job.sourceId !== target.id);
        this.effects = this.effects.filter(fx => !(fx.cone && fx.sourceId === target.id));
      }
      // GAP-070/071 (NW @1888290): the direct hero, or the last hero attacker, gets credit.
      const lastAttacker = this.getEntity(target._lastHeroAttackerId ?? target._lastAttackerId);
      const killer = source?.type === 'hero' ? source : lastAttacker?.type === 'hero' ? lastAttacker : null;
      if (killer) {
        killer.cs++;
        const def = MONSTERS[target.variant];
        this._earnGold(killer, def.gold, 'monster', target);
        const recipients = this._near(target.x, target.y, 12).filter(h => h.type === 'hero' && h.alive && h.team === killer.team && h !== killer);
        recipients.push(killer);
        const xp = def.xp * XP_SHARES[Math.min(recipients.length, XP_SHARES.length) - 1];
        for (const h of recipients) this._gainXp(h, xp);
        // GAP-072 (NW @1888290): dead heroes retain gold/XP, but cannot receive buffs.
        // GAP-395: NW buff_gain; use the existing VFX consumer's key form.
        // Keep one legacy text event, with exact recipient and award position.
        if (killer.alive && target.variant === 'frost_golem') { killer._frostUntil = this.time + 70; this._recalculate(killer); this._event('buff', `${killer.name} 获得蓝色增益`, killer.team, { key: 'buff_gain', buffType: 'blue', unitId: killer.id, x: killer.x, y: killer.y, pos: { x: killer.x, y: killer.y }, duration: 70 }); }
        if (killer.alive && target.variant === 'ember_golem') { killer._burnUntil = this.time + 70; this._event('buff', `${killer.name} 获得红色增益`, killer.team, { key: 'buff_gain', buffType: 'red', unitId: killer.id, x: killer.x, y: killer.y, pos: { x: killer.x, y: killer.y }, duration: 70 }); }
        if (target.variant === 'abyss_drake' || target.variant === 'star_colossus') {
          for (const h of this.entities) if (h.type === 'hero' && h.team === killer.team) { this._earnGold(h, target.variant === 'abyss_drake' ? 90 : 120, 'epic'); if (target.variant === 'abyss_drake') this._gainXp(h, 160); }
          if (target.variant === 'star_colossus') {
            this._blessing[killer.team] = this.time + 80;
            this._applyBlessing(killer.team, true);
          }
          this._event('monster', `${killer.team === 'blue' ? '我方' : '敌方'}击败${target.name}`, killer.team);
          this._event('announce', `${killer.team === 'blue' ? '我方击败' : '敌方夺得'}${def.name}`, killer.team, {
            key: 'epic_slain', killerId: killer.id, monsterName: def.name, variant: target.variant
          });
        }
      }
    }
  }

  // GAP-477/478/482: orig-ref/index.html Gm @1902269: Bm still faces
  // an in-range target when sj refuses a new attack (cooldown/windup/disarm).
  _faceNonHeroAttack(source, target) {
    if (source.type === 'hero' || !source.alive || source.stunTimer > 0 ||
        source._castingUntil > this.time || !this._validTarget(source, target) ||
        distance(source, target) > source.range + target.radius) return;
    source.facing = Math.atan2(target.y - source.y, target.x - source.x);
  }
  _basicAttack(source, target) {
    const windupKey = source.type === 'minion' ? '_minionWindup' : '_basicWindup';
    if (!source.alive || source[windupKey]) return false;
    if (source.type === 'hero' && (source._dash || source._roll || source._leap)) return false;
    if (source.attackTimer > 0 || source.stunTimer > 0 || source._castingUntil > this.time || source._disarmUntil > this.time + 1e-8 || !this._validTarget(source, target)) return false;
    // GAP-106: orig-ref/index.html yy @1899088. Structure start range is
    // strict; the independent KW=2 windup allowance remains in _advanceBasicWindup.
    const startTolerance = source.type === 'tower' || source.type === 'core' ? 0 : .12;
    if (distance(source, target) > source.range + target.radius + startTolerance) return false;
    let attackSpeed = source.attackSpeed;
    if (source.attackBuffTimer > 0) attackSpeed *= 1 + source.attackBuff;
    if (source._crippledUntil > this.time) attackSpeed *= .8;
    if (source.heroId === 'marksman' && source._passiveUntil > this.time) {
      const def = HERO_BY_ID.get('marksman');
      const base = def.stats.attackSpeed * (1 + def.growth.attackSpeedPct * (source.level - 1));
      attackSpeed += base * source._passiveStacks * def.passive.values.asPerStack;
    }
    source.attackTimer = 1 / Math.min(2.5, Math.max(.1, attackSpeed)); source.attackFlash = .24;
    source.facing = Math.atan2(target.y - source.y, target.x - source.x);
    if (source.type === 'hero') this._cancelRecall(source);
    else source._revealedUntil = this.time + 1.5;
    // GAP-044/062/104/521: orig-ref/index.html ij @1899475, ZV @1869481,
    // tW @1870944, QV @1870181 / JV @1870573, hero windups @44631/@46780/@48873/@51014/@53169.
    // Keep the existing minion state key for save/test compatibility; heroes reveal on release.
    const structure = source.type === 'tower' || source.type === 'core';
    const windupRatio = source.type === 'hero'
      ? (HERO_BY_ID.get(source.heroId)?.attackWindup ?? .3)
      : (structure ? .3 : .35);
    const windup = source[windupKey] = { at: this.time + Math.min(source.attackTimer, .7) * windupRatio, targetId: target.id };
    if (!structure && this._recordCoopBasic) windup.atkSeq = this._recordCoopBasic('start', source, target, windup.at);
    if (!structure && source.type !== 'hero') this._stop(source);
    return true;
  }
  _cancelBasicWindup(e) {
    // GAP-250/062/105/521: orig-ref/index.html Ga @1899088: cancel and reset atkCd.
    const key = e.type === 'minion' ? '_minionWindup' : '_basicWindup';
    if (e[key]) {
      e.attackFlash = 0;
      if (e[key].atkSeq !== undefined) this._recordCoopBasic?.('cancel', e, this.getEntity(e[key].targetId), e[key].atkSeq);
    }
    e[key] = null;
    e.attackTimer = 0;
  }
  _advanceBasicWindup(e) {
    const minion = e.type === 'minion', structure = e.type === 'tower' || e.type === 'core';
    const key = minion ? '_minionWindup' : '_basicWindup';
    const windup = e[key];
    if (!windup) return false;
    const locked = this.getEntity(windup.targetId);
    // GAP-250/062/105/521: orig-ref/index.html ij @1899475, $m/yy @1899088,
    // Ga @1899204: windup has KW=2 tolerance; structures are control-immune.
    const controlled = !structure && (e.stunTimer > 0 || e._castingUntil > this.time || e._disarmUntil > this.time + 1e-8 ||
      (e.type === 'hero' && (e._dash || e._roll || e._leap)));
    if (!e.alive || controlled || !this._validTarget(e, locked) ||
        distance(e, locked) > e.range + locked.radius + 2 + 1e-8) {
      this._cancelBasicWindup(e);
      if (structure) { e.targetId = null; e._think = 0; }
      return false;
    }
    this._faceNonHeroAttack(e, locked);
    if (!structure) this._stop(e);
    if (this.time + 1e-8 >= windup.at) {
      e[key] = null;
      // Preserve the authored release deadline for projectile flight timing.
      this._releaseBasic(e, locked, windup.at, windup.atkSeq);
    }
    return true;
  }
  _releaseBasic(source, target, launchAt = this.time, atkSeq) {
    source.facing = Math.atan2(target.y - source.y, target.x - source.x);
    if (atkSeq !== undefined) this._recordCoopBasic?.('release', source, target, atkSeq);
    const basicFx = atkSeq === undefined ? null : { atkSeq, targetId: target.id, sourceId: source.id };
    source._revealedUntil = this.time + 1.5;
    const ranged = source.range > 3;
    const liveHeroProjectile = ranged && source.type === 'hero';
    // GAP-522: orig-ref/index.html aj/sS/rj @1900865 resolves ranged hero
    // attack stats and crit at impact, not when the projectile is released.
    // The immutable hero damage type is also the audio impact matching key.
    // Keep it on the job without snapshotting damage or the crit result.
    const dtype = HERO_BY_ID.get(source.heroId)?.damageType || 'physical';
    let raw, critical;
    if (!liveHeroProjectile) {
      raw = source.ad; critical = false;
      const structure = target.type === 'tower' || target.type === 'core';
      if (source.type === 'minion' && structure) raw *= MINIONS[source.variant].towerMult;
      if ((source.type === 'tower' || source.type === 'core') && target.type === 'minion') raw *= 1.4;
      if (source.type === 'hero' && source.heroId !== 'marksman') {
        critical = !structure && (source._critUntil > this.time || (source.critChance > 0 && this.random() < source.critChance));
        if (critical) raw *= source.critDamage;
        source._critUntil = 0;
      }
    }
    if (ranged) {
      const speed = source.type === 'hero' ? HERO_BY_ID.get(source.heroId).projectileSpeed || 24 : source.type === 'tower' || source.type === 'core' ? 26 : source.type === 'minion' && source.variant === 'siege' ? 14 : 18;
      const travel = Math.max(.05, distance(source, target) / speed);
      const tracked = source.type !== 'hero';
      // GAP-251/252/521: keep the launch pair recognized by audio.js playBasicLaunches.
      // 'at' is only an ETA for tracked non-hero shots, never their impact gate.
      const visualTravel = Math.max(1e-6, launchAt + travel - this.time);
      const fx = this._effect('projectile', source, { toX: target.x, toY: target.y, life: visualTravel, color: source.team === 'blue' ? '#91d7ff' : source.team === 'red' ? '#ff9286' : '#e7d2a1', radius: source.type === 'core' ? .4 : .22, ...basicFx });
      const job = { kind: 'basic', at: this.time + fx.maxLife, sourceId: source.id, targetId: target.id };
      if (atkSeq !== undefined) job.atkSeq = atkSeq;
      if (tracked) {
        Object.assign(job, { amount: raw, dtype, critical });
        job.flight = { x: source.x, y: source.y, speed, lastAt: launchAt, source, fx };
      } else job.dtype = dtype; // audio.js tickBattleSounds matches fx.dtype === job.dtype.
      this._pending.push(job);
    } else {
      this._applyBasic(source, target, raw, dtype, critical, atkSeq);
      this._effect('slash', source, { sourceId: source.id, toX: target.x, toY: target.y, facing: source.facing, life: .24, radius: Math.min(2.5, source.range), color: source.color || '#ead4b0', ...basicFx });
    }
    return true;
  }
  _advanceBasicProjectile(job) {
    // GAP-251/252: orig-ref/index.html FW/OW @1890486. Track the current
    // target position; loss of the target or untargetability cancels permanently.
    const p = job.flight, target = this.getEntity(job.targetId);
    const source = this.getEntity(job.sourceId) ?? p.source;
    const finish = () => {
      job.at = this.time; // audio consumes completed/cancelled flights at this frame
      const index = this.effects.indexOf(p.fx);
      if (index >= 0) this.effects.splice(index, 1);
    };
    if (!source || !target?.alive || target._untargetableUntil > this.time + 1e-8) {
      finish();
      return false;
    }
    const dt = Math.max(0, this.time - p.lastAt);
    if (dt <= 0) return true;
    const dx = target.x - p.x, dy = target.y - p.y;
    const d = Math.hypot(dx, dy), step = p.speed * dt;
    if (d <= step + target.radius * .5 + 1e-8) {
      finish();
      this._applyBasic(source, target, job.amount, job.dtype, job.critical, job.atkSeq);
      return false;
    }
    const oldX = p.x, oldY = p.y;
    p.x += dx / d * step;
    p.y += dy / d * step;
    p.lastAt = this.time;
    // Update the audio ETA only while in flight. The existing renderer places
    // the projectile at the midpoint of this segment (life/maxLife = .5).
    job.at = this.time + Math.max(1e-6, (d - step - target.radius * .5) / p.speed);
    Object.assign(p.fx, { x: oldX, y: oldY, toX: 2 * p.x - oldX, toY: 2 * p.y - oldY, life: .1, maxLife: .2 });
    // The original visual deadline can expire while a target flees. Reuse
    // the same effect identity (audio WeakSet), respecting the effect budget
    // and chronological order so fresh hit/launch cues remain a trailing run.
    if (!this.effects.includes(p.fx) && this.effects.length < 400) {
      const next = this.effects.findIndex(fx => fx.id > p.fx.id);
      this.effects.splice(next < 0 ? this.effects.length : next, 0, p.fx);
    }
    return true;
  }
  _applyBasic(source, target, raw, dtype, critical, atkSeq) {
    if (!target.alive || target.team === source.team) return;
    const structure = target.type === 'tower' || target.type === 'core';
    if ((source.type === 'tower' || source.type === 'core') && target.type === 'hero') {
      if (target.invulnerableTimer > 0 || target.invisibleTimer > 0) return;
      const mark = target._towerFocus.get(source.id);
      const stacks = mark && mark.until > this.time ? mark.stacks : 0;
      raw *= 1 + .25 * stacks;
      target._towerFocus.set(source.id, { stacks: Math.min(4, stacks + 1), until: this.time + 3 });
    }
    // GAP-522: both ranged heroes settle from current stats. Explicit legacy
    // damage packets (including non-hero flights) retain their supplied values.
    if (source.heroId === 'marksman' || (source.type === 'hero' && raw === undefined)) {
      if (this.winner || target.invulnerableTimer > 0 || target.invisibleTimer > 0 || !this.isStructureVulnerable(target)) return;
      raw = source.ad;
      dtype ??= HERO_BY_ID.get(source.heroId)?.damageType || 'physical';
      critical = false;
      if (!structure) {
        critical = source._critUntil > this.time || (source.critChance > 0 && this.random() < source.critChance);
        if (critical) raw *= source.critDamage;
        if (source.heroId === 'marksman' && source._passiveStacks >= 5 && source._passiveUntil > this.time) raw += 20 + source.level * 4;
      }
      // Preserve marksman's non-consumption on structures; other heroes
      // consume the generic guaranteed-crit window on a resolved basic.
      if (!structure || source.heroId !== 'marksman') source._critUntil = 0;
    }
    const heavyAxe = !structure && source.heroId === 'fighter' && source._empoweredUntil > this.time
      ? HERO_BY_ID.get('fighter').passive.values : null;
    const shield = !structure && source.heroId === 'tank' ? HERO_BY_ID.get('tank').passive.values : null;
    // Capture the third hit's damage before a last hit can level the attacker or thorns can kill it.
    const shieldDamage = shield && source._passiveHits === shield.hits - 1 ? source.maxHp * shield.hpRatio : 0;
    if (heavyAxe) raw += heavyAxe.damage + source.ad * heavyAxe.adRatio;
    // GAP-419: panyue modifyBasicAttack adds the third-hit magic to the attack packet.
    const bonusMagic = (!structure && source.items?.includes('sunchaser_bow') ? 45 : 0) + shieldDamage;
    this._damage(source, target, raw, dtype, 'attack', false, critical, bonusMagic, atkSeq);
    if (heavyAxe && source.alive) {
      source._empoweredUntil = 0;
      this._heal(source, source.maxHp * heavyAxe.healHpRatio);
      this._effect('heal', source, { life: .4, color: '#86e89e' });
    }
    if (source.heroId === 'marksman' && source.alive) {
      source._passiveStacks = source._passiveUntil > this.time ? Math.min(5, source._passiveStacks + 1) : 1;
      source._passiveUntil = this.time + 3;
    }
    if (shield && source.alive && ++source._passiveHits === shield.hits) {
      source._passiveHits = 0;
      if (target.alive && !this._controlImmune(target) && !(target._spinUntil > this.time)) target._shieldSlowUntil = this.time + shield.slowDur;
      this._effect('ring', target, { radius: 1.6, life: .35, color: '#e3bf75' });
    }
    if (!target.alive) return;
    // GAP-073/074 (orig-ref/index.html @1901377, QW): four half-second ticks, one-second slow.
    if (!structure && source._burnUntil > this.time) {
      // GAP-393: Wn ember slow respects iS slowImmune, but burn still applies.
      if (!this._controlImmune(target) && !(target._spinUntil > this.time)) {
        this._applySlow(target, source, 'red_buff', .15, 1);
      }
      target._burn = { sourceId: source.id, until: this.time + 2, next: this.time + .5, damage: 14 + source.level * 3 };
    }
  }
  _spawnWave() {
    this.wave++; this.nextWave += 30; this._event('wave', `第 ${this.wave} 波小兵出击`, 'neutral');
    if (this.wave === 1) this._event('announce', '小兵出发', 'neutral', { key: 'minions_spawn' });
    const spawn = { top: { x: -52, y: 37 }, mid: { x: -41, y: 41 }, bot: { x: -37, y: 52 } };
    for (const team of TEAMS) for (const lane of ['top', 'mid', 'bot']) {
      const enemyHighGround = this.entities.some(e => e.type === 'tower' && e.team === OTHER[team] && e.lane === lane && e.tier === 3 && e.alive);
      const lineup = ['melee', 'melee'];
      if (!enemyHighGround) {
        lineup.push('super');
        const laneKey = `${team}:${lane}`;
        if (!this._superAnnounced.has(laneKey)) {
          this._superAnnounced.add(laneKey);
          this._event('announce', '超级兵出击', team, { key: 'super_minions', lane });
        }
      }
      lineup.push('ranged');
      if (this.wave % 3 === 0) lineup.push('siege');
      const base = spawn[lane], position = team === 'blue' ? base : { x: base.y, y: base.x };
      lineup.forEach((variant, i) => this._pending.push({ kind: 'spawn', at: this.time + i * .6, team, lane, variant, index: i, x: position.x, y: position.y }));
    }
  }
  _spawnMinion(job) {
    // GAP-249 (orig-ref/index.html zj @1915949 / addUnit @1939999): never truncate a wave by live count.
    const def = MINIONS[job.variant], minutes = this.time / 60, overtime = 1 + Math.max(0, this.time - PACING.minionOvertimeStart) / 60 * PACING.minionOvertimePerMin;
    const baseMaxHp = (def.hp + minutes * def.hpGrowth) * overtime, baseAd = (def.ad + minutes * def.adGrowth) * overtime;
    const blessed = this._blessing[job.team] > this.time, boost = blessed ? 1.4 : 1;
    // orig-ref/index.html GAP-029: the six authored wave slots are lateral lane offsets.
    const N6 = [-.9, .9, 0, -1.7, 1.7, .5];
    const index = Number.isInteger(job.index) && job.index >= 0 ? job.index : null;
    const offset = index === null ? 0 : N6[index % N6.length];
    const lane = MAP.lanes[job.lane] || [];
    const from = lane[job.team === 'blue' ? 0 : lane.length - 1] || job;
    const to = lane[job.team === 'blue' ? 1 : lane.length - 2] || from;
    const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
    // The left-hand perpendicular follows each team's actual direction of travel.
    const nx = length > 1e-8 ? -dy / length : 0;
    const ny = length > 1e-8 ? dx / length : 1;
    const requested = { x: job.x + nx * offset, y: job.y + ny * offset };
    const clearance = Math.min(.72, def.radius);
    const freeAt = (x, y) => {
      if (!terrainFree(x, y, clearance)) return false;
      const candidate = { x, y };
      if (!structuresClear(candidate, candidate, def.radius, this._buildings)) return false;
      for (const other of this.entities) {
        if (!hasBody(other)) continue;
        const contact = (def.radius + other.radius) * BODY_SCALE;
        if ((other.x - x) ** 2 + (other.y - y) ** 2 < contact * contact - 1e-8) return false;
      }
      return true;
    };
    let spawn = requested;
    // orig-ref/index.html GAP-030: nearest free point within the authored 0.8-unit search radius.
    if (!freeAt(requested.x, requested.y)) {
      let nearest = null, nearestSq = Infinity;
      const step = .05, steps = 16;
      for (let gy = -steps; gy <= steps; gy++) for (let gx = -steps; gx <= steps; gx++) {
        const ox = gx * step, oy = gy * step, squared = ox * ox + oy * oy;
        if (squared > .64 + 1e-9 || squared >= nearestSq) continue;
        const x = requested.x + ox, y = requested.y + oy;
        if (!freeAt(x, y)) continue;
        nearest = { x, y }; nearestSq = squared;
      }
      // Preserve the wave if the whole search disk is blocked; normal cases take a free candidate.
      if (nearest) spawn = nearest;
    }
    const e = this._unit('minion', job.team, spawn.x, spawn.y, def.name);
    // GAP-253 (orig-ref/index.html zj @1915949): initial route tangent in team direction.
    if (length > 1e-8) e.facing = Math.atan2(dy, dx);
    Object.assign(e, { lane: job.lane, variant: job.variant, hp: baseMaxHp * boost,
      maxHp: baseMaxHp * boost, ad: baseAd * boost, _baseMaxHp: baseMaxHp, _baseAd: baseAd, _blessed: blessed,
      armor: def.armor, mr: def.armor, range: def.range, speed: def.speed, attackSpeed: def.attackSpeed, radius: def.radius,
      _think: 0, _laneOffset: offset });
    this.entities.push(e);
    // GAP-031: reuse the normal minion acquisition branch at spawn, without firing a free first attack.
    this._buildGrid();
    const attackTimer = e.attackTimer;
    e.attackTimer = Math.max(attackTimer, 1);
    try { this._tickMinion(e, 0); }
    finally { e.attackTimer = attackTimer; }
  }
  _applyBlessing(team, on) {
    for (const e of this.entities) {
      if (e.team !== team) continue;
      if (e.type === 'hero') {
        e._starBlessed = on && e.alive; // GAP-257: personal status is granted to living heroes.
        continue;
      }
      if (e.type !== 'minion' || !e.alive || e._blessed === on) continue;
      if (!Number.isFinite(e._baseMaxHp) || !Number.isFinite(e._baseAd)) continue;
      const oldMaxHp = e.maxHp, boost = on ? 1.4 : 1;
      e.maxHp = e._baseMaxHp * boost;
      e.ad = e._baseAd * boost;
      e.hp = on ? e.hp + (e.maxHp - oldMaxHp) : Math.min(e.hp, e.maxHp);
      e._blessed = on;
    }
  }
  _spawnCamp(camp) {
    const def = MONSTERS[camp.variant], minutes = this.time / 60;
    // GAP-048: mirror the original two-member formation by the camp-center quadrant.
    const quadrantX = camp.x < 0 ? -1 : 1, quadrantY = camp.y < 0 ? -1 : 1;
    const formation = [[-1, -.2], [1, .3]];
    for (let i = 0; i < camp.count; i++) {
      const offset = camp.count > 1 ? (formation[i] || [0, 0]) : [0, 0];
      const x = camp.x + offset[0] * quadrantX, y = camp.y + offset[1] * quadrantY;
      const e = this._unit('monster', 'neutral', x, y, def.name);
      // GAP-078 (orig-ref/index.html tW @1870944): face the map center at birth.
      e.facing = Math.atan2(-y, -x);
      Object.assign(e, { variant: camp.variant, campId: camp.id, hp: def.hp + minutes * def.hpGrowth, maxHp: def.hp + minutes * def.hpGrowth,
        ad: def.ad + minutes * def.adGrowth, armor: def.armor, mr: def.mr, attackSpeed: def.attackSpeed, range: def.range, speed: def.speed,
        // GAP-049: each member returns to its own spawn; leash checks use the shared camp center.
        // orig-ref/index.html zW @1887000: special timing begins in combat, not at spawn.
        radius: def.radius, _home: { x, y }, _campHome: { x: camp.x, y: camp.y }, _aggroAt: -100, _specialAt: -1, _returning: false });
      camp.members.push(e.id); this.entities.push(e);
    }
    // GAP-254 (orig-ref/index.html CW/RW @1884772): one structured event per camp refresh.
    this._event('monsterSpawn', '', 'neutral', { campId: camp.id, monsterType: camp.variant, pos: { x: camp.x, y: camp.y }, x: camp.x, y: camp.y });
    if (camp.variant === 'abyss_drake' || camp.variant === 'star_colossus') {
      this._event('spawn', `${def.name} 已出现在河道`, 'neutral');
      this._event('announce', `${def.name}已刷新`, 'neutral', {
        key: 'epic_spawn', monsterName: def.name, variant: camp.variant
      });
    }
  }
  _processPending() {
    const remaining = [];
    for (const job of this._pending) {
      // Tracked basics must be checked every frame, even before their ETA.
      if (job.kind === 'basic' && job.flight) {
        if (this._advanceBasicProjectile(job)) remaining.push(job);
        continue;
      }
      if (job.at > this.time + 1e-8) { remaining.push(job); continue; }
      if (job.kind === 'spawn') { this._spawnMinion(job); continue; }
      const source = this.getEntity(job.sourceId); if (!source) continue;
      if (job.kind === 'basic') { const target = this.getEntity(job.targetId); if (target?.alive) this._applyBasic(source, target, job.amount, job.dtype, job.critical, job.atkSeq); }
      if (job.kind === 'skill_hit') {
        const target = this.getEntity(job.targetId);
        // GAP-417: BW @1891953 / Bo @1896178: launched line projectiles survive owner death.
        // GAP-013: Wm @1922367 / UG @1788098: fighter's delayed fan is still
        // a windup callback, not a projectile; it requires a living caster.
        if ((job.fan && !source.alive) || !this._canHit(source, target)) continue;
        if (job.line) {
          const { x1, y1, x2, y2, width } = job.line;
          if (segmentDistance(target, { x: x1, y: y1 }, { x: x2, y: y2 }) > width / 2 + target.radius) continue;
        } else if (job.fan) {
          const { facing, range, angle } = job.fan;
          const a = Math.atan2(target.y - source.y, target.x - source.x);
          const delta = Math.atan2(Math.sin(a - facing), Math.cos(a - facing));
          if (Math.abs(delta) > angle / 2 || distance(source, target) > range + target.radius) continue;
        }
        this._skillHit(source, target, job.amount, job.dtype, job.status || {});
      }
      if (job.kind === 'circle') {
        this._circleDamage(source, job, job.radius, job.damage, job.dtype, job.status);
        if (job.vfx === 'mage_s2_burst') this._effect('ring', job, { team: job.team, radius: job.radius, color: '#8cc4ff', life: .55, vfx: 'mage_s2_burst', heroId: 'mage', slot: 1, unitId: source.id });
      }
      if (job.kind === 'tank_ult_land') {
        if (!source.alive) continue;
        const playerWasHit = this._near(job.x, job.y, job.radius + 2).some(e => e.isPlayer && this._canHit(source, e) && distance(e, job) <= job.radius + e.radius);
        this._circleDamage(source, job, job.radius, job.damage, 'physical', { stun: job.knockup });
        this.hitShakes.push({ x: job.x, y: job.y, kind: 'ult', heroId: 'tank', critical: false, sourceId: source.id, targetId: playerWasHit ? this.player.id : source.id });
        // GAP-418: orig-ref/index.html panyue Zo @1925012, sq=.25 / iq=.5.
        this._addZone(source, job, job.radius, job.zoneDur, .25, 0, 'physical', { slow: job.slow, slowDur: .5 }, 'tank', false, 0, { leapTime: job.leapTime, startX: job.startX, startY: job.startY });
      }
      if (job.kind === 'assassin_ult_strike') {
        const target = this.getEntity(job.targetId);
        if (!source.alive || !target?.alive) continue;
        const a = target.facing + Math.PI, o = target.radius + source.radius + .3;
        // GAP-020: orig-ref/index.html @1934233, Xj/hy nearest-free landing.
        const desired = { x: target.x + Math.cos(a) * o, y: target.y + Math.sin(a) * o };
        // Snap around the requested point, not backward along the caster's ray.
        // Use the local walkable search; tower threat is not a physical obstacle.
        const landing = this._nearestWalkable(source, desired, true);
        this._blink(source, desired.x, desired.y, 99, 'assassin_ult_blink', landing);
        source.facing = Math.atan2(target.y - source.y, target.x - source.x);
        this._damage(source, target, job.damage + job.missingRatio * (target.maxHp - target.hp), 'physical', 'skill');
        this.hitShakes.push({ x: target.x, y: target.y, kind: 'ult', heroId: 'assassin', critical: false, sourceId: source.id, targetId: target.id });
        this._effect('slash', target, { team: source.team, radius: 2.5, life: .55, color: '#e8b7ff', facing: source.facing, vfx: 'assassin_ult_strike', heroId: 'assassin', slot: 2, unitId: source.id, startX: job.startX, startY: job.startY, vanish: job.vanish });
      }
      if (job.kind === 'breath') {
        if (!source.alive) continue; // GAP-077: a dead drake cannot resolve a queued hit.
        // GAP-068/069: orig-ref/index.html IW @1885926: heroes and minions, with target-radius angular padding.
        for (const e of this._near(job.x, job.y, 8.5)) if ((e.type === 'hero' || e.type === 'minion') && e.team !== 'neutral' && e.alive) {
          const d = distance(e, job);
          if (d > 7.5 + e.radius) continue;
          const angle = Math.atan2(e.y - job.y, e.x - job.x), delta = Math.atan2(Math.sin(angle - job.facing), Math.cos(angle - job.facing));
          const angularPad = Math.asin(Math.min(1, e.radius / Math.max(d, 1e-8)));
          if (d <= e.radius || Math.abs(delta) <= Math.PI / 6 + angularPad) this._damage(source, e, job.damage, 'magic', 'skill');
        }
      }
    }
    // A drake can die in this loop after an earlier future breath was retained.
    this._pending = remaining.filter(job => job.kind !== 'breath' || this.getEntity(job.sourceId)?.alive);
  }
  _advanceZones() {
    const live = [];
    for (const z of this._zones) {
      if (z.until < this.time - 1e-8) continue;
      const h = this.getEntity(z.sourceId); if (!h || (z.follow && !h.alive)) continue;
      if (z.follow) { z.x = h.x; z.y = h.y; }
      if (z.remaining > 0 && this.time + 1e-8 >= z.next) {
        z.remaining--; z.next += z.interval; z.at = z.next; this._circleDamage(h, z, z.radius, z.amount, z.dtype, z.status);
        const tickIdx = z.tickIdx || 0; z.tickIdx = tickIdx + 1;
        const spinFacing = z.style === 'spin' ? ((h.facing || 0) + tickIdx * 3.6) % (Math.PI * 2) : (h.facing || 0);
        this._effect(z.style === 'spin' ? 'slash' : 'cast', z, { team: z.team, color: h.color, radius: z.radius, life: z.style === 'mage' ? .48 : .35, zone: z.style, heroId: h.heroId, unitId: h.id, followId: z.follow ? h.id : undefined, facing: spinFacing, wave: z.remaining, tickIdx, startX: z.startX, startY: z.startY, vfx: z.style === 'mage' ? 'mage_ult_wave' : z.style === 'arrows' ? 'marksman_ult_wave' : z.style === 'spin' ? 'fighter_ult_tick' : undefined });
      }
      live.push(z);
    }
    this._zones = live;
  }
  _advanceEffects(dt) {
    const live = [];
    for (const e of this.effects) {
      e.life -= dt;
      if (e.followId) { const unit = this.getEntity(e.followId); if (unit) { e.x = unit.x; e.y = unit.y; } }
      if (e.life > 0) live.push(e);
    }
    this.effects = live;
  }
  _timers(e, dt) {
    // Even a control shorter than dt interrupts live charges/rolls/hero windups before timers decay.
    if (e._dash && e.stunTimer > 0) this._finishDash(e, 'interrupted');
    if (e._roll && e.stunTimer > 0) this._interruptRoll(e);
    if (e.type === 'hero' && e._basicWindup && e.stunTimer > 0) this._cancelBasicWindup(e);
    if (e._pendingCast?.type && e.stunTimer > 0) this._clearPendingCast(e);
    for (const key of ['attackTimer', 'attackFlash', 'stunTimer', 'attackBuffTimer', 'reductionTimer', 'invulnerableTimer', 'invisibleTimer']) e[key] = Math.max(0, (e[key] || 0) - dt);
    if (e.hasteTimer > 0 || e.hasteAmount > 0 || e._hastes?.length) {
      const hastes = this._hasteEntries(e);
      for (const haste of hastes) haste.remaining -= dt;
      this._syncHaste(e, hastes.filter(h => h.remaining > 1e-8));
    }
    if (e.slowTimer > 0 || e.slowAmount > 0 || e._slows?.length) {
      const slows = this._slowEntries(e);
      for (const slow of slows) slow.remaining -= dt;
      this._syncSlow(e, slows.filter(s => s.remaining > 1e-8));
    }
    if (e.invulnerableTimer < 1e-8) e.invulnerableTimer = 0;
    if (e._shields?.length) this._syncShield(e);
    else if (e.shieldTimer > 0) { e.shieldTimer -= dt; if (e.shieldTimer <= 0) e.shield = 0; }
    // GAP-073 (orig-ref/index.html @1901377): include the tick at expiry despite float drift.
    const burn = e._burn;
    if (burn) {
      while (e.alive && burn.next <= burn.until + 1e-8 && burn.next <= this.time + 1e-8) {
        burn.next += .5;
        this._damage(this.getEntity(burn.sourceId), e, burn.damage, 'true', 'burn');
      }
      if (!e.alive || burn.next > burn.until + 1e-8 || burn.until < this.time) e._burn = null;
    }
    if (e._marks) for (const [id, mark] of e._marks) if (mark.until <= this.time) e._marks.delete(id);
  }
  _expireFrost(h) {
    // GAP-256 (orig-ref/index.html hj/_o @1905643/@1878530): expire and recalculate once.
    if (h._frostUntil > 0 && h._frostUntil <= this.time + 1e-8) {
      h._frostUntil = 0; this._recalculate(h);
    }
  }
  _tickHero(h, dt) {
    this._expireFrost(h);
    if (this.time >= 10) {
      h._goldFraction += 3.9 * dt;
      const payout = Math.floor(h._goldFraction);
      if (payout > 0) {
        h._goldFraction -= payout;
        this._earnGold(h, payout);
      }
    }
    h.cooldowns = h.cooldowns.map(c => Math.max(0, c - dt)); h.flashCooldown = Math.max(0, h.flashCooldown - dt); h.healCooldown = Math.max(0, h.healCooldown - dt);
    h.recallCooldown = h.recallCooldown <= dt + 1e-8 ? 0 : h.recallCooldown - dt;
    h._buyTimer -= dt; if (h._buyTimer <= 1e-8) { h._buyTimer = .5; this._autoPurchase(h); this._recalculate(h); }
    if (!h.alive) {
      h._pendingCast = null;
      h._starBlessed = false;
      h.respawnTimer = Math.max(0, h.respawnTimer - dt);
      if (h.respawnTimer <= 0) {
        const spawn = h.spawn || MAP.fountains[h.team]; this._teleport(h, spawn.x, spawn.y); h.alive = true; h.hp = h.maxHp; h.mp = h.maxMp;
        h.invulnerableTimer = 2; h.stunTimer = 0; this._syncSlow(h, []); this._syncHaste(h, []); h._retreating = false; h._burn = null;
        // GAP-512: orig-ref/index.html runBots @1940476 / onDead @1833300.
        // A respawn must not inherit the dead hero's pre-death countdown.
        h._think = 0;
        const hadFrost = h._frostUntil > 0; h._frostUntil = h._burnUntil = 0;
        if (hadFrost) this._recalculate(h); // Legacy-save fallback.
        h._starBlessed = this._blessing[h.team] > this.time; // GAP-257: reattach only remaining team blessing.
        h.facing = h.team === 'blue' ? -Math.PI/4 : Math.PI*3/4;
        this._stop(h); h.targetId = null; h._attackOrder = false;
        h._gankId = null; h._anchor = null; h._anchorLane = null; h._senseHp = h.hp; h._dmgRate = 0;
        this._effect('heal', h, { color: '#b1dfff', radius: 2.5, life: .8 });
        if (h.isPlayer) this._event('respawn', '你已复活，返回战场', h.team);
      }
      return;
    }
    if (h._roll && h.stunTimer > 0) this._interruptRoll(h);
    this._runPendingCast(h);
    h.hp = Math.min(h.maxHp, h.hp + (h.hpRegen + (this._blessing[h.team] > this.time ? h.maxHp * .01 : 0)) * dt);
    h.mp = Math.min(h.maxMp, h.mp + (h.manaRegen + (h._frostUntil > this.time ? h.maxMp * .015 : 0)) * dt);
    // GAP-414: orig-ref/index.html regen_ooc @1934951, CV=5.
    // Farming outgoing damage does not interrupt regeneration; incoming hits do.
    if (h.items.includes('undying_heart') && this.time - h._lastSupportCombat >= 5 && this.time - h.lastHitTime >= 5) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * .02 * dt);
    const restore = h._restore;
    if (restore && this.time + 1e-9 >= restore.nextTick) {
      this._heal(h, h.maxHp * .03, restore);
      h.mp = Math.min(h.maxMp, h.mp + h.maxMp * .03);
      restore.nextTick += .5;
      if (--restore.ticksLeft === 0) h._restore = null;
    }
    if (h._dash) return this._tickDash(h, dt);
    if (h._roll) {
      const roll = h._roll, left = distance(h, roll.end), step = roll.speed * dt;
      const travel = Math.min(left, step);
      // GAP-236: moveStraight samples at <= .2 and stops on the first wall;
      // retain body-separation exemption and existing completion/interrupt rules.
      const end = this._dashEnd(h, roll.end.x, roll.end.y, travel, false, navRadius(h.radius)-.05);
      const blocked = distance(h, end) < travel - 1e-8;
      h.x = end.x; h.y = end.y;
      if (blocked || step >= left) this._finishRoll(h, blocked ? 'wall' : 'arrived');
      h.moving = true; return;
    }
    // GAP-528: orig-ref/index.html Cj @1914655 / py @1876082: leap owns hero movement exclusively.
    if (h._leap) { h.moving = true; return; }
    const human = h.isPlayer && !this.options.demo;
    if (human && Math.hypot(this.input.x, this.input.y) > .05) {
      if (h.stunTimer > 0) return;
      if (h._basicWindup) this._cancelBasicWindup(h);
      this._cancelRecall(h); this._stop(h); h._attackOrder = false; h.targetId = null;
      if (h.stunTimer <= 0 && !(h._castingUntil > this.time)) this._directMove(h, this.input.x, this.input.y, dt); return;
    }
    if (h.recallTimer > 0) {
      h.recallTimer = Math.max(0, h.recallTimer - dt);
      if (h.recallTimer <= 1e-8) {
        // GAP-101/102: orig-ref/index.html Bj @1919295 / hy / nearestFree.
        const base = MAP.fountains[h.team], landing = this._nearestFreeLanding(h, base);
        if (landing) this._teleport(h, landing.x, landing.y);
        h.facing = h.team === 'blue' ? Math.PI * .75 : -Math.PI * .25;
        h.recallTimer = 0; this._stop(h);
        this._effect('heal', h, { life: .6, radius: 2.2, color: '#b6e8ff' });
        if (h.isPlayer) this._event('recall', '已回到泉水', h.team);
      }
      return;
    }
    if (h.stunTimer > 0) {
      if (h._basicWindup) this._cancelBasicWindup(h);
      return;
    }
    // GAP-521: orig-ref/index.html $m @1899088: revalidate hero windup before movement and attack execution.
    if (this._advanceBasicWindup(h)) return;
    const target = this.getEntity(h.targetId);
    if (h._attackOrder && this._validTarget(h, target)) {
      if (distance(h, target) <= h.range + target.radius) { this._basicAttack(h, target); if (!h._kite) this._stop(h); }
      // GAP-567: orig-ref/index.html act.attack @1796727 is a persistent attack order.
      // Keep a live chase endpoint, except while an explicit kite path owns movement.
      else if (human || !h._kite || !h.moveTarget) {
        if (!human && h._anchor && target.type !== 'hero') {
          // Keep the lane-order stand-off endpoint from _playLane.
          const reach = (h.range + target.radius - .2) / distance(h, target);
          this._setGoal(h, target.x + (h.x - target.x) * reach, target.y + (h.y - target.y) * reach);
        } else this._setGoal(h, target.x, target.y);
      }
    } else if (h._attackOrder) { h.targetId = null; h._attackOrder = false; }
    this._move(h, dt);
  }
  _runBots(dt) {
    if (this.options.noBots) return;
    const bots = this.entities.filter(h => h.type === 'hero' && h.alive && (!h.isPlayer || this.options.demo));
    // GAP-515: orig-ref/index.html step @1939040, runBots before unit updates.
    // Seeded per-tick direction; separate from the gameplay RNG so scheduling
    // does not itself consume damage, aim or other gameplay random draws.
    let order = (Math.round(this.time * 1e6) ^ this._seed) >>> 0;
    order = Math.imul(order ^ (order >>> 16), 0x45d9f3b);
    order = Math.imul(order ^ (order >>> 16), 0x45d9f3b);
    if ((order ^ (order >>> 16)) >>> 31) bots.reverse();
    for (const h of bots) {
      if (!h.alive || h._leap) continue;
      h._think -= dt;
      if (h._think <= 1e-8) {
        const difficulty = this._botDifficulty(h.team);
        // GAP-514: orig-ref/index.html runBots @1940476: nextThink=now+interval.
        h._think = BOT[difficulty].think;
        // GAP-518: orig-ref/index.html brain.update @1823000, teamTick @1799595.
        // Each side's first due think owns its refresh; observation is per think.
        this._observeBots(h.team);
        if (this.time >= (this._teams[h.team].nextUpdate ?? 0)) this._teamTick(h.team);
        this._thinkHero(h, difficulty);
      }
    }
  }
  _botDifficulty(team) {
    const selected = this.options.difficulty;
    if (selected === 'easy') return team === 'blue' ? 'novice' : 'easy';
    return team === 'blue' && selected === 'hard' ? 'hard' : 'normal';
  }
  _teamTick(onlyTeam) {
    // No-arg manual refresh remains unconditional for tools/tests. _teamAt
    // is its legacy timestamp only; live scheduling never reads it.
    if (onlyTeam === undefined) this._teamAt = this.time + .8;
    const live = this.entities.filter(e => e.alive);
    const destroyed = this._buildings.filter(b => b.type === 'tower' && !b.alive).length;
    for (const team of onlyTeam === undefined ? TEAMS : [onlyTeam]) {
      const brain = this._teams[team], enemy = OTHER[team];
      brain.lastUpdate = this.time;
      brain.nextUpdate = this.time + .8;
      // GAP-516: orig-ref/index.html callFocus @1823141; expire at team refresh only.
      if (brain.focusId != null && brain.focusUntil <= this.time) brain.focusId = null;
      const roster = this.entities.filter(e => e.type === 'hero' && e.team === team);
      const heroes = roster.filter(h => h.alive);
      const foes = live.filter(e => e.type === 'hero' && e.team === enemy);
      // GAP-569: protected enemies still count toward team strength, not visible threats.
      const visibleEnemy = e => e.visibleTo[team] && (e.invulnerableTimer ?? 0) <= 0 &&
        !(e._untargetableUntil > this.time + 1e-8);
      const visible = foes.filter(visibleEnemy);
      const advantage = heroes.length - foes.length;
      brain.aliveAllies = heroes.length; brain.aliveFoes = foes.length;
      if (advantage <= -2) brain.turtle = true;
      else if (advantage >= 0) brain.turtle = false;
      brain.phase = this.time >= 570 || destroyed >= 5 && this.time >= 456 ? 'late' :
        this.time >= 270 || destroyed && this.time >= 189 ? 'mid' : 'lane';
      const names = ['top', 'mid', 'bot'];
      const counts = { top: 0, mid: 0, bot: 0 };
      for (const e of visible) {
        const nearest = names.map(lane => ({ lane, d: laneProjection(e, lane).distance })).sort((a,b) => a.d-b.d)[0];
        if (nearest.d < 10) counts[nearest.lane]++;
      }
      brain.lanes ??= {};
      for (const lane of names) {
        const towers = side => this._buildings.filter(b => b.alive && b.type === 'tower' && b.team === side && b.lane === lane)
          .sort((a,b) => a.tier - b.tier);
        const ownTowers = towers(team), foeTowers = towers(enemy);
        const own = ownTowers[0] || this._buildings.find(b => b.type === 'core' && b.team === team);
        const foe = foeTowers[0] || this._buildings.find(b => b.type === 'core' && b.team === enemy);
        // Lightweight simulation fixtures may omit structures. Never fabricate
        // a lane or dereference an absent core in an otherwise valid bot think.
        if (!own || !foe) continue;
        const wave = live.filter(e => e.type === 'minion' && e.lane === lane);
        const allies = wave.filter(e => e.team === team), enemies = wave.filter(e => e.team === enemy && visibleEnemy(e));
        const allyFront = Math.max(-Infinity, ...allies.map(e => laneProgress(e, lane, team)));
        const enemyFront = Math.min(Infinity, ...enemies.map(e => laneProgress(e, lane, team)));
        const state = brain.lanes[lane] ??= { lane };
        let attackingHeroes = visible.filter(e => distance(e, own) <= 20).length;
        if (attackingHeroes >= 2) {
          state.threatUntil = this.time + 18; state.threatSeen = attackingHeroes;
        } else if (this.time < state.threatUntil) attackingHeroes = Math.max(attackingHeroes, state.threatSeen);
        const threatMinions = enemies.filter(e => distance(e, own) <= 10).length;
        const threat = attackingHeroes * 2 + Math.min(6, threatMinions) * .35 + Number(this.time - own.lastHitTime < 3);
        Object.assign(state, { own, foe, ownP: laneProgress(own, lane, team), foeP: laneProgress(foe, lane, team),
          total: laneProjection(own, lane).total, ownTowers: ownTowers.length, foeTowers: foeTowers.length,
          allyFront, enemyFront, atFoeStruct: allies.some(e => distance(e, foe) <= foe.range),
          foeHeroes: counts[lane], threat, threatMinions, attackingHeroes });
        if (counts[lane] >= 3) { brain.massLane = lane; brain.massAt = this.time; }
      }
      const lanes = Object.values(brain.lanes);
      if (lanes.length !== names.length) continue;
      if (brain.massAt === this.time) for (const l of lanes) if (l.lane !== brain.massLane) l.threatUntil = -1;
      const profile = BOT[this._botDifficulty(team)];
      const front = l => Number.isFinite(l.allyFront) ? l.allyFront - l.total / 2 : 0;
      const score = l => (3 - l.foeTowers) * 1.2 + (1 - l.foe.hp / l.foe.maxHp) * 1.2 +
        (l.lane === 'mid' ? .6 : 0) + front(l)/30 + (l.atFoeStruct ? .8 : 0) +
        (l.lane === (brain.push ?? 'mid') ? 1.2 : 0) - (l.ownTowers ? 0 : .5) +
        (l.lane === brain.massLane && this.time - brain.massAt < 25 ? 3 : 0);
      brain.push = lanes.reduce((a,b) => score(a) >= score(b) ? a : b).lane;
      this._refreshEpic(brain, heroes, visible, advantage, profile);
      if (brain.phase !== 'mid' || brain.turtle || brain.epic) {
        brain.squad = null;
        if (brain.phase === 'lane') brain.squadAt = this.time + 5;
      } else if (brain.squad) {
        if (this.time >= brain.squadUntil || brain.lanes[brain.squad].foeTowers < 3 || brain.lanes.mid.threat >= 3) {
          brain.squad = null; brain.squadAt = this.time + 35 * (1.3 - .5 * profile.teamwork);
        }
      } else if (this.time >= (brain.squadAt || 0)) {
        const sides = lanes.filter(l => l.lane !== 'mid' && l.foeTowers === 3).map(l => ({ lane: l.lane,
          score: (1-l.foe.hp/l.foe.maxHp)*2 + this.random() + front(l)/25 + l.foeHeroes*.3 }));
        if (sides.length) { brain.squad = sides.sort((a,b) => b.score-a.score)[0].lane; brain.squadUntil = this.time + 50; }
        else brain.squadAt = this.time + 10;
      }
      const threats = lanes.sort((a,b) => b.threat-a.threat);
      brain.defend = threats[0].threat ? threats[0].lane : brain.push;
      const assigned = new Set();
      for (const l of threats.filter(l => l.threat >= 1.2)) {
        const breached = l.own.type === 'core' || l.own.tier === 3;
        let count = l.attackingHeroes ? l.attackingHeroes + Number(breached) : Number(l.threatMinions >= 3);
        if (breached && l.attackingHeroes >= 2) count = 5;
        if (brain.phase === 'lane') count = Number(!heroes.some(h => h.lane === l.lane && distance(h,l.own) < 24));
        count -= heroes.filter(h => h.isPlayer && !this.options.demo && distance(h,l.own) < 18).length;
        const bots = heroes.filter(h => (!h.isPlayer || this.options.demo) && !assigned.has(h) &&
          (brain.phase !== 'lane' || h.lane === 'jungle' || h.lane === l.lane) && (breached || distance(h,l.own) <= 70));
        bots.sort((a,b) => distance(a,l.own)-distance(b,l.own));
        for (const h of bots.slice(0, Math.max(0,count))) {
          h._defendLane = l.lane; h._defendUntil = this.time + 6; assigned.add(h);
        }
      }
      // Base assignments cover the roster so a respawn between team ticks has a lane.
      for (const h of roster) {
        // GAP-466: orig-ref/index.html assign @1827600 retains a dead hero's hold.
        if (h.alive && h._defendUntil > this.time && !brain.lanes[h._defendLane].threat) h._defendUntil = 0;
        const home = h.lane === 'jungle' ? 'mid' : h.lane;
        const squad = brain.squad && (h.lane === 'jungle' || h.lane === 'mid');
        const group = brain.phase === 'late' || brain.phase !== 'lane' && advantage >= 2;
        const push = group || squad || h.lane !== 'jungle' && brain.phase === 'mid' && brain.lanes[home].foeTowers < 3;
        h._task = push ? 'push' : h.lane === 'jungle' ? 'jungle' : 'lane';
        h._taskLane = push ? (!group && squad ? brain.squad : brain.push) : home;
        if (push && brain.turtle) { h._task = 'defend'; h._taskLane = brain.defend; }
        if (h._defendUntil > this.time) { h._task = 'defend'; h._taskLane = h._defendLane; }
      }
      if (brain.epic) {
        const camp = this._epicCenter(brain.epic);
        const bots = heroes.filter(h => h._task !== 'defend' && h.hp >= h.maxHp*.5 &&
          distance(h,camp) < (h.isPlayer && !this.options.demo ? 14 : 55));
        bots.sort((a,b) => Number(b.lane === 'jungle') - Number(a.lane === 'jungle') || distance(a,camp)-distance(b,camp));
        if (bots.length < brain.epicNeed) {
          for (const h of bots) { h._task = h.lane === 'jungle' ? 'jungle' : 'lane'; h._taskLane = h.lane === 'jungle' ? 'mid' : h.lane; }
          brain.epic = null; brain.epicAt = this.time + 8;
        }
        else for (const h of bots.slice(0,brain.epicNeed+1)) h._task = 'epic';
      }
    }
  }
  // GAP-570: evaluate and assign around the fixed camp, not the moving attack target.
  _epicCenter(e) {
    return this._camps.find(c => c.id === e.campId) || e;
  }
  _refreshEpic(brain, heroes, foes, advantage, profile) {
    if (brain.epic) {
      if (!brain.epic.alive || brain.turtle || this.time - brain.epicSince > 50) {
        brain.epic = null; brain.epicAt = this.time + 12;
      }
      return;
    }
    if (this.time < 140 || this.time < brain.epicAt || brain.turtle) return;
    brain.epicAt = this.time + 4;
    brain.epicHp ??= new Map();
    for (const e of this.entities) {
      if (!e.alive || !['abyss_drake','star_colossus'].includes(e.variant)) continue;
      const colossus = e.variant === 'star_colossus', need = colossus ? 3 : 2;
      const camp = this._epicCenter(e);
      const allies = heroes.filter(h => h.hp >= h.maxHp*.55 && distance(h,camp) < (h.isPlayer && !this.options.demo ? 14 : 48));
      if (allies.length < need || allies.reduce((s,h) => s+h.level,0) < allies.length*(colossus ? 8 : 5)) continue;
      const contested = e.hp < brain.epicHp.get(e.id)-1 && e.hp < e.maxHp*.9;
      brain.epicHp.set(e.id,e.hp);
      if (contested ? profile.teamwork < .9 || allies.length <= need :
        foes.filter(h => distance(h,camp)<20).length >= allies.length ||
        advantage < 1 && !(brain.phase !== 'lane' && advantage === 0 && this.random() < .25*profile.teamwork)) continue;
      brain.epic = e; brain.epicSince = this.time; brain.epicNeed = need; break;
    }
  }
  _laneAnchor(h, state, mode, sense, profile) {
    const { lane, ownP, foeP, allyFront, enemyFront, foe, total } = state;
    const progress = laneProgress(h, lane, h.team);
    const spacing = h.range >= 4 ? Math.max(2.5, h.range - 2.2) : h.heroId === 'tank' ? 1.6 : 1;
    const staging = clamp(progress, ownP + 2.5, Math.max(ownP + 2.5, total / 2 - 4));
    let anchor = staging;
    if (mode === 'defend') {
      anchor = enemyFront < ownP + 9 ? Math.min(enemyFront-spacing, ownP+3) : ownP-1.5;
      if (state.attackingHeroes >= 3 && sense.close.length + 1 < Math.min(state.attackingHeroes-1, this._teams[h.team].aliveAllies))
        anchor = Math.min(anchor, Math.max(0, ownP-11));
    } else if (allyFront >= ownP - 6) {
      anchor = (Math.abs(enemyFront-allyFront) < 12 ? (allyFront+enemyFront)/2 : allyFront+.5) - spacing;
      if (anchor < progress-3 && enemyFront-progress > 10) anchor = Math.max(anchor, Math.min(progress, staging));
    } else anchor = Math.min(enemyFront-spacing-1.5, staging);
    if (sense.outnumbered && Number.isFinite(enemyFront))
      anchor = Math.min(anchor, enemyFront > ownP+7 ? enemyFront-9.5 : ownP-3);
    for (const e of sense.foes) {
      const enemyP = laneProgress(e,lane,h.team);
      if (laneProjection(e,lane).distance > 9 || enemyP < progress-2) continue;
      const poked = h._poker === e.id && h._pokedUntil > this.time;
      if (sense.adv >= 1.15 && !poked) continue;
      let gap = e.range + e.radius + h.radius + .8;
      if (h._respectUntil > this.time) gap = this._threatReach(e,h,h) + 1;
      if (poked) gap = Math.max(gap,e.range+e.radius+h.radius+2.5);
      anchor = Math.min(anchor,enemyP-gap);
    }
    if (mode === 'lane' && profile.harass < .3) anchor = Math.min(anchor,total/2+3);
    if (mode === 'push' && this._teams[h.team].aliveFoes > 1) {
      const pushers = this.entities.filter(e => e.alive && e.team === h.team && e._task === 'push' && e._taskLane === lane &&
        (!e.isPlayer || this.options.demo || distance(h,e) <= 16));
      if (sense.close.length+1 < Math.min(3,pushers.length)) anchor = Math.min(anchor,foeP-foe.range-9);
    }
    const cover = sense.foeStruct === foe ? this._towerCover(h,foe) : null;
    if (cover ? cover.tankHp <= 450 || foe.targetId === h.id : !state.atFoeStruct) anchor = Math.min(anchor,foeP-foe.range-2);
    anchor = Math.max(ownP-4,anchor);
    // Our first wave starts at the fountain. Wait behind it until it passes the outer tower.
    if (this.wave === 1 && mode === 'lane' && Number.isFinite(allyFront) && allyFront < ownP)
      anchor = Math.min(anchor, allyFront-spacing);
    if (h._anchorLane === lane && Math.abs(anchor-h._anchorP) < 6) anchor = h._anchorP + .35*(anchor-h._anchorP);
    h._anchorLane = lane; h._anchorP = anchor;
    const p = h.team === 'blue' ? anchor : total-anchor;
    const point = lanePoint(lane,p), ahead = lanePoint(lane,p+sign(h.team)*.1);
    const len = distance(point,ahead) || 1;
    h._laneSide ??= (this.random()*2-1)*1.8;
    return { x: point.x-(ahead.y-point.y)*h._laneSide/len, y: point.y+(ahead.x-point.x)*h._laneSide/len };
  }
  // GAP-199: orig-ref/index.html threatReach @1836600. Enemy reach uses the observer's cast memory.
  _threatReach(e,h,observer = e, memory = this._teams[observer.team]?.sight) {
    const gap = { tank: [0,9], fighter: [1,5.5], assassin: [0,6.5] }[e.heroId];
    // Unknown enemy casts are assumed ready, as with _observeBots' initial readyAt [0,0,0].
    const ready = gap && e.skillLevels[gap[0]] && (observer.team === e.team
      ? e.cooldowns[gap[0]] <= 0
      : (memory?.get(e.id)?.readyAt?.[gap[0]] ?? 0) <= this.time);
    return e.range + e.radius + h.radius + .8 + (ready ? gap[1] : 0);
  }
  // 原版 engageDist @1846211：沿用现有技能就绪距离公式；三个调用点共用。
  _engageDist(h, target) {
    return this._threatReach(h,target,h)-h.radius-.8+(h.range >= 4 ? 2.5 : 3.5);
  }
  _towerCover(h, tower) {
    const minions = this._near(tower.x, tower.y, tower.range + 2).filter(e =>
      e.team === h.team && e.type === 'minion' && e.alive && distance(h,e) <= 14 && distance(tower, e) <= tower.range + e.radius);
    const tankHp = minions.reduce((sum, e) => sum + e.hp, 0);
    return { tankers: minions.length, tankHp, unsafe: tankHp < 450 || tower.targetId === h.id };
  }
  _covering(h, point, margin = 0) {
    // GAP-215: orig-ref/index.html enemyStructureCovering @1863894 uses roster order.
    return this._buildings.find(b => b.alive && b.team !== h.team && distance(b, point) <= b.range + margin);
  }
  _observeBots(team) {
    const brain = this._teams[team];
    if (brain.observedAt === this.time) return;
    brain.observedAt = this.time;
    brain.sight ??= new Map();
    // ghost 只用 25 秒内的记忆，readyAt 最长为大招 50*.9=45 秒，超过 60 秒两者均已过期。
    for (const [id,last] of brain.sight) {
      if (this.time - (last.time ?? -Infinity) > 60) brain.sight.delete(id);
    }
    for (const e of this.entities) {
      if (e.type !== 'hero' || e.team === team || !e.alive || !e.visibleTo[team]) continue;
      const last = brain.sight.get(e.id) ?? {};
      last.readyAt ??= [0,0,0];
      last.castStamp ??= [-999,-999,-999];
      delete last.cd;
      for (const [slot,rank] of e.skillLevels.entries()) {
        const castAt = e._castAt?.[slot] ?? -999;
        if (castAt === last.castStamp[slot]) continue;
        last.castStamp[slot] = castAt;
        const age = this.time - castAt;
        if (age >= 0 && age <= .8 && rank > 0) {
          const base = HERO_BY_ID.get(e.heroId).skills[slot].cooldowns[rank-1];
          last.readyAt[slot] = castAt + .9 * base;
        }
      }
      Object.assign(last, { x: e.x, y: e.y, time: this.time });
      brain.sight.set(e.id,last);
    }
  }
  _sense(h, profile) {
    this._observeBots(h.team);
    const near = this._near(h.x,h.y,15);
    const roster = this.entities.filter(e => e.type === 'hero' && e.alive);
    const allies = roster.filter(e => e.team === h.team);
    const visible = roster.filter(e => this._validTarget(h,e));
    const friends = allies.filter(e => e!==h && distance(h,e)<=15);
    // GAP-198: orig-ref/index.html sense @1834276. Keep reaction history across brief occlusion.
    const seen = h._seen ??= new Map();
    // Save v1 and existing callers may supply the former numeric seenSince entries.
    for (const [id,last] of seen) {
      if (typeof last === 'number') seen.set(id,{ seenSince: last, lastSeenAt: h._senseAt ?? this.time });
    }
    for (const e of visible) {
      const last = seen.get(e.id);
      // Compare absolute timestamps to keep the exact .7-second boundary inclusive.
      if (!last || this.time > last.lastSeenAt+.7) seen.set(e.id,{ seenSince: this.time, lastSeenAt: this.time });
      else last.lastSeenAt = this.time;
    }
    const visibleFoes = visible.filter(e => this.time-seen.get(e.id).seenSince+1e-8 >= profile.reaction);
    const foes = visibleFoes.filter(e => distance(h,e)<=15);
    const minions = near.filter(e => e.team === OTHER[h.team] && e.type === 'minion' && e.visibleTo[h.team] && distance(h,e)<=13);
    const alliedMinions = near.filter(e => e.team === h.team && e.type === 'minion' && distance(h,e)<=14);
    const memory = this._teams[h.team].sight;
    const forecast = unit => {
      const enemy = unit.team !== h.team, record = enemy && memory.get(unit.id);
      return { unit, hp: (unit.hp+unit.shield)*(1+(unit.armor+unit.mr)/1200),
        output: botOutput(unit,5,null,record?.readyAt,this.time) };
    };
    const alliedPower = allies.map(forecast), enemyPower = visible.map(forecast);
    const hidden = roster.filter(e => e.team !== h.team && !visible.includes(e));
    const advantageAt = point => {
      const strength = (units,side,wave) => {
        let hp = 0, output = 0, count = 0;
        for (const unit of units) {
          const d = unit.unit === h ? 0 : distance(point,unit.unit);
          const weight = clamp((18-d)/(side === h.team ? 8 : 7),0,1);
          hp += weight*unit.hp; output += weight*unit.output; count += weight;
        }
        if (side !== h.team) {
          let ghosts = 0;
          for (const e of hidden) {
            const last = memory.get(e.id), age = this.time-last?.time;
            if (distance(point,MAP.fountains[side])<42) ghosts += .75*(.5+.5*(profile.awareness || 0));
            else if (age<=25 && distance(last,point)-6.5*age<=12)
              ghosts += (age<3 ? .8 : age<10 ? .5 : .25)*(profile.awareness || 0);
          }
          // GAP-200: orig-ref/index.html ghosts / advantageAt @1836648/@1837238.
          const selfEffectiveHp = (h.hp+h.shield)*(1+(h.armor+h.mr)/1200);
          hp += ghosts*(count ? hp/count : selfEffectiveHp/Math.max(.3,h.hp/h.maxHp));
          output += ghosts*(count ? output/count : h.ad*h.attackSpeed*8);
        }
        // GAP-215: advantageAt @1837238 includes a .5 margin for enemy cover.
        const tower = side === h.team
          ? this._buildings.find(b => b.alive && b.team === side && distance(point,b)<=b.range)
          : this._covering(h, point, .5);
        if (tower) output += 7*tower.ad*tower.attackSpeed;
        for (const e of wave) if (distance(e,point)<=8) output += e.ad*e.attackSpeed*5*(side===h.team ? .35 : .6);
        return hp*output;
      };
      const enemy = strength(enemyPower,OTHER[h.team],minions);
      return enemy<=1 ? 9 : Math.min(9,Math.sqrt(strength(alliedPower,h.team,alliedMinions)/enemy));
    };
    const adv = advantageAt(h);
    const danger = foes.reduce((sum,e) => distance(h,e)<=this._threatReach(e,h,h,memory)+1.5 ?
      sum+botOutput(e,2,h,memory.get(e.id)?.readyAt,this.time) : sum,0) / Math.max(1,h.hp+h.shield);
    if (foes.length && ((danger>=.8 && adv<1.2) || adv<.7)) h._respectUntil = this.time+1.6;
    const poker = foes.find(e => e.targetId === h.id);
    if (poker) { h._poker = poker.id; h._pokedUntil = this.time+1.5; }
    const dt = Math.max(.05,this.time-(h._senseAt ?? this.time));
    h._dmgRate = .55*(h._dmgRate || 0)+.45*Math.max(0,(h._senseHp ?? h.hp)-h.hp)/dt;
    if (h._dmgRate<1) h._dmgRate = 0;
    h._senseHp = h.hp; h._senseAt = this.time;
    let foeStruct = null, foeStructDistance = 22;
    for (const building of this._buildings) {
      if (!building.alive || building.team === h.team) continue;
      const d = distance(h,building);
      if (d < foeStructDistance) { foeStruct = building; foeStructDistance = d; }
    }
    return { foeStruct, foes, visibleFoes, allies, friends, advantageAt, close: friends.filter(e => distance(h,e)<=10),
      adv, danger, minions, alliedMinions, aggro: minions.filter(e => distance(h,e)<=8).length,
      outnumbered: !alliedMinions.length && minions.length>=3 };
  }
  // GAP-202/212: orig-ref t6 @1795406 / S1 @1795043; Dk/Lk follow _damage.
  _estimateDamageFactor(h, target) {
    let factor = target.reductionTimer > 0 ? Math.max(.2, 1 - target.reduction) : 1;
    if (h.heroId === 'assassin' && target.type !== 'tower' && target.type !== 'core') {
      const v = HERO_BY_ID.get('assassin').passive.values;
      if (target.hp < target.maxHp * v.threshold) factor *= 1 + v.bonus;
      if (target.type === 'monster') factor *= 1 + v.monsterBonus;
    }
    return factor;
  }
  _basicDamageEstimate(h, target) {
    const magic = HERO_BY_ID.get(h.heroId).damageType === 'magic';
    const defense = (magic ? target.mr : target.armor) * (1 - (magic ? h.magicPen : h.armorPen));
    return h.ad * (1 + h.critChance * (h.critDamage - 1)) *
      this._estimateDamageFactor(h, target) * 600 / (600 + Math.max(0, defense));
  }
  _killDamageEstimate(h, target) {
    let damage = 2 * this._basicDamageEstimate(h, target), mana = h.mp;
    const factor = this._estimateDamageFactor(h, target);
    for (const [slot, skill] of HERO_BY_ID.get(h.heroId).skills.entries()) {
      const rank = h.skillLevels[slot];
      if (!rank || !skill.values.damage || h.cooldowns[slot] > 0) continue;
      const cost = skill.manaCosts[rank - 1];
      if (mana < cost) continue;
      mana -= cost;
      damage += botSkillDamage(h, slot, target, false, true) * factor;
    }
    return damage;
  }
  // GAP-212: orig-ref fight @1848900 / inMood @1839161 / SV @1831150.
  _flashKillReady(h, target, profile) {
    if (target.hp > this._basicDamageEstimate(h, target) * 1.6) return false;
    if (!(h._flashMoodAt > this.time)) {
      h._flashMoodAt = this.time + 6;
      h._flashMood = profile.flashKill > 0 && this.random() < profile.flashKill;
    }
    return h._flashMood;
  }
  _diveOk(h, target, tower, adv, profile) {
    if (!profile.dive || tower.type === 'core') return false;
    const threeShots = 3 * tower.ad * 1.5 * 600 / (600 + h.armor);
    return (this._killDamageEstimate(h, target) >= (target.hp + target.shield) * 1.15 && h.hp - threeShots > h.maxHp * .3 && adv >= .9) ||
      (this._towerCover(h, tower).tankers >= 2 && adv >= 1.8 && h.hp > h.maxHp * .5);
  }
  // 原版 survive @1841852 / combat @1847694：只选择目标，不提交交战状态。
  _pickCombatTarget(h, sense, profile) {
    const { friends } = sense, style = STYLE[h.heroId], brain = this._teams[h.team];
    if (!sense.foes.length) return;
    const focus = brain.focusId ?? null;
    let best, bestScore = -Infinity;
    for (const target of sense.foes) {
      if (!target.alive) continue;
      const d = distance(h,target);
      let score = 2-d/6 + (1-target.hp/target.maxHp)*2.2;
      if (['mage','marksman'].includes(target.heroId)) score += style.backline;
      if (target.id === focus) {
        // GAP-517: orig-ref/index.html inMood @1839161; SV focus slot = 3s.
        // Only evaluating a live focus candidate starts/refreshes its window.
        // Partial profiles may supply an already-decided mood (GAP-516).
        if (profile.focus !== undefined && !(h._focusAt > this.time)) {
          h._focusAt = this.time + 3;
          h._focusMood = !!profile.focus && this.random() < profile.focus;
        }
        if (h._focusMood) score += 1.5;
      }
      if (target.id === h._fightId && this.time < h._fightUntil+1) score += .8;
      if (target.id === h._forceFight) score += 10;
      if (target.targetId === h.id) score += .4;
      if (h.range >= 4 && d <= h.range+target.radius+.5) score++;
      if (h.heroId === 'tank') score += 1.2*friends.filter(a => ['mage','marksman'].includes(a.heroId) && distance(a,target)<4.5).length;
      if (this._covering(h,target,-.5)) score -= 1.5;
      if (this._killDamageEstimate(h,target) >= target.hp+target.shield) score += 2;
      if (score > bestScore) { best = target; bestScore = score; }
    }
    return best;
  }
  // GAP-201: orig-ref killWindow @1838293. Only the verified slow term is ported;
  // Kp/d6 are not in the supplied excerpt, so preserve the other estimates.
  _killWindow(h, target, close) {
    const structure = this._buildings.filter(b => b.alive && b.team !== h.team)
      .sort((a,b) => distance(a,target)-a.range-distance(b,target)+b.range)[0];
    const escape = Math.max(0,distance(target,structure)-structure.range)/Math.max(1,target.speed);
    const slack = { tank: 1.2, fighter: .7, mage: .8, marksman: .6, assassin: .9 };
    let window = escape+2.2+slack[h.heroId]+Math.max(0,target.stunTimer);
    if (!(target._spinUntil > this.time) && target.slowTimer > 0) window += target.slowTimer * target.slowAmount * 1.5;
    if ([h,...close].some(a => distance(a,structure)<distance(target,structure)-1 && distance(a,target)<10)) window += 2.5;
    return window;
  }
  // 原版 combat @1847694：正式战斗决策在 survive / finish / sustain 之后。
  _combat(h, sense, profile) {
    const { friends } = sense, style = STYLE[h.heroId], brain = this._teams[h.team];
    const best = this._pickCombatTarget(h,sense,profile);
    if (!best) return;
    const focus = brain.focusId ?? null;
    const d = distance(h,best), range = h.range+best.radius;
    const stand = d <= range ? h : { x: best.x+(h.x-best.x)*range/d, y: best.y+(h.y-best.y)*range/d };
    if (distance(stand,MAP.fountains[OTHER[h.team]]) <= MAP.fountainRadius+1.5) return;
    const adv = stand === h || !sense.advantageAt ? sense.adv : sense.advantageAt(stand);
    const close = friends.filter(a => distance(h,a)<=10);
    const shaken = h._shakenUntil > this.time ? 1.25 : 1;
    let threshold = 1.18*style.engage/profile.aggression*shaken;
    if (focus === best.id) threshold *= .85;
    else if (!focus && !style.initiator && close.length >= 2) threshold *= 1.12;
    // 原版 engageDist @1846211：与 survive 的强制反打距离统一。
    const reach = this._engageDist(h,best);
    if (d > reach && !(adv >= threshold*1.2 && d <= 14 && (best.hp < best.maxHp*.5 || close.length))) return;
    const window = this._killWindow(h,best,close);
    const kill = this._killDamageEstimate(h,best) >= best.hp+best.shield;
    const canFinish = (best.hp+best.shield) / Math.max(1,[h,...close].reduce((s,a) => s+botOutput(a,5,best)/5,0)) <= window;
    const hold = h._fightId === best.id && h._fightUntil > this.time && !h._trading;
    const commit = h._forceFight === best.id || canFinish && (adv >= threshold ||
      hold && adv >= Math.max(1,threshold*.85) || kill && adv >= .75 && d <= reach);
    const inRange = d <= range+1;
    // GAP-206: orig-ref/index.html combat @1847694. A recent hit alone needs an active combat window.
    const heroesOnMe = sense.foes.some(e => e.targetId === h.id);
    const inCombat = this.time-h._lastCombat < 5;
    const pressed = heroesOnMe || (inCombat && this.time-h.lastHitTime < 1.2);
    const start = this.time-h._tradeEnd < 3 ? h._tradeStart : this.time;
    const fightBack = pressed && adv >= .95+(this.time-start)*.05;
    const press = adv >= 1.08*shaken && !(h._respectUntil > this.time);
    // 原版 combat @1847694：先写 trading，再执行开打门与塔下掩护门。
    const pokeOrFightBack = !commit && inRange && (press || fightBack);
    h._trading = pokeOrFightBack;
    if (!commit && !pokeOrFightBack) return;
    const cover = this._covering(h,stand,.3);
    if (cover && !this._diveOk(h,best,cover,adv,profile) &&
        !(h.range >= 4 && inRange && !this._covering(h,h,.3))) return;
    if (!commit && !press && fightBack) { h._tradeStart = start; h._tradeEnd = this.time; }
    return best;
  }
  // GAP-207: orig-ref finish @1847569 / sV @1808507, explicit finish-only reach.
  _finish(h, sense, difficulty, dive) {
    if (this.time < (h._nextCastAt || 0) || h._castingUntil > this.time) return false;
    const limits = { tank: [[0,9.4]], fighter: [[0,5.3],[1,6.3]], mage: [[0,12.2]],
      marksman: [[0,13.6]], assassin: [[1,8.4],[2,8.3]] }[h.heroId];
    for (const foe of sense.foes) {
      if (!foe.alive || foe.hp > foe.maxHp*.3) continue;
      const d = distance(h,foe);
      const lethal = limits.filter(([slot,reach]) => {
        if (d > reach || botSkillDamage(h,slot,foe,false,true) < (foe.hp+foe.shield)*1.08) return false;
        return !(h.heroId === 'assassin' && slot === 2) ||
          ((dive || !this._covering(h,foe)) && sense.advantageAt?.(foe) >= .8);
      }).map(([slot]) => slot);
      if (lethal.length && this._aiSkills(h,foe,true,difficulty,sense.adv,lethal,false,true)) return true;
    }
    return false;
  }
  _thinkHero(h, difficulty) {
    // GAP-510: orig-ref/index.html think @1832588 senses before decisions.
    // Busy movement/control keeps its existing action lock, not a frozen brain.
    const actionLocked = h.stunTimer > 0 || h._dash || h._roll || h._leap || h._basicWindup || h.recallTimer > 0;
    if (!actionLocked && h._dodgeDir) this._stop(h);
    const profile = BOT[difficulty], style = STYLE[h.heroId], base = MAP.fountains[h.team];
    const hp = h.hp / h.maxHp, mp = h.mp / h.maxMp;
    const sense = this._sense(h, profile), { foes, adv, danger } = sense;
    // GAP-211/380: orig-ref/index.html idle @1839811 has its own six-unit gate.
    const idleInterrupted = h._dmgRate > 0 || foes.some(e => distance(e, h) < 6);
    if (this.time < h._idleUntil && idleInterrupted) h._idleUntil = 0;
    if (actionLocked) return;
    const tower = sense.foeStruct && distance(h,sense.foeStruct) <= sense.foeStruct.range+.4 ? sense.foeStruct : null;
    const threatened = foes.some(e => distance(e, h) < 12);
    // GAP-204: survive @1841852 separates the attacking hero from the nearest enemy.
    const heroesOnMe = foes.filter(e => e.targetId === h.id).length;
    const underAttack = heroesOnMe > 0 && foes.some(e => distance(e,h) < 9);
    const disengage = () => { h.targetId = null; h._attackOrder = false; };
    h._kite = false; h._anchor = null; h._forceFight = null;
    if (this.time < h._idleUntil) return;
    if (profile.idleRate && !idleInterrupted && !tower) {
      if (this.random()<profile.idleRate*profile.think) {
        h._idleUntil = this.time+profile.idleMin+this.random()*(profile.idleMax-profile.idleMin);
        disengage(); this._stop(h); return;
      }
    }
    if (this._dodgeArea(h, profile)) { disengage(); return; }
    const nearest = sense.foes.reduce((a,b) => !a || distance(h,b) < distance(h,a) ? b : a, null);
    const wasFleeing = h._fleeUntil > this.time;
    // 原版 survive() @1842663：低血量逃跑只看当前威胁、敌塔范围或持续掉血。
    if (!wasFleeing && (hp < style.flee && (threatened || tower || h._dmgRate > 0) ||
        threatened && (adv < .62 || underAttack && adv < .85 || profile.awareness && danger >= 1 && adv < 1.1))) {
      h._fleeUntil = this.time+1.4;
      // 原版 survive() @1842663 / engageDist @1846211：逃跑门按 engageDist 判定近敌。
      if (nearest && adv >= .55 && distance(h,nearest) <= this._engageDist(h,nearest) &&
        !this._covering(h,nearest) && this._killDamageEstimate(h,nearest)>=nearest.hp+nearest.shield) h._forceFight = nearest.id;
    } else if (wasFleeing && threatened && (adv < .62*1.2 || hp < style.flee)) {
      h._fleeUntil = Math.max(h._fleeUntil,this.time+.6);
    }
    // 原版 survive() @1842663：逃跑锁定期内每 think 都重评 forceFight；本地此前只在初次触发时评一次。
    // engageDist 用 _threatReach - h.radius - .8 +（远程 2.5 / 近战 3.5），与 _combat 的 reach 公式一致。
    if (wasFleeing && nearest && adv >= .55 &&
        distance(h,nearest) <= this._engageDist(h,nearest) &&
        !this._covering(h,nearest) && this._killDamageEstimate(h,nearest) >= nearest.hp+nearest.shield) h._forceFight = nearest.id;
    if (h._fleeUntil > this.time && !h._forceFight) {
      disengage(); h._shakenUntil = this.time + 4;
      h._gankId = null;
      let safe = this._safeSpot(h,sense);
      if (distance(safe,h)<4) safe = base;
      if (nearest && distance(h,nearest)<8.5 && (hp<.5*profile.escapeSense || adv<.5 ||
          underAttack && distance(h,nearest)<4.5 && hp<.75) && this._escapeSkill(h,nearest,safe,profile)) return;
      if (nearest && distance(h,nearest)<6.5 && h.flashCooldown<=0 && (hp<.2*profile.escapeSense ||
          hp<.65*profile.escapeSense && adv<.5 && distance(h,nearest)<4.5)) {
        for (const offset of [0,.6,-.6]) {
          const angle = Math.atan2(safe.y-h.y,safe.x-h.x)+offset;
          const p = { x: h.x+5*Math.cos(angle), y: h.y+5*Math.sin(angle) };
          if (terrainFree(p.x,p.y,h.radius) && structuresClear(p,p,h.radius,this._buildings) && !this._covering(h,p)) {
            this._flash(h,p.x,p.y); break;
          }
        }
      }
      this._setGoal(h,safe.x,safe.y);
      return;
    }
    // 原版 survive @1841852 / leaveTower @1842794：塔下只探测合法越塔，不提前提交战斗状态。
    const diveTarget = tower && this._pickCombatTarget(h,sense,profile);
    const dive = diveTarget && distance(tower,diveTarget)<=tower.range+diveTarget.radius && this._diveOk(h,diveTarget,tower,adv,profile);
    let target; // 候选目标不等于正式战斗目标；底部原 _combat 入口必须正常执行。
    if (tower && !dive && this._towerCover(h, tower).unsafe) h._leaveTower = tower;
    const leave = h._leaveTower;
    if (leave?.alive && !dive && this._towerCover(h, leave).unsafe && distance(h, leave) <= leave.range + 3) {
      disengage();
      // 原版 leaveTower @1842794：以英雄当前位置为起点，步长 max(3, 射程+3-距塔)。
      const d = distance(h, leave);
      const away = d || 1, home = distance(h, base) || 1;
      const dx = (h.x - leave.x) / away + .9 * (base.x - h.x) / home;
      const dy = (h.y - leave.y) / away + .9 * (base.y - h.y) / home;
      const scale = Math.max(3, leave.range + 3 - d) / (Math.hypot(dx, dy) || 1);
      this._setGoal(h, h.x + dx * scale, h.y + dy * scale);
      return;
    }
    h._leaveTower = null;
    if (distance(h,MAP.fountains[OTHER[h.team]]) <= MAP.fountainRadius+1.2) {
      disengage(); this._setGoal(h,base.x,base.y); return;
    }
    this._finish(h,sense,difficulty,dive);
    // GAP-463: orig-ref/index.html sustain @1844900 halts only inside radius - .5.
    if (distance(h, base) <= MAP.fountainRadius && (hp < .92 || mp < .8)) {
      disengage();
      if (distance(h, base) <= MAP.fountainRadius - .5) this._stop(h);
      else this._setGoal(h, base.x, base.y);
      return;
    }
    if (hp >= .92 && mp >= .8 && distance(h, base) <= MAP.fountainRadius) h._retreating = false;
    // GAP-213: sustain @1844787, CV=5 @1851433; tower safety only gates casting.
    const inCombat = this.time - h._lastCombat < 5;
    const noNearbyEnemy = !foes.some(e => distance(h,e)<=10);
    const canCancelRecallByHeal = noNearbyEnemy && !inCombat && h.healCooldown <= 0;
    const canUseHeal = canCancelRecallByHeal && !tower;
    if (canUseHeal && !h._restore && hp < .5) this._healAbility(h);
    const needsRecall = hp < style.recall || mp < .12 && hp < .75 || hp < .55 && mp < .2;
    if (needsRecall && (hp < .2 || !h._restore && !canCancelRecallByHeal) && !h._forceFight &&
        !(h._fightUntil > this.time && adv >= 1.3 && hp >= style.flee)) h._retreating = true;
    if (h._retreating) {
      disengage(); h._gankId = null;
      const recall = !foes.some(e => distance(h,e)<=14) && !tower && !h._dmgRate &&
        !sense.minions.some(e => e.targetId === h.id || distance(h,e)<=7);
      if (distance(h,base)>=26 && recall && this._recall(h,2,'#89cfff').ok) return;
      const safe = distance(h,base)<26 ? base : this._safeSpot(h,sense);
      this._setGoal(h,safe.x,safe.y);
      return;
    }
    if (!tower || !target?.alive) target = this._combat(h,sense,profile);
    if (target?.alive) {
      h.targetId = target.id; h._attackOrder = true;
      h._fightUntil = this.time + 1; h._fightId = target.id;
      if (!h._trading && profile.focus) {
        this._teams[h.team].focusId = target.id; this._teams[h.team].focusUntil = this.time+2.5;
      }
      this._aiSkills(h,target,true,difficulty,adv,h._trading ? this._pokeSlots(h) : undefined,!!h._trading);
      const gap = distance(h,target)-h.range-target.radius;
      if (!h._trading && gap>.8 && gap<5 &&
          h.flashCooldown<=0 && !(h._castingUntil > this.time) && this._flashKillReady(h,target,profile)) {
        const k = 5/distance(h,target), p = { x: h.x+(target.x-h.x)*k, y: h.y+(target.y-h.y)*k };
        if (terrainFree(p.x,p.y,h.radius) && structuresClear(p,p,h.radius,this._buildings) && (dive || !this._covering(h,p)))
          this._flash(h,p.x,p.y);
      }
      const melee = sense.foes.filter(e => e.range<4 && distance(h,e)<e.range+2.4)
        .sort((a,b) => distance(h,a)-distance(h,b))[0];
      // GAP-568: orig-ref/index.html attackCooldown @1865093, kite @1849700.
      const attackCooldown = Math.max(0, h.attackTimer, (h._disarmUntil ?? 0) - this.time);
      if (melee && h.range >= 4 && attackCooldown > profile.think*.7 && profile.orbwalk) {
        const d = distance(h,melee) || 1, home = distance(h,base) || 1;
        const dx = (h.x-melee.x)/d + .5*(base.x-h.x)/home, dy = (h.y-melee.y)/d + .5*(base.y-h.y)/home;
        const k = 2/(Math.hypot(dx,dy) || 1), point = { x: h.x+dx*k, y: h.y+dy*k };
        if (terrainFree(point.x,point.y,h.radius) && structuresClear(point,point,h.radius,this._buildings) && !this._covering(h,point)) {
          this._setGoal(h,point.x,point.y); h._kite = true;
        } else { h.targetId = target.id; h._attackOrder = true; this._stop(h); }
      } else if (distance(h,target)>h.range+target.radius) this._setGoal(h,target.x,target.y);
      else this._stop(h);
      return;
    }
    disengage();
    if (!this._teams[h.team].lanes) this._teamTick(h.team);
    const brain = this._teams[h.team];
    if (this._supportFight(h, sense, brain, profile)) return;
    if (h._task === 'epic') {
      // GAP-229: orig-ref/index.html doTask @1834025 / hV @1820334: epic:none.
      const e = brain.epic, camp = e && this._camps.find(c => c.id === e.campId);
      if (!e?.alive || !camp?.members.includes(e.id)) { this._stop(h); return; }
      const goal = this._epicGoal(h, e, base, sense.friends, brain.epicNeed);
      if (goal.action === 'attack') {
        h.targetId = e.id; h._attackOrder = true;
        if (distance(h,e) > h.range+e.radius) this._setGoal(h,e.x,e.y); else this._stop(h);
        this._jungleSkills(h, e, difficulty);
      } else if (goal.action === 'stop') this._stop(h);
      else this._travel(h, goal.x, goal.y, 5, dive);
      return;
    }
    if (h._task === 'jungle' && this._jungleDecision(h, difficulty, sense)) return;
    const mode = h._task === 'jungle' ? 'lane' : h._task;
    const state = h._task === 'jungle' ? Object.values(brain.lanes).reduce((a,b) =>
      a.threat+a.foeHeroes*.5 >= b.threat+b.foeHeroes*.5 ? a : b) : brain.lanes[h._taskLane];
    this._playLane(h,state,mode,sense,profile,difficulty,dive);
  }
  // 原版 recallNow @1845842
  _recallNow(h, sense) {
    if (h.recallTimer > 0) return true;
    if (sense.foes.some(e => distance(h,e) <= 14) ||
        (sense.foeStruct && distance(h,sense.foeStruct) <= sense.foeStruct.range + .4) ||
        h._dmgRate > 0 || sense.minions.some(e => e.targetId === h.id || distance(h,e) <= 7)) return false;
    if (h.recallCooldown > 0 || h.stunTimer > 0 || h._roll || h._dash || h._leap || h._castingUntil > this.time) return false;
    return this._recall(h, 2, '#89cfff').ok;
  }
  _playLane(h,state,mode,sense,profile,difficulty,diving = false) {
    const { adv } = sense, mp = h.mp/h.maxMp;
    if (!this.wave && mode === 'lane' && !Number.isFinite(state.allyFront)) { this._stop(h); return; }
    const anchor = this._laneAnchor(h,state,mode,sense,profile);
    h._anchor = anchor;
    const gap = distance(h,anchor);
    const carry = mode === 'lane' && h.heroId === 'tank' && sense.friends.find(a =>
      ['mage','marksman'].includes(a.heroId) && distance(h,a)<13);
    const clear = mode !== 'lane' || !state.foeHeroes || adv >= 1.3 || state.threatMinions > 0;
    const building = state.foe;
    const siege = sense.foeStruct === building && distance(h,building)-building.radius <= h.range+6 && this._validTarget(h,building) &&
      !this._towerCover(h,building).unsafe && (!sense.foes.length || adv >= .95);
    // GAP-218/220: orig-ref/index.html E1 @1814858: return to anchor before siege.
    if (gap > 17) {
      if (mode === 'defend' && gap > 60 && distance(MAP.fountains[h.team],anchor) < gap - 35 && this._recallNow(h,sense)) return;
      this._travel(h,anchor.x,anchor.y,5,diving); return;
    }
    let kill, wait, push, lowest = Infinity, soonest = Infinity;
    for (const e of sense.minions) {
      const approach = Math.max(0,distance(h,e)-e.radius-h.range);
      if (approach > (h.range >= 4 ? 4.5 : 6) || this._unsafeApproach(h,e,diving) ||
          sense.outnumbered && e.targetId !== h.id && e.targetId !== state.own.id ||
          h._respectUntil > this.time && sense.foes.some(f => distance(f,e)+h.range+e.radius < this._threatReach(f,h,h))) continue;
      const resist = 600/(600+e.armor), hit = h.ad*resist;
      const attackers = sense.alliedMinions.filter(a => a.targetId === e.id);
      const incoming = this._lastHitIncoming(resist, e, attackers, state.own);
      const arrival = this._lastHitArrival(h, e, approach);
      const remaining = e.hp - incoming*arrival;
      const threshold = hit*(1+(2*this.random()-1)*profile.lastHitError);
      if (remaining <= threshold) {
        if (carry && (carry.targetId === e.id || remaining > threshold*.4)) continue;
        const priority = remaining - (['siege','super'].includes(e.variant) ? 600 : 0);
        if (priority < lowest) { kill = e; lowest = priority; }
      } else {
        const eta = incoming ? (remaining-hit)/incoming : Infinity;
        if (eta < 1.05/h.attackSpeed && eta < soonest) { wait = e; soonest = eta; }
        if (!push || e.hp < push.hp) push = e;
      }
    }
    if (kill && this.random() < profile.lastHitSkip) kill = null;
    // GAP-464: orig-ref/index.html oV @1813897 / sense @1834528.
    if (!kill && sense.foes.length && !this._covering(h,h,.4) && adv >= .85) {
      if (!(h._harassUntil > this.time)) {
        h._harassUntil = this.time+2.5; h._harass = this.random() < profile.harass+(mode === 'lane' ? 0 : .3);
      }
      // GAP-465: orig-ref/index.html oV @1813897; choose the skill target before the basic-hit safety gate.
      const poke = sense.foes.filter(e => distance(h,e)<=13.5).sort((a,b) =>
        a.hp/a.maxHp-b.hp/b.maxHp + .03*(distance(h,a)-distance(h,b)))[0];
      if (poke && h._harass) {
        this._aiSkills(h,poke,true,difficulty,adv,this._pokeSlots(h),true);
        if (!this._covering(h,h,h.radius) && !this._unsafeApproach(h,poke,diving) && (!wait || clear) && sense.aggro <= 3+Math.floor(h.level/3) && distance(h,poke)-poke.radius<=h.range+(h.range>=4?.8:.3) &&
          (h.range >= 4 ? h.attackTimer <= .25 : adv >= 1)) {
          h.targetId = poke.id; h._attackOrder = true; this._stop(h); return;
        }
      }
    }
    if (!kill && !siege && clear && !carry && sense.minions.length >= 3)
      this._laneClear(h,sense.minions,difficulty);
    const objective = kill || (siege && building) || (!carry && !(h._respectUntil > this.time) && (clear || !wait) && push);
    if (objective) {
      h.targetId = objective.id; h._attackOrder = true;
      const d = distance(h,objective);
      if (d > h.range+objective.radius) {
        const reach = (h.range+objective.radius-.2)/d;
        this._setGoal(h,objective.x+(h.x-objective.x)*reach,objective.y+(h.y-objective.y)*reach);
      }
      else this._stop(h);
    } else if (wait && !clear) {
      if (distance(h,wait)-wait.radius > h.range-.3) this._setGoal(h,wait.x,wait.y); else this._stop(h);
    } else if (gap > 1.5) this._travel(h,anchor.x,anchor.y,5,diving);
    else this._stop(h);
  }
  // 原版 oy @1810285 逐英雄清线（GAP-338），候选直接取敌小兵集合（GAP-339）。
  _laneClear(h, minions, difficulty) {
    if (h._castingUntil > this.time || h._nextCastAt > this.time) return false;
    const def = HERO_BY_ID.get(h.heroId);
    const ready = (slot, reserve = .55) => {
      const level = h.skillLevels[slot];
      if (level <= 0 || h.cooldowns[slot] > 0) return false;
      const cost = def.skills[slot].manaCosts[Math.min(level, def.skills[slot].manaCosts.length) - 1];
      return (h.mp - cost) / h.maxMp >= reserve;
    };
    const cast = (slot, aim) => {
      if (!this._cast(h, slot, aim.x, aim.y).ok) return false;
      h._nextCastAt = this.time + BOT[difficulty].comboGap;
      return true;
    };
    const cluster = (radius, minCount, maxDist) => {
      let best = null;
      for (const m of minions) {
        if (distance(h, m) > maxDist) continue;
        const hits = minions.filter(o => distance(m, o) <= radius).length;
        if (hits >= minCount && (!best || hits > best.hits ||
            hits === best.hits && distance(h, m) < distance(h, best.aim)))
          best = { aim: { x: m.x, y: m.y }, hits };
      }
      return best?.aim || null;
    };
    if (h.heroId === 'tank') {
      if (ready(1) && minions.filter(m => distance(h, m) <= 4.5 + m.radius).length >= 4)
        return cast(1, h);
      return false;
    }
    if (h.heroId === 'fighter') {
      if (ready(0)) {
        const aim = cluster(4, 3, 4.5);
        if (aim) return cast(0, aim);
      }
      return false;
    }
    if (h.heroId === 'mage') {
      if (ready(0)) {
        const aim = lineAim(h, minions, 12, .65, 3, 11);
        if (aim && distance(h, aim) <= 11) return cast(0, aim);
      }
      if (ready(1, .65)) {
        const aim2 = cluster(3.4, 4, 9);
        if (aim2) return cast(1, aim2);
      }
      return false;
    }
    if (h.heroId === 'marksman') {
      if (ready(0)) {
        const aim = lineAim(h, minions, 14, .65, 3, 12);
        if (aim && distance(h, aim) <= 12) return cast(0, aim);
      }
      return false;
    }
    if (h.heroId === 'assassin') {
      const nearest = minions.reduce((a, b) => distance(h, a) <= distance(h, b) ? a : b);
      if (ready(1) && distance(h, nearest) <= 3.6 + nearest.radius) return cast(1, nearest);
      if (ready(0)) {
        const aim = lineAim(h, minions, 6.5, 1, 3, 6);
        if (aim && distance(h, aim) >= .8 && distance(h, aim) <= 6 &&
            clearLine(h, aim, Math.min(h.radius, .72), this._buildings, h.radius)) return cast(0, aim);
      }
      return false;
    }
    return false;
  }
  _nearestWalkable(h, point, allowCovered = false) {
    const valid = p => terrainFree(p.x, p.y, h.radius) &&
      structuresClear(p, p, h.radius, this._buildings) && (allowCovered || !this._covering(h, p));
    if (valid(point)) return point;
    for (let r = .5; r <= 3; r += .5) {
      for (let i = 0; i < 12; i++) {
        const angle = i * 2 * Math.PI / 12;
        const candidate = { x: point.x + r * Math.cos(angle), y: point.y + r * Math.sin(angle) };
        if (valid(candidate)) return candidate;
      }
    }
    return null;
  }
  _escapeSkill(h, foe, safe, profile = BOT.normal) {
    const d = distance(h, foe), hp = h.hp / h.maxHp;
    if (h._castingUntil > this.time) return false;
    // Original lastCastAt also records escape casts.
    if (h.heroId === 'mage') {
      const ok = d < 7 && this._cast(h, 1, foe.x + .3 * (h.x - foe.x), foe.y + .3 * (h.y - foe.y)).ok;
      if (ok) h._nextCastAt = this.time + profile.comboGap;
      return ok;
    }
    if (h.heroId === 'tank' && d < 4.5 && this._cast(h, 1, h.x, h.y).ok) {
      h._nextCastAt = this.time + profile.comboGap;
      return true;
    }
    if (this._escapeMobility(h, safe, profile)) return true;
    const ok = h.heroId === 'marksman' && d < 7 && hp > .2 && this._cast(h, 0, foe.x, foe.y).ok;
    if (ok) h._nextCastAt = this.time + profile.comboGap;
    return ok;
  }
  _escapeMobility(h, safe, profile, danger = null) {
    const hp = h.hp / h.maxHp;
    const slots = h.heroId === 'tank' && hp < .25 ? [0, 2] : MOBILITY_SLOTS[h.heroId]?.slice(0, 1) || [];
    for (const slot of slots) {
      if (!h.skillLevels[slot] || h.cooldowns[slot] > 0) continue;
      const def = HERO_BY_ID.get(h.heroId).skills[slot];
      // GAP-216: orig-ref/index.html a6 @1811680 / Kd @1811409.
      const leap = h.heroId === 'tank' && slot === 2;
      const angle = Math.atan2(safe.y-h.y, safe.x-h.x);
      const reach = leap ? 9.5 : def.range;
      for (const offset of leap ? [0] : [0,.5,-.5,1,-1]) {
        let end = { x: h.x + reach*Math.cos(angle+offset), y: h.y + reach*Math.sin(angle+offset) };
        if (leap) end = this._nearestWalkable(h, end);
        if (!end || !terrainFree(end.x, end.y, h.radius) ||
            !structuresClear(end, end, h.radius, this._buildings) || this._covering(h, end)) continue;
        if (!leap && !clearLine(h, end, Math.min(h.radius, .72), this._buildings, h.radius)) continue;
        if (danger || leap) {
          // A tank charge stops on the first enemy hero, before the aimed point.
          if (danger && h.heroId === 'tank' && slot === 0 &&
              this._lineTargets(h, h, end, def.width).some(e => e.type === 'hero')) continue;
          const landing = this._dashEnd(h, end.x, end.y, def.range, leap);
          if (danger && (danger(landing) || this._unsafeApproach(h, landing)) ||
              !terrainFree(landing.x, landing.y, h.radius) ||
              !structuresClear(landing, landing, h.radius, this._buildings) || this._covering(h, landing)) continue;
        }
        if (this._cast(h, slot, end.x, end.y).ok) {
          h._nextCastAt = this.time + profile.comboGap;
          return true;
        }
        // Mana, stun and other cast-level rejection cannot be fixed by changing angle.
        break;
      }
    }
    return false;
  }
  _safeSpot(h,sense) {
    if (this.time < h._safeUntil) return h._safe;
    const base = MAP.fountains[h.team];
    let best = Infinity, safe = base;
    const consider = (point,bias) => {
      const d = distance(h,point) || 1, dx = (point.x-h.x)/d, dy = (point.y-h.y)/d;
      let cost = d+bias;
      for (const foe of sense.foes) {
        const x = foe.x-h.x, y = foe.y-h.y, along = dx*x+dy*y;
        if (along>0 && along<d && Math.abs(x*dy-y*dx)<5) cost += 30;
      }
      if (cost<best) { best = cost; safe = point; }
    };
    consider(base,6);
    for (const b of this._buildings) {
      if (!b.alive || b.team!==h.team || b.type!=='tower' || distance(b,base)>distance(h,base)+2) continue;
      const k = 3/Math.max(1,distance(b,base));
      consider({ x: b.x+(base.x-b.x)*k, y: b.y+(base.y-b.y)*k },0);
    }
    h._safe = safe; h._safeUntil = this.time+1;
    return safe;
  }
  _willingToDodge(h, hazard, profile) {
    hazard.dodges ??= new Map();
    if (!hazard.dodges.has(h.id)) hazard.dodges.set(h.id,this.random()<profile.dodge);
    return hazard.dodges.get(h.id);
  }
  // GAP-208: AI-only free-flight hazard; never enqueue a damage job or depend on VFX life.
  _trackProjectileDodge(h, end, width, speed, delay, travel = distance(h, end)) {
    const length = distance(h, end), reach = Math.min(length, travel);
    if (!(speed > 0 && reach > 0)) return;
    const k = reach / length, started = this.time + delay;
    (this._aiProjectiles ??= []).push({ kind: 'ai_projectile', sourceId: h.id, speed, started,
      at: started + reach / speed, line: { x1: h.x, y1: h.y,
        x2: h.x + (end.x-h.x)*k, y2: h.y + (end.y-h.y)*k, width } });
  }
  // orig-ref/index.html dodge @1840363: free-flight, reaction and perpendicular clearance.
  _projectileDodge(h, job, speed, elapsed, profile) {
    if ((job.kind !== 'skill_hit' && job.kind !== 'ai_projectile') || !job.line || job.targetId != null ||
        !(speed > 0) || !(elapsed >= profile.reaction*.5)) return null;
    const source = this.getEntity(job.sourceId);
    if (!source?.alive || source.team === h.team) return null;
    const { x1, y1, x2, y2, width } = job.line;
    const length = Math.hypot(x2-x1, y2-y1);
    if (!length) return null;
    const ux = (x2-x1)/length, uy = (y2-y1)/length;
    const along = (h.x-x1)*ux + (h.y-y1)*uy;
    const ahead = along - speed*elapsed;
    const offset = (h.y-y1)*ux - (h.x-x1)*uy;
    const clearance = width/2 + h.radius + .3 - Math.abs(offset);
    if (ahead <= 0 || along > length || clearance <= 0 ||
        clearance/this._moveSpeed(h) > ahead/speed + .05 || !this._willingToDodge(h, job, profile)) return null;
    const weight = (offset < 0 ? -1 : 1)*1.6*1.5;
    return { x: -uy*weight, y: ux*weight };
  }
  _dodgeArea(h, profile) {
    if (h._castingUntil > this.time) return false;
    const base = MAP.fountains[h.team], home = distance(base,h) || 1;
    let dx = 0, dy = 0;
    const willing = hazard => this._willingToDodge(h, hazard, profile);
    const zoneThreat = z => !z.follow && z.amount>0 && z.remaining!==0 && z.team!==h.team;
    const circleThreat = z => z.kind==='circle' && z.team!==h.team;
    const inside = (point,z) => distance(point,z)<z.radius+h.radius+.35;
    const danger = point => this._zones.some(z => zoneThreat(z) && inside(point,z)) ||
      this._pending.some(z => circleThreat(z) && inside(point,z));
    const avoid = z => {
      const d = distance(h,z), edge = z.radius+h.radius+.35;
      if (d>=edge || this.time-z.started<profile.reaction || !willing(z)) return false;
      const x = d>.3 ? (h.x-z.x)/d : (base.x-h.x)/home;
      const y = d>.3 ? (h.y-z.y)/d : (base.y-h.y)/home;
      const left = z.at-this.time;
      const walkTime = (edge-d)/this._moveSpeed(h);
      if (z.kind==='circle' && walkTime > left+.12) {
        if (profile.dodge>=.9 && left>.1 &&
            this._escapeMobility(h, { x: h.x+x, y: h.y+y }, profile, danger)) return true;
        // Even if the next tick is unavoidable, walking can prevent later hits.
        if (!(z.remaining>1 && walkTime <= left+(z.remaining-1)*z.interval+.12)) return false;
      }
      dx += x; dy += y;
      return false;
    };
    for (const z of this._zones) if (zoneThreat(z) && avoid(z)) return true;
    for (const job of this._pending) {
      if (circleThreat(job) && avoid(job)) return true;
      if (job.kind !== 'breath' || this.time < job.at-.9+profile.reaction || distance(h,job)>7.5+h.radius) continue;
      const delta = Math.atan2(h.y-job.y,h.x-job.x)-job.facing;
      const angle = Math.atan2(Math.sin(delta),Math.cos(delta));
      if (Math.abs(angle)>Math.PI/6 || !willing(job)) continue;
      const side = angle>=0 ? 1 : -1;
      dx -= 2*Math.sin(job.facing)*side; dy += 2*Math.cos(job.facing)*side;
    }
    for (const shot of this._aiProjectiles ?? []) {
      if (shot.at <= this.time) continue;
      const dir = this._projectileDodge(h, shot, shot.speed, this.time-shot.started, profile);
      if (dir) { dx += dir.x; dy += dir.y; }
    }
    if (!dx && !dy) return false;
    dx += .3*(base.x-h.x)/home; dy += .3*(base.y-h.y)/home;
    // Check the distance this steering decision can actually cover.
    const k = this._moveSpeed(h)*(profile.think ?? BOT.normal.think)/(Math.hypot(dx,dy) || 1), point = { x: h.x+dx*k, y: h.y+dy*k };
    if (!terrainFree(point.x,point.y,h.radius) || this._unsafeApproach(h,point)) return false;
    this._stop(h);
    h._dodgeDir = { x: dx, y: dy };
    return true;
  }
  _supportFight(h, sense, brain, profile) {
    if (h.hp < h.maxHp*.5) return false;
    const reach = brain.phase === 'lane' && h._task === 'lane' ? 16 : 30;
    // GAP-467: orig-ref/index.html assist @1850324 releases a nearby locked ally in combat,
    // even when the enemy has already left its vicinity.
    const locked = this.getEntity(h._assistId);
    if (locked && locked !== h && locked.alive && locked.team === h.team && locked.type === 'hero' &&
        this.time-locked._lastSupportCombat < 5 && distance(h,locked)<7) {
      h._assistId = null; h._assistAt = this.time+6;
    }
    const candidates = this._near(h.x,h.y,reach).filter(e => e !== h && e.team === h.team && e.type === 'hero' &&
      this.time-e._lastSupportCombat < 5 && sense.visibleFoes.some(foe => distance(foe,e)<11));
    // GAP-571: break exact distance ties in allied hero order, not grid cell order.
    const ally = candidates.filter(e => distance(h,e)>=7).sort((a,b) =>
      distance(h,a)-distance(h,b) || this.entities.indexOf(a)-this.entities.indexOf(b))[0];
    if (!ally) return false;
    if (ally.id === h._assistId && h._assistUntil > this.time) {
      if (sense.advantageAt(ally) < .8) { h._assistUntil = 0; h._assistAt = this.time+3; return false; }
    } else {
      if (this.time < h._assistAt) return false;
      if (reach === 30 && !(h._teamMoodAt > this.time)) {
        h._teamMoodAt = this.time+4; h._teamMood = this.random()<profile.teamwork;
      }
      if (reach === 30 && !h._teamMood) return false;
      if (sense.advantageAt(ally)<1.05 || this._covering(h,ally,1)) { h._assistAt = this.time+3; return false; }
      h._assistId = ally.id; h._assistUntil = this.time+2.5;
    }
    this._travel(h,ally.x,ally.y,2.5); return true;
  }
  // 原版 hV @1820334：史诗接近/集结/等待判定按营地中心，攻击目标仍为怪（GAP-344/345）。
  _epicGoal(h, e, base, friends, need) {
    const camp = this._epicCenter(e);
    const dCamp = distance(h, camp);
    if (dCamp > 11) {
      const back = 5 / distance(base, camp);
      return { action: 'rally', x: camp.x+(base.x-camp.x)*back, y: camp.y+(base.y-camp.y)*back };
    }
    if (e.hp >= e.maxHp*.985 && (friends.filter(a => distance(a,camp)<=12).length+1 < need ||
        friends.some(a => distance(a,camp)<=12 && a.hp > h.hp))) {
      return dCamp > 6 ? { action: 'wait', x: camp.x, y: camp.y } : { action: 'stop' };
    }
    return { action: 'attack', x: e.x, y: e.y };
  }
  _gank(h, sense, profile) {
    let gank = this.getEntity(h._gankId);
    // 原版 dV @1819473 / fV @1817934：先推进评估节流 +1 秒，再查资格（GAP-342）。
    if (!gank && this.time >= h._gankAt && !(this.time < h._gankEval)) {
      h._gankEval = this.time+1;
      if (h.level >= 2 && h.hp >= .6*h.maxHp && h.mp >= .3*h.maxMp) {
        let best = 0, lane;
        for (const e of sense.visibleFoes) {
          const d = distance(h,e);
          if (d>48 || this._covering(h,e,5) || this.time < h._ganked?.get(e.id)) continue;
          const nearest = ['mid','top','bot'].sort((a,b) => laneProjection(e,a).distance-laneProjection(e,b).distance)[0];
          if (this.time < h._gankLanes?.get(nearest) ||
              !sense.allies.some(a => a!==h && a.hp>.4*a.maxHp && distance(a,e)<14)) continue;
          const adv = sense.advantageAt(e), score = adv*(1.4-e.hp/e.maxHp)-d/60;
          if (adv >= 1.25/profile.aggression && score > best) { best = score; gank = e; lane = nearest; }
        }
        if (gank) {
          h._gankId = gank.id; h._gankUntil = this.time+24;
          (h._ganked ??= new Map()).set(gank.id,this.time+80);
          (h._gankLanes ??= new Map()).set(lane,this.time+45);
        }
      }
    }
    if (!gank) return false;
    // 原版 l6 @1818643：超时（>24 秒）先于死亡判定，统一 .6 系数（GAP-343）。
    if (this.time > h._gankUntil) {
      h._gankId = null; h._gankAt = this.time+profile.gankCooldown*.6;
      return false;
    }
    if (gank.alive) {
      // 原版 l6 @1818643 / canSee @1862006 / lastSeen @1862312：执行用队伍可见性
      // （visibleTo，无反应延迟），追踪点取全队最后目击 sight（GAP-348）。
      this._observeBots(h.team);
      const seen = this._teams[h.team].sight?.get(gank.id);
      if (seen) { h._gankSeen = seen.time; h._gankSpot = { x: seen.x, y: seen.y }; }
      if (gank.visibleTo[h.team]) {
        const d = distance(h,gank);
        if (!this._covering(h,gank,1.5) && (d >= 10 || sense.advantageAt(gank)>=1)) {
          const home = MAP.fountains[gank.team], k = 4/(distance(home,gank)||1);
          const flank = { x: gank.x+(home.x-gank.x)*k, y: gank.y+(home.y-gank.y)*k };
          const p = d>=10 && terrainFree(flank.x,flank.y,h.radius) && !this._covering(h,flank,2) ? flank : gank;
          this._travel(h,p.x,p.y); return true;
        }
      } else if (h._gankSpot && this.time-h._gankSeen <= 3.5) {
        this._travel(h,h._gankSpot.x,h._gankSpot.y); return true;
      }
    }
    h._gankId = null; h._gankAt = this.time+profile.gankCooldown*(gank.alive ? .6 : 1);
    return false;
  }
  // 原版 aV @1812729：塔/水晶打小兵预测含 minionMult 1.4（GAP-336）。
  _lastHitIncoming(resist, e, attackers, own) {
    return resist * (attackers.reduce((sum, a) => sum + a.ad * a.attackSpeed, 0) +
      (own.targetId === e.id ? own.ad * own.attackSpeed * 1.4 : 0));
  }
  // 原版 aV @1812729：实时移速 max(1,moveSpeed)（GAP-341），弹道距离扣目标半径（GAP-337）。
  _lastHitArrival(h, e, approach) {
    const speed = HERO_BY_ID.get(h.heroId).projectileSpeed;
    return approach / Math.max(1, this._moveSpeed(h)) + Math.max(0, h.attackTimer) +
      (speed ? Math.min(h.range, Math.max(0, distance(h, e) - e.radius)) / speed : 0);
  }
  // 原版 safeToHit @1839297 的否定（GAP-340）：近敌泉水禁；无敌建筑/目标即建筑/
  // 合法越塔或有兵线扛塔（tankers>0 且 tankHp>500 且塔不打我）则安全；否则按站位几何判。
  _unsafeApproach(h, e, diving = false) {
    if (distance(e, MAP.fountains[OTHER[h.team]]) <= MAP.fountainRadius + 1.5) return true;
    if (diving || e.type === 'tower' || e.type === 'core') return false;
    let foeStruct = null, foeDist = Infinity;
    for (const b of this._buildings) {
      if (!b.alive || b.team === h.team) continue;
      const d = distance(e, b);
      if (d < foeDist) { foeStruct = b; foeDist = d; }
    }
    if (!foeStruct) return false;
    const cover = this._towerCover(h, foeStruct);
    if (cover.tankers > 0 && cover.tankHp > 500 && foeStruct.targetId !== h.id) return false;
    return !(foeDist + h.range + (e.radius || 0) > foeStruct.range + 1.6);
  }
  _predict(h, target, delay, speed, difficulty, base = target) {
    let vx = target._vx || 0, vy = target._vy || 0;
    if (Math.hypot(vx, vy) > 12 || target.stunTimer > .05) vx = vy = 0;
    const lead = Math.min(1, delay + (speed ? distance(h, target) / speed : 0)) * BOT[difficulty].aimLead;
    return { x: base.x + vx * lead, y: base.y + vy * lead };
  }

  _aoeCenter(h, target, aoe, maxDist, delay = 0, difficulty = 'normal') {
    const origin = this._predict(h, target, delay, 0, difficulty);
    if (aoe <= 0) return { ...origin, hits: 1 };
    const enemies = this.entities.filter(e => e.alive && e.type === 'hero' && e.team !== h.team)
      .map(e => ({ ...this._predict(h, e, delay, 0, difficulty), radius: e.radius }));
    const hitsAt = p => enemies.reduce((n, e) => n + (distance(p, e) <= aoe + e.radius * .5), 0);
    let best = { ...origin, hits: hitsAt(origin) };
    for (const e of enemies) {
      const p = { x: (origin.x + e.x) / 2, y: (origin.y + e.y) / 2 };
      if (distance(p, origin) > aoe * .8 || distance(h, p) > maxDist) continue;
      const hits = hitsAt(p);
      if (hits > best.hits) best = { ...p, hits };
    }
    return best;
  }

  _aimPoint(h, target, skill, difficulty, base) {
    const d = distance(h, target);
    const directional = skill.castType === 'direction' || skill.castType === 'cone';
    // GAP-327: orig-ref/index.html _s @1803513. Correct declared projectile speeds only;
    // preserve the existing non-projectile directional/cone lead until its original call sites are verified.
    const proj = directional ? (skill.values?.speed || HERO_BY_ID.get(h.heroId).projectileSpeed || 24) : 0;
    const pred = this._predict(h, target, skill.castTime || 0, proj, difficulty, base);
    if (directional) {
      const ang = Math.atan2(pred.y - h.y, pred.x - h.x) + (this.random() * 2 - 1) * BOT[difficulty].aimError;
      const len = distance(h, pred);
      return { x: h.x + Math.cos(ang) * len, y: h.y + Math.sin(ang) * len };
    }
    const r = this.random() * d * BOT[difficulty].aimError, th = this.random() * 2 * Math.PI;
    return { x: pred.x + Math.cos(th) * r, y: pred.y + Math.sin(th) * r };
  }
  _minionBlocks(h, target) {
    const dx = target.x - h.x, dy = target.y - h.y, len = distance(h, target);
    if (!len) return false;
    const ux = dx / len, uy = dy / len;
    return this.entities.some(e => {
      if (!e.alive || e.type !== 'minion' || e.team === h.team) return false;
      const x = e.x - h.x, y = e.y - h.y;
      const along = x * ux + y * uy, lateral = Math.abs(x * uy - y * ux);
      return along > .3 && along < len - .3 && lateral < .5 + e.radius;
    });
  }

  _pokeSlots(h) {
    return { tank: [1], fighter: [0], mage: [0, 1], marksman: [0], assassin: [1] }[h.heroId] || [0];
  }

  _botCast(h, slot, aim, difficulty) {
    if (!this._cast(h, slot, aim.x, aim.y).ok) return false;
    const roll = h.heroId === 'marksman' && slot === 1;
    h._nextCastAt = this.time + (roll ? .5 : BOT[difficulty].comboGap);
    return true;
  }

  _dashClear(h, target, end, adv, difficulty, defensive = false) {
    if (!clearLine(h, end, Math.min(h.radius, .72), this._buildings, h.radius)) return false;
    // GAP-330: orig-ref/index.html Cl @1805600. Offensive landing needs towerMargin 1.2.
    const cover = this._covering(h, end, defensive ? 0 : 1.2);
    return !cover || (!defensive && this._diveOk(h, target, cover, adv, BOT[difficulty]));
  }

  _defensiveRoll(h, difficulty) {
    let foe, nearest = 3.4;
    // GAP-320: orig-ref/index.html nV @1805633. Select within melee threats, not all foes.
    for (const e of this.entities) {
      if (!e.alive || e.type !== 'hero' || e.team === h.team || e.range >= 4) continue;
      const d = distance(h, e);
      if (d < nearest) { nearest = d; foe = e; }
    }
    if (!foe) return false;
    const away = Math.atan2(h.y - foe.y, h.x - foe.x);
    for (const offset of [0, .5, -.5, 1, -1]) {
      const end = { x: h.x + 5 * Math.cos(away + offset), y: h.y + 5 * Math.sin(away + offset) };
      if (this._dashClear(h, foe, end, 0, difficulty, true)) return this._botCast(h, 1, end, difficulty);
    }
    return false;
  }

  _aiSkills(h, target, heroFight, difficulty, adv = 0, slots, poke = false, finishing = false) {
    const tactical = heroFight && !slots;
    if (tactical && h.heroId === 'marksman' && h.skillLevels[1] > 0 && h.cooldowns[1] <= 0 &&
        this._defensiveRoll(h, difficulty)) return true;
    if (h._nextCastAt > this.time || (!tactical && h.mp / h.maxMp < .18)) return;
    const d = distance(h, target), def = HERO_BY_ID.get(h.heroId);
    const order = slots ?? (heroFight ? ({ mage: [1, 2, 0], assassin: [2, 1, 0], marksman: [0, 2, 1] }[h.heroId] || [2, 0, 1]) : [0, 1]);
    const hpRatio = h.hp / h.maxHp, tRatio = target.hp / target.maxHp;
    const ember = h._burnUntil > this.time;
    const inRange = d <= h.range + target.radius + .4;
    if (tactical && h.heroId === 'fighter') {
      if (d > 3.2 && d <= 8.2 && h.skillLevels[1] > 0 && h.cooldowns[1] <= 0) {
        const aim = this._predict(h, target, def.skills[1].castTime, 0, difficulty);
        const scale = Math.min(1, def.skills[1].range / (distance(h, aim) || 1));
        const end = { x: h.x + (aim.x - h.x) * scale, y: h.y + (aim.y - h.y) * scale };
        if (this._dashClear(h, target, end, adv, difficulty) && this._botCast(h, 1, aim, difficulty)) return true;
      }
      if (ember && inRange && h.attackTimer < .35 && !(h._spinUntil > this.time)) return;
    }
    for (const slot of order) {
      const skill = def.skills[slot];
      if (h.skillLevels[slot] <= 0 || h.cooldowns[slot] > 0 || (!tactical && !finishing && d > skill.range + .7)) continue;
      if (skill.castType === 'self' && !(h.heroId === 'tank' && slot === 1) && d > skill.radius + target.radius) continue;
      const roll = h.heroId === 'marksman' && slot === 1;
      if (roll && !heroFight) continue;
      if (roll && slots && d > 4) continue;
      let aimExact = null;
      let rollAim = roll ? { x: 2 * h.x - target.x, y: 2 * h.y - target.y } : null;
      if (poke) {
        const reserve = h.heroId === 'mage' && slot === 1 ? .5 : .35;
        const cost = skill.manaCosts[h.skillLevels[slot] - 1];
        if ((h.mp - cost) / h.maxMp < reserve) continue;
        if (h.heroId === 'tank' && slot === 1 && d > 4 + target.radius) continue;
        if (h.heroId === 'fighter' && slot === 0 && d > 5.2) continue;
        if (h.heroId === 'mage') {
          if (slot === 0 && d > 11.6) continue;
          if (slot === 1 && !(d <= 9 && (target.slowTimer > 0 || target.stunTimer > .2))) continue;
        }
        if (h.heroId === 'marksman' && slot === 0 && d > 12.8) continue;
        if (h.heroId === 'assassin' && slot === 1) {
          if (d > 8 || this._minionBlocks(h, target)) continue;
        }
      }
      if (tactical) {
        if (h.heroId === 'tank') {
          if (slot === 2) {
            if (d <= 3 || d > 13) continue;
            const center = this._aoeCenter(h, target, skill.radius, skill.range, skill.values.leapTime, difficulty);
            const allyNear = this.entities.some(e => e !== h && e.alive && e.type === 'hero' && e.team === h.team && distance(h, e) <= 10);
            if (!(center.hits >= 2 || (center.hits === 1 && (tRatio < .6 || adv >= 1.5 || allyNear)))) continue;
            // GAP-317: orig-ref/index.html nV @1805633. Leap landing must be outside enemy tower cover,
            // even when the general combat dive gate would allow the engagement.
            // Resolve the same range-clamped, wall-passing endpoint as _cast's tank ult.
            const aim = distance(h, center) < .01
              ? { x: h.x + Math.cos(h.facing), y: h.y + Math.sin(h.facing) } : center;
            const landing = this._dashEnd(h, aim.x, aim.y, skill.range, true);
            if (this._covering(h, landing)) continue;
            aimExact = center;
          } else if (slot === 0) {
            if (d > 9.6 || target.stunTimer >= .35) continue;
          } else if (slot === 1) {
            if (d > 4.3 + target.radius && !(hpRatio < .55 && this.entities.some(e =>
              e.alive && e.type === 'hero' && e.team !== h.team && e.targetId === h.id))) continue;
          }
        } else if (h.heroId === 'fighter') {
          if (slot === 2) {
            if (d > 4.4) continue;
            const nearEnemies = this.entities.filter(e => e.alive && e.type === 'hero' && e.team !== h.team && distance(h, e) <= 4.2 + e.radius).length;
            if (!(nearEnemies >= 2 || tRatio < .7 || adv >= 1.4 || hpRatio < .5)) continue;
          } else if (slot === 0) {
            if (d > 5.4) continue;
          } else if (slot === 1) {
            if (!inRange || ember || tRatio <= .25 || h.cooldowns[0] <= 1.5) continue;
            aimExact = target;
          }
        } else if (h.heroId === 'mage') {
          if (slot === 1) {
            if (d > 12) continue;
            if (d < 4.5 && target.range < 4) aimExact = { x: (h.x + target.x) / 2, y: (h.y + target.y) / 2 };
            else {
              const aoe = skill.radius || 2.5;
              aimExact = this._aoeCenter(h, target, aoe, skill.range, skill.values.delay, difficulty);
              if (distance(h, aimExact) > skill.range + aoe * .5) continue;
            }
          } else if (slot === 2) {
            if (d > 15) continue;
            const center = this._aoeCenter(h, target, skill.radius, skill.range, skill.values.delay + .3, difficulty);
            if (!(center.hits >= 2 || (center.hits >= 1 && (target.stunTimer > .2 || target.slowTimer > 0 || tRatio < .6 || adv >= 1.4)))) continue;
            aimExact = center;
          } else if (slot === 0 && d > 12.2) continue;
        } else if (h.heroId === 'marksman') {
          if (slot === 1) {
            const reach = h.range + target.radius;
            if (!(d > reach + .5 && d < reach + 5 && tRatio < .3 && adv >= 1.2)) continue;
            rollAim = target;
          } else if (slot === 0) {
            if (d > 13.2) continue;
          } else if (slot === 2) {
            if (d > 15) continue;
            const center = this._aoeCenter(h, target, skill.radius, skill.range, skill.values.delay + .3, difficulty);
            if (!(center.hits >= 2 || (center.hits >= 1 && (target.slowTimer > 0 || target.stunTimer > .2 || tRatio < .55 || adv >= 1.4)))) continue;
            aimExact = center;
          }
        } else if (h.heroId === 'assassin') {
          if (slot === 2) {
            if (!target.alive || d > 8.4) continue;
            const dmg = botSkillDamage(h, 2, target), effectiveHp = target.hp + target.shield;
            if (!(dmg >= effectiveHp * .9 || (tRatio < .45 && dmg >= effectiveHp * .6 && h.cooldowns[0] > .5))) continue;
          } else if (slot === 1) {
            if (d > 8.4) continue;
            aimExact = this._predict(h, target, skill.castTime, skill.values.speed, difficulty);
            if (d >= 4.2 && this._minionBlocks(h, aimExact)) continue;
          } else if (slot === 0) {
            if (d <= 1.2 || d > 7.6) continue;
            aimExact = this._predict(h, target, skill.castTime, 0, difficulty);
          }
        }
      }
      let aim = target;
      if (roll) aim = rollAim;
      else if (aimExact) aim = aimExact;
      else if (skill.castType !== 'target') {
        aim = this._aimPoint(h, target, skill, difficulty, target);
      }
      // GAP-207: sV checks the dagger path; targeted R has its own finish gates.
      if (finishing && h.heroId === 'assassin' && slot === 1 &&
          !clearLine(h, aim, skill.width / 2, this._buildings, skill.width / 2)) continue;
      if (tactical && (roll || (h.heroId === 'fighter' && slot === 1) || (h.heroId === 'assassin' && slot === 0))) {
        const len = distance(h, aim) || 1;
        const travel = h.heroId === 'assassin' ? Math.min(skill.range, len + 1) : skill.range;
        const end = { x: h.x + (aim.x - h.x) * travel / len, y: h.y + (aim.y - h.y) * travel / len };
        if (!this._dashClear(h, target, end, adv, difficulty)) continue;
      } else if (!tactical && MOBILITY_SLOTS[h.heroId]?.includes(slot) &&
          !(finishing && h.heroId === 'assassin' && slot === 2)) {
        const len = distance(h, aim) || 1;
        const travel = skill.castType === 'target' || h.heroId === 'tank' && slot === 2 ? Math.min(len, skill.range) : skill.range;
        const end = { x: h.x + (aim.x - h.x) * travel / len, y: h.y + (aim.y - h.y) * travel / len };
        const offensive = heroFight && !(roll && rollAim !== target);
        if (offensive && !clearLine(h, end, Math.min(h.radius, .72), this._buildings, h.radius)) continue;
        const cover = this._covering(h, end, h.radius);
        if (cover && (heroFight ? !this._diveOk(h, target, cover, adv, BOT[difficulty]) : this._towerCover(h, cover).unsafe)) continue;
      }
      if (this._botCast(h, slot, aim, difficulty)) return true;
    }
  }
  // orig-ref/index.html oy @1810285 (GAP-223/224/225/226/227/228).
  // Keep basic attack selection and hero/lane combat independent of camp casting.
  _jungleSkills(h, target, difficulty, pack = [target]) {
    // GAP-468: orig-ref/index.html dV @1819473 / hV @1820334, busy @1865244.
    // Camp and epic decisions must reassess at the next think, never queue old aim.
    if (h.stunTimer > 0 || h._dash || h._roll || h._castingUntil > this.time) return false;
    const mana = h.mp / h.maxMp;
    if (mana < .25) return false;
    // GAP-223: orig-ref oy @1810285; Fan Kuai only self-casts s2 for a nearby living monster.
    if (h.heroId === 'tank') {
      if (h._castingUntil > this.time || h._nextCastAt > this.time ||
          h.skillLevels[1] <= 0 || h.cooldowns[1] > 0) return false;
      return pack.some(e => e.alive && distance(h,e) <= 4.5 + e.radius) &&
        this._botCast(h, 1, h, difficulty);
    }
    if (!['fighter', 'mage', 'marksman', 'assassin'].includes(h.heroId))
      return this._aiSkills(h, target, false, difficulty);
    if (h._castingUntil > this.time || h._nextCastAt > this.time) return false;
    pack = pack.filter(e => e?.alive);
    if (!pack.length) return false;
    const ready = slot => h.skillLevels[slot] > 0 && h.cooldowns[slot] <= 0;
    const cast = (slot, aim) => this._botCast(h, slot, aim, difficulty);
    // Select a dense unit-centered point before applying the hero's distance gate.
    const dense = (radius, minCount) => {
      let best = null;
      for (const m of pack) {
        const hits = pack.filter(o => distance(m, o) <= radius).length;
        const d = distance(h, m);
        if (hits >= minCount && (!best || hits > best.hits || hits === best.hits && d < best.d))
          best = { aim: m, hits, d };
      }
      return best?.aim ?? null;
    };
    // Count on the actual candidate ray, then cast along that same ray. The
    // shared lineAim helper returns a farthest hit center, which can rotate it.
    const straight = (length, halfWidth) => {
      let best = null;
      for (const m of pack) {
        const d = distance(h, m);
        if (!(d > 0 && d <= length)) continue;
        const ux = (m.x - h.x) / d, uy = (m.y - h.y) / d;
        const hits = pack.filter(o => {
          const x = o.x - h.x, y = o.y - h.y, along = x * ux + y * uy;
          return along >= 0 && along <= length && Math.abs(x * uy - y * ux) <= halfWidth + o.radius;
        }).length;
        if (hits && (!best || hits > best.hits || hits === best.hits && d < best.d))
          best = { aim: m, hits, d };
      }
      return best?.aim ?? null;
    };
    if (h.heroId === 'fighter') {
      const aim = ready(0) && dense(4, 1);
      return !!(aim && distance(h, aim) <= 4.5 && cast(0, aim));
    }
    if (h.heroId === 'mage') {
      const aim = ready(0) && straight(12, .65);
      if (aim && cast(0, aim)) return true;
      const center = mana >= .35 && ready(1) && dense(3.4, 2);
      return !!(center && distance(h, center) <= 9 && cast(1, center));
    }
    if (h.heroId === 'marksman') {
      const aim = ready(0) && straight(12, .65);
      return !!(aim && cast(0, aim));
    }
    const nearest = pack.reduce((a, b) => distance(h, a) <= distance(h, b) ? a : b);
    // The nearest monster opens the s2 gate; the attack target is the weakest
    // (pack[0] in _jungleDecision, the epic itself in the epic branch).
    if (ready(1) && distance(h, nearest) <= 3.6 + nearest.radius && cast(1, target)) return true;
    if (!ready(0)) return false;
    // GAP-227: retain the existing line selector until the Dd radius/point
    // contract is available. Cl checks the entire 6.5-unit dash, not the aim.
    const aim = lineAim(h, pack, 6.5, 1, 1, 6);
    if (!aim) return false;
    const d = distance(h, aim);
    if (d <= .8 || d > 6) return false;
    const end = { x: h.x + (aim.x - h.x) * 6.5 / d, y: h.y + (aim.y - h.y) * 6.5 / d };
    if (!clearLine(h, end, Math.min(h.radius, .72), this._buildings, h.radius)) return false;
    return cast(0, aim);
  }
  _jungleDecision(h, difficulty, sense) {
    let camp = this._camps.find(c => c.id === h._campId);
    const monsters = c => c.members.map(id => this.getEntity(id)).filter(e => e?.alive);
    const clearing = camp && distance(h,camp)<9 && monsters(camp).some(e => e.hp < e.maxHp*.97);
    if ((!clearing || h._gankId) && this._gank(h,sense,BOT[difficulty])) return true;
    if (!camp || !camp.members.length && camp.spawnAt-this.time>6) {
      let best = Infinity;
      camp = null;
      // GAP-381: orig-ref/index.html cV @1817344 / stats.moveSpeed @1880049.
      const speed = Math.max(1, this._moveSpeed(h));
      for (const c of this._camps) {
        if (c.side !== h.team || ['abyss_drake','star_colossus'].includes(c.variant)) continue;
        const d = distance(h,c), wait = c.members.length ? 0 : Math.max(0,c.spawnAt-this.time-d/speed);
        if (wait>6 && this.time>30) continue;
        const bonus = c.variant === 'frost_golem' && !(h._frostUntil > this.time) ? 10 :
          c.variant === 'ember_golem' && !(h._burnUntil > this.time) ? 12 : 0;
        const score = d+wait*speed-bonus;
        if (score < best) { best = score; camp = c; }
      }
      h._campId = camp?.id;
    }
    if (!camp) return false;
    const pack = monsters(camp).sort((a,b) => a.hp-b.hp);
    const e = pack[0];
    if (!e || distance(h,camp)>9) {
      if (distance(h,camp) > 4.5) this._travel(h,camp.x,camp.y); else this._stop(h);
    } else {
      h.targetId = e.id; h._attackOrder = true;
      if (distance(h,e) > h.range+e.radius) this._setGoal(h,e.x,e.y); else this._stop(h);
      this._jungleSkills(h, e, difficulty, pack);
    }
    return true;
  }
  _advanceLane(e, lane, amount = 3, projection = laneProjection(e, lane)) {
    const direction = sign(e.team);
    // GAP-041: Uj @1918088 uses dy off lane and Kk on lane.
    if (e.type === 'minion') e.offLane = projection.distance > 4;
    const laneSlide = e.type === 'minion' && !e.offLane;
    const completed = direction > 0 ? projection.progress >= projection.total - 1 : projection.progress <= 1;
    const enemyCore = this.entities.find(u => u.type === 'core' && u.team === OTHER[e.team]);
    if (completed && enemyCore) { this._setGoal(e, enemyCore.x, enemyCore.y, false, laneSlide); return; }
    const targetProgress = projection.progress + direction * amount;
    const next = lanePoint(lane, targetProgress);
    // Original pS @1918036 applies team direction only to progress.
    // Both teams measure the signed offset against the same lane normal.
    const points = MAP.lanes[lane];
    let remaining = clamp(targetProgress, 0, projection.total), normal = { x: 0, y: 0 };
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (remaining <= length || i === points.length - 1) {
        normal = { x: -dy / length, y: dx / length };
        break;
      }
      remaining -= length;
    }
    const offset = Number.isFinite(e._laneOffset) ? e._laneOffset : 0;
    this._setGoal(e, next.x + normal.x * offset, next.y + normal.y * offset, false, laneSlide);
  }
  _tickMinion(e, dt) {
    e._think -= dt;
    if (e.stunTimer > 0) {
      if (e._minionWindup) this._cancelBasicWindup(e);
      return;
    }
    const projection = laneProjection(e, e.lane);
    e.offLane = projection.distance > 4;
    // GAP-044: preserve the existing minion state and gates in the shared windup.
    if (this._advanceBasicWindup(e)) return;
    let target = this.getEntity(e.targetId);
    if (e.targetId != null && (!target?.alive || target.team === 'neutral' || !this._validTarget(e, target))) {
      target = null; e.targetId = null; e._think = 0;
    }
    if (e._think <= 0) {
      e._think = .25;
      const allowHero = projection.distance <= 9;
      // Cover the largest live enemy radius, including structures.
      const maxRadius = this.entities.reduce((r, t) => t.alive && t.team === OTHER[e.team] ? Math.max(r, t.radius) : r, 2);
      // orig-ref/index.html pS @1917110: compare edges for acquisition, centers for retention.
      let best = null, bestRank = Infinity, bestEdge = Infinity;
      let attacker = null, attackerEdge = Infinity;
      for (const t of this._near(e.x, e.y, 8 + maxRadius)) {
        if (t.team !== OTHER[e.team] || t.type === 'monster' || (!allowHero && t.type === 'hero') || !this._validTarget(e, t)) continue;
        const edge = distance(e, t) - t.radius;
        if (edge > 8) continue;
        if (t._hitHeroAt >= this.time - 2 && edge < attackerEdge) {
          attacker = t;
          attackerEdge = edge;
        }
        const rank = t.type === 'minion' ? 0 : t.type === 'hero' ? 1 : 2;
        if (rank < bestRank || (rank === bestRank && edge < bestEdge)) {
          best = t;
          bestRank = rank;
          bestEdge = edge;
        }
      }
      const keep = target && distance(e, target) <= 11 && (allowHero || target.type !== 'hero');
      // Entering or leaving helping always triggers a fresh choice.
      const helping = attacker !== null;
      if (!keep || helping !== !!e._helping) target = attacker ?? best;
      e._helping = helping;
      e.targetId = target?.id || null;
    }
    // GAP-043: thinking selects the target; action tracks its position each tick.
    if (target?.alive) {
      if (distance(e, target) <= e.range + target.radius) {
        this._faceNonHeroAttack(e, target);
        this._basicAttack(e, target);
        this._stop(e);
        return;
      }
      this._setGoal(e, target.x, target.y);
    } else this._advanceLane(e, e.lane, 3, projection);
    if (e.stunTimer <= 0) this._move(e, dt);
  }
  _tickStructure(e, dt) {
    e._think -= dt;
    // GAP-534: orig-ref/index.html jW @1894200 / Ui / WW.
    // Clear invalid current identity without advancing its normal acquisition clock.
    // A valid but out-of-range target is not invalidated here.
    if (e.targetId != null && !this._validTarget(e, this.getEntity(e.targetId))) e.targetId = null;
    // GAP-104/105: validate the locked target each tick before retargeting.
    const winding = this._advanceBasicWindup(e);
    if (!winding && e._think <= 1e-8) {
      e._think = .1;
      const since = this.time - 2;
      const current = this.getEntity(e.targetId);
      let best = null, bestRank = Infinity, bestDistance = Infinity;
      for (const candidate of this._near(e.x, e.y, e.range + 2)) {
        if (candidate.type !== 'hero' && candidate.type !== 'minion') continue;
        if (candidate.team !== OTHER[e.team] || !this._validTarget(e, candidate)) continue;
        const range = distance(e, candidate);
        if (range > e.range + candidate.radius) continue;
        let rank;
        if (candidate.type === 'hero' && candidate._hitHeroAt >= since) rank = candidate === current ? 0 : 1;
        else if (candidate === current) rank = 2;
        else if (candidate.type === 'hero') rank = 5;
        else rank = candidate.variant === 'siege' || candidate.variant === 'super' ? 3 : 4;
        if (rank < bestRank || (rank === bestRank && range < bestDistance)) {
          best = candidate;
          bestRank = rank;
          bestDistance = range;
        }
      }
      e.targetId = best?.id ?? null;
    }
    const target = this.getEntity(e.targetId);
    if (!winding && target) { this._faceNonHeroAttack(e, target); this._basicAttack(e, target); }
    // GAP-108: orig-ref/index.html jW @1894166, inclusive eight-second boundary.
    if (e.type === 'core' && this.time - e.lastHitTime >= PACING.coreRegenDelay) e.hp = Math.min(e.maxHp, e.hp + PACING.coreRegenPerSec * dt);
  }
  // orig-ref/index.html DW @1886925, zW @1887000: each camp member keeps its own live target.
  _wakeCamp(target, source) {
    const camp = this._camps.find(c => c.id === target.campId);
    for (const id of camp?.members ?? [target.id]) {
      const m = id === target.id ? target : this.getEntity(id);
      if (!m?.alive || m._returning) continue;
      const current = m.targetId == null ? null : this.getEntity(m.targetId);
      if (m === target) m._aggroAt = this.time;
      // _tickMonster checks the camp leash and recent attacker before switching live targets.
      if (current?.alive) continue;
      // GAP-062: re-engaging or taking over a dead target must not inherit atkCd.
      this._cancelBasicWindup(m);
      m.targetId = source.id;
      m._aggroAt = this.time;
      // A hit can arrive between monster ticks. Later hits must not postpone the cast.
      if (m.variant === 'abyss_drake' && m._specialAt < 0) m._specialAt = this.time + 4;
    }
  }
  _tickMonster(e, dt) {
    // orig-ref/index.html PW @1886399 and zW @1887000: breath owns the tick until it ends.
    if (e._breathUntil > this.time + 1e-8) { e.facing = e._breathFacing; return; }
    // GAP-067: orig-ref/index.html PW @1886399: apply recovery once, when the breath lock ends.
    if (e._breathUntil > 0) {
      e._breathUntil = 0;
      e.attackTimer = Math.max(e.attackTimer, .5);
    }
    const home = e._home || e._campHome;
    const campHome = e._campHome || home;
    let target = this.getEntity(e.targetId);
    // GAP-054/056: validate the current target every tick; leash is camp 9 + target width 3.
    if (e.targetId != null && (!this._validTarget(e, target) || distance(target, campHome) > 12 || distance(e, campHome) > 9)) {
      // GAP-062: Ga @1899088, zW @1887000: clear windup and cooldown before takeover/leash.
      this._cancelBasicWindup(e);
      target = null; e.targetId = null;
      // GAP-053: a recent valid non-neutral attacker can take over before the camp resets.
      const attacker = this.getEntity(e._lastAttackerId);
      const recentHit = Number.isFinite(e.lastHitTime) && e.lastHitTime >= this.time - 2.5 - 1e-8;
      if (distance(e, campHome) <= 9 && recentHit && attacker?.team !== 'neutral' &&
          this._validTarget(e, attacker) && distance(attacker, campHome) <= 9) {
        target = attacker; e.targetId = attacker.id; e._returning = false;
      } else e._returning = true;
    }
    if (e._returning) {
      this._cancelBasicWindup(e);
      // orig-ref/index.html zW @1887000: leaving combat resets the drake's first-breath timer.
      if (e.variant === 'abyss_drake') e._specialAt = -1;
      // GAP-057/058: return healing is 25% max HP/sec; arrival is independent of full health.
      e.hp = Math.min(e.maxHp, e.hp + e.maxHp * .25 * dt); this._setGoal(e, home.x, home.y);
      // GAP-078 (orig-ref/index.html zW @1887000): restore the home-to-center facing on return.
      if (distance(e, home) <= .3) { this._stop(e); e._returning = false; e.facing = Math.atan2(-home.y, -home.x); }
      this._move(e, dt); return;
    }
    // orig-ref/index.html zW @1887000: idle monsters heal; proximity alone never wakes them.
    if (!target) {
      this._cancelBasicWindup(e);
      // orig-ref/index.html zW @1887000: idle drakes have no active special timer.
      if (e.variant === 'abyss_drake') e._specialAt = -1;
      // GAP-059/060: idle healing is 5% max HP/sec and displaced monsters walk home.
      e.hp = Math.min(e.maxHp, e.hp + e.maxHp * .05 * dt);
      if (distance(e, home) > .6) { this._setGoal(e, home.x, home.y); this._move(e, dt); }
      else this._stop(e);
      return;
    }
    // orig-ref/index.html zW @1887000: start the four-second timer on the first combat tick.
    if (e.variant === 'abyss_drake' && e._specialAt < 0) e._specialAt = this.time + 4;
    // orig-ref/index.html PW @1886399 and zW @1887000: resolve breath before normal combat.
    // GAP-065: orig-ref/index.html zW @1887000: breathRadius (7.5) minus 1, inclusive.
    if (e.variant === 'abyss_drake' && this.time + 1e-8 >= e._specialAt && distance(e, target) <= 6.5) {
      // Breath owns this tick: do not release an interrupted ordinary attack during it.
      if (e._basicWindup) this._cancelBasicWindup(e);
      // GAP-479: orig-ref/index.html LW @1885472: zero-length aim keeps current facing.
      e._specialAt = this.time + 12;
      const facing = distance(e, target) <= 1e-4 ? e.facing : Math.atan2(target.y - e.y, target.x - e.x);
      // orig-ref/index.html PW @1886399: lock the direction for .9 + .8 seconds, including this tick.
      e._breathUntil = this.time + 1.7; e._breathFacing = facing; e.facing = facing;
      this._stop(e);
      this._effect('cast', e, { life: .9, radius: 7.5, facing, color: '#ff9e5b', cone: true, sourceId: e.id });
      for (let i = 0; i < 4; i++) this._pending.push({ kind: 'breath', at: this.time + .9 + i * .2, sourceId: e.id, x: e.x, y: e.y, facing, damage: e.ad * 3 / 4 });
      return;
    }
    // GAP-062: hold the locked target through windup, including the +2 range tolerance.
    if (e._basicWindup && e._basicWindup.targetId !== target.id) this._cancelBasicWindup(e);
    if (this._advanceBasicWindup(e)) return;
    // orig-ref/index.html zW @1887000: ordinary attacks and chase run only outside breath.
    if (distance(e, target) > e.range + target.radius) this._setGoal(e, target.x, target.y); else { this._stop(e); this._faceNonHeroAttack(e, target); this._basicAttack(e, target); }
    if (e.stunTimer <= 0) this._move(e, dt);
  }
  _updateVisibility() {
    const live = this.entities.filter(e => e.alive);
    for (const e of this.entities) {
      e.inBush = MAP.bushes.findIndex(p => contains(e, p));
      for (const team of TEAMS) {
        if (e.team === team || e.type === 'monster' || e.type === 'tower' || e.type === 'core') { e.visibleTo[team] = true; continue; }
        e.visibleTo[team] = live.some(a => {
          if (a.team !== team) return false;
          const sight = a.type === 'hero' || a.type === 'core' ? 13 : a.type === 'tower' ? 11 : 9;
          const d = distance(a, e); if (d > sight) return false;
          return e.inBush < 0 || e._revealedUntil > this.time || d <= 2.2 || contains(a, MAP.bushes[e.inBush]);
        });
      }
      e.visible = e.visibleTo.blue;
    }
  }
  step(delta) {
    this.hitShakes = [];
    if (!Number.isFinite(delta) || delta <= 0 || this.paused) return;
    const dt = Math.min(delta, .05); this._advanceEffects(dt);
    if (this.winner) return;
    this.time += dt; this.nextWaveIn = Math.max(0, this.nextWave - this.time);
    // Expiry precedes pending hits and bot/hero cast decisions in this tick.
    for (const h of this.entities) if (h.type === 'hero') this._expireFrost(h);
    for (const team of ['blue', 'red']) {
      if (this._blessing[team] > 0 && this._blessing[team] <= this.time) {
        // GAP-257: clear personal hero status even if no blessed minions remain.
        this._applyBlessing(team, false);
        this._blessing[team] = 0;
      }
    }
    // Update airborne positions before spatial queries and pending hits.
    for (const h of this.entities) {
      const leap = h._leap;
      if (!leap) continue;
      if (!h.alive || this.time + 1e-8 >= leap.at) {
        h._leap = null;
        if (h.alive) {
          const landing = this._correctLanding(h, leap) || { x: leap.startX, y: leap.startY };
          // The pending impact shares the leap object; update it before grid/hit queries.
          leap.x = h.x = landing.x; leap.y = h.y = landing.y;
        }
        continue;
      }
      const t = 1 - (leap.at - this.time) / leap.leapTime;
      h.x = leap.startX + (leap.x - leap.startX) * t;
      h.y = leap.startY + (leap.y - leap.startY) * t;
    }
    this._buildGrid();
    // GAP-527: orig-ref/index.html Fj @1916853 / CW @1884907.
    // noSpawns remains the legacy master switch; the two specific flags are independent.
    if (!this.options.noSpawns && !this.options.noWaves && this.time + 1e-8 >= this.nextWave) this._spawnWave();
    if (!this.options.noSpawns && !this.options.noCamps) {
      for (const camp of this._camps) if (!camp.members.length && this.time + 1e-8 >= camp.spawnAt) this._spawnCamp(camp);
    }
    this._processPending();
    if (!this.winner) this._advanceZones();
    if (this._aiProjectiles) this._aiProjectiles = this._aiProjectiles.filter(p => p.at > this.time && this.getEntity(p.sourceId)?.alive);
    const prevPos = new Map(); for (const e of this.entities) if (e.type === 'hero') prevPos.set(e, { x: e.x, y: e.y });
    if (!this.winner) this._runBots(dt);
    const length = this.entities.length;
    for (let i = 0; i < length; i++) {
      if (this.winner) break;
      const e = this.entities[i]; e.moving = false;
      if (e.alive) this._timers(e, dt);
      if (e.type === 'hero') this._tickHero(e, dt);
      else if (e.alive) {
        if (e.type === 'minion') this._tickMinion(e, dt);
        else if (e.type === 'tower' || e.type === 'core') this._tickStructure(e, dt);
        else if (e.type === 'monster') this._tickMonster(e, dt);
      }
      if (this.winner) break;
    }
    this._separateBodies();
    // GAP-520: orig-ref/index.html step @1938708 / hW @1877168 / YW @1895322.
    // Heal using post-separation coordinates, including heroes not ticked if
    // a core fell mid-frame. Dead heroes and enemy fountains never qualify.
    for (const h of this.entities) {
      if (!h.alive || h.type !== 'hero' || distance(h, MAP.fountains[h.team]) > MAP.fountainRadius) continue;
      h._fountainUntil = this.time + .3;
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * .12 * dt);
      h.mp = Math.min(h.maxMp, h.mp + h.maxMp * .12 * dt);
    }
    for (const [e, p] of prevPos) {
      if (e._walkWatch || e._walkAttemptAt === this.time) this._checkBotProgress(e, p, dt);
      if (e._teleportedAt === this.time) e._vx = e._vy = 0;
      else {
        e._vx = (e.x - p.x) / dt;
        e._vy = (e.y - p.y) / dt;
      }
    }
    if (!this.winner) {
      // GAP-532: orig-ref/index.html YW @1895200: 30Hz strictly every 15 ticks (0.5s), tolerate float drift and carry overshoot.
      const prevFountain = this._fountainAt;
      this._fountainAt = (prevFountain || 0) - dt;
      if (this._fountainAt <= 1e-8) {
        const carry = prevFountain != null && this._fountainAt < -1e-8 ? this._fountainAt : 0;
        this._fountainAt = Math.max(0, .5 + carry);
        for (const team of TEAMS) {
          const base = MAP.fountains[team];
          for (const e of this._near(base.x, base.y, MAP.fountainRadius)) if (e.team === OTHER[team]) this._damage(null, e, e.maxHp * .2, 'true', 'fountain');
        }
      }
    }
    this.entities = this.entities.filter(e => e.type === 'hero' || e.type === 'tower' || e.type === 'core' || e.alive || this.time - e._deadAt < .6);
    this._timeSinceGrid += dt;
    if (this._timeSinceGrid >= .2) { this._timeSinceGrid = 0; this._updateVisibility(); }
  }
}
