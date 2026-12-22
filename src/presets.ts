import type {
  ShardConfig,
  SnowParticleType,
  ThemePalette,
  TopStarStyle,
  TreeShapeType,
} from './types/config';

export interface PresetSkin {
  skinId: string;
  skinLabel: string;
  showMoon: boolean;
  theme: ThemePalette;
  codePoem: string[];
}

export interface TreePreset {
  treeShape: TreeShapeType;
  topStarStyle: TopStarStyle;
  snowParticleType: SnowParticleType;
  tracks: PresetSkin[];
}

export type PresetKey =
  | '01_ice_aurora'
  | '02_rose_champagne'
  | '03_crimson_moon'
  | '04_emerald_gold'
  | '05_twilight_violet'
  | '06_amber_hearth';

// sRGB swatches tuned for ACES Filmic + Bloom (threshold 0.92).
// Horizon and fog share the same colour so the ice lake and sky merge seamlessly.
function skin(
  skinId: string,
  skinLabel: string,
  showMoon: boolean,
  bloomStrength: number,
  night: string,
  tree: string,
  silk: string,
  sky: string,
  light: string,
  codePoem: string[]
): PresetSkin {
  const [bgTop, bgHorizon, lakeTint] = night.split(' ');
  const [treeCore, treePrimary, treeSecondary] = tree.split(' ');
  const [ribbonA, ribbonB, ornament] = silk.split(' ');
  const [auroraA, auroraB, auroraC] = sky.split(' ');
  const [shockwave, snowColor, accent] = light.split(' ');
  return {
    skinId,
    skinLabel,
    showMoon,
    theme: {
      bgTop,
      bgHorizon,
      fog: bgHorizon,
      treeCore,
      treePrimary,
      treeSecondary,
      ribbonA,
      ribbonB,
      ornament,
      auroraA,
      auroraB,
      auroraC,
      lakeTint,
      shockwave,
      snowColor,
      accent,
      bloomStrength,
    },
    codePoem: [`// ${skinId}.glsl`, ...codePoem],
  };
}

function preset(treeShape: TreeShapeType, ...tracks: PresetSkin[]): TreePreset {
  return {
    treeShape,
    topStarStyle: 'five_point_flare',
    snowParticleType: 'fine_snow',
    tracks,
  };
}

