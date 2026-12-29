// docu-motion – Offline-Stage (Three.js ES-Modul ohne externe Addons/CDNs)

import {
  createVectorPathsController,
  ANNOTATION_KINDS,
  ANNOTATION_STYLES,
  normalizeAnnotation,
  renderAnnotationsToCanvas,
} from './vector-paths.js';

const errorBox = document.getElementById('vendor-error');

function showVendorError(err) {
  errorBox.style.display = 'block';
  errorBox.innerHTML = [
    '<strong>Lokales Three.js-Modul konnte nicht geladen werden.</strong><br><br>',
    'Bitte lege <code>three.module.js</code> (und bei neueren Releases auch ',
    '<code>three.core.js</code> aus dem <code>build/</code>-Ordner von Three.js) ',
    'in <code>web/vendor/three/</code> ab und starte über einen lokalen HTTP-Server ',
    '(z. B. <code>python3 -m http.server 8080 --directory web</code>).<br><br>',
    `Detail: <code>${String(err && err.message ? err.message : err)}</code>`,
  ].join('');
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function rectToUvVec4(rect) {
  // Eingabe: x,y,w,h in Bildkoordinaten (y=0 oben) -> UV (y=0 unten)
  const minX = rect.x;
  const maxX = rect.x + rect.w;
  const minY = 1.0 - (rect.y + rect.h);
  const maxY = 1.0 - rect.y;
  return [minX, minY, maxX, maxY];
}

function createDemoDocumentCanvas() {
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 900;
  const ctx = c.getContext('2d');

  // Papiergrund
  const bg = ctx.createRadialGradient(640, 440, 120, 640, 450, 780);
  bg.addColorStop(0, '#efe3c6');
  bg.addColorStop(1, '#c9b489');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Feine Faserlinien
  ctx.strokeStyle = 'rgba(110, 86, 52, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 180; i++) {
    const y = (i * 5) % c.height;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(c.width, y + ((i % 3) - 1) * 4);
    ctx.stroke();
  }

  // Rahmen
  ctx.strokeStyle = '#5f4930';
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 42, c.width - 84, c.height - 84);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(52, 52, c.width - 104, c.height - 104);

  // Kopfbereich
  ctx.fillStyle = '#2d2217';
  ctx.textAlign = 'center';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText('STADTARCHIV · URKUNDE NR. 1894-B', c.width / 2, 138);
  ctx.font = 'italic 22px Georgia, serif';
  ctx.fillStyle = '#59442e';
  ctx.fillText('Protokoll-Auszug zur Brückenbau-Kommission (Synthetische Testdatei)', c.width / 2, 178);

  ctx.strokeStyle = '#6f5538';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(110, 206);
  ctx.lineTo(c.width - 110, 206);
  ctx.stroke();

  // Textblöcke
  ctx.textAlign = 'left';
  ctx.fillStyle = '#33261a';
  ctx.font = '24px Georgia, serif';
  const lines = [
    'Am 14. Oktober des Jahres 1894 trat die Kommission',
    'zur Prüfung der Fundamente am westlichen Flussufer',
    'zusammen. Die Messungen zeigten tragfähigen Kies',
    'in vier Metern Tiefe unter dem Herbstwasserstand.',
    '',
    'Beschluss: Das Mauerwerk ist aus Ziegelstein im',
    'Kalkmörtelverband auszuführen und durch eine',
    'doppelte Bogenreihe gegen Hochwasser zu sichern.',
    '',
    'Der vorliegende Plan liegt dem Protokoll als',
    'beglaubigte Kopie bei. Einwände der Anrainer',
    'sind binnen vierzehn Tagen schriftlich einzureichen.',
  ];
  lines.forEach((line, idx) => {
    // Max. Breite begrenzen, damit der Text auf Linux-Systemen nicht in den Stempel ragt
    ctx.fillText(line, 96, 270 + idx * 42, 680);
  });

  // Eingeklebtes Archivbild oben rechts
  ctx.save();
  ctx.fillStyle = '#f5ecd6';
  ctx.fillRect(790, 240, 380, 250);
  ctx.strokeStyle = '#4e3b28';
  ctx.lineWidth = 2;
  ctx.strokeRect(790, 240, 380, 250);
  const photo = ctx.createLinearGradient(804, 254, 804, 476);
  photo.addColorStop(0, '#cfc2a6');
  photo.addColorStop(0.55, '#8a7a60');
  photo.addColorStop(1, '#4b4032');
  ctx.fillStyle = photo;
  ctx.fillRect(804, 254, 352, 222);
  // Vereinfachte Brücke
  ctx.fillStyle = '#30271e';
  ctx.fillRect(804, 382, 352, 22);
  ctx.beginPath();
  ctx.arc(910, 444, 52, Math.PI, 0);
  ctx.arc(1050, 444, 52, Math.PI, 0);
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#30271e';
  ctx.stroke();
  ctx.restore();

  // Siegel & Stempel unten rechts (Standard-Cutout-Bereich)
  ctx.save();
  ctx.strokeStyle = '#2d3f6b';
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 4]);
  ctx.strokeRect(825, 560, 320, 210);
  ctx.setLineDash([]);

  ctx.fillStyle = '#2d3f6b';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText('EINGEGANGEN', 850, 610);
  ctx.font = '18px Georgia, serif';
  ctx.fillText('18. OKT. 1894', 850, 642);
  ctx.fillText('Registratur II', 850, 672);

  // Wachssiegel
  const seal = ctx.createRadialGradient(1060, 680, 10, 1060, 680, 58);
  seal.addColorStop(0, '#b94435');
  seal.addColorStop(0.7, '#7e2118');
  seal.addColorStop(1, '#4d120d');
  ctx.fillStyle = seal;
  ctx.beginPath();
  ctx.arc(1060, 680, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d7846d';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(1060, 680, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f2cfb8';
  ctx.textAlign = 'center';
  ctx.font = 'bold 22px Georgia, serif';
  ctx.fillText('1894', 1060, 688);
  ctx.restore();

  // Unterschrift links unten
  ctx.strokeStyle = '#261e16';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(106, 760);
  ctx.bezierCurveTo(170, 710, 220, 795, 290, 745);
  ctx.bezierCurveTo(330, 715, 360, 770, 430, 750);
  ctx.stroke();
  ctx.font = '18px Georgia, serif';
  ctx.fillStyle = '#4f3d2a';
  ctx.fillText('Vorsitzender der Kommission', 106, 792);

  return c;
}

function createDemoDepthCanvas() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 360;
  const ctx = c.getContext('2d');

  // Hinten dunkel -> vorne hell (für sofort sichtbares 2.5D-Testbild)
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, '#181818');
  g.addColorStop(0.55, '#686868');
  g.addColorStop(1, '#dedede');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);

  // Vordergrund-Hervorhebung im Siegel-/Foto-Bereich
  const bump1 = ctx.createRadialGradient(392, 146, 10, 392, 146, 95);
  bump1.addColorStop(0, 'rgba(255,255,255,0.85)');
  bump1.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = bump1;
  ctx.fillRect(0, 0, c.width, c.height);

  const bump2 = ctx.createRadialGradient(415, 265, 10, 415, 265, 95);
  bump2.addColorStop(0, 'rgba(255,255,255,0.95)');
  bump2.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = bump2;
  ctx.fillRect(0, 0, c.width, c.height);

  return c;
}

const MAIN_VERT = `
  uniform sampler2D uDepthMap;
  uniform float uIsParallax;
  uniform float uParallaxStrength;
  uniform float uEdgeGuard;
  uniform float uDepthCurve;
  uniform sampler2D uMaskMap;
  uniform float uLayerSplit;
  uniform float uBgFillDepth;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    float g = max(uEdgeGuard, 0.001);
    float edge = smoothstep(0.0, g, uv.x)
               * smoothstep(0.0, g, 1.0 - uv.x)
               * smoothstep(0.0, g, uv.y)
               * smoothstep(0.0, g, 1.0 - uv.y);
    float depth = texture2D(uDepthMap, uv).r;
    float d = clamp(depth, 0.0, 1.0);
    float curved = (0.25 * d) / (0.25 + (1.0 - d));
    depth = mix(d, curved, clamp(uDepthCurve, 0.0, 1.0));
    if (uLayerSplit > 0.5) {
      float bgMask = smoothstep(0.15, 0.65, texture2D(uMaskMap, uv).r);
      depth = mix(depth, clamp(uBgFillDepth, 0.0, 1.0), bgMask);
    }
    vec3 displaced = position;
    displaced.z += (depth - 0.5) * uParallaxStrength * uIsParallax * edge;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const FG_VERT = `
  uniform sampler2D uDepthMap;
  uniform sampler2D uMaskMap;
  uniform vec2 uMaskTexelSize;
  uniform float uIsParallax;
  uniform float uParallaxStrength;
  uniform float uEdgeGuard;
  uniform float uDepthCurve;
  uniform float uFgLift;
  varying vec2 vUv;

  float sampleDepthCurved(vec2 p) {
    float d = clamp(texture2D(uDepthMap, clamp(p, 0.0, 1.0)).r, 0.0, 1.0);
    float curved = (0.25 * d) / (0.25 + (1.0 - d));
    return mix(d, curved, clamp(uDepthCurve, 0.0, 1.0));
  }

  void main() {
    vUv = uv;
    float g = max(uEdgeGuard, 0.001);
    float edge = smoothstep(0.0, g, uv.x)
               * smoothstep(0.0, g, 1.0 - uv.x)
               * smoothstep(0.0, g, uv.y)
               * smoothstep(0.0, g, 1.0 - uv.y);

    float depth = sampleDepthCurved(uv);
    float mC = texture2D(uMaskMap, uv).r;
    vec2 step1 = max(uMaskTexelSize * 2.5, vec2(1.0 / 256.0));
    float mL = texture2D(uMaskMap, clamp(uv - vec2(step1.x, 0.0), 0.0, 1.0)).r;
    float mR = texture2D(uMaskMap, clamp(uv + vec2(step1.x, 0.0), 0.0, 1.0)).r;
    float mD = texture2D(uMaskMap, clamp(uv - vec2(0.0, step1.y), 0.0, 1.0)).r;
    float mU = texture2D(uMaskMap, clamp(uv + vec2(0.0, step1.y), 0.0, 1.0)).r;
    float minM = min(mC, min(min(mL, mR), min(mD, mU)));

    // Foreground Depth Dilation am Maskenrand: verhindert steile Tiefen-Klippen
    // ("Ausreißen" an kontrastreichen Konturen bei starkem Parallax-Winkel).
    if (minM < 0.95) {
      float bestDepth = -1.0;
      float found = 0.0;
      vec2 o1 = vec2(step1.x, 0.0);
      vec2 o2 = vec2(-step1.x, 0.0);
      vec2 o3 = vec2(0.0, step1.y);
      vec2 o4 = vec2(0.0, -step1.y);
      vec2 o5 = vec2(step1.x, step1.y);
      vec2 o6 = vec2(-step1.x, step1.y);
      vec2 o7 = vec2(step1.x, -step1.y);
      vec2 o8 = vec2(-step1.x, -step1.y);
      if (mR > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o1)); found = 1.0; }
      if (mL > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o2)); found = 1.0; }
      if (mU > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o3)); found = 1.0; }
      if (mD > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o4)); found = 1.0; }
      if (texture2D(uMaskMap, clamp(uv + o5, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o5)); found = 1.0; }
      if (texture2D(uMaskMap, clamp(uv + o6, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o6)); found = 1.0; }
      if (texture2D(uMaskMap, clamp(uv + o7, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o7)); found = 1.0; }
      if (texture2D(uMaskMap, clamp(uv + o8, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + o8)); found = 1.0; }
      if (found < 0.5) {
        vec2 step2 = step1 * 2.2;
        vec2 r1 = vec2(step2.x, 0.0);
        vec2 r2 = vec2(-step2.x, 0.0);
        vec2 r3 = vec2(0.0, step2.y);
        vec2 r4 = vec2(0.0, -step2.y);
        if (texture2D(uMaskMap, clamp(uv + r1, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + r1)); found = 1.0; }
        if (texture2D(uMaskMap, clamp(uv + r2, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + r2)); found = 1.0; }
        if (texture2D(uMaskMap, clamp(uv + r3, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + r3)); found = 1.0; }
        if (texture2D(uMaskMap, clamp(uv + r4, 0.0, 1.0)).r > 0.55) { bestDepth = max(bestDepth, sampleDepthCurved(uv + r4)); found = 1.0; }
      }
      if (found > 0.5) {
        depth = max(depth, bestDepth);
      }
    }

    vec3 displaced = position;
    displaced.z += (depth - 0.5) * uParallaxStrength * uIsParallax * edge + uFgLift * edge;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const FG_FRAG = `
  uniform sampler2D uMap;
  uniform sampler2D uMaskMap;
  uniform vec2 uMaskTexelSize;
  uniform float uGrainAmount;
  uniform float uGrainSize;
  uniform float uVignetteAmount;
  uniform float uTime;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    // Weiche, anti-aliasierte Vordergrundkante: 9-Tap-Gewichtsfilter über die
    // Maskentextur (Texelgröße wird von JS gesetzt), damit die binäre Maske
    // (hart 0/255) im 3D-View keine Treppenkanten erzeugt.
    // Gewichte: Zentrum 0.28, 4 direkte Nachbarn je 0.12, 4 Diagonalen je
    // 0.06 (Summe = 1.00).
    vec2 texel = max(uMaskTexelSize, vec2(0.0));
    vec2 dx = vec2(texel.x, 0.0);
    vec2 dy = vec2(0.0, texel.y);
    vec2 dd = vec2(texel.x, texel.y);
    float mL = texture2D(uMaskMap, vUv - dx).r;
    float mR = texture2D(uMaskMap, vUv + dx).r;
    float mD = texture2D(uMaskMap, vUv - dy).r;
    float mU = texture2D(uMaskMap, vUv + dy).r;
    float m = texture2D(uMaskMap, vUv).r * 0.28;
    m += (mR + mL + mU + mD) * 0.12;
    m += texture2D(uMaskMap, vUv + dd).r * 0.06;
    m += texture2D(uMaskMap, vUv - dd).r * 0.06;
    m += texture2D(uMaskMap, vUv + vec2(dd.x, -dd.y)).r * 0.06;
    m += texture2D(uMaskMap, vUv + vec2(-dd.x, dd.y)).r * 0.06;
    // Leichter Subpixel-Einzug (0.28..0.88) entfernt den äußersten Hintergrund-Saum
    // bei gleichzeitig weicher Anti-Aliasing-Kante.
    float alpha = smoothstep(0.28, 0.88, m);
    if (alpha < 0.015) discard;
    vec3 col = texture2D(uMap, vUv).rgb;
    // Verstärkter Farbsaum-Schutz (Edge Decontamination): am Übergangsrand
    // in Richtung Masken-Inneres samplen (1.6 & 2.8 Texel), um dunkle oder
    // helle Hintergrund-Outlines an kontrastreichen Konturen zu neutralisieren.
    if (alpha < 0.96) {
      vec2 grad = vec2(mR - mL, mU - mD);
      float gLen = length(grad);
      if (gLen > 0.01) {
        vec2 dir = grad / gLen;
        vec3 inner1 = texture2D(uMap, clamp(vUv + dir * texel * 1.6, 0.0, 1.0)).rgb;
        vec3 inner2 = texture2D(uMap, clamp(vUv + dir * texel * 2.8, 0.0, 1.0)).rgb;
        vec3 innerCol = mix(inner1, inner2, 0.4);
        float pull = smoothstep(0.96, 0.20, alpha) * 0.85;
        col = mix(col, innerCol, pull);
      }
    }

    float vigDist = length((vUv - 0.5) * vec2(1.05, 1.0));
    col *= 1.0 - smoothstep(0.42, 0.96, vigDist) * uVignetteAmount;

    vec2 grainCell = floor(gl_FragCoord.xy / max(uGrainSize, 1.0));
    float seed = mod(floor(uTime * 12.0), 1024.0);
    float grain = (hash21(grainCell + vec2(seed * 17.13, seed * 31.71)) - 0.5) * uGrainAmount;
    col += grain;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);
  }
`;

const MAIN_FRAG = `
  uniform sampler2D uMap;
  uniform float uAspect;
  uniform vec4 uHighlightRect;
  uniform float uHighlightEnabled;
  uniform float uHighlightProgress;
  uniform float uDimStrength;
  uniform vec2 uFocusUv;
  uniform float uFocusRadius;
  uniform float uDofAmount;
  uniform float uGrainAmount;
  uniform float uGrainSize;
  uniform float uVignetteAmount;
  uniform float uTime;
  uniform sampler2D uPaperClean;
  uniform sampler2D uInkMask;
  uniform sampler2D uRevealMap;
  uniform float uRevealEnabled;
  uniform float uRevealProgress;
  uniform float uRevealSoftness;
  varying vec2 vUv;

  vec3 sampleBlur(vec2 uv, float r) {
    if (r < 0.00025) {
      return texture2D(uMap, uv).rgb;
    }
    vec2 aspectScale = vec2(1.0 / max(uAspect, 0.25), 1.0);
    vec3 sum = texture2D(uMap, uv).rgb * 0.20;
    sum += texture2D(uMap, clamp(uv + vec2( 1.0,  0.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(uMap, clamp(uv + vec2(-1.0,  0.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(uMap, clamp(uv + vec2( 0.0,  1.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(uMap, clamp(uv + vec2( 0.0, -1.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(uMap, clamp(uv + vec2( 0.7,  0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(uMap, clamp(uv + vec2(-0.7,  0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(uMap, clamp(uv + vec2( 0.7, -0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(uMap, clamp(uv + vec2(-0.7, -0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    return sum;
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    float focusDist = length((vUv - uFocusUv) * vec2(uAspect, 1.0));
    float blurR = clamp(max(0.0, focusDist - uFocusRadius) * uDofAmount, 0.0, 0.012);
    vec3 col = sampleBlur(vUv, blurR);

    // „Brief entsteht“-Reveal (Phase 9.2): organischer Faser-Rand + dezente feuchte Tinte
    if (uRevealEnabled > 0.5) {
      vec3 paperCol = texture2D(uPaperClean, vUv).rgb;
      float inkAlpha = texture2D(uInkMask, vUv).r;
      float revealT = texture2D(uRevealMap, vUv).r;
      float soft = max(0.004, uRevealSoftness);
      float fiber = (hash21(floor(vUv * vec2(420.0 * max(uAspect, 0.5), 420.0))) - 0.5) * soft * 0.55;
      float revealed = 1.0 - smoothstep(uRevealProgress - soft, uRevealProgress + soft, revealT + fiber);
      float wetBand = smoothstep(uRevealProgress - soft * 2.8, uRevealProgress - soft * 0.3, revealT)
                    * (1.0 - smoothstep(uRevealProgress - soft * 0.3, uRevealProgress + soft * 0.6, revealT));
      vec3 wetInkCol = col * (1.0 - 0.14 * wetBand * inkAlpha);
      col = mix(paperCol, wetInkCol, clamp(inkAlpha * revealed, 0.0, 1.0));
    }

    // Umfeld-Abdunklung außerhalb des Highlight-Rechtecks
    float insideX = smoothstep(uHighlightRect.x - 0.015, uHighlightRect.x, vUv.x)
                  * (1.0 - smoothstep(uHighlightRect.z, uHighlightRect.z + 0.015, vUv.x));
    float insideY = smoothstep(uHighlightRect.y - 0.015, uHighlightRect.y, vUv.y)
                  * (1.0 - smoothstep(uHighlightRect.w, uHighlightRect.w + 0.015, vUv.y));
    float inside = insideX * insideY;

    float dimFactor = mix(1.0, 1.0 - uDimStrength * uHighlightProgress, (1.0 - inside) * uHighlightEnabled);
    col *= dimFactor;

    // Animierte Textmarker-/Unterstreichungslinie unterhalb des Ausschnitts
    float sweepMaxX = mix(uHighlightRect.x, uHighlightRect.z, clamp(uHighlightProgress, 0.0, 1.0));
    float onLineX = step(uHighlightRect.x, vUv.x) * step(vUv.x, sweepMaxX);
    float onLineY = 1.0 - smoothstep(0.001, 0.008, abs(vUv.y - uHighlightRect.y));
    float lineMask = onLineX * onLineY * uHighlightEnabled;
    col = mix(col, vec3(0.92, 0.68, 0.25), lineMask * 0.72);

    // Vignette
    float vigDist = length((vUv - 0.5) * vec2(1.05, 1.0));
    col *= 1.0 - smoothstep(0.42, 0.96, vigDist) * uVignetteAmount;

    // Dezentes Filmkorn: sin-freier Hash auf gerasterten Kornzellen
    vec2 grainCell = floor(gl_FragCoord.xy / max(uGrainSize, 1.0));
    float seed = mod(floor(uTime * 12.0), 1024.0);
    float grain = (hash21(grainCell + vec2(seed * 17.13, seed * 31.71)) - 0.5) * uGrainAmount;
    col += grain;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

const CUTOUT_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CUTOUT_FRAG = `
  uniform sampler2D uMap;
  uniform vec2 uUvMin;
  uniform vec2 uUvMax;
  uniform float uHighlightAlpha;
  uniform float uGrainAmount;
  uniform float uGrainSize;
  uniform float uVignetteAmount;
  uniform float uTime;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec2 sampleUv = mix(uUvMin, uUvMax, vUv);
    vec3 col = texture2D(uMap, sampleUv).rgb;

    // Vignette über der Dokument-UV – exakt dieselbe Formel wie in MAIN_FRAG
    float vigDist = length((sampleUv - 0.5) * vec2(1.05, 1.0));
    col *= 1.0 - smoothstep(0.42, 0.96, vigDist) * uVignetteAmount;

    // Filmkorn mit identischer hash21-Zelllogik wie in MAIN_FRAG
    vec2 grainCell = floor(gl_FragCoord.xy / max(uGrainSize, 1.0));
    float seed = mod(floor(uTime * 12.0), 1024.0);
    float grain = (hash21(grainCell + vec2(seed * 17.13, seed * 31.71)) - 0.5) * uGrainAmount;
    col += grain;

    // Dezente goldene Rahmenlinie (schmaler, uHighlightAlpha-abhängig)
    float border = max(
      step(vUv.x, 0.008) + step(0.992, vUv.x),
      step(vUv.y, 0.008) + step(0.992, vUv.y)
    );
    col = mix(col, vec3(0.90, 0.67, 0.27), clamp(border, 0.0, 1.0) * 0.28 * uHighlightAlpha);
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

const SHADOW_FRAG = `
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 d = abs(vUv - 0.5) * 2.0;
    float soft = (1.0 - smoothstep(0.72, 1.0, d.x)) * (1.0 - smoothstep(0.72, 1.0, d.y));
    gl_FragColor = vec4(0.03, 0.02, 0.01, soft * uOpacity);
  }
`;

