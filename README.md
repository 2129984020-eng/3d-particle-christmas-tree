<div align="center">

# 3D Particle Christmas Tree

**Interactive WebGL Stardust Christmas Tree · Silk Aurora Dome · 3D Polaroid Memory Nebula**

*By **kyoXJ Studio · 湘大 KyoCrow***

[![Live Demo](https://img.shields.io/badge/Live%20Demo-tree.kyoxj.com-0ea5e9?style=for-the-badge)](https://tree.kyoxj.com)
[![Website](https://img.shields.io/badge/Studio-kyoxj.com-6366f1?style=for-the-badge)](https://kyoxj.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge)](./LICENSE)

[简体中文](#简体中文) · [English](#english)

</div>

---

<p align="center">
  <img src="docs/preview-tree.png" alt="3D Particle Christmas Tree - Aurora Night" width="100%" />
</p>

<p align="center">
  <img src="docs/preview-nebula.png" alt="3D Polaroid Memory Nebula" width="100%" />
</p>

---

<a id="简体中文"></a>
## 简体中文

一个基于 **Three.js + 自定义 GLSL 着色器 + Postprocessing Bloom + Web Audio FFT 实时音画同步** 的电影级 3D 粒子圣诞树开源项目。零后端依赖、纯静态开箱即用，自带 3 首零版权程序化合成冬夜氛围音乐与 6 张冬夜主题示例图，点击即响、卡点爆开。

- **在线体验**：[https://tree.kyoxj.com](https://tree.kyoxj.com)
- **工作室主页**：[https://kyoxj.com](https://kyoxj.com)（kyoXJ Studio · 湘大 KyoCrow）

### ✨ 核心亮点
- **4 秒超新星卡点开场**：水滴晶格回弹 → 子弹时间凝滞 → 精准踩点 `beatDropMs` 粒子冲击波爆开成树。
- **实时音频响应**：Web Audio API 双碟平滑交叉淡入淡出（1.0s Crossfade）与 8 段频谱律动，树身呼吸与星尘丝带随低频鼓点实时共振。
- **3D 拍立得星海画廊**：点击右上角「星云」或双击树身，粒子树化作环绕星海，悬浮 3D 拍立得卡片支持聚焦与弹簧物理 180° 翻面阅读背面寄语。
- **6 套精调视觉主题预设**：通过 URL 参数 `?preset=` 一键切换 6 套不同树形、极光色盘与 GLSL 代码诗。
- **桌面 & 移动端自适应**：自动识别横竖屏与设备性能，桌面 16:9 与手机 9:16 均有流畅渲染与优雅留白。

---

### 🚀 3 步定制你的专属圣诞树

#### 第 1 步：替换音乐与照片
- 将你的背景音乐（MP3）放入 `public/audio/` 目录；
- 将你的纪念照片（WebP / JPG / PNG）放入 `public/photos/` 目录。

#### 第 2 步：修改配置文件
编辑 `public/config.json`：
- 修改 `signature`（落款标题）、`intro.beatDropMs`（首曲爆开卡点毫秒数）；
- 修改 `tracks` 中的歌名、歌手、音频文件路径 `src`、主题色板与左侧代码诗 `codePoem`；
- 修改 `gallery.items` 中的照片路径 `src`、日期 `date`、正面标题 `caption` 与背面手写寄语 `note`。

#### 第 3 步：本地运行或一键部署
```bash
npm install
npm run dev
```
生产打包：
```bash
npm run build
```
将生成的 `dist/` 目录直接拖入 **Cloudflare Pages** 或连接 **Vercel / GitHub Pages** 即可免费上线（纯静态站点，无需任何服务器）。

---

### 🎨 6 套预设主题一键切换

在链接后加上 `?preset=<预设名>` 即可直接体验对应主题（覆盖树形、极光色盘与代码诗）：

| 预设参数 | 树形 | 氛围风格 | 在线直达 |
| --- | --- | --- | --- |
| `01_ice_aurora` | 经典锥形 | 冰蓝极光雪夜 / 绯夜月影 / 香槟熔金 | [体验](https://tree.kyoxj.com/?preset=01_ice_aurora) |
| `02_rose_champagne` | 经典锥形 | 粉晶香槟 / 暮粉星海 / 暖金微光 | [体验](https://tree.kyoxj.com/?preset=02_rose_champagne) |
| `03_crimson_moon` | 晶松树形 | 绯红冷月 / 暗紫银霜 / 烬火暖金 | [体验](https://tree.kyoxj.com/?preset=03_crimson_moon) |
| `04_emerald_gold` | 晶松树形 | 极光翠绿 / 冰湖青金 / 松林暖金 | [体验](https://tree.kyoxj.com/?preset=04_emerald_gold) |
| `05_twilight_violet` | 双螺旋星轨 | 暮色星紫 / 幻蓝银河 / 银月清辉 | [体验](https://tree.kyoxj.com/?preset=05_twilight_violet) |
| `06_amber_hearth` | 经典锥形 | 琥珀壁炉 / 焦糖暖雪 / 冰蓝尾声 | [体验](https://tree.kyoxj.com/?preset=06_amber_hearth) |

---

### 🕹️ 交互手势指南
- **首屏轻点任意位置**：解锁音频并启动 4 秒卡点超新星成树开场。
- **拖拽旋转 / 滚轮缩放**：360° 欣赏冰湖镜面倒影与丝绸极光穹顶。
- **双击树身 / 点击右上角「星云」**：在「粒子圣诞树」与「3D 拍立得星海」之间平滑切换。
- **点击拍立得卡片**：首次点击飞至镜头前聚焦，再次点击触发 180° 弹簧翻面查看背面寄语。
- **点击树顶星芒**：触发极光流星雨彩蛋。
- **底部胶囊播放器**：切换 3 首冬夜配乐（同步切换对应极光皮肤与代码诗）、播放/暂停或展开歌单。

---

<a id="english"></a>
## English

A cinematic, zero-backend **3D WebGL Particle Christmas Tree** built with **Three.js, custom GLSL shaders, Postprocessing Bloom, and real-time Web Audio FFT reactivity**. Ships ready to run out of the box with 3 royalty-free procedural winter ambient tracks and 6 procedural winter-night Polaroid artworks.

- **Live Demo**: [https://tree.kyoxj.com](https://tree.kyoxj.com)
- **Studio**: [https://kyoxj.com](https://kyoxj.com) (kyoXJ Studio · KyoCrow)

### ✨ Highlights
- **Beat-Synced Supernova Intro**: Crystalline bounce → bullet-time suspension → particle shockwave bloom locked to `beatDropMs`.
- **Audio-Reactive Visuals**: Dual-deck Web Audio engine with 1.0s crossfades and real-time FFT spectrum driving tree pulse and stardust ribbons.
- **3D Polaroid Memory Nebula**: Double-click the tree or tap **星云 (Nebula)** to unfold orbiting 3D Polaroid cards; click any card to focus, click again for a spring-physics 180° flip revealing the reverse note.
- **6 Curated Visual Presets**: Switch tree geometry, aurora palettes, and code poems on the fly via `?preset=01_ice_aurora` through `?preset=06_amber_hearth`.

### 🚀 Customize Your Tree in 3 Steps
1. **Replace Assets**: Put your MP3 files in `public/audio/` and photos (WebP/JPG/PNG) in `public/photos/`.
2. **Edit `public/config.json`**: Update `signature`, `intro.beatDropMs`, track metadata/themes, and `gallery.items` captions & notes.
3. **Run or Deploy**:
   ```bash
   npm install
   npm run dev
   # Production build -> deploy dist/ to Cloudflare Pages, Vercel, or any static host
   npm run build
   ```

### 📄 License
MIT © 2026 **kyoXJ Studio / KyoXJ**