export const PRESETS: Record<PresetKey, TreePreset> = {
  '01_ice_aurora': preset(
    'classic_cone',
    skin(
      'arctic_aurora',
      '冰蓝极光雪夜',
      false,
      0.42,
      '#02040a #050d1c #030710',
      '#dff4ff #90d2ff #5b9ad6',
      '#e8f6ff #ffffff #d4f0ff',
      '#24dfb5 #6e5ae6 #3898f8',
      '#bceaff #e8f4ff #9ad8ff',
      [
        'const lake = freeze(midnight);',
        'for (const flake of snow) {',
        '  lake.keep(flake.light);',
        '}',
        'aurora.unfold({{beatDropMs}});',
        '// 雪落在冰上，光留在水下',
      ]
    ),
    skin(
      'crimson_moonlight',
      '绯夜月影 · 烛火琉璃',
      true,
      0.42,
      '#050207 #140712 #0b040a',
      '#ffe0a8 #e2587a #942b4c',
      '#f3aa7e #ea6280 #ffd7a0',
      '#c8325f #5d6fa6 #e37b58',
      '#ffc096 #ffe0e8 #f5a3b5',
      [
        'const moon = lake.reflect(sky);',
        'while (wind.isAwake()) {',
        '  candle.lean(toward(moon));',
        '}',
        '// 风过，烛影碰了碰月亮',
      ]
    ),
    skin(
      'champagne_jazz',
      '香槟熔金 · 爵士微醺夜',
      false,
      0.44,
      '#050409 #150e1b #0c0811',
      '#fff2cf #f2c679 #b87e52',
      '#fae09e #f0b968 #ffe8ba',
      '#dba04b #754f9e #e8bf78',
      '#ffe2a6 #ffe8b8 #f5d08a',
      [
        'const glass = pour(starlight);',
        'on(lastNote, () => {',
        '  glass.ring(softly);',
        '});',
        '// 曲终，杯沿还留着一圈金光',
      ]
    )
  ),

  '02_rose_champagne': preset(
    'classic_cone',
    skin(
      'rose_quartz',
      '粉晶香槟',
      false,
      0.39,
      '#06040a #180e19 #0d0710',
      '#ffede1 #e7a6ad #a66580',
      '#f8d8bd #e9a89e #fce1cd',
      '#bc7186 #846a9a #ddb28a',
      '#f8cebd #fcebee #f2b9ae',
      [
        'const petal = dawn.fold();',
        'if (snow.touches(petal)) {',
        '  winter.blush();',
        '}',
        '// 一片雪，替玫瑰红了脸',
      ]
    ),
    skin(
      'dusty_petal',
      '暮粉星海',
      false,
      0.40,
      '#050510 #120f23 #090817',
      '#f9e3f1 #cd8faf #856097',
      '#eabccd #b393cd #efd5dc',
      '#a0608d #655da8 #c999a6',
      '#edc6df #f1e3f1 #dfabc9',
      [
        'const letter = dusk.open();',
        'stars.forEach(dot => {',
        '  letter.add(dot);',
        '});',
        '// 写到黄昏，句点都成了星星',
      ]
    ),
    skin(
      'golden_hush',
      '暖金微光',
      false,
      0.41,
      '#070509 #160e14 #0c080d',
      '#fff1d9 #e9c08e #b07566',
      '#f6d7aa #e5ab8b #fae2bf',
      '#ca905e #926382 #ddb48d',
      '#f9dcaf #f8e8d8 #edc79e',
      [
        'const hour = hold(goldenLight);',
        'clock.pause();',
        'tea.steamInto(hour);',
        '// 热茶升起时，让钟慢一刻',
      ]
    )
  ),

  '03_crimson_moon': preset(
    'crystal_pine',
    skin(
      'garnet_eclipse',
      '绯红冷月',
      true,
      0.40,
      '#05030a #150716 #0b040d',
      '#ffe2d6 #ce506b #822c4b',
      '#e5afad #c95c79 #f6c9bb',
      '#a93657 #566d9c #c87370',
      '#f6b3ac #e8e4f5 #e892a6',
      [
        'const veil = silk.dye("garnet");',
        'moon.rise(behind(veil));',
        'ice.catch(moon.edge);',
        '// 绯色的夜，镶了一道冷银边',
      ]
    ),
    skin(
      'plum_frost',
      '暗紫银霜',
      false,
      0.40,
      '#04040c #100b1c #080610',
      '#eee6fa #ac91c9 #665181',
      '#dbd2ec #ad94cb #e5dfef',
      '#855585 #575f9d #a28eaf',
      '#dacdee #e8e7f5 #c7b1df',
      [
        'for (const pine of forest) {',
        '  frost.trace(pine.needles);',
        '}',
        'night.lowerVoice();',
        '// 霜把松针一根一根描亮',
      ]
    ),
    skin(
      'ember_afterglow',
      '烬火暖金',
      false,
      0.42,
      '#070407 #190e10 #0d0709',
      '#ffeac6 #e9a161 #a34d38',
      '#f8c78c #de835e #f7d19c',
      '#c25e42 #804a64 #dc995f',
      '#ffcea0 #ffe3cd #f3b884',
      [
        'const spark = ashes.find(last);',
        'if (spark) {',
        '  palms.shelter(spark);',
        '}',
        '// 掌心留住最后一点火星',
      ]
    )
  ),

  '04_emerald_gold': preset(
    'crystal_pine',
    skin(
      'polar_jade',
      '极光翠绿',
      false,
      0.40,
      '#020809 #061817 #03100f',
      '#e4f7e7 #65c3a5 #317d72',
      '#b4e2c6 #dbca91 #efdeaf',
      '#33b48e #446e99 #95bda1',
      '#bcead6 #e3f4ed #90d6ba',
      [
        'const north = sky.compass();',
        'pine.pointTo(north);',
        'aurora.tie(pine, sky);',
        '// 松梢系着一条会动的绿丝带',
      ]
    ),
    skin(
      'teal_inlet',
      '冰湖青金',
      false,
      0.41,
      '#02070d #061523 #030b14',
      '#e0f1ec #68b5c0 #336e88',
      '#a1d9dc #e0c68e #efdaad',
      '#299d99 #506dae #7dbad0',
      '#bce4eb #e1f0f4 #96ced5',
      [
        'const coin = sun.lastRay();',
        'lake.accept(coin);',
        'return ripple.inGold();',
        '// 落日投进湖里，漾开一圈金',
      ]
    ),
    skin(
      'pine_lantern',
      '松林暖金',
      false,
      0.42,
      '#040807 #101813 #080e0c',
      '#fcf0cd #d5bd78 #68835e',
      '#e9d296 #98ba8e #f7e6b2',
      '#56926e #446d79 #c6aa69',
      '#f8e1ac #f1edd7 #e6d095',
      [
        'for (const turn of path) {',
        '  pine.hang(lantern, turn);',
        '}',
        'home.openDoor();',
        '// 每个转弯，都有一盏灯等你',
      ]
    )
  ),

  '05_twilight_violet': preset(
    'double_helix',
    skin(
      'violet_hour',
      '暮色星紫',
      false,
      0.39,
      '#040511 #100f24 #070819',
      '#ede5ff #aa94da #605598',
      '#d8c8f0 #9695d6 #e0d4ef',
      '#896aae #505b9f #749cc3',
      '#d5c9f2 #e7e6fc #beaee9',
      [
        'const thread = dusk.unwind();',
        'orbit.twist(thread, twice);',
        'stars.follow(orbit);',
        '// 两缕暮色，绕成同一条轨道',
      ]
    ),
    skin(
      'blue_orbit',
      '幻蓝银河',
      false,
      0.41,
      '#020511 #08132a #040a18',
      '#deecff #81aeea #465eaa',
      '#bee0fe #969bdb #d3e6fa',
      '#438db1 #5957a9 #719ad8',
      '#bedafa #e0edff #a5bff0',
      [
        'const tide = galaxy.listen();',
        'while (tide.rises()) {',
        '  coast.moveCloser();',
        '}',
        '// 银河涨潮，两岸靠近了一点',
      ]
    ),
    skin(
      'silver_perigee',
      '银月清辉',
      true,
      0.38,
      '#040611 #101628 #080c16',
      '#edf4ff #b5c8e5 #7586ad',
      '#d6e2f8 #aab4d7 #edf0f8',
      '#769aaa #686797 #93aede',
      '#d8e6ff #e9f1fa #c3d5ed',
      [
        'const arc = moon.draw();',
        'lake.mirror(arc);',
        'return circle.close();',
        '// 半弯月和倒影，刚好凑成圆',
      ]
    )
  ),

  '06_amber_hearth': preset(
    'classic_cone',
    skin(
      'amber_hearth',
      '琥珀壁炉',
      false,
      0.41,
      '#080506 #1b110d #0d0908',
      '#fff0cd #eeb165 #af6239',
      '#f7d497 #e3975a #ffdfaa',
      '#cb823d #894f57 #d8aa6c',
      '#ffda9a #fcead6 #f2c486',
      [
        'const fire = light(hearth);',
        'fire.crackle(softly);',
        'winter.dry(mittens);',
        '// 手套晾在炉边，指尖慢慢回暖',
      ]
    ),
    skin(
      'toffee_snow',
      '焦糖暖雪',
      false,
      0.40,
      '#080609 #1b1214 #0e090c',
      '#ffedd9 #dca582 #975943',
      '#f3c8a0 #cb8c70 #f7dbc1',
      '#b97e59 #815666 #d89c71',
      '#f5c8a8 #fbe8dc #e9b698',
      [
        'const cup = cocoa.fill();',
        'snow.landOn(window);',
        'cup.draw(fog, window);',
        '// 窗外落雪，窗里起雾',
      ]
    ),
    skin(
      'winter_coda',
      '冰蓝尾声',
      false,
      0.40,
      '#02060c #071525 #040b14',
      '#e3f3fd #93c7e2 #547eaa',
      '#cbe5f3 #9ebddd #dfebfa',
      '#438e96 #5b6f9d #6dacce',
      '#c1e8f8 #e5f2fc #a4d2ea',
      [
        'const dawn = ice.turnBlue();',
        'hearth.sleep();',
        'keep(warmth, until(dawn));',
        '// 炉火睡了，天边亮起第一抹蓝',
      ]
    )
  ),
};

export function isPresetKey(value: string | null | undefined): value is PresetKey {
  return Boolean(value && Object.prototype.hasOwnProperty.call(PRESETS, value));
}

export function applyPresetOverride(config: ShardConfig, presetKey: PresetKey): ShardConfig {
  const chosen = PRESETS[presetKey];
  const beatDropMs = String(config.intro?.beatDropMs ?? 3600);

  return {
    ...config,
    treeShape: chosen.treeShape,
    topStarStyle: chosen.topStarStyle,
    snowParticleType: chosen.snowParticleType,
    tracks: config.tracks.map((track, idx) => {
      const skinItem = chosen.tracks[idx % chosen.tracks.length];
      return {
        ...track,
        skinId: skinItem.skinId,
        skinLabel: skinItem.skinLabel,
        showMoon: skinItem.showMoon,
        theme: { ...skinItem.theme },
        codePoem: skinItem.codePoem.map((line) => line.replace(/\{\{beatDropMs\}\}/g, beatDropMs)),
      };
    }),
  };
}