async function boot() {
  let THREE;
  try {
    THREE = await import('three');
  } catch (err) {
    showVendorError(err);
    return;
  }

  const canvas = document.getElementById('stage');
  const stageWrap = document.getElementById('stage-wrap');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0f12);

  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.05, 50);

  const state = {
    mode: 'document',
    duration: 6.0,
    progress: 0.0,
    playing: false,
    loop: true,
    aspect: 1280 / 900,
    assets: {
      original: 'demo_document.png',
      depth: 'demo_depth.png',
    },
    cutout: {
      enabled: true,
      // Default sauber auf den blauen Stempel + das Wachssiegel der Demo-Urkunde
      // ausgerichtet (Canvas-Box x=825..1145, y=560..770 bei 1280x900),
      // damit kein Fließtext zerschnitten wird.
      x: 0.635,
      y: 0.61,
      w: 0.27,
      h: 0.26,
      lift: 0.055,
    },
    effects: {
      highlightEnabled: true,
      // Abgestimmter Doku-Standard (synchron zu app/main.py)
      parallaxStrength: 0.065,
      edgeGuard: 0.06,
      depthCurve: 0.0,
      layerSplitEnabled: true,
      fgLift: 0.02,
      bgFillDepth: 0.12,
      dofAmount: 0.018,
      dimStrength: 0.46,
      grainAmount: 0.02,
      vignetteAmount: 0.22,
      highlightAlways: false,
      handheld: true,
    },
    keyframes: {
      // Abgestimmter Doku-Standard (synchron zu app/main.py): ruhiger
      // frontaler Push-in mit leichtem seitlichem Winkelwechsel.
      start: { pos: [-0.06, 0.01, 1.54], target: [0.0, 0.0, 0.0], fov: 34 },
      end: { pos: [0.06, -0.01, 1.40], target: [0.0, 0.0, 0.0], fov: 33 },
    },
    handwriting: {
      enabled: false,
      sensitivity: 0.5,
      softness: 0.025,
      angle: 15,
      followCam: true,
      useCutoutRoi: false,
      useMaskOverride: false,
    },
    annotations: [],
    paperFold: {
      enabled: false,
      showSeal: true,
    },
  };

  let baseTex = null;
  let depthTex = null;
  let maskTex = null;
  let bgCleanTex = null;
  let paperCleanTex = null;
  let inkMaskTex = null;
  let revealMapTex = null;
  let revealTrack = [];
  let annotationCanvas = null;
  let annotationTex = null;
  let annotationMesh = null;
  let annotationsVersion = 0;
  let lastAnnRenderKey = '';
  let annDrawMode = false;
  let annDraft = null;
  let foldGroup = null;
  let foldTopPivot = null;
  let foldBotPivot = null;
  let foldFrontMats = [];
  let foldBackMats = [];
  let paperBackPlainTex = null;
  let paperBackSealTex = null;
  let mainMesh = null;
  let fgMesh = null;
  let cutoutMesh = null;
  let shadowMesh = null;
  let planeW = state.aspect;
  let planeH = 1.0;

  const mainMat = new THREE.ShaderMaterial({
    vertexShader: MAIN_VERT,
    fragmentShader: MAIN_FRAG,
    uniforms: {
      uMap: { value: null },
      uDepthMap: { value: null },
      uIsParallax: { value: 0.0 },
      uParallaxStrength: { value: state.effects.parallaxStrength },
      uEdgeGuard: { value: state.effects.edgeGuard },
      uDepthCurve: { value: state.effects.depthCurve },
      uMaskMap: { value: null },
      uLayerSplit: { value: 0.0 },
      uBgFillDepth: { value: state.effects.bgFillDepth },
      uAspect: { value: state.aspect },
      uHighlightRect: { value: new THREE.Vector4(...rectToUvVec4(state.cutout)) },
      uHighlightEnabled: { value: 1.0 },
      uHighlightProgress: { value: 0.0 },
      uDimStrength: { value: state.effects.dimStrength },
      uFocusUv: { value: new THREE.Vector2(0.77, 0.27) },
      uFocusRadius: { value: 0.24 },
      uDofAmount: { value: state.effects.dofAmount },
      uGrainAmount: { value: state.effects.grainAmount },
      uGrainSize: { value: 1.5 },
      uVignetteAmount: { value: state.effects.vignetteAmount },
      uTime: { value: 0.0 },
      uPaperClean: { value: null },
      uInkMask: { value: null },
      uRevealMap: { value: null },
      uRevealEnabled: { value: 0.0 },
      uRevealProgress: { value: 0.0 },
      uRevealSoftness: { value: state.handwriting.softness },
    },
  });

  const cutoutMat = new THREE.ShaderMaterial({
    vertexShader: CUTOUT_VERT,
    fragmentShader: CUTOUT_FRAG,
    uniforms: {
      uMap: { value: null },
      uUvMin: { value: new THREE.Vector2(0, 0) },
      uUvMax: { value: new THREE.Vector2(1, 1) },
      uHighlightAlpha: { value: 0.0 },
      // Identische Werte wie mainMat – wird jeden Frame in renderAtProgress synchronisiert
      uGrainAmount: { value: state.effects.grainAmount },
      uGrainSize: { value: 1.5 },
      uVignetteAmount: { value: state.effects.vignetteAmount },
      uTime: { value: 0.0 },
    },
  });

  const shadowMat = new THREE.ShaderMaterial({
    vertexShader: CUTOUT_VERT,
    fragmentShader: SHADOW_FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: { uOpacity: { value: 0.0 } },
  });

  const fgMat = new THREE.ShaderMaterial({
    vertexShader: FG_VERT,
    fragmentShader: FG_FRAG,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uMap: { value: null },
      uMaskMap: { value: null },
      uMaskTexelSize: { value: new THREE.Vector2(1.0 / 1208, 1.0 / 680) },
      uDepthMap: { value: null },
      uIsParallax: { value: 0.0 },
      uParallaxStrength: { value: state.effects.parallaxStrength },
      uEdgeGuard: { value: state.effects.edgeGuard },
      uDepthCurve: { value: state.effects.depthCurve },
      uFgLift: { value: state.effects.fgLift },
      uGrainAmount: { value: state.effects.grainAmount },
      uGrainSize: { value: 1.5 },
      uVignetteAmount: { value: state.effects.vignetteAmount },
      uTime: { value: 0.0 },
    },
  });

  function setMaskTexture(newTex) {
    if (maskTex && maskTex !== newTex) maskTex.dispose();
    maskTex = newTex || null;
    // Bei Maskenwechsel/Entfernen Vorschau-Cache leeren (siehe ensureInpaintPreviewCanvas).
    selState.maskDistMap = null;
    selState.maskSdf = null;
    selState.liveMorphCanvas = null;
    selState.inpaintPreviewCanvas = null;
    selState.inpaintPreviewKey = '';
    mainMat.uniforms.uMaskMap.value = maskTex;
    fgMat.uniforms.uMaskMap.value = maskTex;
  }

  function setBgCleanTexture(newTex) {
    if (bgCleanTex && bgCleanTex !== newTex) bgCleanTex.dispose();
    bgCleanTex = newTex || null;
  }

  function computeRevealTrackFromImages(revealImg, inkImg) {
    revealTrack = [];
    if (!revealImg || !inkImg) return;
    const sw = 160;
    const sh = Math.max(40, Math.round(sw / Math.max(0.25, state.aspect || 1.33)));
    const rc = document.createElement('canvas');
    rc.width = sw;
    rc.height = sh;
    const rctx = rc.getContext('2d');
    rctx.drawImage(revealImg, 0, 0, sw, sh);
    const rData = rctx.getImageData(0, 0, sw, sh).data;

    const ic = document.createElement('canvas');
    ic.width = sw;
    ic.height = sh;
    const ictx = ic.getContext('2d');
    ictx.drawImage(inkImg, 0, 0, sw, sh);
    const iData = ictx.getImageData(0, 0, sw, sh).data;

    const bins = 32;
    const sumX = new Float64Array(bins);
    const sumY = new Float64Array(bins);
    const sumW = new Float64Array(bins);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const off = (y * sw + x) * 4;
        const ink = iData[off] / 255.0;
        if (ink < 0.25) continue;
        const rv = rData[off] / 255.0;
        const bi = Math.max(0, Math.min(bins - 1, Math.floor(rv * bins)));
        sumX[bi] += (x / (sw - 1) - 0.5) * planeW * ink;
        sumY[bi] += (0.5 - y / (sh - 1)) * planeH * ink;
        sumW[bi] += ink;
      }
    }
    const raw = [];
    let last = { x: 0, y: 0 };
    for (let i = 0; i < bins; i++) {
      if (sumW[i] > 0.01) {
        last = { x: sumX[i] / sumW[i], y: sumY[i] / sumW[i] };
      }
      raw.push({ ...last });
    }
    for (let i = bins - 2; i >= 0; i--) {
      if (sumW[i] <= 0.01 && sumW[i + 1] > 0.01) {
        raw[i] = { ...raw[i + 1] };
      }
    }
    revealTrack = raw.map((pt, idx) => {
      const prev = raw[Math.max(0, idx - 1)];
      const next = raw[Math.min(bins - 1, idx + 1)];
      return {
        x: prev.x * 0.25 + pt.x * 0.5 + next.x * 0.25,
        y: prev.y * 0.25 + pt.y * 0.5 + next.y * 0.25,
      };
    });
  }

  function setHandwritingTextures(newPaperTex, newInkTex, newRevealTex) {
    if (paperCleanTex && paperCleanTex !== newPaperTex) paperCleanTex.dispose();
    if (inkMaskTex && inkMaskTex !== newInkTex) inkMaskTex.dispose();
    if (revealMapTex && revealMapTex !== newRevealTex) revealMapTex.dispose();
    paperCleanTex = newPaperTex || null;
    inkMaskTex = newInkTex || null;
    revealMapTex = newRevealTex || null;
    mainMat.uniforms.uPaperClean.value = paperCleanTex;
    mainMat.uniforms.uInkMask.value = inkMaskTex;
    mainMat.uniforms.uRevealMap.value = revealMapTex;
    if (revealMapTex && inkMaskTex && revealMapTex.image && inkMaskTex.image) {
      computeRevealTrackFromImages(revealMapTex.image, inkMaskTex.image);
    } else {
      revealTrack = [];
    }
  }

  function buildDemoHandwritingTextures() {
    if (!baseTex || !baseTex.image) return false;
    const src = baseTex.image;
    const w = src.naturalWidth || src.width || 1280;
    const h = src.naturalHeight || src.height || 900;

    const paperCanvas = document.createElement('canvas');
    paperCanvas.width = w;
    paperCanvas.height = h;
    const pctx = paperCanvas.getContext('2d');
    pctx.drawImage(src, 0, 0, w, h);
    const bg = pctx.createRadialGradient(w * 0.5, h * 0.489, w * 0.094, w * 0.5, h * 0.5, w * 0.61);
    bg.addColorStop(0, '#efe3c6');
    bg.addColorStop(1, '#c9b489');
    const rx0 = Math.round(w * 0.068);
    const ry0 = Math.round(h * 0.255);
    const rx1 = Math.round(w * 0.605);
    const ry1 = Math.round(h * 0.875);
    pctx.fillStyle = bg;
    pctx.fillRect(rx0, ry0, rx1 - rx0, ry1 - ry0);

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const sctx = srcCanvas.getContext('2d');
    sctx.drawImage(src, 0, 0, w, h);
    const sData = sctx.getImageData(0, 0, w, h).data;
    const pData = pctx.getImageData(0, 0, w, h).data;

    const inkCanvas = document.createElement('canvas');
    inkCanvas.width = w;
    inkCanvas.height = h;
    const ictx = inkCanvas.getContext('2d');
    const inkImg = ictx.createImageData(w, h);

    const revCanvas = document.createElement('canvas');
    revCanvas.width = w;
    revCanvas.height = h;
    const rctx = revCanvas.getContext('2d');
    const revImg = rctx.createImageData(w, h);

    const numLines = 12;
    const rowStep = (ry1 - ry0) / numLines;
    const sens = state.handwriting.sensitivity || 0.5;
    const thresh = 52 - sens * 34;

    for (let y = 0; y < h; y++) {
      const inY = y >= ry0 && y < ry1;
      const lineIdx = inY ? Math.min(numLines - 1, Math.floor((y - ry0) / rowStep)) : 0;
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 4;
        if (inY && x >= rx0 && x < rx1) {
          const lumS = 0.299 * sData[off] + 0.587 * sData[off + 1] + 0.114 * sData[off + 2];
          const lumP = 0.299 * pData[off] + 0.587 * pData[off + 1] + 0.114 * pData[off + 2];
          const diff = Math.max(0, lumP - lumS);
          const alpha = diff >= thresh ? Math.min(255, Math.round(((diff - thresh * 0.5) / Math.max(12, thresh)) * 255)) : 0;
          inkImg.data[off] = alpha;
          inkImg.data[off + 1] = alpha;
          inkImg.data[off + 2] = alpha;
          inkImg.data[off + 3] = 255;

          const uLine = (x - rx0) / Math.max(1, rx1 - rx0);
          const tVal = (lineIdx + uLine) / numLines;
          const rv = Math.max(10, Math.min(245, Math.round(10 + tVal * 235)));
          revImg.data[off] = rv;
          revImg.data[off + 1] = rv;
          revImg.data[off + 2] = rv;
          revImg.data[off + 3] = 255;
        } else {
          inkImg.data[off + 3] = 255;
          revImg.data[off] = 245;
          revImg.data[off + 1] = 245;
          revImg.data[off + 2] = 245;
          revImg.data[off + 3] = 255;
        }
      }
    }
    ictx.putImageData(inkImg, 0, 0);
    rctx.putImageData(revImg, 0, 0);
    setHandwritingTextures(makeCanvasTexture(paperCanvas), makeCanvasTexture(inkCanvas), makeCanvasTexture(revCanvas));
    return true;
  }

  function makeCanvasTexture(canvasEl) {
    const tex = new THREE.CanvasTexture(canvasEl);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    // Raw ShaderMaterial: Bytes unverändert durchreichen (kein Doppel-Gamma über Three-Versionen)
    if ('colorSpace' in tex) tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  function rebuildMainPlane() {
    if (mainMesh) {
      scene.remove(mainMesh);
      mainMesh.geometry.dispose();
    }
    if (fgMesh) {
      scene.remove(fgMesh);
      fgMesh.geometry.dispose();
    }
    planeH = 1.0;
    planeW = state.aspect;
    const geo = new THREE.PlaneGeometry(planeW, planeH, 128, 128);
    mainMesh = new THREE.Mesh(geo, mainMat);
    scene.add(mainMesh);
    const fgGeo = new THREE.PlaneGeometry(planeW, planeH, 256, 256);
    fgMesh = new THREE.Mesh(fgGeo, fgMat);
    fgMesh.renderOrder = 2;
    fgMesh.visible = false;
    scene.add(fgMesh);
    mainMat.uniforms.uAspect.value = state.aspect;
    rebuildCutoutMeshes();
  }

  function createPaperBackTexture(withSeal) {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 384;
    const ctx = c.getContext('2d');
    const bg = ctx.createRadialGradient(384, 192, 40, 384, 192, 420);
    bg.addColorStop(0, '#e5d5b3');
    bg.addColorStop(1, '#bfa67a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    // Feine Papierfasern
    ctx.strokeStyle = 'rgba(92, 70, 40, 0.09)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 95; i++) {
      const y = (i * 4.1) % c.height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(c.width, y + ((i % 3) - 1) * 3);
      ctx.stroke();
    }
    // Dezenter Rand
    ctx.strokeStyle = 'rgba(95, 73, 48, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, c.width - 36, c.height - 36);

    if (withSeal) {
      const cx = c.width * 0.5;
      const cy = c.height * 0.42;
      // Weicher Schatten unter dem Wachssiegel
      ctx.save();
      ctx.fillStyle = 'rgba(42, 24, 12, 0.28)';
      ctx.beginPath();
      ctx.arc(cx + 4, cy + 5, 44, 0, Math.PI * 2);
      ctx.fill();
      // Organischer Wachsrand
      const sealGrad = ctx.createRadialGradient(cx - 10, cy - 10, 6, cx, cy, 44);
      sealGrad.addColorStop(0, '#b8322a');
      sealGrad.addColorStop(0.7, '#841b16');
      sealGrad.addColorStop(1, '#58100d');
      ctx.fillStyle = sealGrad;
      ctx.beginPath();
      for (let i = 0; i <= 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const r = 40 + Math.sin(a * 5) * 2.4 + Math.cos(a * 7) * 1.6;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      // Geprägter Innenring + Emblem
      ctx.strokeStyle = 'rgba(232, 165, 140, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 29, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(245, 208, 175, 0.65)';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✦', cx, cy + 1);
      ctx.restore();
    }
    return makeCanvasTexture(c);
  }

  const FOLD_PANEL_FRAG = `
    uniform sampler2D uMap;
    uniform float uVMin;
    uniform float uVMax;
    uniform float uShade;
    uniform float uCreaseTop;
    uniform float uCreaseBottom;
    uniform float uFlipX;
    uniform float uGrainAmount;
    uniform float uGrainSize;
    uniform float uVignetteAmount;
    uniform float uTime;
    varying vec2 vUv;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 uv = vec2(uFlipX > 0.5 ? 1.0 - vUv.x : vUv.x, mix(uVMin, uVMax, vUv.y));
      vec3 col = texture2D(uMap, uv).rgb;
      col *= uShade;
      // Weicher Knick-Schatten an oberer / unterer Falzkante
      float topShade = 1.0 - uCreaseTop * (1.0 - smoothstep(0.0, 0.22, 1.0 - vUv.y));
      float botShade = 1.0 - uCreaseBottom * (1.0 - smoothstep(0.0, 0.22, vUv.y));
      col *= topShade * botShade;

      float vigDist = length((uv - 0.5) * vec2(1.05, 1.0));
      col *= 1.0 - smoothstep(0.42, 0.96, vigDist) * uVignetteAmount;

      vec2 grainCell = floor(gl_FragCoord.xy / max(uGrainSize, 1.0));
      float seed = mod(floor(uTime * 12.0), 1024.0);
      float grain = (hash21(grainCell + vec2(seed * 17.13, seed * 31.71)) - 0.5) * uGrainAmount;
      col += grain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function makeFoldMat(tex, vMin, vMax, side, flipX) {
    return new THREE.ShaderMaterial({
      vertexShader: CUTOUT_VERT,
      fragmentShader: FOLD_PANEL_FRAG,
      side,
      uniforms: {
        uMap: { value: tex },
        uVMin: { value: vMin },
        uVMax: { value: vMax },
        uShade: { value: 1.0 },
        uCreaseTop: { value: 0.0 },
        uCreaseBottom: { value: 0.0 },
        uFlipX: { value: flipX ? 1.0 : 0.0 },
        uGrainAmount: { value: state.effects.grainAmount },
        uGrainSize: { value: 1.5 },
        uVignetteAmount: { value: state.effects.vignetteAmount },
        uTime: { value: 0.0 },
      },
    });
  }

  function rebuildFoldGroup() {
    if (foldGroup) {
      scene.remove(foldGroup);
      foldGroup.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
    }
    if (!paperBackPlainTex) paperBackPlainTex = createPaperBackTexture(false);
    if (!paperBackSealTex) paperBackSealTex = createPaperBackTexture(true);

    foldGroup = new THREE.Group();
    foldGroup.visible = false;
    foldFrontMats = [];
    foldBackMats = [];

    const h3 = planeH / 3.0;
    const makePanel = (vMin, vMax, offsetY, backTex) => {
      const grp = new THREE.Group();
      const geoF = new THREE.PlaneGeometry(planeW, h3);
      const matF = makeFoldMat(baseTex, vMin, vMax, THREE.FrontSide, false);
      const meshF = new THREE.Mesh(geoF, matF);
      meshF.position.y = offsetY;
      grp.add(meshF);
      foldFrontMats.push(matF);

      const geoB = new THREE.PlaneGeometry(planeW, h3);
      const matB = makeFoldMat(backTex, 0.0, 1.0, THREE.BackSide, true);
      const meshB = new THREE.Mesh(geoB, matB);
      meshB.position.y = offsetY;
      meshB.position.z = -0.0006;
      grp.add(meshB);
      foldBackMats.push(matB);
      return grp;
    };

    // Mittelteil (v = 1/3..2/3), liegt flach auf z = 0
    const midPanel = makePanel(1 / 3, 2 / 3, 0, paperBackPlainTex);
    foldGroup.add(midPanel);

    // Oberer Flügel (v = 2/3..1), Scharnier an y = +h3/2
    foldTopPivot = new THREE.Group();
    foldTopPivot.position.set(0, h3 * 0.5, 0.0015);
    foldTopPivot.add(makePanel(2 / 3, 1.0, h3 * 0.5, paperBackPlainTex));
    foldGroup.add(foldTopPivot);

    // Unterer Flügel (v = 0..1/3), Scharnier an y = -h3/2 (klappt über den oberen Flügel)
    foldBotPivot = new THREE.Group();
    foldBotPivot.position.set(0, -h3 * 0.5, 0.0032);
    foldBotPivot.add(makePanel(0.0, 1 / 3, -h3 * 0.5, state.paperFold.showSeal ? paperBackSealTex : paperBackPlainTex));
    foldGroup.add(foldBotPivot);

    scene.add(foldGroup);
  }

  function rebuildCutoutMeshes() {
    rebuildFoldGroup();
    if (annotationMesh) {
      scene.remove(annotationMesh);
      annotationMesh.geometry.dispose();
    }
    if (annotationTex) {
      annotationTex.dispose();
      annotationTex = null;
    }
    const annW = 1024;
    const annH = Math.max(256, Math.round(annW / Math.max(0.25, state.aspect || 1.33)));
    annotationCanvas = document.createElement('canvas');
    annotationCanvas.width = annW;
    annotationCanvas.height = annH;
    annotationTex = new THREE.CanvasTexture(annotationCanvas);
    annotationTex.minFilter = THREE.LinearFilter;
    annotationTex.magFilter = THREE.LinearFilter;
    annotationTex.wrapS = THREE.ClampToEdgeWrapping;
    annotationTex.wrapT = THREE.ClampToEdgeWrapping;
    const annGeo = new THREE.PlaneGeometry(planeW, planeH);
    const annMat = new THREE.MeshBasicMaterial({
      map: annotationTex,
      transparent: true,
      depthWrite: false,
    });
    annotationMesh = new THREE.Mesh(annGeo, annMat);
    annotationMesh.position.set(0, 0, 0.002);
    annotationMesh.renderOrder = 1;
    annotationMesh.visible = false;
    scene.add(annotationMesh);
    lastAnnRenderKey = '';

    if (cutoutMesh) {
      scene.remove(cutoutMesh);
      cutoutMesh.geometry.dispose();
    }
    if (shadowMesh) {
      scene.remove(shadowMesh);
      shadowMesh.geometry.dispose();
    }
    const r = state.cutout;
    // Einzige Quelle für Geometrie, Position und alle UV-Uniforms:
    // rectToUvVec4(state.cutout) -> deckungsgleich über cutoutMesh, uHighlightRect,
    // uFocusUv und uUvMin/uUvMax (keine abweichenden Offsets/Vorzeichen).
    const [minX, minY, maxX, maxY] = rectToUvVec4(r);
    const cutW = (maxX - minX) * planeW;
    const cutH = (maxY - minY) * planeH;
    const localX = ((minX + maxX) * 0.5 - 0.5) * planeW;
    const localY = ((minY + maxY) * 0.5 - 0.5) * planeH;

    shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(cutW * 1.12, cutH * 1.12), shadowMat);
    shadowMesh.position.set(localX, localY, 0.004);
    scene.add(shadowMesh);

    cutoutMesh = new THREE.Mesh(new THREE.PlaneGeometry(cutW, cutH), cutoutMat);
    cutoutMesh.position.set(localX, localY, 0.006);
    scene.add(cutoutMesh);

    mainMat.uniforms.uHighlightRect.value.set(minX, minY, maxX, maxY);
    mainMat.uniforms.uFocusUv.value.set((minX + maxX) * 0.5, (minY + maxY) * 0.5);
    cutoutMat.uniforms.uUvMin.value.set(minX, minY);
    cutoutMat.uniforms.uUvMax.value.set(maxX, maxY);
  }

  function setTextures(newBaseTex, newDepthTex, width, height) {
    if (newBaseTex) {
      if (baseTex) baseTex.dispose();
      baseTex = newBaseTex;
      mainMat.uniforms.uMap.value = baseTex;
      cutoutMat.uniforms.uMap.value = baseTex;
      state.aspect = Math.max(0.25, width / Math.max(1, height));
      rebuildMainPlane();
      if (typeof updateStageInfoUi === 'function') updateStageInfoUi();
    }
    if (newDepthTex) {
      if (depthTex) depthTex.dispose();
      depthTex = newDepthTex;
      mainMat.uniforms.uDepthMap.value = depthTex;
    }
  }

  function loadDemoAssets() {
    const docCanvas = createDemoDocumentCanvas();
    const depCanvas = createDemoDepthCanvas();
    state.assets.original = 'demo_document.png';
    state.assets.depth = 'demo_depth.png';
    setTextures(makeCanvasTexture(docCanvas), makeCanvasTexture(depCanvas), docCanvas.width, docCanvas.height);
  }

  function loadImageFile(file, target) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      if ('colorSpace' in tex) tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;

      if (target === 'base') {
        state.assets.original = file.name;
        setTextures(tex, null, img.naturalWidth, img.naturalHeight);
      } else {
        state.assets.depth = file.name;
        setTextures(null, tex, 1, 1);
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  // Kamera-Zustand (für manuelle Maussteuerung getrennt von Keyframes)
  const liveCam = {
    pos: new THREE.Vector3(...state.keyframes.start.pos),
    target: new THREE.Vector3(...state.keyframes.start.target),
    fov: state.keyframes.start.fov,
    manualOverride: false,
  };

  let activePresetName = null;

  const CUSTOM_PRESETS_KEY = 'docu-motion:custom-presets:v1';

  function loadCustomPresets() {
    try {
      const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string') : [];
    } catch {
      return [];
    }
  }

  function saveCustomPresets(list) {
    try {
      window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  function applyCustomPreset(preset) {
    if (!preset) return;
    if (preset.mode === 'document' || preset.mode === 'photo_parallax') {
      state.mode = preset.mode;
    }
    if (preset.keyframes && preset.keyframes.start && preset.keyframes.end) {
      const copyKf = (kf) => ({
        pos: [Number(kf.pos[0]) || 0, Number(kf.pos[1]) || 0, Number(kf.pos[2]) || 1.5],
        target: [Number(kf.target[0]) || 0, Number(kf.target[1]) || 0, Number(kf.target[2]) || 0],
        fov: Number(kf.fov) || 34,
      });
      state.keyframes = {
        start: copyKf(preset.keyframes.start),
        end: copyKf(preset.keyframes.end),
      };
    }
    if (preset.cutout) {
      state.cutout.enabled = !!preset.cutout.enabled;
      if (typeof preset.cutout.lift === 'number' && isFinite(preset.cutout.lift)) {
        state.cutout.lift = preset.cutout.lift;
      }
    }
    if (preset.effects && typeof preset.effects === 'object') {
      Object.assign(state.effects, preset.effects);
    }
    if (typeof preset.duration === 'number' && isFinite(preset.duration) && preset.duration >= 1) {
      state.duration = preset.duration;
    }
    const loopSel = el('export-loop-mode');
    if (loopSel && preset.loopMode && ['none', 'pingpong', 'crossfade'].includes(preset.loopMode)) {
      loopSel.value = preset.loopMode;
      if (typeof updateExportLoopUi === 'function') updateExportLoopUi();
    }
    activePresetName = preset.id;
    liveCam.manualOverride = false;
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
    rebuildCutoutMeshes();
    if (typeof setActionStatus === 'function') {
      setActionStatus(`Eigene Vorlage „${preset.name}“ angewendet.`, 'ok');
    }
    if (typeof showToast === 'function') {
      showToast(`Vorlage „${preset.name}“ angewendet.`, 'ok', 1800);
    }
  }

  function renderCustomPresetsUi() {
    const wrap = el('custom-presets-wrap');
    const container = el('presets-custom');
    if (!wrap || !container) return;
    const all = loadCustomPresets();
    const matching = all.filter((p) => (p.mode || 'photo_parallax') === state.mode);
    container.textContent = '';
    wrap.classList.toggle('hidden', matching.length === 0);
    for (const preset of matching) {
      const row = document.createElement('div');
      row.className = 'preset-custom-row';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-card' + (preset.id === activePresetName ? ' is-active' : '');
      btn.dataset.customPreset = preset.id;

      const title = document.createElement('span');
      title.className = 'preset-card-title';
      title.textContent = preset.name;
      btn.appendChild(title);

      const desc = document.createElement('span');
      desc.className = 'preset-card-desc';
      const durTxt = typeof preset.duration === 'number' ? `${preset.duration.toFixed(1)} s` : '6.0 s';
      const loopTxt = preset.loopMode === 'pingpong' ? ' · Ping-Pong' : (preset.loopMode === 'crossfade' ? ' · Überblendung' : '');
      desc.textContent = `Eigene Vorlage · ${durTxt}${loopTxt}`;
      btn.appendChild(desc);

      btn.addEventListener('click', () => applyCustomPreset(preset));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'preset-custom-del';
      delBtn.title = 'Eigene Vorlage löschen';
      delBtn.setAttribute('aria-label', `Vorlage ${preset.name} löschen`);
      delBtn.textContent = '×';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = loadCustomPresets().filter((p) => p.id !== preset.id);
        saveCustomPresets(next);
        if (activePresetName === preset.id) activePresetName = null;
        renderCustomPresetsUi();
        if (typeof showToast === 'function') {
          showToast(`Vorlage „${preset.name}“ gelöscht.`, 'info', 1800);
        }
      });

      row.appendChild(btn);
      row.appendChild(delBtn);
      container.appendChild(row);
    }
  }

  function updatePresetCardsUi() {
    const isDoc = state.mode === 'document';
    const docList = el('presets-doc');
    const photoList = el('presets-photo');
    if (docList) docList.classList.toggle('hidden', !isDoc);
    if (photoList) photoList.classList.toggle('hidden', isDoc);
    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.preset === activePresetName);
    });
    renderCustomPresetsUi();
  }

  function applyPreset(name) {
    // Gemeinsame sichere Look-Basis – jede Vorlage setzt Kamera + Look vollständig zurück.
    const setLook = ({ dof = 0.016, grain = 0.018, vig = 0.20, handheld = true, dim = 0.46 } = {}) => {
      state.effects.dofAmount = dof;
      state.effects.grainAmount = grain;
      state.effects.vignetteAmount = vig;
      state.effects.handheld = handheld;
      state.effects.dimStrength = dim;
    };

    let label = name;
    state.handwriting.enabled = false;
    state.paperFold.enabled = false;
    if (name === 'doc_flyover' || name === 'archivar') {
      label = 'Dokument-Überflug';
      state.mode = 'document';
      state.cutout.enabled = false;
      state.effects.highlightEnabled = false;
      state.effects.highlightAlways = false;
      setLook({ dof: 0.020, grain: 0.015, vig: 0.22, handheld: true, dim: 0.0 });
      state.keyframes = {
        // Tiefer, schräger Überflug über das ganze Dokument (Tilt-Shift-Anmutung)
        start: { pos: [-0.36, -0.34, 1.98], target: [-0.08, 0.04, 0.0], fov: 35 },
        end: { pos: [0.34, -0.06, 1.48], target: [0.10, -0.06, 0.0], fov: 33 },
      };
    } else if (name === 'siegel') {
      label = 'Ausschnitt-Fokus';
      state.mode = 'document';
      state.cutout.enabled = true;
      // Vorhandenen Rahmen behalten; nur initialisieren, falls unplausibel.
      if (!isFinite(state.cutout.w) || state.cutout.w < 0.05 || !isFinite(state.cutout.h) || state.cutout.h < 0.05) {
        state.cutout.x = 0.35;
        state.cutout.y = 0.35;
        state.cutout.w = 0.30;
        state.cutout.h = 0.30;
      }
      state.cutout.lift = 0.065;
      state.effects.highlightEnabled = true;
      state.effects.highlightAlways = false;
      setLook({ dof: 0.016, grain: 0.015, vig: 0.22, handheld: true, dim: 0.48 });
      // Kamera-Ziel dynamisch aus der Mitte des gewählten Fokus-Rahmens berechnen
      const cx = (state.cutout.x + state.cutout.w * 0.5 - 0.5) * state.aspect;
      const cy = 0.5 - (state.cutout.y + state.cutout.h * 0.5);
      const startSide = cx >= 0 ? -0.38 : 0.38;
      const endSide = cx >= 0 ? 0.34 : -0.34;
      state.keyframes = {
        start: { pos: [startSide, -0.40, 1.85], target: [cx * 0.25, cy * 0.25, 0.0], fov: 36 },
        end: { pos: [cx + endSide, cy + 0.10, 1.24], target: [cx, cy, 0.04], fov: 32 },
      };
    } else if (name === 'letter_reveal') {
      label = 'Brief entsteht';
      state.mode = 'document';
      state.cutout.enabled = false;
      state.effects.highlightEnabled = false;
      state.effects.highlightAlways = false;
      state.handwriting.enabled = true;
      state.handwriting.followCam = true;
      setLook({ dof: 0.010, grain: 0.015, vig: 0.18, handheld: true, dim: 0.0 });
      state.keyframes = {
        start: { pos: [-0.14, 0.10, 1.48], target: [-0.06, 0.08, 0.0], fov: 34 },
        end: { pos: [0.12, -0.10, 1.38], target: [0.02, -0.08, 0.0], fov: 33 },
      };
      if (!paperCleanTex || !inkMaskTex || !revealMapTex) {
        if (activeProjectId && backendOnline && typeof runHandwritingJob === 'function') {
          runHandwritingJob();
        } else {
          buildDemoHandwritingTextures();
        }
      }
    } else if (name === 'letter_unfold') {
      label = 'Brief faltet sich auf';
      state.mode = 'document';
      state.cutout.enabled = false;
      state.effects.highlightEnabled = false;
      state.effects.highlightAlways = false;
      state.paperFold.enabled = true;
      setLook({ dof: 0.0, grain: 0.015, vig: 0.20, handheld: true, dim: 0.0 });
      state.keyframes = {
        start: { pos: [-0.32, -0.30, 1.42], target: [0.0, 0.0, 0.0], fov: 35 },
        end: { pos: [0.08, -0.05, 1.68], target: [0.0, 0.0, 0.0], fov: 34 },
      };
    } else if (name === 'pushin') {
      label = 'Doku-Fahrt';
      state.mode = 'photo_parallax';
      state.cutout.enabled = false;
      state.effects.highlightEnabled = false;
      state.effects.parallaxStrength = 0.065;
      state.effects.edgeGuard = 0.06;
      state.effects.depthCurve = 0.0;
      state.effects.fgLift = 0.02;
      state.effects.bgFillDepth = 0.12;
      setLook({ dof: 0.018, grain: 0.020, vig: 0.22, handheld: true });
      state.keyframes = {
        start: { pos: [-0.06, 0.01, 1.54], target: [0.0, 0.0, 0.0], fov: 34 },
        end: { pos: [0.06, -0.01, 1.40], target: [0.0, 0.0, 0.0], fov: 33 },
      };
    } else if (name === 'portrait_parallax') {
      label = 'Porträt-Parallax';
      state.mode = 'photo_parallax';
      state.cutout.enabled = false;
      state.effects.highlightEnabled = false;
      state.effects.parallaxStrength = 0.11;
      state.effects.edgeGuard = 0.07;
      state.effects.depthCurve = 0.20;
      state.effects.fgLift = 0.045;
      state.effects.bgFillDepth = 0.14;
      setLook({ dof: 0.024, grain: 0.018, vig: 0.28, handheld: true });
      state.keyframes = {
        start: { pos: [-0.22, 0.02, 1.44], target: [0.0, 0.0, 0.0], fov: 34 },
        end: { pos: [0.22, -0.01, 1.40], target: [0.0, 0.0, 0.0], fov: 34 },
      };
    } else if (name === 'dolly_zoom') {
      label = 'Tiefen-Sog (Dolly-Zoom)';
      state.mode = 'photo_parallax';
      state.cutout.enabled = false;
      state.effects.highlightEnabled = false;
      state.effects.parallaxStrength = 0.10;
      state.effects.edgeGuard = 0.08;
      state.effects.depthCurve = 0.15;
      state.effects.fgLift = 0.04;
      state.effects.bgFillDepth = 0.14;
      setLook({ dof: 0.022, grain: 0.020, vig: 0.30, handheld: false });
      // Gegenläufige Fahrt: näher heran + weiterer Bildwinkel (Vertigo-Effekt)
      state.keyframes = {
        start: { pos: [0.0, 0.0, 1.76], target: [0.0, 0.0, 0.0], fov: 28 },
        end: { pos: [0.0, 0.0, 1.22], target: [0.0, 0.0, 0.0], fov: 42 },
      };
    } else if (name === 'living_photo') {
      label = 'Lebendes Bild';
      state.mode = 'photo_parallax';
      state.cutout.enabled = false;
      state.effects.highlightEnabled = false;
      state.effects.parallaxStrength = 0.055;
      state.effects.edgeGuard = 0.06;
      state.effects.depthCurve = 0.0;
      state.effects.fgLift = 0.025;
      state.effects.bgFillDepth = 0.10;
      setLook({ dof: 0.012, grain: 0.012, vig: 0.16, handheld: true });
      state.keyframes = {
        start: { pos: [-0.04, 0.01, 1.48], target: [0.0, 0.0, 0.0], fov: 34 },
        end: { pos: [0.04, -0.01, 1.46], target: [0.0, 0.0, 0.0], fov: 34 },
      };
    }
    activePresetName = name === 'archivar' ? 'doc_flyover' : name;
    liveCam.manualOverride = false;
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
    rebuildCutoutMeshes();
    if (typeof setActionStatus === 'function') {
      setActionStatus(`Vorlage „${label}“ angewendet.`, 'ok');
    }
  }

  // UI-Bindings
  const el = (id) => document.getElementById(id);
  const modeSel = el('mode');
  const panelDoc = el('panel-doc');
  const panelParallax = el('panel-parallax');
  const scrub = el('scrub');
  const timeReadout = el('time-readout');
  const playBtn = el('btn-play');

  // Sidebar in 4 Schritt-Tabs unterteilen (reine UI-Umschaltung)
  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
  const sidebarEl = document.querySelector('aside');
  let activeTab = 'source';
  function switchTab(tabName) {
    if (!tabName) return;
    activeTab = tabName;
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('hidden', p.id !== 'tab-' + tabName);
    });
    if (sidebarEl) sidebarEl.scrollTop = 0;
    updateCutoutOverlay();
  }
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-goto-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.gotoTab));
  });

  // Kompakte Fortschritts-Checkliste in Tab 1 (zeigt auf einen Blick, was erledigt ist)
  function updateProjectChecklist() {
    const box = el('project-checklist');
    if (!box) return;
    box.textContent = '';
    const isDoc = state.mode === 'document';
    const hasImg = !!baseTex;
    const pills = [
      { text: hasImg ? '✓ Bild geladen' : '○ Bild wählen', cls: hasImg ? 'is-done' : '' },
    ];
    if (isDoc) {
      pills.push({ text: '✓ Bereit für Fokus & Kamera', cls: 'is-done' });
    } else {
      const hasDepth = activeProjectId ? !!(state.assets && state.assets.depth) : !!depthTex;
      const hasMask = !!(state.assets && state.assets.mask) || !!maskTex;
      const hasBg = !!bgCleanTex && !bgDirty;
      pills.push({
        text: hasDepth ? '✓ Tiefe' : '○ Tiefe berechnen',
        cls: hasDepth ? 'is-done' : '',
      });
      pills.push({
        text: hasMask ? '✓ Motiv freigestellt' : '○ Motiv (optional)',
        cls: hasMask ? 'is-done' : '',
      });
      if (hasMask) {
        pills.push({
          text: bgDirty ? '⚠ Hintergrund neu füllen' : (hasBg ? '✓ Hintergrund' : '○ Hintergrund füllen'),
          cls: bgDirty ? 'is-warn' : (hasBg ? 'is-done' : ''),
        });
      }
    }
    for (const item of pills) {
      const span = document.createElement('span');
      span.className = 'check-pill' + (item.cls ? ' ' + item.cls : '');
      span.textContent = item.text;
      box.appendChild(span);
    }
  }

  // Prozent-Anzeige für Slider (nur UI, ändert keine State-Werte)
  function pctOf(input) {
    const v = parseFloat(input.value);
    const m = parseFloat(input.max);
    if (!isFinite(v) || !isFinite(m) || m <= 0) return '';
    return Math.round((v / m) * 100) + ' %';
  }

  // Modus-Zeile im Sidebar-Kopf: zeigt die aktive Quelle
  let activeSourceLabel = 'Demo';
  function updateModeLine() {
    const m = el('mode-line');
    if (m) m.textContent = 'Aktiv: ' + activeSourceLabel;
  }

  // Kamera-Statuszeile in Tab 2
  const camStatusEl = el('cam-status');
  function setCamStatus(text) {
    if (camStatusEl) camStatusEl.textContent = text;
  }
  function camStatusFromProgress() {
    const p = state.progress;
    if (p <= 0.001) setCamStatus('Vorschau: Start');
    else if (p >= 0.999) setCamStatus('Vorschau: Ende');
    else setCamStatus('Vorschau: Zwischenposition');
  }

  // Safe-Frame: Hilfslinie über der Bühne, die das Export-Seitenverhältnis markiert
  function updateSafeFrame() {
    const frame = el('safe-frame');
    if (!frame) return;
    if (isExporting) { frame.style.display = 'none'; return; }
    frame.style.display = '';
    const resSel = el('export-resolution');
    const parts = (resSel ? resSel.value : '1920x1080').split('x');
    const aw = Math.max(2, parseInt(parts[0], 10) || 1920);
    const ah = Math.max(2, parseInt(parts[1], 10) || 1080);
    const sw = Math.max(1, stageWrap.clientWidth);
    const sh = Math.max(1, stageWrap.clientHeight);
    const target = aw / ah;
    let w;
    let h;
    if (sw / sh > target) { h = sh; w = sh * target; } else { w = sw; h = sw / target; }
    frame.style.width = Math.round(w) + 'px';
    frame.style.height = Math.round(h) + 'px';
    frame.style.left = Math.round((sw - w) / 2) + 'px';
    frame.style.top = Math.round((sh - h) / 2) + 'px';
    const label = el('safe-frame-label');
    if (label) label.textContent = aw + '×' + ah;
  }

  function syncUiFromState() {
    modeSel.value = state.mode;
    const isDoc = state.mode === 'document';
    panelDoc.classList.toggle('hidden', !isDoc);
    panelParallax.classList.toggle('hidden', isDoc);

    el('cutout-enabled').checked = state.cutout.enabled;
    el('highlight-enabled').checked = state.effects.highlightEnabled;
    el('highlight-always').checked = state.effects.highlightAlways;
    el('cut-x').value = state.cutout.x;
    el('cut-y').value = state.cutout.y;
    el('cut-w').value = state.cutout.w;
    el('cut-h').value = state.cutout.h;
    el('cut-lift').value = state.cutout.lift;
    el('parallax-strength').value = state.effects.parallaxStrength;
    el('edge-guard').value = state.effects.edgeGuard;
    el('depth-curve').value = state.effects.depthCurve;
    el('layer-split-enabled').checked = !!state.effects.layerSplitEnabled;
    el('fg-lift').value = state.effects.fgLift;
    el('bg-fill-depth').value = state.effects.bgFillDepth;
    el('dof-amount').value = state.effects.dofAmount;
    el('dim-strength').value = state.effects.dimStrength;
    el('dim-strength').disabled = !isDoc;
    el('dim-mode-hint').textContent = isDoc ? '(ab Fahrtbeginn oder Checkbox)' : '(nur Dokumenten-Modus)';
    el('grain-amount').value = state.effects.grainAmount;
    el('vignette-amount').value = state.effects.vignetteAmount;
    el('handheld').checked = state.effects.handheld;
    el('duration').value = state.duration;
    el('loop').checked = state.loop;

    // Verständliche Prozentwerte statt roher Shader-Floats
    el('val-cx').textContent = Math.round(state.cutout.x * 100) + ' %';
    el('val-cy').textContent = Math.round(state.cutout.y * 100) + ' %';
    el('val-cw').textContent = Math.round(state.cutout.w * 100) + ' %';
    el('val-ch').textContent = Math.round(state.cutout.h * 100) + ' %';
    el('val-lift').textContent = pctOf(el('cut-lift'));
    el('val-px').textContent = pctOf(el('parallax-strength'));
    el('val-eg').textContent = pctOf(el('edge-guard'));
    el('val-dc').textContent = pctOf(el('depth-curve'));
    el('val-fglift').textContent = pctOf(el('fg-lift'));
    el('val-bgfill').textContent = pctOf(el('bg-fill-depth'));
    el('val-dof').textContent = pctOf(el('dof-amount'));
    el('val-dim').textContent = pctOf(el('dim-strength'));
    el('val-grain').textContent = pctOf(el('grain-amount'));
    el('val-vig').textContent = pctOf(el('vignette-amount'));

    // Kontext-Sichtbarkeit: im Dokumenten-Modus sind Tiefe & Motiv-Freistellung nicht nötig
    const depthFs = el('depth-fieldset');
    const segFs = el('segment-fieldset');
    const hwFs = el('panel-handwriting');
    const annFs = el('panel-annotations');
    const foldFs = el('panel-paperfold');
    if (depthFs) depthFs.classList.toggle('hidden', isDoc);
    if (segFs) segFs.classList.toggle('hidden', isDoc);
    if (hwFs) hwFs.classList.toggle('hidden', !isDoc);
    if (annFs) annFs.classList.toggle('hidden', !isDoc);
    if (foldFs) foldFs.classList.toggle('hidden', !isDoc);
    if (el('fold-enabled')) el('fold-enabled').checked = !!state.paperFold.enabled;
    if (el('fold-seal')) el('fold-seal').checked = !!state.paperFold.showSeal;
    if (!isDoc && annDrawMode) setAnnDrawMode(false);
    renderAnnotationsListUi();
    if (el('hw-enabled')) el('hw-enabled').checked = !!state.handwriting.enabled;
    if (el('hw-sensitivity')) el('hw-sensitivity').value = state.handwriting.sensitivity;
    if (el('val-hw-sens')) el('val-hw-sens').textContent = `${Math.round(state.handwriting.sensitivity * 100)} %`;
    if (el('hw-softness')) el('hw-softness').value = state.handwriting.softness;
    if (el('val-hw-soft')) el('val-hw-soft').textContent = `${Math.round((state.handwriting.softness / 0.08) * 100)} %`;
    if (el('hw-follow-cam')) el('hw-follow-cam').checked = !!state.handwriting.followCam;
    if (el('hw-angle')) el('hw-angle').value = state.handwriting.angle;
    if (el('val-hw-angle')) el('val-hw-angle').textContent = `${Math.round(state.handwriting.angle)}°`;
    if (el('hw-use-cutout-roi')) el('hw-use-cutout-roi').checked = !!state.handwriting.useCutoutRoi;
    if (el('hw-use-mask-override')) el('hw-use-mask-override').checked = !!state.handwriting.useMaskOverride;
    if (isDoc && selectMode) setSelectMode(false);
    const modeHelp = el('mode-help');
    if (modeHelp) {
      modeHelp.textContent = isDoc
        ? 'Dokumenten-Flug: keine KI-Vorbereitung nötig – wähle eine Vorlage und geh zu Schritt 2.'
        : 'Foto mit 3D-Tiefe: erst Tiefe berechnen, optional Motiv freistellen, dann Vorlage testen.';
    }

    updatePresetCardsUi();
    updateStageInfoUi();
    updateProjectChecklist();
    updateModeLine();
    camStatusFromProgress();
  }

  function updateStageInfoUi() {
    const infoEl = el('stage-res-info');
    if (!infoEl) return;
    if (!activeProjectId) {
      infoEl.textContent = 'Demo-Ansicht aktiv';
      return;
    }
    const img = baseTex && baseTex.image;
    const w = img ? (img.naturalWidth || img.width || 0) : 0;
    const h = img ? (img.naturalHeight || img.height || 0) : 0;
    if (w > 0 && h > 0) {
      const smallHint = Math.max(w, h) < 1600 ? ' · klein (2× empfohlen)' : '';
      infoEl.textContent = `${w}×${h} px${smallHint}`;
    } else {
      infoEl.textContent = 'Projekt aktiv';
    }
  }

  modeSel.addEventListener('change', () => {
    state.mode = modeSel.value;
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
  });

  // Markierungsfarbe der Masken-Vorschau umschalten (grün ↔ magenta)
  const tintSel = el('mask-tint-color');
  if (tintSel) {
    tintSel.addEventListener('change', () => {
      maskTintColor = (tintSel.value === 'magenta') ? 'magenta' : 'green';
      if (maskTex && maskTex.image) {
        selState.maskTintCanvas = buildMaskTintCanvas(maskTex.image);
      }
      drawSelectOverlay();
    });
  }

  // Ansicht der Masken-Vorschau umschalten (Fläche + Kontur / nur Fläche / nur Kontur)
  const viewModeSel = el('mask-view-mode');
  if (viewModeSel) {
    viewModeSel.addEventListener('change', () => {
      maskViewMode = viewModeSel.value;
      if (maskTex && maskTex.image) {
        selState.maskTintCanvas = buildMaskTintCanvas(maskTex.image);
      }
      drawSelectOverlay();
    });
  }

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });
  {
    const openSaveBtn = el('btn-save-custom-preset');
    const saveRow = el('save-custom-preset-row');
    const nameInput = el('custom-preset-name-input');
    const confirmBtn = el('btn-custom-preset-confirm');
    const cancelBtn = el('btn-custom-preset-cancel');
    const closeSaveRow = () => {
      if (saveRow) saveRow.classList.add('hidden');
      if (openSaveBtn) openSaveBtn.classList.remove('hidden');
    };
    const commitCustomPreset = () => {
      const name = (nameInput ? nameInput.value : '').trim();
      if (!name) {
        if (nameInput) nameInput.focus();
        return;
      }
      const loopSel = el('export-loop-mode');
      const preset = {
        id: 'custom_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name,
        mode: state.mode,
        duration: state.duration,
        loopMode: (loopSel && loopSel.value) || 'none',
        keyframes: {
          start: { pos: [...state.keyframes.start.pos], target: [...state.keyframes.start.target], fov: state.keyframes.start.fov },
          end: { pos: [...state.keyframes.end.pos], target: [...state.keyframes.end.target], fov: state.keyframes.end.fov },
        },
        cutout: {
          enabled: !!state.cutout.enabled,
          lift: state.cutout.lift,
        },
        effects: { ...state.effects },
      };
      const list = loadCustomPresets();
      list.push(preset);
      if (!saveCustomPresets(list)) {
        showToast('Speichern im Browser-Speicher fehlgeschlagen.', 'error', 3000);
        return;
      }
      activePresetName = preset.id;
      closeSaveRow();
      updatePresetCardsUi();
      showToast(`Eigene Vorlage „${name}“ gespeichert.`, 'ok', 2000);
    };
    if (openSaveBtn && saveRow) {
      openSaveBtn.addEventListener('click', () => {
        openSaveBtn.classList.add('hidden');
        saveRow.classList.remove('hidden');
        if (nameInput) {
          nameInput.value = '';
          nameInput.focus();
        }
      });
    }
    if (confirmBtn) confirmBtn.addEventListener('click', commitCustomPreset);
    if (cancelBtn) cancelBtn.addEventListener('click', closeSaveRow);
    if (nameInput) {
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitCustomPreset();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeSaveRow();
        }
      });
    }
  }

  function clearServerLayerAssets() {
    setMaskTexture(null);
    setBgCleanTexture(null);
    setHandwritingTextures(null, null, null);
    state.handwriting.enabled = false;
    state.annotations = [];
    annotationsVersion++;
    if (annDrawMode) setAnnDrawMode(false);
    state.assets = {
      original: null, work: null, stage: null, depth: null,
      mask: null, mask_candidates: [], mask_selected: null, bg_clean: null,
      ink_mask: null, paper_clean: null, reveal_map: null,
    };
    lastInpaintedMask = null;
    bgDirty = false;
    projectDirty = false;
    updateDirtyUi();
    resetSelectionState();
  }
  el('file-image').addEventListener('change', (e) => { activeProjectId = null; activeSourceLabel = 'Lokale Datei'; clearServerLayerAssets(); updateModeLine(); loadImageFile(e.target.files[0], 'base'); });
  el('file-depth').addEventListener('change', (e) => { activeProjectId = null; activeSourceLabel = 'Lokale Datei'; clearServerLayerAssets(); updateModeLine(); loadImageFile(e.target.files[0], 'depth'); });
  el('btn-demo').addEventListener('click', () => { activeProjectId = null; activeSourceLabel = 'Demo-Urkunde'; clearServerLayerAssets(); updateModeLine(); loadDemoAssets(); });

  function bindCutoutSlider(id, key) {
    el(id).addEventListener('input', () => {
      state.cutout[key] = parseFloat(el(id).value);
      // Rechteck im Bild halten
      state.cutout.x = Math.min(state.cutout.x, 1.0 - state.cutout.w);
      state.cutout.y = Math.min(state.cutout.y, 1.0 - state.cutout.h);
      projectDirty = true;
      updateDirtyUi();
      syncUiFromState();
      rebuildCutoutMeshes();
    });
  }
  bindCutoutSlider('cut-x', 'x');
  bindCutoutSlider('cut-y', 'y');
  bindCutoutSlider('cut-w', 'w');
  bindCutoutSlider('cut-h', 'h');
  el('cut-lift').addEventListener('input', () => {
    state.cutout.lift = parseFloat(el('cut-lift').value);
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
  });
  el('cutout-enabled').addEventListener('change', () => {
    state.cutout.enabled = el('cutout-enabled').checked;
    projectDirty = true;
    updateDirtyUi();
  });
  el('highlight-enabled').addEventListener('change', () => {
    state.effects.highlightEnabled = el('highlight-enabled').checked;
    projectDirty = true;
    updateDirtyUi();
  });
  el('highlight-always').addEventListener('change', () => {
    state.effects.highlightAlways = el('highlight-always').checked;
    projectDirty = true;
    updateDirtyUi();
  });

  function bindEffectSlider(id, key) {
    el(id).addEventListener('input', () => {
      state.effects[key] = parseFloat(el(id).value);
      projectDirty = true;
      updateDirtyUi();
      syncUiFromState();
    });
  }
  bindEffectSlider('parallax-strength', 'parallaxStrength');
  bindEffectSlider('edge-guard', 'edgeGuard');
  bindEffectSlider('depth-curve', 'depthCurve');
  bindEffectSlider('fg-lift', 'fgLift');
  bindEffectSlider('bg-fill-depth', 'bgFillDepth');
  el('layer-split-enabled').addEventListener('change', (e) => {
    state.effects.layerSplitEnabled = e.target.checked;
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
  });
  bindEffectSlider('dof-amount', 'dofAmount');
  bindEffectSlider('dim-strength', 'dimStrength');
  bindEffectSlider('grain-amount', 'grainAmount');
  bindEffectSlider('vignette-amount', 'vignetteAmount');
  el('handheld').addEventListener('change', () => {
    state.effects.handheld = el('handheld').checked;
    projectDirty = true;
    updateDirtyUi();
  });

  el('duration').addEventListener('change', () => {
    state.duration = Math.max(1.0, parseFloat(el('duration').value) || 6.0);
    projectDirty = true;
    updateDirtyUi();
  });
  el('loop').addEventListener('change', () => {
    state.loop = el('loop').checked;
  });

  function togglePlayback() {
    if (isExporting || selectMode) return;
    state.playing = !state.playing;
    if (state.playing) liveCam.manualOverride = false;
    playBtn.textContent = state.playing ? 'Pause' : 'Play';
    updateCutoutOverlay(); // Overlay nur im Ruhezustand zeigen (während Play verdeckt)
  }
  playBtn.addEventListener('click', togglePlayback);

  scrub.addEventListener('input', () => {
    state.progress = parseFloat(scrub.value);
    liveCam.manualOverride = false;
    camStatusFromProgress();
  });
  const jumpScrub = (val) => {
    if (isExporting || selectMode) return;
    state.progress = val;
    scrub.value = String(val);
    liveCam.manualOverride = false;
    camStatusFromProgress();
  };
  el('btn-scrub-start')?.addEventListener('click', () => jumpScrub(0));
  el('btn-scrub-end')?.addEventListener('click', () => jumpScrub(1));

  el('btn-set-start').addEventListener('click', () => {
    state.keyframes.start = {
      pos: [Number(liveCam.pos.x.toFixed(3)), Number(liveCam.pos.y.toFixed(3)), Number(liveCam.pos.z.toFixed(3))],
      target: [Number(liveCam.target.x.toFixed(3)), Number(liveCam.target.y.toFixed(3)), Number(liveCam.target.z.toFixed(3))],
      fov: liveCam.fov,
    };
    projectDirty = true;
    updateDirtyUi();
    flashButtonSuccess(el('btn-set-start'), '✓ Übernommen', 1500);
    showToast('Start-Ansicht übernommen.', 'ok', 1500);
  });
  el('btn-set-end').addEventListener('click', () => {
    state.keyframes.end = {
      pos: [Number(liveCam.pos.x.toFixed(3)), Number(liveCam.pos.y.toFixed(3)), Number(liveCam.pos.z.toFixed(3))],
      target: [Number(liveCam.target.x.toFixed(3)), Number(liveCam.target.y.toFixed(3)), Number(liveCam.target.z.toFixed(3))],
      fov: liveCam.fov,
    };
    projectDirty = true;
    updateDirtyUi();
    flashButtonSuccess(el('btn-set-end'), '✓ Übernommen', 1500);
    showToast('End-Ansicht übernommen.', 'ok', 1500);
  });

  // Ansicht auf einen Fahrplan-Punkt setzen (ohne den State zu ändern)
  function setLiveCamFromKeyframe(kf) {
    liveCam.pos.set(kf.pos[0], kf.pos[1], kf.pos[2]);
    liveCam.target.set(kf.target[0], kf.target[1], kf.target[2]);
    liveCam.fov = kf.fov;
    liveCam.manualOverride = true;
  }
  el('btn-view-start').addEventListener('click', () => {
    setLiveCamFromKeyframe(state.keyframes.start);
    setCamStatus('Vorschau: Start');
  });
  el('btn-view-end').addEventListener('click', () => {
    setLiveCamFromKeyframe(state.keyframes.end);
    setCamStatus('Vorschau: Ende');
  });
  el('btn-reset-view').addEventListener('click', () => {
    liveCam.manualOverride = false;
    camStatusFromProgress();
    flashButtonSuccess(el('btn-reset-view'), '✓ Zurückgesetzt', 1500);
    showToast('Ansicht zurückgesetzt.', 'ok', 1500);
  });
  {
    const swapBtn = el('btn-swap-keyframes');
    if (swapBtn) {
      swapBtn.addEventListener('click', () => {
        const tmp = state.keyframes.start;
        state.keyframes.start = state.keyframes.end;
        state.keyframes.end = tmp;
        liveCam.manualOverride = false;
        projectDirty = true;
        updateDirtyUi();
        camStatusFromProgress();
        flashButtonSuccess(swapBtn, '✓ Getauscht', 1500);
        showToast('Start- und End-Ansicht wurden getauscht.', 'ok', 1800);
      });
    }
    const nudgeZoom = (delta) => {
      if (isExporting || selectMode) return;
      liveCam.manualOverride = true;
      state.playing = false;
      playBtn.textContent = 'Play';
      liveCam.pos.z = Math.min(4.2, Math.max(0.6, liveCam.pos.z + delta));
      setCamStatus('Manuell verschoben – noch nicht gespeichert');
    };
    const zoomInBtn = el('btn-cam-zoom-in');
    const zoomOutBtn = el('btn-cam-zoom-out');
    const fitBtn = el('btn-cam-fit');
    if (zoomInBtn) zoomInBtn.addEventListener('click', () => nudgeZoom(-0.18));
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => nudgeZoom(0.18));
    if (fitBtn) fitBtn.addEventListener('click', () => {
      liveCam.manualOverride = false;
      camStatusFromProgress();
      showToast('Ansicht zurückgesetzt.', 'ok', 1200);
    });
  }

  el('btn-export-json').addEventListener('click', () => {
    const projectJson = {
      schema_version: projectMeta.schema_version,
      mode: state.mode,
      fps: projectMeta.fps,
      duration: state.duration,
      resolution: projectMeta.resolution,
      assets: {
        original: state.assets.original,
        work: state.assets.work || null,
        stage: state.assets.stage || 'stage.png',
        depth: state.assets.depth || 'depth_16bit.png',
        mask: state.assets.mask || null,
        bg_clean: state.assets.bg_clean || null,
        ink_mask: state.assets.ink_mask || null,
        paper_clean: state.assets.paper_clean || null,
        reveal_map: state.assets.reveal_map || null,
      },
      cutout: state.cutout,
      effects: state.effects,
      keyframes: state.keyframes,
      handwriting: state.handwriting,
      annotations: state.annotations,
      paperFold: state.paperFold,
    };
    if (state.vector_mask) projectJson.vector_mask = state.vector_mask;
    const blob = new Blob([JSON.stringify(projectJson, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'project.json';
    a.click();
    URL.revokeObjectURL(a.href);
    setActionStatus(`project.json heruntergeladen (${timeStampHHMM()}).`, 'ok');
    showToast('project.json wurde heruntergeladen.', 'ok');
    flashButtonSuccess(el('btn-export-json'), '✓ Heruntergeladen');
  });

  // Einfache Maussteuerung ohne OrbitControls-Addon
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (annDrawMode && state.mode === 'document' && !isExporting && !selectMode) {
      updateDragPlane();
      const pt = clientToImageCoords(e.clientX, e.clientY);
      if (!pt) return;
      const startT = Math.max(0, Math.min(0.95, parseFloat(el('ann-start-t')?.value) || 0.15));
      const endT = Math.max(startT + 0.05, Math.min(1.0, parseFloat(el('ann-end-t')?.value) || 0.55));
      annDraft = {
        id: 'ann_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
        kind: el('ann-kind')?.value || 'underline',
        style: el('ann-style')?.value || 'ink',
        thickness: parseFloat(el('ann-thickness')?.value) || 1.0,
        start_t: startT,
        end_t: endT,
        points: [{ x: pt[0], y: pt[1] }, { x: pt[0], y: pt[1] }],
      };
      annotationsVersion++;
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    liveCam.manualOverride = true;
    state.playing = false;
    playBtn.textContent = 'Play';
    setCamStatus('Manuell verschoben – noch nicht gespeichert');
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (annDraft) {
      const pt = clientToImageCoords(e.clientX, e.clientY);
      if (pt) {
        annDraft.points[1] = { x: pt[0], y: pt[1] };
        annotationsVersion++;
      }
      return;
    }
    if (!dragging) return;
    const dx = (e.clientX - lastX) / Math.max(200, canvas.clientWidth);
    const dy = (e.clientY - lastY) / Math.max(200, canvas.clientHeight);
    lastX = e.clientX;
    lastY = e.clientY;
    liveCam.pos.x -= dx * 1.4;
    liveCam.pos.y += dy * 1.4;
    liveCam.target.x -= dx * 0.55;
    liveCam.target.y += dy * 0.55;
  });
  canvas.addEventListener('pointerup', () => {
    if (annDraft) {
      const p0 = annDraft.points[0];
      const p1 = annDraft.points[1];
      const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      if (dist >= 0.015) {
        const clean = normalizeAnnotation(annDraft);
        if (clean) {
          state.annotations.push(clean);
          projectDirty = true;
          updateDirtyUi();
          renderAnnotationsListUi();
          showToast('Hervorhebung hinzugefügt.', 'ok', 1600);
        }
      }
      annDraft = null;
      annotationsVersion++;
      return;
    }
    dragging = false;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    liveCam.manualOverride = true;
    state.playing = false;
    playBtn.textContent = 'Play';
    setCamStatus('Manuell verschoben – noch nicht gespeichert');
    liveCam.pos.z = Math.min(4.2, Math.max(0.6, liveCam.pos.z + e.deltaY * 0.0012));
  }, { passive: false });

  // ---------- SVG-Fokusfeld-Overlay (reine Einstell-Hilfe, niemals Teil des Exports) ----------
  const cutoutOverlay = el('cutout-overlay');
  const cutoutPolyBg = el('cutout-poly-bg');
  const cutoutPoly = el('cutout-poly');
  const cutoutLabel = el('cutout-label');
  const cutoutCornerGs = Array.from(cutoutOverlay.querySelectorAll('g[data-corner]'));
  const raycaster = new THREE.Raycaster();
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const dragHitPoint = new THREE.Vector3();
  let cutoutDrag = null; // { mode: 'resize'|'move', corner, offX, offY }

  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  function shouldShowCutoutOverlay() {
    const cb = el('show-cutout-overlay');
    return !!(cb && cb.checked) && activeTab === 'focus' && state.mode === 'document' && !isExporting && !state.playing;
  }

  // Welt-Ebene der Dokument-Ebene (mainMesh, lokales z=0) für den Raycaster
  function updateDragPlane() {
    if (!mainMesh) return;
    mainMesh.updateMatrixWorld();
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(mainMesh.quaternion);
    const origin = new THREE.Vector3(0, 0, 0);
    mainMesh.localToWorld(origin);
    dragPlane.setFromNormalAndCoplanarPoint(normal, origin);
  }

  // Cursor -> normalisierte Bildkoordinaten (nx, ny; y=0 oben) via Ray-Ebenen-Schnitt
  function clientToImageCoords(clientX, clientY) {
    if (!mainMesh) return null;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1),
    );
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.ray.intersectPlane(dragPlane, dragHitPoint);
    if (!hit) return null;
    mainMesh.worldToLocal(dragHitPoint);
    return [clamp01(dragHitPoint.x / planeW + 0.5), clamp01(0.5 - dragHitPoint.y / planeH)];
  }

  // Eine Ecke ziehen: gegenüberliegende Ecke bleibt fest, Min-Größe 0.04, Rechteck in [0,1]
  function applyCornerDrag(corner, nx, ny) {
    const r = state.cutout;
    const MIN = 0.04;
    const fx = (corner === 'tl' || corner === 'bl') ? r.x + r.w : r.x;
    const fy = (corner === 'tl' || corner === 'tr') ? r.y + r.h : r.y;
    let w;
    let h;
    let x;
    let y;
    if (corner === 'tl') { w = Math.max(MIN, fx - nx); x = fx - w; h = Math.max(MIN, fy - ny); y = fy - h; }
    else if (corner === 'tr') { w = Math.max(MIN, nx - fx); x = fx; h = Math.max(MIN, fy - ny); y = fy - h; }
    else if (corner === 'br') { w = Math.max(MIN, nx - fx); x = fx; h = Math.max(MIN, ny - fy); y = fy; }
    else { w = Math.max(MIN, fx - nx); x = fx - w; h = Math.max(MIN, ny - fy); y = fy; } // bl
    w = Math.min(w, 1.0);
    h = Math.min(h, 1.0);
    r.x = Math.min(Math.max(0, x), 1.0 - w);
    r.y = Math.min(Math.max(0, y), 1.0 - h);
    r.w = w;
    r.h = h;
  }

  // Innenfläche verschieben: Offset merken, Width/Height unverändert, Rechteck bleibt in [0,1]
  function applyMoveDrag(nx, ny) {
    const r = state.cutout;
    r.x = Math.min(Math.max(0, nx - cutoutDrag.offX), 1.0 - r.w);
    r.y = Math.min(Math.max(0, ny - cutoutDrag.offY), 1.0 - r.h);
  }

  function onCutoutPointerMove(e) {
    if (!cutoutDrag) return;
    const coords = clientToImageCoords(e.clientX, e.clientY);
    if (!coords) return;
    if (cutoutDrag.mode === 'resize') applyCornerDrag(cutoutDrag.corner, coords[0], coords[1]);
    else applyMoveDrag(coords[0], coords[1]);
    projectDirty = true;
    updateDirtyUi();
    rebuildCutoutMeshes();
    syncUiFromState();
    updateCutoutOverlay();
  }

  function endCutoutDrag(e) {
    if (!cutoutDrag) return;
    cutoutDrag = null;
    if (e && e.pointerId !== undefined) {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch (_) { /* bereits freigegeben */ }
    }
  }

  cutoutCornerGs.forEach((g) => {
    const hit = g.querySelector('.cutout-hit');
    hit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      updateDragPlane();
      cutoutDrag = { mode: 'resize', corner: g.dataset.corner, offX: 0, offY: 0 };
      try { hit.setPointerCapture(e.pointerId); } catch (_) { /* ohne Capture weiter */ }
    });
    hit.addEventListener('pointermove', onCutoutPointerMove);
    hit.addEventListener('pointerup', endCutoutDrag);
    hit.addEventListener('pointercancel', endCutoutDrag);
  });

  cutoutPolyBg.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    updateDragPlane();
    const coords = clientToImageCoords(e.clientX, e.clientY);
    if (!coords) return;
    cutoutDrag = { mode: 'move', corner: null, offX: coords[0] - state.cutout.x, offY: coords[1] - state.cutout.y };
    try { cutoutPolyBg.setPointerCapture(e.pointerId); } catch (_) { /* ohne Capture weiter */ }
  });
  cutoutPolyBg.addEventListener('pointermove', onCutoutPointerMove);
  cutoutPolyBg.addEventListener('pointerup', endCutoutDrag);
  cutoutPolyBg.addEventListener('pointercancel', endCutoutDrag);

  el('show-cutout-overlay').addEventListener('change', updateCutoutOverlay);

  // Projektion der vier Cutout-Ecken (lokale z=0-Ebene von mainMesh) in SVG-Pixel
  function updateCutoutOverlay() {
    if (!shouldShowCutoutOverlay() || !mainMesh) {
      cutoutOverlay.style.display = 'none';
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    cutoutOverlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
    cutoutOverlay.style.display = 'block';

    // Gleiche Vorzeichen-Konvention wie rebuildCutoutMeshes(): state.cutout.y=0 ist
    // OBEN (Bildkoordinaten), lokale y-Achse zeigt nach oben -> localY = (0.5 - ny) * planeH.
    const r = state.cutout;
    const lx0 = (r.x - 0.5) * planeW;
    const lx1 = (r.x + r.w - 0.5) * planeW;
    const lyTop = (0.5 - r.y) * planeH;
    const lyBottom = (0.5 - (r.y + r.h)) * planeH;
    const localCorners = [
      [lx0, lyTop], [lx1, lyTop], [lx1, lyBottom], [lx0, lyBottom],
    ];

    mainMesh.updateMatrixWorld();
    const v = new THREE.Vector3();
    const pts = [];
    for (const [lx, ly] of localCorners) {
      v.set(lx, ly, 0);
      mainMesh.localToWorld(v);
      v.project(camera);
      if (v.z > 1 || v.z < -1) {
        cutoutOverlay.style.display = 'none';
        return;
      }
      pts.push((v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h);
    }
    const ptsStr = [];
    for (let i = 0; i < 4; i++) ptsStr.push(`${pts[i * 2].toFixed(1)},${pts[i * 2 + 1].toFixed(1)}`);
    const ptsJoined = ptsStr.join(' ');
    cutoutPolyBg.setAttribute('points', ptsJoined);
    cutoutPoly.setAttribute('points', ptsJoined);

    const cornerIdx = { tl: 0, tr: 1, br: 2, bl: 3 };
    cutoutCornerGs.forEach((g) => {
      const idx = cornerIdx[g.dataset.corner];
      g.setAttribute('transform', `translate(${pts[idx * 2].toFixed(1)} ${pts[idx * 2 + 1].toFixed(1)})`);
    });

    // Label nahe der oberen linken Ecke (innen)
    cutoutLabel.setAttribute('x', (pts[0] + 8).toFixed(1));
    cutoutLabel.setAttribute('y', (pts[1] + 16).toFixed(1));
  }

  function resize() {
    const w = Math.max(1, stageWrap.clientWidth);
    const h = Math.max(1, stageWrap.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    updateSafeFrame();
    updateCutoutOverlay();
  }
  window.addEventListener('resize', resize);
  // Format-Auswahl in Tab 1 bidirektional mit Export-Auflösung (Tab 4) synchronisieren
  {
    const aspectSel = el('aspect-preset');
    const expResSel = el('export-resolution');
    if (aspectSel && expResSel) {
      aspectSel.addEventListener('change', () => {
        if (expResSel.value !== aspectSel.value) {
          expResSel.value = aspectSel.value;
        }
        updateSafeFrame();
      });
      expResSel.addEventListener('change', () => {
        const v = expResSel.value;
        aspectSel.value = (v === '1280x720') ? '1920x1080' : v;
        updateSafeFrame();
      });
    } else if (expResSel) {
      expResSel.addEventListener('change', updateSafeFrame);
    }
  }

  // ---------- Backend-Anbindung (optional; ohne Backend läuft alles offline weiter) ----------
  let activeProjectId = null;
  let isExporting = false; // true, solange der Video-Export Frames rendert (pausiert die Live-Animation)
  let bgDirty = false; // true, wenn die aktuelle Maske nicht mehr zum geladenen bg_clean passt
  let lastInpaintedMask = null; // Maskenschlüssel, zu dem das angezeigte bg_clean passt
  let projectDirty = false; // true, solange es ungespeicherte Änderungen am aktiven Projekt gibt
  let projectMeta = { schema_version: 1, fps: 25, resolution: [1920, 1080] };

  const backendStatusEl = el('backend-status');
  const actionStatusEl = el('action-status');
  const projectSelectEl = el('project-select');
  const backendControls = [
    el('btn-refresh-projects'), el('backend-upload'), el('backend-project-name'),
    el('btn-create-project'), el('depth-backend'), el('btn-run-depth'), el('btn-save-project'),
  ];
  const selectOverlayEl = el('select-overlay');
  const selectOverlayCtx = selectOverlayEl ? selectOverlayEl.getContext('2d') : null;
  const selToolBtns = Array.from(document.querySelectorAll('#segment-fieldset [data-tool]'));
  const maskCandidatesEl = el('mask-candidates');
  let backendOnline = false;
  let aiJobRunning = false;
  let selectMode = false;
  let maskTintColor = 'green'; // Markierungsfarbe für die Masken-Vorschau ('green' | 'magenta')
  let maskViewMode = 'both'; // Ansicht der Masken-Vorschau ('both' | 'fill' | 'contour')
  const selState = {
    tool: 'box',
    points: [],
    box: null,
    dragStart: null,
    dragCurrent: null,
    drawRect: null,
    workImg: null,
    workProjectId: null,
    maskTintCanvas: null,
    maskDistMap: null,          // { w, h, data: Float32Array } – Distanztransform der Maske (Legacy)
    maskSdf: null,              // { w, h, data: Float32Array } – Signed Distance Field (negativ=innen, positiv=außen)
    liveMorphCanvas: null,      // Live-Vorschau beim Ziehen von #mask-morph
    committedMorphDelta: 0,     // Morph-Delta der aktuell geladenen maskTex (Server-Ergebnis)
    liveMorphDelta: 0,          // Morph-Delta während des Ziehens (noch nicht committet)
    inpaintPreviewCanvas: null, // amber-orange/cyan Vorschau des Füllpuffers (dilate/feather)
    inpaintPreviewKey: '',      // Cache-Key `${dilate}|${feather}|${shift}`
    lastScores: [],
    zoom: 1,
    panX: 0,
    panY: 0,
    panning: false,
    panStart: null,
    spaceDown: false,
    brushRadius: 24,
    brushStroke: null,          // { mode: 'add'|'erase', radius, points: [[x, y], ...] }
    brushHoverPx: null,         // [cx, cy] in Overlay-CSS-Pixeln für Pinsel-Vorschaukreis
  };

  // Vektorpfad-Controller (Multi-Pfad, siehe web/vector-paths.js). Der gesamte
  // Vektor-Zustand (Pfade, Drag/Hover, Rundung, Modus) lebt im Controller;
  // app.js delegiert Zeichen-, Hit-Test- und Listener-Aufrufe nur an ihn.
  const vectorPaths = createVectorPathsController({
    el,
    getDrawRect: () => selState.drawRect,
    getCanInteract: () => backendOnline && !!activeProjectId && !aiJobRunning && !isExporting,
    isActiveTool: () => selectMode && selState.tool === 'vector',
    clientToWorkPx,
    redraw: () => drawSelectOverlay(),
    getOverlayCanvas: () => selectOverlayEl,
    onStatus: (msg, kind) => setActionStatus(msg, kind),
  });

  function updateSegmentControls() {
    const canInteract = backendOnline && !!activeProjectId && !aiJobRunning && !isExporting;
    const hasPrompt = selState.points.length > 0 || !!selState.box;
    const hasMask = !!(state.assets && state.assets.mask) || !!maskTex;

    const depthBtn = el('btn-run-depth');
    if (depthBtn) depthBtn.disabled = !backendOnline || aiJobRunning || isExporting;
    const upscaleBtn = el('btn-upscale-stage');
    if (upscaleBtn) upscaleBtn.disabled = !canInteract;
    const autoSegBtn = el('btn-auto-segment');
    if (autoSegBtn) autoSegBtn.disabled = !canInteract;
    const doneInpBtn = el('btn-select-done-inpaint');
    if (doneInpBtn) doneInpBtn.disabled = !(canInteract && hasMask);

    const toggleBtn = el('btn-toggle-select');
    if (toggleBtn) {
      toggleBtn.disabled = !canInteract;
      toggleBtn.textContent = selectMode ? 'Auswahl-Modus schließen' : '1. Auswahl-Modus öffnen';
      toggleBtn.classList.toggle('is-active', selectMode);
    }
    for (const btn of selToolBtns) {
      btn.disabled = !canInteract;
      btn.classList.toggle('is-active', btn.dataset.tool === selState.tool);
    }
    const clearBtn = el('btn-clear-prompts');
    if (clearBtn) clearBtn.disabled = !canInteract || !hasPrompt;
    const undoPointBtn = el('btn-undo-point');
    if (undoPointBtn) undoPointBtn.disabled = !(canInteract && selState.points.length > 0);
    const clearBoxBtn = el('btn-clear-box');
    if (clearBoxBtn) clearBoxBtn.disabled = !(canInteract && !!selState.box);
    const segBtn = el('btn-run-segment');
    if (segBtn) segBtn.disabled = !canInteract || !hasPrompt;
    const inpBtn = el('btn-run-inpaint');
    if (inpBtn) {
      inpBtn.disabled = !canInteract || !hasMask;
      inpBtn.classList.toggle('is-warning', canInteract && hasMask && (!bgCleanTex || bgDirty));
    }
    const delMaskBtn = el('btn-delete-mask');
    if (delMaskBtn) {
      const hasCandidates = !!((state.assets && state.assets.mask_candidates) || []).length;
      delMaskBtn.disabled = !(canInteract && (hasMask || !!bgCleanTex || hasCandidates));
    }
    const invertBtn = el('btn-invert-mask');
    if (invertBtn) invertBtn.disabled = !(canInteract && hasMask);
    const brushControls = el('brush-controls');
    if (brushControls) {
      brushControls.hidden = !(selectMode && (selState.tool === 'brush_add' || selState.tool === 'brush_erase'));
    }
    const zoomResetBtn = el('btn-sel-zoom-reset');
    if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round((selState.zoom || 1) * 100)} %`;
    // Morph-Slider nur bei aktiver Maske und Interaktion freischalten.
    const morphSlider = el('mask-morph');
    if (morphSlider) morphSlider.disabled = !(canInteract && hasMask);
    const dirtyHint = el('bg-dirty-hint');
    if (dirtyHint) dirtyHint.classList.toggle('hidden', !bgDirty);
    if (maskCandidatesEl) {
      for (const btn of maskCandidatesEl.querySelectorAll('button')) {
        btn.disabled = !canInteract;
      }
    }
    updateVectorControls(canInteract);
    updateProjectChecklist();
  }

  // ---------- Vektorpfad-Tool: UI-Sync ----------
  // Hält Sichtbarkeit, aktive Klasse und Disabled-Zustände der Vektor-Regler
  // konsistent. Wird von updateSegmentControls und den Vector-Handlern aufgerufen.
  function updateVectorControls(canInteract) {
    const hasInteract = (typeof canInteract === 'boolean')
      ? canInteract
      : (backendOnline && !!activeProjectId && !aiJobRunning && !isExporting);
    const toolBtn = el('tool-vector');
    if (toolBtn) {
      toolBtn.disabled = !hasInteract;
      toolBtn.classList.toggle('is-active', selState.tool === 'vector');
    }
    const controls = el('vector-controls');
    if (controls) controls.hidden = !(selectMode && selState.tool === 'vector');
    // Pfad-Liste, Rundungs-Slider, Modus-Auswahl sowie Undo-/Clear-/Apply-
    // Buttons werden vom Controller synchronisiert.
    vectorPaths.renderControls();
    const floatUndoBtn = el('btn-sel-undo');
    if (floatUndoBtn) {
      if (selState.tool === 'vector') {
        const vecUndo = el('btn-vector-undo');
        floatUndoBtn.disabled = !hasInteract || !vecUndo || vecUndo.disabled;
      } else {
        floatUndoBtn.disabled = !(hasInteract && selState.points.length > 0);
      }
    }
  }

  function buildMaskTintCanvas(img) {
    const mw = img.naturalWidth || img.width;
    const mh = img.naturalHeight || img.height;
    if (!mw || !mh) return null;
    const c = document.createElement('canvas');
    c.width = mw;
    c.height = mh;
    const cx = c.getContext('2d');
    cx.drawImage(img, 0, 0, mw, mh);
    const idata = cx.getImageData(0, 0, mw, mh);
    const d = idata.data;
    // Grauwert pro Pixel einmalig einlesen (R-Kanal der Maske).
    const vals = new Uint8Array(mw * mh);
    for (let p = 0, i = 0; p < vals.length; p++, i += 4) {
      vals[p] = d[i];
    }
    const isMagenta = maskTintColor === 'magenta';
    const cr = isMagenta ? 235 : 40;
    const cg = isMagenta ? 50 : 225;
    const cb = isMagenta ? 180 : 90;
    const isCutoutDark = maskViewMode === 'cutout_dark';
    const wantContour = maskViewMode === 'contour' || maskViewMode === 'both' || isCutoutDark;
    const wantFill = maskViewMode === 'fill' || maskViewMode === 'both';
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        const p = y * mw + x;
        const i = p * 4;
        const val = vals[p];
        // Konturpixel: val > 127 und am Bildrand oder mit mindestens einem
        // Nachbarn <= 127 (8er-Nachbarschaft) → sichtbare ~1–2-px-Linie.
        let isContour = false;
        if (val > 127) {
          if (x === 0 || y === 0 || x === mw - 1 || y === mh - 1) {
            isContour = true;
          } else {
            outer:
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                if (vals[p + dy * mw + dx] <= 127) {
                  isContour = true;
                  break outer;
                }
              }
            }
          }
        }
        if (isCutoutDark) {
          if (val <= 127) {
            d[i] = 10;
            d[i + 1] = 12;
            d[i + 2] = 16;
            d[i + 3] = 215;
          } else if (isContour) {
            d[i] = 240;
            d[i + 1] = 246;
            d[i + 2] = 255;
            d[i + 3] = 210;
          } else {
            d[i + 3] = 0;
          }
        } else if (isContour && wantContour) {
          d[i] = cr;
          d[i + 1] = cg;
          d[i + 2] = cb;
          d[i + 3] = 255;
        } else if (!isContour && val > 20 && wantFill) {
          d[i] = cr;
          d[i + 1] = cg;
          d[i + 2] = cb;
          d[i + 3] = Math.round((val / 255) * 110);
        } else {
          d[i + 3] = 0;
        }
      }
    }
    cx.putImageData(idata, 0, 0);
    return c;
  }

  // Signed Distance Field via 2-Pass-Chamfer-Distanztransformation (Gewichte 1
  // orthogonal, SQRT2 diagonal) in O(w*h):
  //   sdf[i] = distOut[i] - distIn[i]  (negativ = innerhalb der Maske, positiv = außen)
  // WICHTIG: Masken-Pixel werden über den R-Kanal erkannt (konsistent zu
  // buildMaskTintCanvas), NICHT über Alpha – serverseitige Masken sind oft
  // deckend (Alpha ≡ 255), dann wäre jeder Pixel „Maske“ und die Vorschau
 // blieb komplett leer.
  function buildMaskDistMap(img) {
    const mw = img.naturalWidth || img.width;
    const mh = img.naturalHeight || img.height;
    if (!mw || !mh) return null;
    const c = document.createElement('canvas');
    c.width = mw;
    c.height = mh;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, mw, mh);
    const src = cx.getImageData(0, 0, mw, mh).data;
    const N = mw * mh;
    const INF = 1e9;
    const SQRT2 = Math.SQRT2;
    // seed[p]=1 → Distanzstartpixel (Distanz 0); seed[p]=0 → infinity.
    function chamfer(seed) {
      const dist = new Float32Array(N);
      for (let p = 0; p < N; p++) dist[p] = seed[p] ? 0 : INF;
      // Vorwärts-Pass
      for (let y = 0; y < mh; y++) {
        for (let x = 0; x < mw; x++) {
          const p = y * mw + x;
          let v = dist[p];
          if (x > 0) v = Math.min(v, dist[p - 1] + 1);
          if (y > 0) {
            v = Math.min(v, dist[p - mw] + 1);
            if (x > 0) v = Math.min(v, dist[p - mw - 1] + SQRT2);
            if (x < mw - 1) v = Math.min(v, dist[p - mw + 1] + SQRT2);
          }
          dist[p] = v;
        }
      }
      // Rückwärts-Pass
      for (let y = mh - 1; y >= 0; y--) {
        for (let x = mw - 1; x >= 0; x--) {
          const p = y * mw + x;
          let v = dist[p];
          if (x < mw - 1) v = Math.min(v, dist[p + 1] + 1);
          if (y < mh - 1) {
            v = Math.min(v, dist[p + mw] + 1);
            if (x < mw - 1) v = Math.min(v, dist[p + mw + 1] + SQRT2);
            if (x > 0) v = Math.min(v, dist[p + mw - 1] + SQRT2);
          }
          dist[p] = v;
        }
      }
      return dist;
    }
    // distOut: Abstand jedes Hintergrunds-Pixels zur nächsten Maskenkante (innen 0).
    const isMask = new Uint8Array(N);
    for (let p = 0, i = 0; p < N; p++, i += 4) isMask[p] = src[i] > 127 ? 1 : 0;
    const distOut = chamfer(isMask);
    // distIn: Abstand jedes Masken-Pixels zur nächsten Hintergrundkante (außen 0).
    const isBg = new Uint8Array(N);
    for (let p = 0; p < N; p++) isBg[p] = isMask[p] ? 0 : 1;
    const distIn = chamfer(isBg);
    const sdf = new Float32Array(N);
    for (let p = 0; p < N; p++) sdf[p] = distOut[p] - distIn[p];
    return { w: mw, h: mh, data: sdf };
  }

  // Kontrastreiche Live-Vorschau des Füllpuffers (dilate/feather), relativ zur
  // aktuell verschobenen Maskenkante (shift = liveMorphDelta - committedMorphDelta).
  // Baut das Signed Distance Field (selState.maskSdf) lazy einmalig pro Maske und
  // den Vorschau-Canvas nur bei Key-Wechsel.
  function ensureInpaintPreviewCanvas(dilatePx, featherPx, shift) {
    if (!maskTex || !maskTex.image) return null;
    if (!selState.maskSdf) selState.maskSdf = buildMaskDistMap(maskTex.image);
    const key = `${dilatePx}|${featherPx}|${shift}`;
    if (selState.inpaintPreviewKey !== key) {
      selState.inpaintPreviewKey = key;
      selState.inpaintPreviewCanvas = null;
    }
    if (selState.inpaintPreviewCanvas) return selState.inpaintPreviewCanvas;
    const map = selState.maskSdf;
    if (!map) return null;
    const { w, h, data } = map;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cx = c.getContext('2d');
    const idata = cx.createImageData(w, h);
    const out = idata.data;
    // Effiziente Distanz relativ zur (ggf. live verschobenen) Kante:
    // d = max(0, sdf - shift); 0 = innerhalb der (virtuellen) Maske.
    for (let p = 0, i = 0; p < data.length; p++, i += 4) {
      const d = Math.max(0, data[p] - shift);
      let r = 0, g = 0, b = 0, alpha = 0;
      if (dilatePx > 0 && d > 0 && d <= dilatePx) {
        // Füllbereich: deutliches Amber-Orange, gut sichtbar auf Sandstein UND Himmel.
        r = 255; g = 190; b = 0; alpha = 115;
        // Direkter Außenrand der Dilatations-Zone: durchgehende, deckende Linie.
        const x = p % w;
        const y = (p - x) / w;
        const isEdge = (x === 0 || y === 0 || x === w - 1 || y === h - 1)
          || data[p - 1] - shift > dilatePx || data[p + 1] - shift > dilatePx
          || data[p - w] - shift > dilatePx || data[p + w] - shift > dilatePx;
        if (isEdge) alpha = 255;
      } else if (featherPx > 0 && d > dilatePx && d <= dilatePx + featherPx) {
        // Weichzeichnungs-Übergang: helles Gold, quadratisch von 135 auf 0.
        const t = (d - dilatePx) / featherPx;
        r = 255; g = 225; b = 90;
        alpha = Math.round(135 * (1 - t) * (1 - t));
      }
      // Dunkler 1-px-Außenhalo direkt hinter der Dilatations-Linie (auf hellem
      // wie dunklem Foto sichtbar), falls nicht schon vom Feather gedeckt.
      if ((alpha === 0 || alpha < 166)) {
        const x = p % w;
        const y = (p - x) / w;
        const touchesDilate = (data[p - 1] - shift <= dilatePx)
          || (data[p + 1] - shift <= dilatePx)
          || (data[p - w] - shift <= dilatePx)
          || (data[p + w] - shift <= dilatePx);
        if (touchesDilate && d > dilatePx) {
          r = 0; g = 0; b = 0; alpha = Math.max(alpha, 166);
        }
      }
      if (alpha > 0) {
        out[i] = r;
        out[i + 1] = g;
        out[i + 2] = b;
        out[i + 3] = alpha;
      }
    }
    cx.putImageData(idata, 0, 0);
    selState.inpaintPreviewCanvas = c;
    return c;
  }

  // Live-Maske beim Ziehen von #mask-morph: Pixels mit sdf <= shift gelten als
  // Maske; Kontur = Maskenpixel am Rand oder mit ≥1 8er-Nachbarn sdf > shift.
  function renderLiveMorphPreview(shift) {
    if (!maskTex || !maskTex.image) { selState.liveMorphCanvas = null; return; }
    if (!selState.maskSdf) selState.maskSdf = buildMaskDistMap(maskTex.image);
    const map = selState.maskSdf;
    if (!map) { selState.liveMorphCanvas = null; return; }
    const { w, h, data } = map;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cx = c.getContext('2d');
    const idata = cx.createImageData(w, h);
    const out = idata.data;
    const isMagenta = maskTintColor === 'magenta';
    const cr = isMagenta ? 235 : 40;
    const cg = isMagenta ? 50 : 225;
    const cb = isMagenta ? 180 : 90;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const i = p * 4;
        if (data[p] <= shift) {
          // Konturprüfung (8er-Nachbarschaft oder Bildrand).
          let isContour = (x === 0 || y === 0 || x === w - 1 || y === h - 1);
          if (!isContour) {
            outer:
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                if (data[p + dy * w + dx] > shift) {
                  isContour = true;
                  break outer;
                }
              }
            }
          }
          out[i] = cr;
          out[i + 1] = cg;
          out[i + 2] = cb;
          out[i + 3] = isContour ? 255 : 140;
        }
      }
    }
    cx.putImageData(idata, 0, 0);
    selState.liveMorphCanvas = c;
  }

  let liveMorphRafPending = false;
  function scheduleLiveMorphPreview() {
    if (liveMorphRafPending) return;
    liveMorphRafPending = true;
    requestAnimationFrame(() => {
      liveMorphRafPending = false;
      if (!selectMode) return;
      renderLiveMorphPreview((selState.liveMorphDelta || 0) - (selState.committedMorphDelta || 0));
      drawSelectOverlay();
    });
  }

  function renderMaskCandidates() {
    if (!maskCandidatesEl) return;
    maskCandidatesEl.innerHTML = '';
    const cands = (state.assets && Array.isArray(state.assets.mask_candidates))
      ? state.assets.mask_candidates
      : [];
    const selected = state.assets ? state.assets.mask_selected : null;
    cands.forEach((filename, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const sc = selState.lastScores[idx];
      btn.textContent = `Vorschlag ${idx + 1}`;
      btn.title = (typeof sc === 'number')
        ? `Vorschlag ${idx + 1} – Bewertung: ${sc.toFixed(2)} (${filename})`
        : filename;
      btn.classList.toggle('is-active', filename === selected);
      btn.addEventListener('click', () => selectMaskCandidate(idx, filename));
      maskCandidatesEl.appendChild(btn);
    });
    updateSegmentControls();
  }

  function drawSelectOverlay() {
    if (!selectMode || !selectOverlayEl || !selectOverlayCtx) return;
    const cw = selectOverlayEl.clientWidth;
    const ch = selectOverlayEl.clientHeight;
    if (cw < 2 || ch < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.round(cw * dpr);
    const bh = Math.round(ch * dpr);
    if (selectOverlayEl.width !== bw || selectOverlayEl.height !== bh) {
      selectOverlayEl.width = bw;
      selectOverlayEl.height = bh;
    }
    const ctx = selectOverlayCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const img = selState.workImg;
    if (!img) {
      ctx.fillStyle = '#a8b0bc';
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Lade Arbeitsbild …', cw * 0.5, ch * 0.5);
      return;
    }
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const baseScale = Math.min(cw / iw, ch / ih);
    const scale = baseScale * (selState.zoom || 1);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (cw - dw) * 0.5 + (selState.panX || 0);
    const dy = (ch - dh) * 0.5 + (selState.panY || 0);
    selState.drawRect = { dx, dy, dw, dh, iw, ih };

    ctx.drawImage(img, dx, dy, dw, dh);
    // Kontrastreiche Vorschau des Füllpuffers (dilate/feather), relativ zur aktuell
    // (ggf. live morph-verschobenen) Maskenkante. Liegt UNTER der Masken-Tönung,
    // damit diese obenauf bleibt. Robuster Fallback: fehlt das <details>-Element
    // (Strukturänderung), wird trotzdem gezeichnet statt still abzubrechen.
    const dilateEl = el('inpaint-dilate');
    const featherEl = el('inpaint-feather');
    const advDetails = dilateEl && dilateEl.closest('details');
    const advOpen = advDetails ? advDetails.open : true;
    const dilatePx = dilateEl ? (parseInt(dilateEl.value, 10) || 0) : 0;
    const featherPx = featherEl ? (parseInt(featherEl.value, 10) || 0) : 0;
    const morphShift = (selState.liveMorphDelta || 0) - (selState.committedMorphDelta || 0);
    if (advOpen && maskTex && maskTex.image && (dilatePx > 0 || featherPx > 0)) {
      const prev = ensureInpaintPreviewCanvas(dilatePx, featherPx, morphShift);
      if (prev) ctx.drawImage(prev, dx, dy, dw, dh);
    }
    if (morphShift !== 0 && selState.liveMorphCanvas) {
      // Live-Morph: Die verschobene Vorschau ERSETZT die statische Tönung,
      // sonst bliebe beim Schrumpfen (negatives shift) die alte, größere
      // Maskenfläche als Geist darunter stehen.
      ctx.drawImage(selState.liveMorphCanvas, dx, dy, dw, dh);
    } else {
      if (selState.maskTintCanvas) {
        ctx.drawImage(selState.maskTintCanvas, dx, dy, dw, dh);
      }
      // Live-Morph-Vorschau (während des Ziehens auf #mask-morph) obenauf.
      if (selState.liveMorphCanvas) {
        ctx.drawImage(selState.liveMorphCanvas, dx, dy, dw, dh);
      }
    }

    const activeBox = (selState.dragStart && selState.dragCurrent && selState.tool === 'box')
      ? [
          Math.min(selState.dragStart[0], selState.dragCurrent[0]),
          Math.min(selState.dragStart[1], selState.dragCurrent[1]),
          Math.max(selState.dragStart[0], selState.dragCurrent[0]),
          Math.max(selState.dragStart[1], selState.dragCurrent[1]),
        ]
      : selState.box;
    if (activeBox) {
      const bx = dx + (activeBox[0] / iw) * dw;
      const by = dy + (activeBox[1] / ih) * dh;
      const bwid = ((activeBox[2] - activeBox[0]) / iw) * dw;
      const bhei = ((activeBox[3] - activeBox[1]) / ih) * dh;
      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bwid, bhei);
      ctx.strokeStyle = '#f0c040';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(bx, by, bwid, bhei);
      ctx.restore();
    }

    for (const [px, py, label] of selState.points) {
      const sx = dx + (px / iw) * dw;
      const sy = dy + (py / ih) * dh;
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fillStyle = label === 1 ? '#22c55e' : '#ef4444';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label === 1 ? '+' : '−', sx, sy + 0.5);
    }

    if (selState.tool === 'vector') {
      vectorPaths.drawOverlay(ctx, selState.drawRect);
    }

    // Live-Vorschau für Pinsel-/Radiergummi-Strich + Pinselkreis am Cursor
    if (selState.brushStroke && selState.brushStroke.points.length > 0) {
      const st = selState.brushStroke;
      const strokeW = Math.max(2, st.radius * 2 * (dw / iw));
      ctx.save();
      ctx.strokeStyle = st.mode === 'add' ? 'rgba(34, 197, 94, 0.72)' : 'rgba(239, 68, 68, 0.72)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = strokeW;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (st.points.length === 1) {
        const sx = dx + (st.points[0][0] / iw) * dw;
        const sy = dy + (st.points[0][1] / ih) * dh;
        ctx.beginPath();
        ctx.arc(sx, sy, strokeW * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        st.points.forEach(([px, py], idx) => {
          const sx = dx + (px / iw) * dw;
          const sy = dy + (py / ih) * dh;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
      }
      ctx.restore();
    }
    if ((selState.tool === 'brush_add' || selState.tool === 'brush_erase') && selState.brushHoverPx) {
      const rCss = Math.max(2, (selState.brushRadius || 24) * (dw / iw));
      ctx.save();
      ctx.beginPath();
      ctx.arc(selState.brushHoverPx[0], selState.brushHoverPx[1], rCss, 0, Math.PI * 2);
      ctx.strokeStyle = selState.tool === 'brush_add' ? '#22c55e' : '#ef4444';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const boxTxt = selState.box ? ' · Box' : '';
    const mainTxt = selState.tool === 'vector'
      ? vectorPaths.getHintText()
      : `Rahmen locker bis zur Boden-/Wasserkante ziehen · ${selState.points.length} Pkt.${boxTxt}`;
    const hintTxt = selState.tool === 'vector'
      ? '' // getHintText() enthält den Rechtsklick-Hinweis bereits
      : ' · Korrektur: +/− oder Rechtsklick';
    // Hinweis nur anhängen, wenn genug Breite im Overlay ist
    let headTxt = mainTxt;
    if (ctx.measureText(mainTxt + hintTxt).width + 20 <= cw) headTxt = mainTxt + hintTxt;
    const headW = ctx.measureText(headTxt).width;
    ctx.fillStyle = 'rgba(12,14,17,0.78)';
    ctx.fillRect(10, 10, headW + 20, 24);
    ctx.fillStyle = '#e6eaf0';
    ctx.fillText(headTxt, 20, 22);
    ctx.restore();
  }

  // Gespeicherten Vektorpfad aus project.vector_mask in den Live-Zustand holen.
  // Der Controller (web/vector-paths.js) übernimmt V2 (Mehrfachpfad) und die
  // V1-Legacy-Migration; refresh() im Controller zeichnet bereits neu.
  function loadVectorMaskFromProject(project) {
    vectorPaths.loadFromProject(project);
    updateVectorControls();
  }

  // Vektorpfad an das Backend als Maske senden und Ergebnis übernehmen.
  async function applyVectorMask() {
    const pid = activeProjectId;
    // Nur Pfade mit >= 3 Punkten gehen ans Backend; unvollständige Entwürfe
    // bleiben im Controller erhalten (werden nicht verworfen).
    const { payload, skippedDrafts, activeCompleteCount } = vectorPaths.getSubmitPayload();
    if (!pid || aiJobRunning || activeCompleteCount === 0) return;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Vektorpfad wird als Maske berechnet …', 'busy');
    try {
      const res = await withBusyButton(el('btn-vector-apply'), 'Berechne Vektor-Maske …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/vector`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      );
      if (activeProjectId !== pid) return;
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, 'mask.png'));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      setMaskTexture(newMaskTex);
      selState.maskTintCanvas = null;
      resetMaskMorphUi();
      // Neue Maske passt nicht mehr zum alten Hintergrund
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
      state.assets.mask = 'mask.png';
      delete state.assets.mask_selected;
      state.vector_mask = res.vector_mask || null;
      updateSegmentControls();
      drawSelectOverlay();
      const okMsg = skippedDrafts > 0
        ? `Pfad als Maske übernommen. ${skippedDrafts} Entwurf/Entwürfe (< 3 Punkte) bleiben lokal erhalten. Hintergrund bei Bedarf neu auffüllen.`
        : 'Pfad als Maske übernommen. Hintergrund bei Bedarf neu auffüllen.';
      setActionStatus(okMsg, 'ok');
      showToast(okMsg, 'ok');
    } catch (err) {
      setActionStatus('Vektor-Maske fehlgeschlagen: ' + err.message, 'error');
      showToast('Vektor-Maske fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  function clientToWorkPx(clientX, clientY) {
    if (!selectOverlayEl || !selState.drawRect) return null;
    const rect = selectOverlayEl.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const dr = selState.drawRect;
    const ix = ((cx - dr.dx) / dr.dw) * dr.iw;
    const iy = ((cy - dr.dy) / dr.dh) * dr.ih;
    return [
      Math.max(0, Math.min(dr.iw - 1, Math.round(ix))),
      Math.max(0, Math.min(dr.ih - 1, Math.round(iy))),
    ];
  }

  function loadOverlayWorkImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Arbeitsbild nicht ladbar: ' + url));
      img.src = url;
    });
  }

  async function ensureOverlayImages() {
    const pid = activeProjectId;
    if (!pid) return;
    if (!selState.workImg || selState.workProjectId !== pid) {
      const name = (state.assets && (state.assets.work || state.assets.stage || state.assets.original)) || null;
      if (name) {
        try {
          const img = await loadOverlayWorkImage(serverFileUrl(pid, name));
          if (activeProjectId !== pid) return;
          selState.workImg = img;
          selState.workProjectId = pid;
        } catch (err) {
          setActionStatus('Arbeitsbild für Auswahl nicht ladbar: ' + err.message, true);
        }
      }
    }
    if (!selState.maskTintCanvas && maskTex && maskTex.image) {
      selState.maskTintCanvas = buildMaskTintCanvas(maskTex.image);
    }
  }

  function setSelectMode(open) {
    if (open && (!activeProjectId || !backendOnline || isExporting)) return;
    const wasOpen = selectMode;
    selectMode = !!open;
    if (selectMode && state.playing) {
      // Overlay braucht ein ruhendes Bild – playback pausieren
      state.playing = false;
      if (playBtn) playBtn.textContent = 'Play';
    }
    if (wasOpen && !selectMode && backendOnline) {
      // Im Museum-Profil ggf. temporären SAM-Session-Worker freigeben
      fetch('/api/mask/session/close', { method: 'POST' }).catch(() => {});
    }
    if (selectOverlayEl) selectOverlayEl.classList.toggle('hidden', !selectMode);
    const floatBar = el('select-floating-bar');
    if (floatBar) floatBar.classList.toggle('hidden', !selectMode);
    const camBar = el('stage-cam-bar');
    if (camBar) camBar.classList.toggle('hidden', selectMode || isExporting);
    const transportBar = el('transport-bar');
    if (transportBar) {
      transportBar.classList.toggle('is-locked', selectMode);
      transportBar.inert = selectMode;
    }
    updateSegmentControls();
    if (selectMode) {
      drawSelectOverlay();
      ensureOverlayImages().then(() => drawSelectOverlay());
    }
  }

  function resetSelectionState() {
    selectMode = false;
    if (selectOverlayEl) {
      selectOverlayEl.classList.add('hidden');
      selectOverlayEl.style.cursor = '';
    }
    const floatBar = el('select-floating-bar');
    if (floatBar) floatBar.classList.add('hidden');
    const camBar = el('stage-cam-bar');
    if (camBar) camBar.classList.toggle('hidden', isExporting);
    const transportBar = el('transport-bar');
    if (transportBar) {
      transportBar.classList.remove('is-locked');
      transportBar.inert = false;
    }
    selState.points = [];
    selState.box = null;
    selState.dragStart = null;
    selState.dragCurrent = null;
    selState.drawRect = null;
    selState.workImg = null;
    selState.workProjectId = null;
    selState.maskTintCanvas = null;
    selState.lastScores = [];
    selState.zoom = 1;
    selState.panX = 0;
    selState.panY = 0;
    selState.panning = false;
    selState.panStart = null;
    selState.brushStroke = null;
    selState.brushHoverPx = null;
    vectorPaths.reset();
    renderMaskCandidates();
    updateSegmentControls();
  }

  async function runSegmentJob(opts = {}) {
    if (!activeProjectId || aiJobRunning) return;
    if (selState.points.length === 0 && !selState.box) {
      setActionStatus('Bitte zuerst eine Box ziehen oder Punkte setzen.', true);
      return;
    }
    const usePrevMask = !!(opts && opts.usePrevMask);
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Motiv wird freigestellt …', 'busy');
    try {
      const res = await withBusyButton(el('btn-run-segment'), 'Stelle Motiv frei …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/segment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            points: selState.points,
            box: selState.box,
            multimask: true,
            feather: 0,
            use_prev_mask: usePrevMask,
          }),
        })
      );
      if (activeProjectId !== pid) return;
      selState.lastScores = Array.isArray(res.scores) ? res.scores : [];
      resetMaskMorphUi();
      const proj = await apiJson(`/api/projects/${encodeURIComponent(pid)}`);
      if (proj && proj.assets) {
        state.assets = Object.assign({}, state.assets, proj.assets);
      } else {
        state.assets.mask = res.mask_asset || 'mask.png';
      }
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, state.assets.mask || 'mask.png'));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      setMaskTexture(newMaskTex);
      // Neue Maske passt nicht mehr zum alten Hintergrund
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      renderMaskCandidates();
      drawSelectOverlay();
      const pct = typeof res.mask_ratio === 'number' ? (res.mask_ratio * 100).toFixed(1) : '?';
      const idx = typeof res.selected_index === 'number' ? res.selected_index + 1 : 1;
      setActionStatus(`Motiv freigestellt (${pct} % abgedeckt, Vorschlag ${idx}). Die Vorschau bleibt für Korrekturen offen. (${timeStampHHMM()})`, 'ok');
      showToast('Motiv wurde freigestellt.', 'ok');
      flashButtonSuccess(el('btn-run-segment'), '✓ Freigestellt');
    } catch (err) {
      setActionStatus('Motiv konnte nicht freigestellt werden: ' + err.message, 'error');
      showToast('Motiv konnte nicht freigestellt werden: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function selectMaskCandidate(idx, filename) {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus(`Übernehme Vorschlag ${idx + 1} …`, 'busy');
    try {
      const candBtn = maskCandidatesEl ? maskCandidatesEl.querySelectorAll('button')[idx] : null;
      const res = await withBusyButton(candBtn, 'Wechsle …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/select`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename }),
        })
      );
      if (activeProjectId !== pid) return;
      state.assets.mask = res.mask_asset || 'mask.png';
      state.assets.mask_selected = res.mask_selected || filename;
      const activeMaskKey = state.assets.mask_selected || state.assets.mask;
      bgDirty = !!bgCleanTex && activeMaskKey !== lastInpaintedMask;
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, state.assets.mask));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      setMaskTexture(newMaskTex);
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      renderMaskCandidates();
      resetMaskMorphUi();
      drawSelectOverlay();
      const inpaintHint = bgCleanTex ? ' Für ein passendes Loch im Hintergrund ggf. „Hintergrund füllen“ neu starten.' : '';
      setActionStatus(`Vorschlag ${idx + 1} ist jetzt aktiv.${inpaintHint}`, 'ok');
      showToast('Masken-Vorschlag übernommen.', 'ok', 2200);
    } catch (err) {
      setActionStatus('Vorschlag konnte nicht übernommen werden: ' + err.message, 'error');
      showToast('Vorschlag konnte nicht übernommen werden: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  // Setzt die Morph-Anzeige auf Null (neue Freistellung, Kandidatenwechsel, Maske gelöscht, Projektwechsel).
  function resetMaskMorphUi() {
    const morphSlider = el('mask-morph');
    const morphVal = el('mask-morph-val');
    if (morphSlider) morphSlider.value = '0';
    if (morphVal) morphVal.textContent = '0';
    selState.committedMorphDelta = 0;
    selState.liveMorphDelta = 0;
    selState.liveMorphCanvas = null;
  }

  async function applyMaskMorph(deltaPx) {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    const sign = deltaPx > 0 ? `+${deltaPx}` : String(deltaPx);
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus(`Maske wird angepasst (${sign} px) …`, 'busy');
    try {
      await apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/morph`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta_px: deltaPx }),
      });
      if (activeProjectId !== pid) return;
      // serverFileUrl hängt selbst einen Cache-Buster (?t=…) an → frische Maske ohne Cache-Probleme.
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, state.assets.mask || 'mask.png'));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      setMaskTexture(newMaskTex);
      selState.maskTintCanvas = null;
      selState.maskDistMap = null;
      selState.maskSdf = null;
      selState.liveMorphCanvas = null;
      selState.inpaintPreviewCanvas = null;
      selState.inpaintPreviewKey = '';
      // Server liefert das exakte Ergebnis → Delta committen, damit der nächste
      // Relativ-Shift (liveMorphDelta - committedMorphDelta) nicht doppelt wirkt.
      selState.committedMorphDelta = deltaPx;
      selState.liveMorphDelta = deltaPx;
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true; // Geister-Loch-Schutz greift sofort
      if (selectMode) drawSelectOverlay();
      updateSegmentControls();
      setActionStatus(`Maske angepasst (${sign} px). Hintergrund bei Bedarf neu auffüllen. (${timeStampHHMM()})`, 'ok');
      showToast(`Maske angepasst (${sign} px). Hintergrund bei Bedarf neu auffüllen.`, 'ok');
    } catch (err) {
      setActionStatus('Maske konnte nicht angepasst werden: ' + err.message, 'error');
      showToast('Maske konnte nicht angepasst werden: ' + err.message, 'error');
      // Slider auf den letzten bestätigten Zustand zurücksetzen und neu zeichnen.
      selState.liveMorphDelta = selState.committedMorphDelta;
      selState.liveMorphCanvas = null;
      const morphSlider = el('mask-morph');
      const morphVal = el('mask-morph-val');
      if (morphSlider) morphSlider.value = String(selState.committedMorphDelta);
      if (morphVal) morphVal.textContent = selState.committedMorphDelta > 0
        ? `+${selState.committedMorphDelta}` : String(selState.committedMorphDelta);
      if (selectMode) drawSelectOverlay();
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function runInpaintJob() {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    const dilate = parseInt(el('inpaint-dilate').value, 10) || 0;
    const feather = parseInt(el('inpaint-feather').value, 10) || 0;
    const hqEl = el('inpaint-hq');
    const quality = (hqEl && hqEl.checked) ? 'hq' : 'standard';
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus(
      quality === 'hq' ? 'Hintergrund wird in hoher Qualität gefüllt …' : 'Hintergrund wird gefüllt …',
      'busy',
    );
    try {
      const body = quality === 'hq'
        ? { quality: 'hq', dilate, feather }
        : { quality: 'standard', target: 'work', dilate, feather };
      const res = await withBusyButton(el('btn-run-inpaint'), 'Fülle Hintergrund … (~3–10 s)', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/inpaint`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      if (activeProjectId !== pid) return;
      state.assets.bg_clean = res.bg_clean_asset || 'bg_clean.png';
      lastInpaintedMask = state.assets.mask_selected || state.assets.mask || null;
      bgDirty = false;
      const newBgTex = await loadServerTexture(serverFileUrl(pid, state.assets.bg_clean));
      if (activeProjectId !== pid) { newBgTex.dispose(); return; }
      setBgCleanTexture(newBgTex);
      setSelectMode(false);
      const px = typeof res.inpainted_pixels === 'number' ? res.inpainted_pixels : '?';
      const backendLabel = res.backend_used ? ` · ${res.backend_used}` : '';
      console.debug(`[inpaint] quality=${quality}, backend=${res.backend_used}, dilate=${dilate}, feather=${feather}, pixels=${px}`);
      setActionStatus(`Hintergrund ist bereit (${timeStampHHMM()}${backendLabel}).`, 'ok');
      showToast(`Hintergrund wurde gefüllt (${res.backend_used || 'Standard'}).`, 'ok');
      flashButtonSuccess(el('btn-run-inpaint'), '✓ Hintergrund gefüllt');
      if (state.mode === 'document') {
        if (confirm('Hintergrund ist bereit. Jetzt auf „Foto mit 3D-Tiefe“ umschalten, damit der 3D-Effekt sichtbar wird?')) {
          state.mode = 'photo_parallax';
          projectDirty = true;
          updateDirtyUi();
          syncUiFromState();
        }
      }
    } catch (err) {
      setActionStatus('Hintergrund konnte nicht gefüllt werden: ' + err.message, 'error');
      showToast('Hintergrund konnte nicht gefüllt werden: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function deleteMaskFromServer() {
    if (!activeProjectId || aiJobRunning) return;
    if (!confirm('Aktuelle Maske, alle Vorschläge und den aufgefüllten Hintergrund dauerhaft entfernen?')) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Maske wird entfernt …', 'busy');
    try {
      const res = await withBusyButton(el('btn-delete-mask'), 'Entferne Maske …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/mask`, { method: 'DELETE' })
      );
      if (activeProjectId !== pid) return;
      // Lokalen Zustand zurücksetzen: keine Maske, kein gefüllter Hintergrund.
      setMaskTexture(null);
      setBgCleanTexture(null);
      lastInpaintedMask = null;
      bgDirty = false;
      if (state.assets) {
        state.assets.mask = null;
        state.assets.mask_candidates = [];
        state.assets.mask_selected = null;
        state.assets.bg_clean = null;
      }
      selState.maskTintCanvas = null;
      selState.maskDistMap = null;
      selState.maskSdf = null;
      selState.liveMorphCanvas = null;
      selState.inpaintPreviewCanvas = null;
      selState.inpaintPreviewKey = '';
      selState.lastScores = [];
      renderMaskCandidates();
      resetMaskMorphUi();
      if (selectMode) drawSelectOverlay();
      updateSegmentControls();
      setActionStatus(`Maske und Hintergrund entfernt. (${timeStampHHMM()})`, 'ok');
      showToast('Maske und Hintergrund entfernt.', 'ok');
      flashButtonSuccess(el('btn-delete-mask'), '✓ Entfernt');
    } catch (err) {
      setActionStatus('Maske konnte nicht entfernt werden: ' + err.message, 'error');
      showToast('Maske konnte nicht entfernt werden: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function commitBrushStroke(stroke) {
    if (!activeProjectId || aiJobRunning || !stroke || !stroke.points.length) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    try {
      await apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/paint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strokes: [stroke] }),
      });
      if (activeProjectId !== pid) return;
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, 'mask.png'));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      setMaskTexture(newMaskTex);
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      resetMaskMorphUi();
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
      state.assets.mask = 'mask.png';
      delete state.assets.mask_selected;
      drawSelectOverlay();
    } catch (err) {
      setActionStatus('Pinsel-Korrektur fehlgeschlagen: ' + err.message, 'error');
      showToast('Pinsel-Korrektur fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function invertMaskOnServer() {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Auswahl wird umgekehrt …', 'busy');
    try {
      await withBusyButton(el('btn-invert-mask'), 'Kehre um …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/invert`, { method: 'POST' })
      );
      if (activeProjectId !== pid) return;
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, 'mask.png'));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      setMaskTexture(newMaskTex);
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      resetMaskMorphUi();
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
      state.assets.mask = 'mask.png';
      delete state.assets.mask_selected;
      drawSelectOverlay();
      setActionStatus(`Auswahl umgekehrt (${timeStampHHMM()}).`, 'ok');
      showToast('Auswahl wurde umgekehrt.', 'ok', 2000);
    } catch (err) {
      setActionStatus('Umkehren fehlgeschlagen: ' + err.message, 'error');
      showToast('Umkehren fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  function setBackendStatus(msg, isError) {
    backendStatusEl.textContent = msg;
    backendStatusEl.classList.toggle('error', !!isError);
    backendStatusEl.classList.toggle('ok', !isError);
  }

  function setSystemInfo(msg) {
    const infoEl = el('system-info');
    if (infoEl) infoEl.textContent = msg;
  }

  function setActionStatus(msg, levelOrError) {
    // Abwärtskompatibel: true -> 'error', false/undefined -> 'info'
    let level = 'info';
    if (levelOrError === true) level = 'error';
    else if (typeof levelOrError === 'string') level = levelOrError;
    actionStatusEl.textContent = msg || '';
    actionStatusEl.classList.remove('ok', 'busy', 'warning', 'error');
    if (level !== 'info') actionStatusEl.classList.add(level);
  }

  // ---------- Rückmelde-Hilfsfunktionen (Status-Zeile, Toasts, Button-Flash, Dirty-Badge) ----------

  function timeStampHHMM() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  const toastIcons = { ok: '✓', warning: '⚠', error: '✕', busy: '…', info: 'ℹ' };
  const successFlashTimers = new WeakMap();

  function showToast(msg, kind = 'info', durationMs) {
    const container = el('toast-container');
    if (!container) return { close() {} };
    kind = toastIcons[kind] ? kind : 'info';
    // Max. 2 gleichzeitige Toasts: älteren Nicht-Error-Toast zuerst entfernen
    const existing = Array.from(container.querySelectorAll('.toast'));
    if (existing.length >= 2) {
      const victim = existing.find((t) => !t.classList.contains('error')) || existing[0];
      victim.remove();
    }
    const toast = document.createElement('div');
    toast.className = `toast ${kind}`;
    const label = document.createElement('span');
    label.textContent = `${toastIcons[kind]} ${msg}`;
    toast.appendChild(label);
    let timer = null;
    const close = () => {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      toast.remove();
    };
    if (kind === 'error') {
      // Fehler bleiben bis zum manuellen Schließen (×-Button oder Klick auf den Toast)
      const closeBtn = document.createElement('button');
      closeBtn.className = 'toast-close';
      closeBtn.type = 'button';
      closeBtn.textContent = '×';
      closeBtn.setAttribute('aria-label', 'Meldung schließen');
      closeBtn.addEventListener('click', (e) => { e.stopPropagation(); close(); });
      toast.appendChild(closeBtn);
      toast.addEventListener('click', close);
    }
    container.appendChild(toast);
    const autoMs = (durationMs !== undefined && durationMs !== null)
      ? durationMs
      : (kind === 'busy' || kind === 'error') ? 0 : (kind === 'warning' ? 5000 : 3500);
    if (autoMs > 0) timer = setTimeout(close, autoMs);
    return { close };
  }

  function flashButtonSuccess(btn, label, ms = 2200) {
    if (!btn) return;
    // Originaltext nur speichern, wenn der Button nicht gerade busy/success ist
    // (verhindert doppelte Überschreibung bei schnellem Doppelklick!)
    if (!btn.classList.contains('is-busy') && !btn.classList.contains('is-success')) {
      btn.dataset.origLabel = btn.textContent;
    }
    const running = successFlashTimers.get(btn);
    if (running) clearTimeout(running);
    btn.classList.add('is-success');
    btn.textContent = label;
    const timer = setTimeout(() => {
      successFlashTimers.delete(btn);
      btn.classList.remove('is-success');
      // Originaltext nur zurücksetzen, wenn der Button nicht gerade busy ist
      // (withBusyButton setzt ihn im finally-Block zurück)
      if (!btn.classList.contains('is-busy') && btn.dataset.origLabel !== undefined) {
        btn.textContent = btn.dataset.origLabel;
        delete btn.dataset.origLabel;
      }
    }, ms);
    successFlashTimers.set(btn, timer);
  }

  function updateDirtyUi() {
    const dirty = projectDirty && !!activeProjectId;
    const bar = el('dirty-bar');
    if (bar) {
      bar.classList.toggle('hidden', !dirty);
      bar.style.display = dirty ? '' : 'none';
    }
    const badge = el('dirty-badge');
    if (badge) {
      badge.classList.toggle('hidden', !dirty);
      badge.style.display = dirty ? '' : 'none';
    }
    const quickSaveBtn = el('btn-save-quick');
    if (quickSaveBtn) quickSaveBtn.disabled = !dirty || !backendOnline;
    const saveBtn = el('btn-save-project');
    if (saveBtn) saveBtn.classList.toggle('is-warning', dirty && !saveBtn.disabled);
  }

  function setBackendControlsEnabled(enabled) {
    backendOnline = !!enabled;
    for (const c of backendControls) {
      if (c) c.disabled = !enabled;
    }
    projectSelectEl.disabled = !enabled;
    const dz = el('upload-dropzone');
    if (dz) dz.classList.toggle('is-disabled', !enabled);
    updateProjectActionButtons();
    updateDirtyUi();
    updateSegmentControls();
  }

  function updateProjectActionButtons() {
    const canManage = backendOnline && !!activeProjectId && !aiJobRunning && !isExporting;
    const renBtn = el('btn-rename-project');
    const delBtn = el('btn-delete-project');
    if (renBtn) renBtn.disabled = !canManage;
    if (delBtn) delBtn.disabled = !canManage;
    if (!canManage) {
      const renRow = el('rename-project-row');
      const delRow = el('delete-project-row');
      if (renRow) renRow.classList.add('hidden');
      if (delRow) delRow.classList.add('hidden');
    }
  }

  async function apiJson(url, opts) {
    const res = await fetch(url, opts);
    if (!res.ok) {
      let detail = '';
      try {
        const body = await res.json();
        detail = (body && body.detail) ? String(body.detail) : '';
      } catch (_) { /* Antwort war kein JSON */ }
      throw new Error(`${res.status} ${res.statusText}${detail ? ' – ' + detail : ''}`);
    }
    return res.json();
  }

  function serverFileUrl(projectId, filename) {
    return `/api/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(filename)}?t=${Date.now()}`;
  }

  function loadServerTexture(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const tex = new THREE.Texture(img);
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        if ('colorSpace' in tex) tex.colorSpace = THREE.NoColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      };
      img.onerror = () => reject(new Error('Bild nicht ladbar: ' + url));
      img.src = url;
    });
  }

  async function refreshProjectList() {
    try {
      const projects = await apiJson('/api/projects');
      projectSelectEl.innerHTML = '';
      if (!Array.isArray(projects) || projects.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Keine Projekte vorhanden';
        projectSelectEl.appendChild(opt);
        setBackendStatus('● Bereit · noch kein Projekt');
        return;
      }
      for (const p of projects) {
        const opt = document.createElement('option');
        opt.value = p.id;
        // Vorhandene Felder laut bestehendem Code: p.id, p.mode, p.duration.
        // p.name defensiv bevorzugen, ID bleibt Fallback und steht im Tooltip.
        const label = p.name || p.id;
        const modeLabel = p.mode === 'photo_parallax' ? 'Foto-3D' : (p.mode === 'document' ? 'Dokument' : p.mode);
        const dur = (typeof p.duration === 'number') ? ` · ${p.duration.toFixed(1)} s` : '';
        opt.textContent = `${label}${modeLabel ? ' · ' + modeLabel : ''}${dur}`;
        opt.title = p.id;
        projectSelectEl.appendChild(opt);
      }
      setBackendStatus(`● Bereit · ${projects.length} ${projects.length === 1 ? 'Projekt' : 'Projekte'}`);
    } catch (err) {
      setActionStatus('Projektliste nicht abrufbar: ' + err.message, true);
    }
  }

  async function loadProjectById(projectId, silent = false) {
    if (!projectId) return;
    try {
      const project = await apiJson(`/api/projects/${encodeURIComponent(projectId)}`);
      activeProjectId = projectId;
      activeSourceLabel = projectId;
      updateModeLine();
      projectMeta = {
        schema_version: project.schema_version || 1,
        fps: project.fps || 25,
        resolution: project.resolution || [1920, 1080],
      };
      if (project.mode) state.mode = project.mode;
      if (typeof project.duration === 'number') state.duration = project.duration;
      if (project.cutout) Object.assign(state.cutout, project.cutout);
      if (project.effects) Object.assign(state.effects, project.effects);
      state.effects.highlightAlways = state.effects.highlightAlways ?? false;
      state.effects.layerSplitEnabled = state.effects.layerSplitEnabled ?? true;
      state.effects.fgLift = state.effects.fgLift ?? 0.02;
      state.effects.bgFillDepth = state.effects.bgFillDepth ?? 0.12;
      if (project.keyframes) state.keyframes = project.keyframes;
      const assets = project.assets || {};
      state.assets = {
        original: assets.original || null,
        work: assets.work || null,
        stage: assets.stage || null,
        depth: assets.depth || null,
        mask: assets.mask || null,
        mask_candidates: Array.isArray(assets.mask_candidates) ? assets.mask_candidates.slice() : [],
        mask_selected: assets.mask_selected || null,
        bg_clean: assets.bg_clean || null,
        ink_mask: assets.ink_mask || null,
        paper_clean: assets.paper_clean || null,
        reveal_map: assets.reveal_map || null,
      };
      const hwMeta = project.handwriting && typeof project.handwriting === 'object' ? project.handwriting : {};
      state.handwriting.enabled = !!hwMeta.enabled;
      if (typeof hwMeta.sensitivity === 'number') state.handwriting.sensitivity = hwMeta.sensitivity;
      if (typeof hwMeta.softness === 'number') state.handwriting.softness = hwMeta.softness;
      if (typeof hwMeta.angle === 'number') state.handwriting.angle = hwMeta.angle;
      if (typeof hwMeta.followCam === 'boolean') state.handwriting.followCam = hwMeta.followCam;
      if (typeof hwMeta.useCutoutRoi === 'boolean') state.handwriting.useCutoutRoi = hwMeta.useCutoutRoi;
      if (typeof hwMeta.useMaskOverride === 'boolean') state.handwriting.useMaskOverride = hwMeta.useMaskOverride;
      state.annotations = Array.isArray(project.annotations)
        ? project.annotations.map(normalizeAnnotation).filter(Boolean)
        : [];
      const pfMeta = project.paperFold && typeof project.paperFold === 'object' ? project.paperFold : {};
      state.paperFold.enabled = !!pfMeta.enabled;
      state.paperFold.showSeal = pfMeta.showSeal !== false;
      annotationsVersion++;

      liveCam.manualOverride = false;
      state.playing = false;
      playBtn.textContent = 'Play';
      syncUiFromState();
      rebuildCutoutMeshes();

      // Bühne laden: stage → work → original (das erste, das existiert)
      const candidates = [assets.stage, assets.work, assets.original].filter(Boolean);
      let newBaseTex = null;
      for (const name of candidates) {
        try {
          newBaseTex = await loadServerTexture(serverFileUrl(projectId, name));
          break;
        } catch (_) { /* nächstes Asset probieren */ }
      }
      let newDepthTex = null;
      if (assets.depth) {
        try {
          newDepthTex = await loadServerTexture(serverFileUrl(projectId, assets.depth));
        } catch (_) { /* Tiefenkarte bleibt ggf. leer */ }
      }
      let newMaskTex = null;
      if (assets.mask) {
        try {
          newMaskTex = await loadServerTexture(serverFileUrl(projectId, assets.mask));
        } catch (_) { /* Maske bleibt leer */ }
      }
      let newBgCleanTex = null;
      if (assets.bg_clean) {
        try {
          newBgCleanTex = await loadServerTexture(serverFileUrl(projectId, assets.bg_clean));
        } catch (_) { /* LaMa-Hintergrund bleibt leer */ }
      }
      let newPaperCleanTex = null;
      let newInkMaskTex = null;
      let newRevealMapTex = null;
      if (assets.paper_clean && assets.ink_mask && assets.reveal_map) {
        try {
          [newPaperCleanTex, newInkMaskTex, newRevealMapTex] = await Promise.all([
            loadServerTexture(serverFileUrl(projectId, assets.paper_clean)),
            loadServerTexture(serverFileUrl(projectId, assets.ink_mask)),
            loadServerTexture(serverFileUrl(projectId, assets.reveal_map)),
          ]);
        } catch (_) { /* Brief-Assets bleiben leer */ }
      }
      if (newBaseTex) {
        setTextures(newBaseTex, newDepthTex, newBaseTex.image.naturalWidth, newBaseTex.image.naturalHeight);
      } else if (newDepthTex) {
        setTextures(null, newDepthTex, 1, 1);
      }
      setMaskTexture(newMaskTex);
      setBgCleanTexture(newBgCleanTex);
      setHandwritingTextures(newPaperCleanTex, newInkMaskTex, newRevealMapTex);
      if (newBgCleanTex) {
        lastInpaintedMask = state.assets.mask_selected || state.assets.mask || null;
        bgDirty = false;
      } else {
        lastInpaintedMask = null;
        bgDirty = false;
      }
      projectDirty = false;
      updateDirtyUi();
      updateProjectActionButtons();
      resetSelectionState();
      loadVectorMaskFromProject(project);
      if (newMaskTex && newMaskTex.image) {
        selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      }
      renderMaskCandidates();
      resetMaskMorphUi();
      setActionStatus(`Projekt „${project.name || projectId}“ geladen (${timeStampHHMM()}).`, 'ok');
      if (!silent) showToast(`Projekt „${project.name || projectId}“ geladen.`, 'ok', 2500);
    } catch (err) {
      setActionStatus(`Projekt ${projectId} nicht ladbar: ${err.message}`, 'error');
      showToast(`Projekt ${projectId} nicht ladbar: ${err.message}`, 'error');
    }
  }

  async function createProjectFromFile(fileOverride) {
    const fileInput = el('backend-upload');
    const file = (fileOverride instanceof File)
      ? fileOverride
      : (fileInput.files && fileInput.files[0]);
    if (!file) {
      setActionStatus('Bitte zuerst ein Bild auswählen oder hierher ziehen.', true);
      return;
    }
    if (!backendOnline) {
      activeProjectId = null;
      activeSourceLabel = file.name || 'Lokale Datei';
      clearServerLayerAssets();
      updateModeLine();
      loadImageFile(file, 'base');
      showToast(`Lokales Bild „${activeSourceLabel}“ geladen.`, 'ok');
      return;
    }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', state.mode || 'document');
    const name = el('backend-project-name').value.trim();
    if (name) fd.append('name', name);
    const createBtn = el('btn-create-project');
    try {
      setActionStatus('Projekt wird angelegt …', 'busy');
      const result = await withBusyButton(createBtn, 'Lege an …', () =>
        apiJson('/api/projects', { method: 'POST', body: fd })
      );
      fileInput.value = '';
      el('backend-project-name').value = '';
      await refreshProjectList();
      if (result && result.id) {
        projectSelectEl.value = result.id;
        await loadProjectById(result.id);
      }
      setActionStatus(`Projekt „${name || (result && result.id) || ''}“ angelegt (${timeStampHHMM()}).`, 'ok');
      showToast('Projekt wurde angelegt.', 'ok');
      flashButtonSuccess(createBtn, '✓ Angelegt');
    } catch (err) {
      setActionStatus('Projekt anlegen fehlgeschlagen: ' + err.message, 'error');
      showToast('Projekt anlegen fehlgeschlagen: ' + err.message, 'error');
    }
  }

  // Kleines Lade-Feedback direkt am Button: Text ersetzen + .is-busy-Klasse
  async function withBusyButton(btn, busyLabel, fn) {
    if (!btn) return fn();
    // Laufenden Success-Flash abbrechen und Originaltext defensiv lesen
    const running = successFlashTimers.get(btn);
    if (running) { clearTimeout(running); successFlashTimers.delete(btn); }
    btn.classList.remove('is-success');
    const original = btn.dataset.origLabel || btn.textContent;
    btn.textContent = busyLabel;
    btn.classList.add('is-busy');
    try {
      return await fn();
    } finally {
      btn.textContent = original;
      btn.classList.remove('is-busy');
    }
  }

  async function runDepthJob() {
    if (!activeProjectId) {
      setActionStatus('Kein Projekt aktiv – bitte erst ein Projekt laden oder anlegen.', true);
      return;
    }
    const backend = el('depth-backend').value || 'auto';
    const btn = el('btn-run-depth');
    btn.disabled = true;
    setActionStatus('Tiefen-Berechnung läuft …', 'busy');
    try {
      const result = await withBusyButton(btn, 'Berechne Tiefe … (~3–8 s)', () =>
        apiJson(
          `/api/projects/${encodeURIComponent(activeProjectId)}/depth?backend=${encodeURIComponent(backend)}`,
          { method: 'POST' }
        )
      );
      const depthAsset = (result && result.depth_asset) || 'depth_16bit.png';
      state.assets.depth = depthAsset;
      try {
        const depthTex = await loadServerTexture(serverFileUrl(activeProjectId, depthAsset));
        setTextures(null, depthTex, 1, 1);
      } catch (_) { /* Tiefenkarte bleibt wie sie ist */ }
      const used = (result && result.backend_used) ? result.backend_used : backend;
      const device = (result && result.device) ? ` auf ${result.device}` : '';
      console.debug(`[depth] Backend: ${used}${device}`);
      updateSegmentControls();
      setActionStatus(`Tiefe wurde berechnet (${timeStampHHMM()}).`, 'ok');
      showToast('Tiefenkarte wurde berechnet.', 'ok');
      flashButtonSuccess(btn, '✓ Tiefe berechnet');
    } catch (err) {
      setActionStatus('Tiefen-Berechnung fehlgeschlagen: ' + err.message, 'error');
      showToast('Tiefen-Berechnung fehlgeschlagen: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  async function saveProjectToServer(triggerBtn) {
    if (!activeProjectId) {
      setActionStatus('Kein Projekt aktiv – Speichern nicht möglich.', true);
      return;
    }
    const body = {
      schema_version: projectMeta.schema_version,
      mode: state.mode,
      fps: projectMeta.fps,
      duration: state.duration,
      resolution: projectMeta.resolution,
      assets: Object.fromEntries(
        Object.entries(state.assets || {}).filter(([k, v]) =>
          v !== null && v !== undefined && !(k === 'mask_candidates' && Array.isArray(v) && v.length === 0)
        )
      ),
      cutout: state.cutout,
      effects: state.effects,
      keyframes: state.keyframes,
      handwriting: state.handwriting,
      annotations: state.annotations,
      paperFold: state.paperFold,
    };
    const saveBtn = triggerBtn || el('btn-save-project');
    try {
      setActionStatus('Projekt wird gespeichert …', 'busy');
      await withBusyButton(saveBtn, 'Speichere …', () =>
        apiJson(`/api/projects/${encodeURIComponent(activeProjectId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      setActionStatus(`Projekt gespeichert (${timeStampHHMM()}).`, 'ok');
      showToast('Projekt gespeichert.', 'ok');
      flashButtonSuccess(el('btn-save-project'), '✓ Gespeichert');
      projectDirty = false;
      updateDirtyUi();
    } catch (err) {
      setActionStatus('Speichern fehlgeschlagen: ' + err.message, 'error');
      showToast('Speichern fehlgeschlagen: ' + err.message, 'error');
    }
  }

  async function initBackend() {
    try {
      const hw = await apiJson('/api/hardware');
      const profile = hw.profile_name || '?';
      const mode = hw.execution_mode || '?';
      const enc = hw.selected_encoder || '?';
      setBackendStatus('● Bereit');
      setSystemInfo(`Profil: ${profile} · Modus: ${mode} · Encoder: ${enc}`);
      setBackendControlsEnabled(true);
      applyExportEncoderOptions(hw);
      await refreshProjectList();
      await refreshExportsList();
    } catch (err) {
      setBackendStatus('● Nur Vorschau (kein Server erreichbar)', true);
      setSystemInfo('Offline-Modus (nur Browser) – KI-Funktionen und Video-Export deaktiviert.');
      setBackendControlsEnabled(false);
      applyExportEncoderOptions(null);
    }
  }

  // ---------- Projekt umbenennen & löschen (Inline ohne Browser-confirm/prompt) ----------
  {
    const renBtn = el('btn-rename-project');
    const renRow = el('rename-project-row');
    const renInput = el('rename-project-input');
    const renOk = el('btn-rename-confirm');
    const renCancel = el('btn-rename-cancel');
    const delBtn = el('btn-delete-project');
    const delRow = el('delete-project-row');
    const delOk = el('btn-delete-confirm');
    const delCancel = el('btn-delete-cancel');

    if (renBtn && renRow && renInput) {
      renBtn.addEventListener('click', () => {
        if (!activeProjectId) return;
        if (delRow) delRow.classList.add('hidden');
        renRow.classList.toggle('hidden');
        if (!renRow.classList.contains('hidden')) {
          const curOpt = projectSelectEl.selectedOptions && projectSelectEl.selectedOptions[0];
          const curLabel = curOpt ? curOpt.textContent.split(' · ')[0] : '';
          renInput.value = (curLabel && curLabel !== activeProjectId) ? curLabel : '';
          renInput.focus();
        }
      });
    }
    if (renCancel && renRow) {
      renCancel.addEventListener('click', () => renRow.classList.add('hidden'));
    }
    if (renOk && renRow && renInput) {
      const doRename = async () => {
        if (!activeProjectId) return;
        const newName = renInput.value.trim();
        try {
          await apiJson(`/api/projects/${encodeURIComponent(activeProjectId)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newName }),
          });
          renRow.classList.add('hidden');
          const pid = activeProjectId;
          await refreshProjectList();
          projectSelectEl.value = pid;
          showToast(newName ? `Projekt umbenannt in „${newName}“.` : 'Projektname zurückgesetzt.', 'ok', 2200);
        } catch (err) {
          showToast('Umbenennen fehlgeschlagen: ' + err.message, 'error');
        }
      };
      renOk.addEventListener('click', doRename);
      renInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); doRename(); }
        if (e.key === 'Escape') renRow.classList.add('hidden');
      });
    }

    if (delBtn && delRow) {
      delBtn.addEventListener('click', () => {
        if (!activeProjectId) return;
        if (renRow) renRow.classList.add('hidden');
        delRow.classList.toggle('hidden');
      });
    }
    if (delCancel && delRow) {
      delCancel.addEventListener('click', () => delRow.classList.add('hidden'));
    }
    if (delOk && delRow) {
      delOk.addEventListener('click', async () => {
        if (!activeProjectId) return;
        const pid = activeProjectId;
        try {
          await apiJson(`/api/projects/${encodeURIComponent(pid)}`, { method: 'DELETE' });
          delRow.classList.add('hidden');
          activeProjectId = null;
          activeSourceLabel = 'Demo-Urkunde';
          clearServerLayerAssets();
          loadDemoAssets();
          updateProjectActionButtons();
          await refreshProjectList();
          setActionStatus('Projekt gelöscht.', 'ok');
          showToast('Projekt wurde gelöscht.', 'ok', 2200);
        } catch (err) {
          showToast('Löschen fehlgeschlagen: ' + err.message, 'error');
        }
      });
    }
  }

  // ---------- Fertige Exports auflisten, abspielen & löschen ----------
  function showExportPreview(url, filename) {
    const dlLink = el('export-download');
    const vid = el('export-video-preview');
    if (dlLink && url) {
      dlLink.href = url;
      dlLink.download = filename || 'video.mp4';
      dlLink.textContent = `Video herunterladen (${filename || 'video.mp4'})`;
      dlLink.classList.remove('hidden');
    }
    if (vid && url) {
      vid.src = url;
      vid.classList.remove('hidden');
    }
  }

  async function refreshExportsList() {
    const container = el('exports-list');
    if (!container) return;
    if (!backendOnline) {
      container.innerHTML = '<div class="status-line">Im Offline-Modus nicht verfügbar.</div>';
      return;
    }
    try {
      const items = await apiJson('/api/exports');
      container.textContent = '';
      if (!Array.isArray(items) || items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'status-line';
        empty.textContent = 'Noch keine Export-Videos vorhanden.';
        container.appendChild(empty);
        return;
      }
      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'export-item';

        const meta = document.createElement('div');
        meta.className = 'export-item-meta';
        const nameEl = document.createElement('span');
        nameEl.className = 'export-item-name';
        nameEl.textContent = item.filename;
        nameEl.title = item.filename;
        const sizeEl = document.createElement('span');
        sizeEl.className = 'export-item-size';
        const mb = typeof item.size_bytes === 'number' ? (item.size_bytes / 1048576).toFixed(1) + ' MB' : '';
        sizeEl.textContent = mb;
        meta.append(nameEl, sizeEl);

        const playBtnItem = document.createElement('button');
        playBtnItem.type = 'button';
        playBtnItem.textContent = '▶';
        playBtnItem.title = 'Im Browser abspielen';
        playBtnItem.addEventListener('click', () => {
          showExportPreview(item.download_url, item.filename);
          const vid = el('export-video-preview');
          if (vid) {
            vid.scrollIntoView({ block: 'nearest' });
            vid.play().catch(() => {});
          }
        });

        const dlA = document.createElement('a');
        dlA.className = 'export-dl-btn';
        dlA.href = item.download_url;
        dlA.download = item.filename;
        dlA.textContent = '⬇';
        dlA.title = 'Herunterladen';

        const delItemBtn = document.createElement('button');
        delItemBtn.type = 'button';
        delItemBtn.className = 'danger-outline';
        delItemBtn.textContent = '×';
        delItemBtn.title = 'Video löschen';
        delItemBtn.addEventListener('click', async () => {
          // 2-Klick Inline-Bestätigung statt Browser-confirm()
          if (delItemBtn.dataset.armed !== '1') {
            delItemBtn.dataset.armed = '1';
            delItemBtn.textContent = 'Löschen?';
            setTimeout(() => {
              if (delItemBtn.dataset.armed === '1') {
                delItemBtn.dataset.armed = '';
                delItemBtn.textContent = '×';
              }
            }, 3500);
            return;
          }
          try {
            await apiJson(`/api/exports/${encodeURIComponent(item.filename)}`, { method: 'DELETE' });
            showToast(`Video „${item.filename}“ gelöscht.`, 'ok', 2000);
            await refreshExportsList();
          } catch (err) {
            showToast('Löschen fehlgeschlagen: ' + err.message, 'error');
          }
        });

        row.append(meta, playBtnItem, dlA, delItemBtn);
        container.appendChild(row);
      }
    } catch (_) {
      container.innerHTML = '<div class="status-line">Export-Liste nicht abrufbar.</div>';
    }
  }

  el('btn-refresh-projects').addEventListener('click', async () => {
    await refreshProjectList();
    // Nur beim manuellen Klick feedbacken (Initial-Boot bleibt leise)
    flashButtonSuccess(el('btn-refresh-projects'), '✓ Aktualisiert', 1600);
    setActionStatus(`Projektliste aktualisiert (${timeStampHHMM()}).`, 'ok');
  });
  projectSelectEl.addEventListener('change', () => {
    if (projectDirty && activeProjectId && projectSelectEl.value && projectSelectEl.value !== activeProjectId) {
      if (!confirm('Es gibt ungespeicherte Änderungen. Trotzdem zu einem anderen Projekt wechseln?')) {
        projectSelectEl.value = activeProjectId;
        return;
      }
    }
    if (projectSelectEl.value) loadProjectById(projectSelectEl.value);
  });
  window.addEventListener('beforeunload', (e) => {
    if (projectDirty && activeProjectId && !isExporting) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  el('btn-create-project').addEventListener('click', () => {
    const fileInput = el('backend-upload');
    if (fileInput && fileInput.files && fileInput.files[0]) {
      createProjectFromFile();
    } else if (fileInput && !fileInput.disabled) {
      fileInput.click();
    }
  });
  el('btn-run-depth').addEventListener('click', runDepthJob);
  el('btn-save-project').addEventListener('click', () => saveProjectToServer(el('btn-save-project')));
  {
    const quickSave = el('btn-save-quick');
    if (quickSave) quickSave.addEventListener('click', () => saveProjectToServer(quickSave));
  }

  // Drag-and-Drop-Upload (Dropzone in Tab 1 + gesamte Bühne)
  function bindImageDropTarget(targetEl) {
    if (!targetEl) return;
    let dragDepth = 0;
    targetEl.addEventListener('dragenter', (e) => {
      if (isExporting || selectMode) return;
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      dragDepth += 1;
      targetEl.classList.add('is-dragover');
    });
    targetEl.addEventListener('dragover', (e) => {
      if (isExporting || selectMode) return;
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    targetEl.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) targetEl.classList.remove('is-dragover');
    });
    targetEl.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      targetEl.classList.remove('is-dragover');
      if (isExporting || selectMode) return;
      const files = e.dataTransfer && e.dataTransfer.files;
      const imgFile = files && Array.from(files).find((f) => f.type.startsWith('image/'));
      if (!imgFile) {
        showToast('Bitte eine Bilddatei (PNG, JPG, WebP) ablegen.', 'warning');
        return;
      }
      createProjectFromFile(imgFile);
    });
  }
  {
    const dz = el('upload-dropzone');
    const fileInput = el('backend-upload');
    if (dz && fileInput) {
      dz.addEventListener('click', () => {
        if (!fileInput.disabled) fileInput.click();
      });
      dz.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !fileInput.disabled) {
          e.preventDefault();
          fileInput.click();
        }
      });
    }
    bindImageDropTarget(dz);
    bindImageDropTarget(stageWrap);
  }

  async function runAutoSegmentJob() {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Hauptmotiv wird automatisch erkannt …', 'busy');
    try {
      const res = await withBusyButton(el('btn-auto-segment'), 'Erkenne Hauptmotiv …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/segment/auto`, { method: 'POST' })
      );
      if (activeProjectId !== pid) return;
      if (Array.isArray(res.auto_box)) selState.box = res.auto_box;
      if (Array.isArray(res.auto_points)) selState.points = res.auto_points;
      selState.lastScores = Array.isArray(res.scores) ? res.scores : [];
      resetMaskMorphUi();
      const proj = await apiJson(`/api/projects/${encodeURIComponent(pid)}`);
      if (proj && proj.assets) state.assets = Object.assign({}, state.assets, proj.assets);
      else state.assets.mask = res.mask_asset || 'mask.png';
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, state.assets.mask || 'mask.png'));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      setMaskTexture(newMaskTex);
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      renderMaskCandidates();
      if (!selectMode) setSelectMode(true);
      else drawSelectOverlay();
      const methodLabel = res.method === 'birefnet' ? 'BiRefNet, weiches Alpha' : 'SAM 2.1';
      setActionStatus(`Hauptmotiv erkannt (${methodLabel} · ${timeStampHHMM()}). Bei Bedarf anpassen oder „Fertig & Hintergrund füllen“ klicken.`, 'ok');
      showToast(`Hauptmotiv automatisch erkannt (${methodLabel}).`, 'ok');
      flashButtonSuccess(el('btn-auto-segment'), '✓ Erkannt');
    } catch (err) {
      setActionStatus('Auto-Erkennung fehlgeschlagen: ' + err.message, 'error');
      showToast('Auto-Erkennung fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function runUpscaleJob() {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Bild wird 2× geschärft …', 'busy');
    try {
      const res = await withBusyButton(el('btn-upscale-stage'), 'Schärfe Bild 2× …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/upscale`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scale: 2.0 }),
        })
      );
      if (activeProjectId !== pid) return;
      const stageName = res.stage_asset || 'stage.png';
      state.assets.stage = stageName;
      const newStageTex = await loadServerTexture(serverFileUrl(pid, stageName));
      if (activeProjectId !== pid) { newStageTex.dispose(); return; }
      if (newStageTex) {
        setTextures(newStageTex, null, newStageTex.image.naturalWidth, newStageTex.image.naturalHeight);
        updateStageInfoUi();
      }
      const dims = (res.width && res.height) ? `${res.width}×${res.height} px` : '';
      const modeLabel = res.backend_used === 'onnx' ? 'KI-ONNX' : 'Lanczos4';
      setActionStatus(`Bild geschärft (${dims}, ${modeLabel} · ${timeStampHHMM()}).`, 'ok');
      showToast(`Bild 2× geschärft (${dims}).`, 'ok');
      flashButtonSuccess(el('btn-upscale-stage'), '✓ 2× geschärft');
    } catch (err) {
      setActionStatus('Bild-Schärfen fehlgeschlagen: ' + err.message, 'error');
      showToast('Bild-Schärfen fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  el('btn-toggle-select').addEventListener('click', () => setSelectMode(!selectMode));
  {
    const autoBtn = el('btn-auto-segment');
    if (autoBtn) autoBtn.addEventListener('click', runAutoSegmentJob);
    const upscaleBtn = el('btn-upscale-stage');
    if (upscaleBtn) upscaleBtn.addEventListener('click', runUpscaleJob);
    const doneBtn = el('btn-select-done');
    if (doneBtn) doneBtn.addEventListener('click', () => setSelectMode(false));
    const doneInpBtn = el('btn-select-done-inpaint');
    if (doneInpBtn) {
      doneInpBtn.addEventListener('click', () => {
        setSelectMode(false);
        if ((state.assets && state.assets.mask) || maskTex) runInpaintJob();
      });
    }
  }
  for (const btn of selToolBtns) {
    btn.addEventListener('click', () => {
      selState.tool = btn.dataset.tool || 'box';
      if (selectOverlayEl) selectOverlayEl.style.cursor = '';
      updateSegmentControls();
    });
  }
  // Vektorpfad-Tool-Button (hat kein data-tool-Attribut, daher eigener Listener):
  // schaltet auf 'vector' um; updateVectorControls blendet #vector-controls ein.
  {
    const vectorToolBtn = el('tool-vector');
    if (vectorToolBtn) {
      vectorToolBtn.addEventListener('click', () => {
        selState.tool = 'vector';
        vectorPaths.handlePointerLeave();
        if (selectOverlayEl) selectOverlayEl.style.cursor = '';
        updateSegmentControls();
        updateVectorControls();
        drawSelectOverlay();
        const controls = el('vector-controls');
        if (controls) controls.scrollIntoView({ block: 'nearest' });
      });
    }
  }
  el('btn-clear-prompts').addEventListener('click', () => {
    selState.points = [];
    selState.box = null;
    selState.dragStart = null;
    selState.dragCurrent = null;
    drawSelectOverlay();
    updateSegmentControls();
  });
  el('btn-undo-point').addEventListener('click', () => {
    const canInteract = backendOnline && !!activeProjectId && !aiJobRunning && !isExporting;
    if (!canInteract || selState.points.length === 0) return;
    selState.points.pop();
    drawSelectOverlay();
    updateSegmentControls();
  });
  {
    const floatUndoBtn = el('btn-sel-undo');
    if (floatUndoBtn) {
      floatUndoBtn.addEventListener('click', () => {
        if (selState.tool === 'vector') {
          el('btn-vector-undo')?.click();
        } else {
          el('btn-undo-point')?.click();
        }
      });
    }
  }
  el('btn-clear-box').addEventListener('click', () => {
    const canInteract = backendOnline && !!activeProjectId && !aiJobRunning && !isExporting;
    if (!canInteract || !selState.box) return;
    selState.box = null;
    drawSelectOverlay();
    updateSegmentControls();
  });
  el('btn-run-segment').addEventListener('click', () => runSegmentJob({ usePrevMask: false }));
  el('btn-run-inpaint').addEventListener('click', runInpaintJob);
  el('btn-delete-mask').addEventListener('click', deleteMaskFromServer);
  {
    const invertBtn = el('btn-invert-mask');
    if (invertBtn) invertBtn.addEventListener('click', invertMaskOnServer);
    const brushSlider = el('brush-size');
    const brushVal = el('brush-size-val');
    if (brushSlider) {
      brushSlider.addEventListener('input', () => {
        selState.brushRadius = Math.max(2, parseInt(brushSlider.value, 10) || 24);
        if (brushVal) brushVal.textContent = String(selState.brushRadius);
        if (selectMode) drawSelectOverlay();
      });
    }
    const setSelZoom = (newZoom) => {
      selState.zoom = Math.max(1, Math.min(6, newZoom));
      if (selState.zoom <= 1.001) { selState.zoom = 1; selState.panX = 0; selState.panY = 0; }
      updateSegmentControls();
      drawSelectOverlay();
    };
    const zIn = el('btn-sel-zoom-in');
    const zOut = el('btn-sel-zoom-out');
    const zReset = el('btn-sel-zoom-reset');
    if (zIn) zIn.addEventListener('click', () => setSelZoom((selState.zoom || 1) * 1.35));
    if (zOut) zOut.addEventListener('click', () => setSelZoom((selState.zoom || 1) / 1.35));
    if (zReset) zReset.addEventListener('click', () => setSelZoom(1));
  }
  // ---------- Vektorpfad-Tool: Regler/Buttons ----------
  // Rundungs-Slider, Modus-Auswahl, Undo/Clear sowie Pfad-Liste bindet der
  // Controller einmalig selbst (vectorPaths.bindControls). Nur "Anwenden"
  // bleibt hier, weil applyVectorMask() das Backend anspricht.
  vectorPaths.bindControls();
  {
    const applyBtn = el('btn-vector-apply');
    if (applyBtn) {
      applyBtn.addEventListener('click', () => applyVectorMask());
    }
  }
  // RAF-gedrosselte Neuzeichnung der Overlay-Vorschau beim Ziehen der Slider.
  let inpaintPreviewRafPending = false;
  function scheduleInpaintPreviewRedraw() {
    if (inpaintPreviewRafPending) return;
    inpaintPreviewRafPending = true;
    requestAnimationFrame(() => {
      inpaintPreviewRafPending = false;
      if (selectMode) drawSelectOverlay();
    });
  }
  el('inpaint-dilate').addEventListener('input', (e) => {
    el('val-dilate').textContent = e.target.value;
    scheduleInpaintPreviewRedraw();
  });
  el('inpaint-feather').addEventListener('input', (e) => {
    el('val-feather').textContent = e.target.value;
    scheduleInpaintPreviewRedraw();
  });
  // Masken-Morph: Live-Vorschau beim Ziehen (input, ohne API-Request!), Request
  // erst beim Loslassen (change). shift bleibt relativ zur geladenen maskTex.
  {
    const morphSlider = el('mask-morph');
    if (morphSlider) {
      morphSlider.addEventListener('input', (e) => {
        const v = parseInt(e.target.value, 10) || 0;
        const morphVal = el('mask-morph-val');
        if (morphVal) morphVal.textContent = v > 0 ? `+${v}` : String(v);
        selState.liveMorphDelta = v;
        scheduleLiveMorphPreview();
      });
      morphSlider.addEventListener('change', (e) => {
        applyMaskMorph(parseInt(e.target.value, 10) || 0);
      });
    }
  }
  // Auf-/Zuklappen von „Erweiterte Füll-Optionen“: Vorschau sofort zeigen/verbergen.
  {
    const dilateSlider = el('inpaint-dilate');
    const advDetails = dilateSlider && dilateSlider.closest('details');
    if (advDetails) {
      advDetails.addEventListener('toggle', () => {
        if (selectMode) drawSelectOverlay();
      });
    }
  }

  if (selectOverlayEl) {
    selectOverlayEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // Vektor-Tool: Rechtsklick löscht den nächstgelegenen Ankerpunkt
      // (Löschung passiert zusätzlich in vectorPaths.handlePointerDown bei button===2).
    });
    selectOverlayEl.addEventListener('wheel', (e) => {
      if (!selectMode || !selState.workImg) return;
      e.preventDefault();
      const rect = selectOverlayEl.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const oldZoom = selState.zoom || 1;
      const factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
      const newZoom = Math.max(1, Math.min(6, oldZoom * factor));
      if (newZoom <= 1.001) {
        selState.zoom = 1;
        selState.panX = 0;
        selState.panY = 0;
      } else {
        const cw = selectOverlayEl.clientWidth;
        const ch = selectOverlayEl.clientHeight;
        const ratio = newZoom / oldZoom;
        selState.panX = (cx - cw * 0.5) - ((cx - cw * 0.5) - (selState.panX || 0)) * ratio;
        selState.panY = (cy - ch * 0.5) - ((cy - ch * 0.5) - (selState.panY || 0)) * ratio;
        selState.zoom = newZoom;
      }
      updateSegmentControls();
      drawSelectOverlay();
    }, { passive: false });
    selectOverlayEl.addEventListener('pointerdown', (e) => {
      if (!selectMode || !selState.workImg || aiJobRunning) return;
      if (e.button === 1 || (e.button === 0 && selState.spaceDown)) {
        selState.panning = true;
        selState.panStart = [e.clientX - (selState.panX || 0), e.clientY - (selState.panY || 0)];
        try { selectOverlayEl.setPointerCapture(e.pointerId); } catch (_) { /* optional */ }
        selectOverlayEl.style.cursor = 'grabbing';
        return;
      }
      const pt = clientToWorkPx(e.clientX, e.clientY);
      if (!pt) return;
      if (selState.tool === 'vector') {
        vectorPaths.handlePointerDown(e);
        return;
      }
      if (selState.tool === 'brush_add' || selState.tool === 'brush_erase') {
        if (e.button !== 0) return;
        selState.brushStroke = {
          mode: selState.tool === 'brush_add' ? 'add' : 'erase',
          radius: selState.brushRadius || 24,
          points: [pt],
        };
        try { selectOverlayEl.setPointerCapture(e.pointerId); } catch (_) { /* optional */ }
        drawSelectOverlay();
        return;
      }
      if (e.button === 2) {
        selState.points.push([pt[0], pt[1], 0]);
        drawSelectOverlay();
        updateSegmentControls();
        const autoRun = el('sam-auto-run');
        if (autoRun && autoRun.checked) runSegmentJob({ usePrevMask: !!maskTex });
        return;
      }
      if (e.button !== 0) return;
      if (selState.tool === 'box') {
        selState.dragStart = pt;
        selState.dragCurrent = pt;
        try { selectOverlayEl.setPointerCapture(e.pointerId); } catch (_) { /* optional */ }
        drawSelectOverlay();
      } else {
        selState.points.push([pt[0], pt[1], selState.tool === 'pos' ? 1 : 0]);
        drawSelectOverlay();
        updateSegmentControls();
        const autoRun = el('sam-auto-run');
        if (autoRun && autoRun.checked) runSegmentJob({ usePrevMask: !!maskTex });
      }
    });
    selectOverlayEl.addEventListener('pointermove', (e) => {
      if (selState.panning && selState.panStart) {
        selState.panX = e.clientX - selState.panStart[0];
        selState.panY = e.clientY - selState.panStart[1];
        drawSelectOverlay();
        return;
      }
      if (selState.tool === 'vector') {
        vectorPaths.handlePointerMove(e);
        return;
      }
      if (selState.tool === 'brush_add' || selState.tool === 'brush_erase') {
        const rect = selectOverlayEl.getBoundingClientRect();
        selState.brushHoverPx = [e.clientX - rect.left, e.clientY - rect.top];
        if (selState.brushStroke) {
          const pt = clientToWorkPx(e.clientX, e.clientY);
          if (pt) selState.brushStroke.points.push(pt);
        }
        drawSelectOverlay();
        return;
      }
      if (!selState.dragStart) return;
      const pt = clientToWorkPx(e.clientX, e.clientY);
      if (!pt) return;
      selState.dragCurrent = pt;
      drawSelectOverlay();
    });
    const finishBoxDrag = () => {
      if (selState.panning) {
        selState.panning = false;
        selState.panStart = null;
        selectOverlayEl.style.cursor = '';
        return;
      }
      if (selState.brushStroke) {
        const stroke = selState.brushStroke;
        selState.brushStroke = null;
        drawSelectOverlay();
        commitBrushStroke(stroke);
        return;
      }
      if (!selState.dragStart || !selState.dragCurrent) return;
      const x1 = Math.min(selState.dragStart[0], selState.dragCurrent[0]);
      const y1 = Math.min(selState.dragStart[1], selState.dragCurrent[1]);
      const x2 = Math.max(selState.dragStart[0], selState.dragCurrent[0]);
      const y2 = Math.max(selState.dragStart[1], selState.dragCurrent[1]);
      selState.dragStart = null;
      selState.dragCurrent = null;
      if (x2 - x1 >= 5 && y2 - y1 >= 5) {
        selState.box = [x1, y1, x2, y2];
        drawSelectOverlay();
        updateSegmentControls();
        const autoRun = el('sam-auto-run');
        if (autoRun && autoRun.checked) runSegmentJob({ usePrevMask: false });
        return;
      }
      drawSelectOverlay();
      updateSegmentControls();
    };
    selectOverlayEl.addEventListener('pointerup', () => { vectorPaths.finishDrag(); finishBoxDrag(); });
    selectOverlayEl.addEventListener('pointercancel', () => { vectorPaths.finishDrag(); finishBoxDrag(); });
    selectOverlayEl.addEventListener('pointerleave', () => {
      vectorPaths.handlePointerLeave();
      if (selState.brushHoverPx) { selState.brushHoverPx = null; drawSelectOverlay(); }
    });
    // Doppelklick auf Ankerpunkt: rund ↔ spitz umschalten.
    selectOverlayEl.addEventListener('dblclick', (e) => {
      if (!selectMode || selState.tool !== 'vector') return;
      vectorPaths.handleDoubleClick(e);
    });
    window.addEventListener('resize', () => {
      if (selectMode) drawSelectOverlay();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && selectMode) {
        setSelectMode(false);
        return;
      }
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
        e.preventDefault();
        if (selectMode) {
          selState.spaceDown = true;
          if (selectOverlayEl) selectOverlayEl.style.cursor = 'grab';
        } else {
          togglePlayback();
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && selState.spaceDown) {
        selState.spaceDown = false;
        if (selectOverlayEl && !selState.panning) selectOverlayEl.style.cursor = '';
      }
    });
  }

  // ---------- Video-Export (Backend: /api/projects/{id}/export/*) ----------
  let exportAbortController = null;

  function setExportStatus(msg, isError) {
    const s = el('export-status');
    s.textContent = msg || '';
    s.classList.toggle('error', !!isError);
  }

  // ---------- Loop-Einstellungen für Video-Export ----------

  function clampNum(v, lo, hi, fallback) {
    const n = parseFloat(v);
    if (!isFinite(n)) return fallback;
    return Math.min(hi, Math.max(lo, n));
  }

  function getExportLoopSettings() {
    const modeEl = el('export-loop-mode');
    let loopMode = (modeEl && modeEl.value) || 'none';
    if (['none', 'pingpong', 'crossfade'].indexOf(loopMode) === -1) loopMode = 'none';
    return {
      loopMode,
      loopCount: Math.round(clampNum(el('export-loop-count')?.value, 1, 10, 1)),
      holdSec: clampNum(el('export-loop-hold')?.value, 0, 5, 0),
      fadeSec: clampNum(el('export-loop-fade')?.value, 0.2, 5, 1.0),
    };
  }

  // Spiegelt compute_loop_frame_count() im Backend (app/render_export.py) exakt.
  function computeLoopFrameCount(baseFrames, fps, loopMode, loopCount, holdSec, fadeSec) {
    fps = Math.max(1, Math.round(fps));
    loopCount = Math.max(1, loopCount);
    const hold = Math.max(0, Math.round(Math.max(0, holdSec) * fps));
    if (loopMode === 'none' || baseFrames <= 1) return baseFrames;
    if (loopMode === 'pingpong') return loopCount * 2 * (baseFrames - 1 + hold);
    // crossfade
    if (baseFrames < 4) return baseFrames;
    const fade = Math.max(1, Math.min(Math.round(Math.max(0, fadeSec) * fps), Math.floor((baseFrames - 1) / 2)));
    return loopCount * (baseFrames - fade);
  }

  function formatDe(v, digits) {
    return v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function updateExportLoopUi() {
    const { loopMode, loopCount, holdSec, fadeSec } = getExportLoopSettings();
    const optionsWrap = el('export-loop-options');
    const holdWrap = el('export-loop-hold-wrap');
    const fadeWrap = el('export-loop-fade-wrap');
    const summary = el('export-loop-summary');
    if (optionsWrap) optionsWrap.hidden = loopMode === 'none';
    if (holdWrap) holdWrap.hidden = loopMode !== 'pingpong';
    if (fadeWrap) fadeWrap.hidden = loopMode !== 'crossfade';
    if (!summary) return;

    const fpsEl = el('export-fps');
    const fps = Math.max(1, Math.round(parseFloat(fpsEl ? fpsEl.value : '') || 25));
    const duration = Math.max(1.0, parseFloat(el('duration')?.value) || 6.0);
    // Basis-Frames exakt wie im btn-export-video-Handler (totalFrames)
    const baseFrames = Math.max(2, Math.round(duration * fps));
    const total = computeLoopFrameCount(baseFrames, fps, loopMode, loopCount, holdSec, fadeSec);
    const seconds = total / fps;

    let txt = '';
    if (loopMode === 'pingpong') {
      txt = `Ergebnis: ca. ${formatDe(seconds, 1)} Sek. (${formatDe(total, 0)} Frames, ${loopCount}× Ping-Pong)`;
    } else if (loopMode === 'crossfade') {
      // Tatsächlich verwendeten Fade-Wert anzeigen (kann auf (N - 1) // 2 gekappt sein)
      const fade = Math.max(1, Math.min(Math.round(Math.max(0, fadeSec) * fps), Math.floor((baseFrames - 1) / 2)));
      txt = `Ergebnis: ca. ${formatDe(seconds, 1)} Sek. (${formatDe(total, 0)} Frames, ${loopCount}× Überblendung, eff. ${formatDe(fade / fps, 1)} Sek.)`;
    } else {
      txt = `Ergebnis: ca. ${formatDe(seconds, 1)} Sek. (${formatDe(total, 0)} Frames, 1× Durchlauf)`;
    }
    if (total > 18000) {
      txt += ' ⚠ Sehr viele Frames – der Export kann sehr lange dauern.';
    }
    summary.textContent = txt;
  }

  // Encoder-Liste aus initBackend() übernehmen; ohne Backend bleiben Export-Kontrollen deaktiviert
  function applyExportEncoderOptions(hw) {
    const sel = el('export-encoder');
    const btn = el('btn-export-video');
    sel.innerHTML = '';
    if (!hw) {
      sel.disabled = true;
      btn.disabled = true;
      return;
    }
    const encoders = Array.isArray(hw.available_encoders) ? hw.available_encoders : [];
    for (const enc of encoders) {
      const opt = document.createElement('option');
      opt.value = enc;
      opt.textContent = enc;
      if (hw.selected_encoder && enc === hw.selected_encoder) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.disabled = encoders.length === 0;
    btn.disabled = false;
  }

  el('btn-cancel-export').addEventListener('click', () => {
    if (exportAbortController) exportAbortController.abort();
  });

  el('btn-export-video').addEventListener('click', async () => {
    if (isExporting) return;
    if (selectMode) setSelectMode(false);
    if (!activeProjectId) {
      setExportStatus('Kein aktives Projekt – bitte zuerst ein Projekt laden oder anlegen.', true);
      return;
    }

    const fps = parseFloat(el('export-fps').value) || 25;
    const parts = el('export-resolution').value.split('x');
    const outW = Math.max(2, parseInt(parts[0], 10) || 1920);
    const outH = Math.max(2, parseInt(parts[1], 10) || 1080);
    const encoder = el('export-encoder').disabled ? null : el('export-encoder').value;
    const crf = Math.min(30, Math.max(14, parseInt(el('export-quality').value, 10) || 20));
    const loopSettings = getExportLoopSettings();

    // Aktuellen Zustand sichern, um ihn nach dem Export exakt wiederherzustellen
    const prevPixelRatio = renderer.getPixelRatio();
    const prevProgress = state.progress;
    const prevPlaying = state.playing;
    const prevManualOverride = liveCam.manualOverride;
    const prevGrainSize = mainMat.uniforms.uGrainSize.value;

    const btnExport = el('btn-export-video');
    const btnCancel = el('btn-cancel-export');
    const progressEl = el('export-progress');
    const dlLink = el('export-download');

    isExporting = true;
    updateSafeFrame(); // Safe-Frame während des Exports ausblenden
    liveCam.manualOverride = false;
    state.playing = false;
    playBtn.textContent = 'Play';
    renderer.setPixelRatio(1);
    renderer.setSize(outW, outH, false);
    camera.aspect = outW / outH;
    camera.updateProjectionMatrix();
    mainMat.uniforms.uGrainSize.value = Math.max(1.0, outH / 480.0);

    exportAbortController = new AbortController();
    const signal = exportAbortController.signal;
    const pid = encodeURIComponent(activeProjectId);

    btnExport.disabled = true;
    btnCancel.disabled = false;
    progressEl.value = 0;
    dlLink.classList.add('hidden');
    dlLink.removeAttribute('href');
    setExportStatus('Export wird gestartet…');

    let exportId = null;
    try {
      const start = await apiJson(`/api/projects/${pid}/export/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fps, width: outW, height: outH, encoder, crf_or_cq: crf,
          loop_mode: loopSettings.loopMode,
          loop_count: loopSettings.loopCount,
          loop_hold_sec: loopSettings.holdSec,
          loop_fade_sec: loopSettings.fadeSec,
        }),
        signal,
      });
      exportId = start.export_id;

      const totalFrames = Math.max(2, Math.round(state.duration * fps));
      for (let i = 0; i < totalFrames; i++) {
        if (signal.aborted) throw new DOMException('Export abgebrochen', 'AbortError');
        // Deterministische Clip-Zeit: Frame i entspricht exakt der Zeit i/fps
        const progress = totalFrames > 1 ? i / (totalFrames - 1) : 0;
        renderAtProgress(progress, i / fps);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Frame konnte nicht als PNG erzeugt werden (Canvas leer?)');
        await apiJson(`/api/projects/${pid}/export/${encodeURIComponent(exportId)}/frame/${i}`, {
          method: 'POST',
          headers: { 'Content-Type': 'image/png' },
          body: blob,
          signal,
        });
        progressEl.value = (i + 1) / totalFrames;
        setExportStatus(`Frame ${i + 1} / ${totalFrames}`);
      }

      if (loopSettings.loopMode !== 'none') {
        setExportStatus('Video & Schleife werden zusammengesetzt …');
      }
      const fin = await apiJson(`/api/projects/${pid}/export/${encodeURIComponent(exportId)}/finish`, {
        method: 'POST',
        signal,
      });
      exportId = null; // finish hat das Arbeitsverzeichnis bereits wieder entfernt
      let msg = `Fertig: ${fin.filename} · ${fin.encoder_used} · ${(fin.size_bytes / 1048576).toFixed(1)} MB`;
      if (fin.fallback_triggered) msg += ' (Fallback-Encoder wurde genutzt)';
      if (typeof fin.duration_sec === 'number') msg += ` · ca. ${formatDe(fin.duration_sec, 1)} Sek.`;
      if (typeof fin.frames === 'number') msg += ` · ${formatDe(fin.frames, 0)} Frames`;
      setExportStatus(msg);
      showToast(`Video-Export fertig: ${fin.filename}`, 'ok');
      showExportPreview(fin.download_url, fin.filename);
      refreshExportsList();
    } catch (err) {
      // Aufräumen: Server-Arbeitsverzeichnis löschen (ohne Signal, damit der Lösch-Request durchgeht)
      if (exportId) {
        try {
          await fetch(`/api/projects/${pid}/export/${encodeURIComponent(exportId)}`, { method: 'DELETE' });
        } catch (_) { /* Cleanup fehlgeschlagen – Backend räumt im finally selbst auf */ }
      }
      exportId = null;
      const aborted = !!(err && err.name === 'AbortError');
      setExportStatus(aborted ? 'Export abgebrochen.' : `Export fehlgeschlagen: ${err.message}`, !aborted);
      showToast(aborted ? 'Export abgebrochen.' : `Export fehlgeschlagen: ${err.message}`, 'error');
    } finally {
      isExporting = false;
      exportAbortController = null;
      // Zustand wiederherstellen: Canvas-Größe, Pixel-Ratio, Kamera, Fortschritt
      renderer.setPixelRatio(prevPixelRatio);
      resize();
      state.playing = prevPlaying;
      playBtn.textContent = state.playing ? 'Pause' : 'Play';
      liveCam.manualOverride = prevManualOverride;
      mainMat.uniforms.uGrainSize.value = prevGrainSize;
      btnCancel.disabled = true;
      btnExport.disabled = false;
      progressEl.value = 0;
      renderAtProgress(prevProgress, prevProgress * state.duration);
    }
  });

  // Qualitäts-Preset (Hoch / Standard / Kompakt) synchron mit Experten-Feld (#export-quality)
  {
    const presetSel = el('export-quality-preset');
    const crfInput = el('export-quality');
    if (presetSel && crfInput) {
      presetSel.addEventListener('change', () => {
        crfInput.value = presetSel.value;
      });
      crfInput.addEventListener('input', () => {
        const match = Array.from(presetSel.options).some((o) => o.value === crfInput.value);
        if (match) presetSel.value = crfInput.value;
      });
    }
  }

  // Loop-Regler aktualisieren die Vorschau (jeweils nur falls das Element existiert)
  ['export-loop-mode', 'export-loop-count', 'export-loop-hold', 'export-loop-fade', 'duration', 'export-fps'].forEach((id) => {
    const node = el(id);
    if (!node) return;
    node.addEventListener('input', updateExportLoopUi);
    node.addEventListener('change', updateExportLoopUi);
  });
  updateExportLoopUi(); // Einmaliger Aufruf beim Init

  loadDemoAssets();
  syncUiFromState();
  updateDirtyUi(); // Anfangszustand: Badge versteckt, Speichern-Button neutral
  resize();
  initBackend();

  let lastTs = performance.now();

  async function runHandwritingJob() {
    const hwStatus = el('hw-status');
    const btn = el('btn-run-handwriting');
    if (!activeProjectId || !backendOnline) {
      buildDemoHandwritingTextures();
      state.handwriting.enabled = true;
      syncUiFromState();
      if (hwStatus) hwStatus.textContent = 'Demo-Brief vorbereitet (12 Zeilen).';
      showToast('Demo-Brief-Animation bereit.', 'ok', 1800);
      return;
    }
    const pid = activeProjectId;
    const body = {
      sensitivity: state.handwriting.sensitivity,
      angle: state.handwriting.angle,
      use_mask_override: !!state.handwriting.useMaskOverride,
    };
    if (state.handwriting.useCutoutRoi) {
      body.roi = [state.cutout.x, state.cutout.y, state.cutout.w, state.cutout.h];
    }
    try {
      if (hwStatus) hwStatus.textContent = 'Analysiere Tinte & Papier …';
      setActionStatus('Analysiere Brief (Tinte & Papier) …', 'busy');
      const res = await withBusyButton(btn, 'Analysiere …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/handwriting`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      if (activeProjectId !== pid) return;
      state.assets.ink_mask = (res.assets && res.assets.ink_mask) || 'ink_mask.png';
      state.assets.paper_clean = (res.assets && res.assets.paper_clean) || 'paper_clean.png';
      state.assets.reveal_map = (res.assets && res.assets.reveal_map) || 'reveal_map.png';
      const [pTex, iTex, rTex] = await Promise.all([
        loadServerTexture(serverFileUrl(pid, state.assets.paper_clean)),
        loadServerTexture(serverFileUrl(pid, state.assets.ink_mask)),
        loadServerTexture(serverFileUrl(pid, state.assets.reveal_map)),
      ]);
      if (activeProjectId !== pid) {
        pTex.dispose(); iTex.dispose(); rTex.dispose();
        return;
      }
      setHandwritingTextures(pTex, iTex, rTex);
      state.handwriting.enabled = true;
      projectDirty = true;
      updateDirtyUi();
      syncUiFromState();
      const lines = typeof res.lines_detected === 'number' ? res.lines_detected : '?';
      if (hwStatus) hwStatus.textContent = `Bereit: ${lines} Zeilen erkannt (${res.elapsed_ms || '?'} ms).`;
      setActionStatus(`Brief-Analyse fertig (${lines} Zeilen).`, 'ok');
      showToast(`Brief-Animation bereit (${lines} Zeilen).`, 'ok', 2200);
    } catch (err) {
      if (hwStatus) hwStatus.textContent = 'Fehler: ' + err.message;
      setActionStatus('Brief-Analyse fehlgeschlagen: ' + err.message, 'error');
      showToast('Brief-Analyse fehlgeschlagen: ' + err.message, 'error');
    }
  }

  {
    el('btn-run-handwriting')?.addEventListener('click', runHandwritingJob);
    el('hw-enabled')?.addEventListener('change', (e) => {
      state.handwriting.enabled = !!e.target.checked;
      if (state.handwriting.enabled && (!paperCleanTex || !inkMaskTex || !revealMapTex)) {
        runHandwritingJob();
      }
      projectDirty = true;
      updateDirtyUi();
    });
    el('hw-sensitivity')?.addEventListener('input', (e) => {
      state.handwriting.sensitivity = parseFloat(e.target.value) || 0.5;
      if (el('val-hw-sens')) el('val-hw-sens').textContent = `${Math.round(state.handwriting.sensitivity * 100)} %`;
      projectDirty = true;
      updateDirtyUi();
    });
    el('hw-softness')?.addEventListener('input', (e) => {
      state.handwriting.softness = parseFloat(e.target.value) || 0.025;
      if (el('val-hw-soft')) el('val-hw-soft').textContent = `${Math.round((state.handwriting.softness / 0.08) * 100)} %`;
      projectDirty = true;
      updateDirtyUi();
    });
    el('hw-follow-cam')?.addEventListener('change', (e) => {
      state.handwriting.followCam = !!e.target.checked;
      projectDirty = true;
      updateDirtyUi();
    });
    el('hw-angle')?.addEventListener('input', (e) => {
      state.handwriting.angle = parseFloat(e.target.value) || 0;
      if (el('val-hw-angle')) el('val-hw-angle').textContent = `${Math.round(state.handwriting.angle)}°`;
      projectDirty = true;
      updateDirtyUi();
    });
    el('hw-use-cutout-roi')?.addEventListener('change', (e) => {
      state.handwriting.useCutoutRoi = !!e.target.checked;
      projectDirty = true;
      updateDirtyUi();
    });
    el('hw-use-mask-override')?.addEventListener('change', (e) => {
      state.handwriting.useMaskOverride = !!e.target.checked;
      projectDirty = true;
      updateDirtyUi();
    });
  }

  function setAnnDrawMode(active) {
    annDrawMode = !!active && state.mode === 'document';
    if (!annDrawMode) annDraft = null;
    canvas.classList.toggle('is-ann-draw', annDrawMode);
    const btn = el('btn-ann-draw');
    if (btn) {
      btn.classList.toggle('is-active', annDrawMode);
      btn.textContent = annDrawMode ? '✓ Zeichnen beenden' : '✎ Auf Dokument zeichnen';
    }
    const st = el('ann-status');
    if (st) {
      st.textContent = annDrawMode
        ? 'Auf dem Dokument ziehen, um Zeile zu unterstreichen, markieren oder Wort einzukreisen.'
        : '';
    }
  }

  function renderAnnotationsListUi() {
    const listEl = el('ann-list');
    const clearBtn = el('btn-ann-clear');
    if (!listEl) return;
    listEl.textContent = '';
    const items = state.annotations || [];
    if (clearBtn) clearBtn.classList.toggle('hidden', items.length === 0);
    items.forEach((ann, idx) => {
      const row = document.createElement('div');
      row.className = 'ann-item';
      const meta = document.createElement('span');
      meta.className = 'ann-item-meta';
      const kLabel = (ANNOTATION_KINDS[ann.kind] && ANNOTATION_KINDS[ann.kind].label) || ann.kind;
      const sLabel = (ANNOTATION_STYLES[ann.style] && ANNOTATION_STYLES[ann.style].label) || ann.style;
      meta.textContent = `${idx + 1}. ${kLabel} · ${sLabel} (${Math.round(ann.start_t * 100)}–${Math.round(ann.end_t * 100)} %)`;
      const del = document.createElement('button');
      del.type = 'button';
      del.title = 'Hervorhebung löschen';
      del.textContent = '×';
      del.addEventListener('click', () => {
        state.annotations.splice(idx, 1);
        annotationsVersion++;
        projectDirty = true;
        updateDirtyUi();
        renderAnnotationsListUi();
      });
      row.appendChild(meta);
      row.appendChild(del);
      listEl.appendChild(row);
    });
  }

  {
    el('ann-thickness')?.addEventListener('input', (e) => {
      const v = parseFloat(e.target.value) || 1.0;
      if (el('val-ann-thick')) el('val-ann-thick').textContent = `${Math.round(v * 100)} %`;
    });
    el('ann-kind')?.addEventListener('change', (e) => {
      const styleSel = el('ann-style');
      if (!styleSel) return;
      if (e.target.value === 'marker') styleSel.value = 'marker';
      else if (e.target.value === 'circle' && styleSel.value === 'marker') styleSel.value = 'red_pencil';
      else if (e.target.value === 'underline' && styleSel.value === 'marker') styleSel.value = 'ink';
    });
    el('btn-ann-draw')?.addEventListener('click', () => setAnnDrawMode(!annDrawMode));
    el('btn-ann-from-cutout')?.addEventListener('click', () => {
      const r = state.cutout;
      const kind = el('ann-kind')?.value || 'underline';
      const style = el('ann-style')?.value || 'ink';
      const thickness = parseFloat(el('ann-thickness')?.value) || 1.0;
      const startT = Math.max(0, Math.min(0.95, parseFloat(el('ann-start-t')?.value) || 0.15));
      const endT = Math.max(startT + 0.05, Math.min(1.0, parseFloat(el('ann-end-t')?.value) || 0.55));
      let points;
      if (kind === 'circle') {
        points = [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }];
      } else if (kind === 'marker') {
        const my = r.y + r.h * 0.5;
        points = [{ x: r.x, y: my }, { x: r.x + r.w, y: my }];
      } else {
        const uy = Math.min(0.99, r.y + r.h);
        points = [{ x: r.x, y: uy }, { x: r.x + r.w, y: uy }];
      }
      const clean = normalizeAnnotation({
        id: 'ann_' + Date.now().toString(36),
        kind, style, thickness, start_t: startT, end_t: endT, points,
      });
      if (clean) {
        state.annotations.push(clean);
        annotationsVersion++;
        projectDirty = true;
        updateDirtyUi();
        renderAnnotationsListUi();
        showToast('Hervorhebung aus Fokus-Rahmen angelegt.', 'ok', 1800);
      }
    });
    el('btn-ann-clear')?.addEventListener('click', () => {
      state.annotations = [];
      annotationsVersion++;
      projectDirty = true;
      updateDirtyUi();
      renderAnnotationsListUi();
    });
    el('fold-enabled')?.addEventListener('change', (e) => {
      state.paperFold.enabled = !!e.target.checked;
      if (state.paperFold.enabled) {
        state.cutout.enabled = false;
        state.effects.highlightEnabled = false;
      }
      projectDirty = true;
      updateDirtyUi();
      syncUiFromState();
    });
    el('fold-seal')?.addEventListener('change', (e) => {
      state.paperFold.showSeal = !!e.target.checked;
      if (foldBackMats[2]) {
        foldBackMats[2].uniforms.uMap.value = state.paperFold.showSeal ? paperBackSealTex : paperBackPlainTex;
      }
      projectDirty = true;
      updateDirtyUi();
    });
  }

  // Deterministisches Rendern eines einzelnen Zeitpunkts – gemeinsame Basis für
  // Live-Vorschau und Video-Export (identische Clip-Zeit => identische Frames).
  function renderAtProgress(progress, clipTimeSec) {
    const eased = easeInOutCubic(progress);
    const ks = state.keyframes.start;
    const ke = state.keyframes.end;
    const isDoc = state.mode === 'document';
    const revealActive = isDoc
      && !!state.handwriting.enabled
      && !!paperCleanTex
      && !!inkMaskTex
      && !!revealMapTex;

    if (!liveCam.manualOverride) {
      let px = ks.pos[0] + (ke.pos[0] - ks.pos[0]) * eased;
      let py = ks.pos[1] + (ke.pos[1] - ks.pos[1]) * eased;
      const pz = ks.pos[2] + (ke.pos[2] - ks.pos[2]) * eased;
      let tx = ks.target[0] + (ke.target[0] - ks.target[0]) * eased;
      let ty = ks.target[1] + (ke.target[1] - ks.target[1]) * eased;
      const tz = ks.target[2] + (ke.target[2] - ks.target[2]) * eased;

      // Optionale Schreib-Kamera: folgt sanft und deterministisch der aktuellen Schreibposition
      if (revealActive && state.handwriting.followCam && revealTrack.length >= 2) {
        const fIdx = Math.max(0, Math.min(revealTrack.length - 1, progress * (revealTrack.length - 1)));
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(revealTrack.length - 1, i0 + 1);
        const frac = fIdx - i0;
        const wx = revealTrack[i0].x + (revealTrack[i1].x - revealTrack[i0].x) * frac;
        const wy = revealTrack[i0].y + (revealTrack[i1].y - revealTrack[i0].y) * frac;
        tx = tx * 0.45 + wx * 0.55;
        ty = ty * 0.45 + wy * 0.55;
        px = px * 0.55 + wx * 0.45;
        py = py * 0.55 + wy * 0.45;
      }

      liveCam.pos.set(px, py, pz);
      liveCam.target.set(tx, ty, tz);
      liveCam.fov = ks.fov + (ke.fov - ks.fov) * eased;
    }

    const driftX = state.effects.handheld && (state.playing || isExporting) ? Math.sin(clipTimeSec * 0.9) * 0.012 : 0;
    const driftY = state.effects.handheld && (state.playing || isExporting) ? Math.cos(clipTimeSec * 0.65) * 0.008 : 0;
    camera.position.set(liveCam.pos.x + driftX, liveCam.pos.y + driftY, liveCam.pos.z);
    camera.lookAt(liveCam.target);
    if (Math.abs(camera.fov - liveCam.fov) > 0.01) {
      camera.fov = liveCam.fov;
      camera.updateProjectionMatrix();
    }

    mainMat.uniforms.uIsParallax.value = isDoc ? 0.0 : 1.0;
    mainMat.uniforms.uRevealEnabled.value = revealActive ? 1.0 : 0.0;
    mainMat.uniforms.uRevealProgress.value = progress;
    mainMat.uniforms.uRevealSoftness.value = state.handwriting.softness;

    // 3D-Papier-Faltung („Brief faltet sich auf“, Phase 9.4)
    const foldActive = isDoc && !!state.paperFold.enabled && !!foldGroup && !!baseTex;
    if (mainMesh) mainMesh.visible = !foldActive;
    if (foldGroup) {
      foldGroup.visible = foldActive;
      if (foldActive) {
        // Unterer Flügel öffnet zuerst (t=0.04..0.52), oberer Flügel folgt (t=0.34..0.86)
        const botOpen = easeInOutCubic(Math.max(0, Math.min(1, (progress - 0.04) / 0.48)));
        const topOpen = easeInOutCubic(Math.max(0, Math.min(1, (progress - 0.34) / 0.52)));
        const botFold = 1.0 - botOpen;
        const topFold = 1.0 - topOpen;
        const botAngle = botFold * Math.PI * 0.985;
        const topAngle = topFold * Math.PI * 0.965;
        if (foldBotPivot) foldBotPivot.rotation.x = -botAngle;
        if (foldTopPivot) foldTopPivot.rotation.x = topAngle;

        const gSize = Math.max(1.0, canvas.height / 480.0);
        // [0] = Mitte, [1] = Oben, [2] = Unten
        const shades = [
          1.0 - 0.16 * Math.max(topFold, botFold),
          0.76 + 0.24 * Math.abs(Math.cos(topAngle * 0.5)),
          0.78 + 0.22 * Math.abs(Math.cos(botAngle * 0.5)),
        ];
        const creaseT = [0.34 * Math.sin(topAngle * 0.5), 0.0, 0.36 * Math.sin(botAngle * 0.5)];
        const creaseB = [0.36 * Math.sin(botAngle * 0.5), 0.34 * Math.sin(topAngle * 0.5), 0.0];
        foldFrontMats.forEach((m, idx) => {
          m.uniforms.uMap.value = baseTex;
          m.uniforms.uShade.value = shades[idx];
          m.uniforms.uCreaseTop.value = creaseT[idx];
          m.uniforms.uCreaseBottom.value = creaseB[idx];
          m.uniforms.uGrainAmount.value = state.effects.grainAmount;
          m.uniforms.uGrainSize.value = gSize;
          m.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
          m.uniforms.uTime.value = clipTimeSec;
        });
        foldBackMats.forEach((m, idx) => {
          m.uniforms.uShade.value = shades[idx];
          m.uniforms.uCreaseTop.value = creaseT[idx] * 0.6;
          m.uniforms.uCreaseBottom.value = creaseB[idx] * 0.6;
          m.uniforms.uGrainAmount.value = state.effects.grainAmount;
          m.uniforms.uGrainSize.value = gSize;
          m.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
          m.uniforms.uTime.value = clipTimeSec;
        });
      }
    }

    // Animierte Dokument-Annotationen (Phase 9.3) – synchron in Vorschau & MP4-Export
    if (annotationMesh && annotationCanvas && annotationTex) {
      const hasAnns = isDoc && !foldActive && ((state.annotations && state.annotations.length > 0) || !!annDraft);
      annotationMesh.visible = hasAnns;
      if (hasAnns) {
        const annKey = `${annotationsVersion}:${progress.toFixed(4)}:${annDraft ? 'd' : ''}`;
        if (annKey !== lastAnnRenderKey) {
          lastAnnRenderKey = annKey;
          const actx = annotationCanvas.getContext('2d');
          renderAnnotationsToCanvas(
            actx,
            annotationCanvas.width,
            annotationCanvas.height,
            state.annotations,
            progress,
            annDraft,
          );
          annotationTex.needsUpdate = true;
        }
      }
    }
    mainMat.uniforms.uParallaxStrength.value = state.effects.parallaxStrength;
    mainMat.uniforms.uEdgeGuard.value = state.effects.edgeGuard;
    mainMat.uniforms.uDepthCurve.value = state.effects.depthCurve;
    mainMat.uniforms.uHighlightEnabled.value = isDoc && state.effects.highlightEnabled ? 1.0 : 0.0;
    mainMat.uniforms.uHighlightProgress.value = state.effects.highlightAlways ? 1.0 : eased;
    mainMat.uniforms.uDimStrength.value = state.effects.dimStrength;
    mainMat.uniforms.uGrainAmount.value = state.effects.grainAmount;
    mainMat.uniforms.uGrainSize.value = Math.max(1.0, canvas.height / 480.0);
    mainMat.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
    mainMat.uniforms.uTime.value = clipTimeSec;

    // Cutout-Material jeden Frame mit denselben Werten synchronisieren,
    // damit das schwebende Rechteck nicht wie ein heller Aufkleber wirkt.
    cutoutMat.uniforms.uGrainAmount.value = state.effects.grainAmount;
    cutoutMat.uniforms.uGrainSize.value = Math.max(1.0, canvas.height / 480.0);
    cutoutMat.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
    cutoutMat.uniforms.uTime.value = clipTimeSec;

    const showCutout = isDoc && state.cutout.enabled;
    if (cutoutMesh && shadowMesh) {
      cutoutMesh.visible = showCutout;
      shadowMesh.visible = showCutout;
      if (showCutout) {
        const lift = state.cutout.lift * eased;
        const r = state.cutout;
        // Gleiche Ableitung wie in rebuildCutoutMeshes(): deckungsgleich zu uUvMin/uUvMax
        const [cMinX, cMinY, cMaxX, cMaxY] = rectToUvVec4(r);
        const localX = ((cMinX + cMaxX) * 0.5 - 0.5) * planeW;
        const localY = ((cMinY + cMaxY) * 0.5 - 0.5) * planeH;
        cutoutMesh.position.set(localX, localY, 0.006 + lift);
        shadowMesh.position.set(localX + lift * 0.16, localY - lift * 0.20, 0.004);
        // Weicher/dezenter für das kleinere lift (0.055), max. Opacity 0.30
        shadowMat.uniforms.uOpacity.value = Math.min(0.30, 0.06 + eased * 0.24);
        cutoutMat.uniforms.uHighlightAlpha.value = eased;
      }
    }

    const splitActive = state.mode !== 'document'
      && !!state.effects.layerSplitEnabled
      && !!maskTex
      && !!bgCleanTex
      && !bgDirty
      && !!baseTex;
    mainMat.uniforms.uMap.value = splitActive ? bgCleanTex : baseTex;
    mainMat.uniforms.uLayerSplit.value = splitActive ? 1.0 : 0.0;
    mainMat.uniforms.uBgFillDepth.value = state.effects.bgFillDepth;
    // Foto-Modus: DoF-Fokus mittig (nicht auf dem Dokument-Ausschnitt unten
    // rechts) und im Split-Zustand deutlich gedämpft, damit der Sticker-
    // Kontrast zwischen scharfer Oper und unscharfer linker Skyline
    // verschwindet. state.effects.dofAmount bleibt unverändert (Dokument-
    // Modus unberührt); der Regler reagiert weiter spürbar (Faktor 0.2).
    if (isDoc) {
      mainMat.uniforms.uDofAmount.value = state.effects.dofAmount;
    } else {
      mainMat.uniforms.uFocusUv.value.set(0.5, 0.5);
      mainMat.uniforms.uDofAmount.value = splitActive
        ? state.effects.dofAmount * 0.2
        : state.effects.dofAmount;
    }
    if (fgMesh) {
      fgMesh.visible = splitActive;
      if (splitActive) {
        fgMat.uniforms.uMap.value = baseTex;
        fgMat.uniforms.uMaskMap.value = maskTex;
        // Texelgröße der Maskentextur für den 9-Tap-Filter in FG_FRAG
        // (kein WebGL2-textureSize() – explizit aus der Bildgröße setzen,
        // Fallback auf typische SAM-Maskengröße 1208×680).
        const mw = (maskTex.image && (maskTex.image.naturalWidth || maskTex.image.width)) || 1208;
        const mh = (maskTex.image && (maskTex.image.naturalHeight || maskTex.image.height)) || 680;
        fgMat.uniforms.uMaskTexelSize.value.set(1.0 / mw, 1.0 / mh);
        fgMat.uniforms.uDepthMap.value = depthTex;
        fgMat.uniforms.uIsParallax.value = mainMat.uniforms.uIsParallax.value;
        fgMat.uniforms.uParallaxStrength.value = mainMat.uniforms.uParallaxStrength.value;
        fgMat.uniforms.uEdgeGuard.value = mainMat.uniforms.uEdgeGuard.value;
        fgMat.uniforms.uDepthCurve.value = mainMat.uniforms.uDepthCurve.value;
        fgMat.uniforms.uFgLift.value = state.effects.fgLift;
        fgMat.uniforms.uGrainAmount.value = mainMat.uniforms.uGrainAmount.value;
        fgMat.uniforms.uGrainSize.value = mainMat.uniforms.uGrainSize.value;
        fgMat.uniforms.uVignetteAmount.value = mainMat.uniforms.uVignetteAmount.value;
        fgMat.uniforms.uTime.value = mainMat.uniforms.uTime.value;
      }
    }
    timeReadout.textContent = `${(progress * state.duration).toFixed(1)} / ${state.duration.toFixed(1)} s`;
    updateCutoutOverlay();
    renderer.render(scene, camera);
  }

  function animate(ts) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;

    // Während des Exports rendert der Export-Loop selbst – Live-Loop nicht überschreiben
    if (isExporting) return;

    if (state.playing) {
      state.progress += dt / state.duration;
      if (state.progress >= 1.0) {
        if (state.loop) {
          state.progress %= 1.0;
        } else {
          state.progress = 1.0;
          state.playing = false;
          playBtn.textContent = 'Play';
        }
      }
      scrub.value = state.progress.toFixed(3);
    }

    renderAtProgress(state.progress, state.progress * state.duration);
  }
  requestAnimationFrame(animate);
}

boot();
