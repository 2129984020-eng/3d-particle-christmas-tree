import * as THREE from 'three';

/**
 * Renders a calligraphic ice signature onto an alpha-transparent high-DPI canvas texture.
 */
export function createSignatureTexture(signatureText: string, accentHex = '#9ad8ff'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 420;
  const ctx = canvas.getContext('2d')!;

  const parts = signatureText.split('·').map((s) => s.trim());
  const mainScript = parts[0] || signatureText;
  const authorName = parts.length > 1 ? parts.slice(1).join(' · ') : '';

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.save();
  ctx.shadowColor = accentHex;
  ctx.shadowBlur = 34;
  ctx.fillStyle = 'rgba(235, 248, 255, 0.94)';
  ctx.font = '400 132px "Great Vibes", "Cormorant Garamond", Georgia, serif';
  const scriptY = authorName ? 175 : 210;
  ctx.fillText(mainScript, canvas.width / 2, scriptY);
  ctx.restore();

  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.65)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.97)';
  ctx.font = '400 132px "Great Vibes", "Cormorant Garamond", Georgia, serif';
  ctx.fillText(mainScript, canvas.width / 2, scriptY);
  ctx.restore();

  if (authorName) {
    const yLine = 296;
    const gradL = ctx.createLinearGradient(610, yLine, 845, yLine);
    gradL.addColorStop(0, 'rgba(255,255,255,0)');
    gradL.addColorStop(1, 'rgba(225,244,255,0.55)');
    ctx.strokeStyle = gradL;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(610, yLine);
    ctx.lineTo(845, yLine);
    ctx.stroke();

    const gradR = ctx.createLinearGradient(1203, yLine, 1438, yLine);
    gradR.addColorStop(0, 'rgba(225,244,255,0.55)');
    gradR.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = gradR;
    ctx.beginPath();
    ctx.moveTo(1203, yLine);
    ctx.lineTo(1438, yLine);
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 18;
    ctx.fillStyle = 'rgba(235, 245, 255, 0.9)';
    ctx.font = '400 38px "Cormorant Garamond", "Space Grotesk", serif';
    const spaced = `·  ${authorName.split('').join(' ')}  ·`;
    ctx.fillText(spaced, canvas.width / 2, yLine + 2);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a 100% true-to-original Polaroid front card texture:
 * - Zero yellowing, zero warm vintage wash, zero color filters over the photo area (1:1 faithful pixels!)
 * - Crisp cool-white museum gallery photo paper border (#eef1f5 + ultra-subtle fiber texture)
 *   safely below BloomEffect luminanceThreshold so paper stays pristine without glare
 */
export function createPolaroidFrontTexture(
  img: HTMLImageElement,
  caption: string,
  date: string,
  cropY = 0.45,
  isLandscape = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = isLandscape ? 1024 : 840;
  canvas.height = isLandscape ? 860 : 1040;
  const ctx = canvas.getContext('2d')!;

  // Pure cool-white gallery photo paper (#eef1f5 base, avoiding pure #ffffff bloom glare)
  const paperGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  paperGrad.addColorStop(0, '#f1f4f8');
  paperGrad.addColorStop(0.5, '#eef1f5');
  paperGrad.addColorStop(1, '#e8edf3');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Ultra-subtle neutral fine paper fiber texture (strictly drawn BEFORE photo so photo pixels remain 100% untouched)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.014)';
  for (let i = 0; i < 1100; i++) {
    const x = (i * 197.3) % canvas.width;
    const y = (i * 353.7) % canvas.height;
    ctx.fillRect(x, y, 2, 1);
  }

  const padX = isLandscape ? 46 : 44;
  const padTop = 44;
  const bottomStrip = isLandscape ? 172 : 196;
  const photoW = canvas.width - padX * 2;
  const photoH = canvas.height - padTop - bottomStrip;

  // Compute cover crop respecting natural dimensions & smart vertical focus
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = photoW / photoH;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) * 0.5;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) * Math.min(1, Math.max(0, cropY));
  }

  // Crisp 1px recess hairline OUTSIDE the photo region (zero overlay on actual image pixels)
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX - 1, padTop - 1, photoW + 2, photoH + 2);

  // 1:1 raw unmodified photograph draw — ZERO tint, ZERO shadow wash, ZERO filter!
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1.0;
  ctx.drawImage(img, sx, sy, sw, sh, padX, padTop, photoW, photoH);

  // Bottom Polaroid caption & mono date stamp in crisp deep slate ink
  const stripCenterY = padTop + photoH + bottomStrip * 0.46;
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '500 34px "Cormorant Garamond", "PingFang SC", "Microsoft YaHei", serif';
  ctx.fillText(caption, canvas.width / 2, stripCenterY - 12);

  ctx.fillStyle = '#64748b';
  ctx.font = '400 20px "JetBrains Mono", monospace';
  ctx.fillText(date, canvas.width / 2, stripCenterY + 34);

  // Delicate outer card hairline edge
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, canvas.width - 2, canvas.height - 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws a minimalist letterpress hexagonal snowflake postmark watermark in the top-right corner.
 */
function drawSnowflakePostmark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.18);
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.24)';
  ctx.fillStyle = 'rgba(71, 85, 105, 0.24)';

  // Outer & inner concentric postmark rings
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, radius - 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Minimalist 6-fold geometric snowflake emblem inside the stamp
  const arm = radius * 0.54;
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(ca * arm, sa * arm);
    ctx.stroke();

    // Delicate chevron V-branch on each arm
    const mid = arm * 0.58;
    const twig = arm * 0.28;
    const mx = ca * mid;
    const my = sa * mid;
    for (const s of [-1, 1]) {
      const ba = a + s * (Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(ba) * twig, my + Math.sin(ba) * twig);
      ctx.stroke();
    }
  }

  // Subtle postal cancellation wave lines extending left from the ring
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.16)';
  for (let row = -1; row <= 1; row++) {
    const y0 = row * 9;
    ctx.beginPath();
    ctx.moveTo(-radius - 46, y0);
    ctx.bezierCurveTo(-radius - 32, y0 - 4, -radius - 20, y0 + 4, -radius - 6, y0);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Generates the luxury light frost-white frosted thick cardstock Polaroid reverse side:
 * - Light mist-white cardstock (#edf1f6 -> #e3e9f2) + fine tactile paper fiber grain
 * - Ultra-thin silver-gray & subtle theme-accent inner hairline frames
 * - Minimalist corner hexagonal snowflake postmark watermark
 * - High-contrast deep charcoal serif typography (#1e293b / #475569)
 */
export function createPolaroidBackTexture(
  caption: string,
  note: string,
  date: string,
  accentHex = '#9ad8ff',
  isLandscape = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = isLandscape ? 1024 : 840;
  canvas.height = isLandscape ? 860 : 1040;
  const ctx = canvas.getContext('2d')!;

  // Light mist-white frosted heavyweight cotton cardstock (#edf1f6 -> #e3e9f2)
  const bg = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  bg.addColorStop(0, '#edf1f6');
  bg.addColorStop(0.55, '#e8edf4');
  bg.addColorStop(1, '#e3e9f2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle physical paper grain micro-texture
  ctx.fillStyle = 'rgba(30, 41, 59, 0.016)';
  for (let i = 0; i < 1500; i++) {
    const x = (i * 211.7) % canvas.width;
    const y = (i * 389.3) % canvas.height;
    ctx.fillRect(x, y, 2, 1);
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  for (let i = 0; i < 700; i++) {
    const x = (i * 313.1 + 17) % canvas.width;
    const y = (i * 179.9 + 29) % canvas.height;
    ctx.fillRect(x, y, 1, 2);
  }

  // Outer silver-slate hairline frame + delicate inner theme-tinted frame
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.30)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);

  ctx.save();
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.36;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);
  ctx.restore();

  // Minimalist hexagonal snowflake postmark watermark in top-right corner
  drawSnowflakePostmark(ctx, canvas.width - 108, 110, 42);

  // Refined centered accent dash above date
  ctx.save();
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(canvas.width / 2 - 26, 122, 52, 2.5);
  ctx.restore();

  // Date stamp
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '400 23px "JetBrains Mono", monospace';
  ctx.fillText(date, canvas.width / 2, 174);

  // Card Title
  ctx.fillStyle = '#1e293b';
  ctx.font = '500 44px "Cormorant Garamond", "PingFang SC", "Microsoft YaHei", serif';
  ctx.fillText(caption, canvas.width / 2, 248);

  // Delicate hairline divider beneath title
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(canvas.width / 2 - 74, 294);
  ctx.lineTo(canvas.width / 2 + 74, 294);
  ctx.stroke();

  // Wrapped personal note in crisp deep charcoal serif
  ctx.fillStyle = '#1e293b';
  ctx.font = '400 35px "Cormorant Garamond", "PingFang SC", "Microsoft YaHei", serif';
  const maxWidth = canvas.width - 156;
  const lines = wrapMixedText(ctx, note, maxWidth);
  const lineH = 60;
  const startY = canvas.height * 0.52 - ((lines.length - 1) * lineH) * 0.5 + 26;
  lines.forEach((line, idx) => {
    ctx.fillText(line, canvas.width / 2, startY + idx * lineH);
  });

  // Footer flip hint
  ctx.fillStyle = 'rgba(71, 85, 105, 0.62)';
  ctx.font = '400 19px "JetBrains Mono", monospace';
  ctx.fillText('TAP TO FLIP BACK', canvas.width / 2, canvas.height - 82);

  // Outer card crisp highlight edge
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, canvas.width - 2, canvas.height - 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function wrapMixedText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of Array.from(text)) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}
