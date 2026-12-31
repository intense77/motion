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
  uniform sampler2D uMidMaskMap;
  uniform float uHasMidLayer;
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
    // Sanftes Vertex-Depth-Smoothing auf der Hintergrund-Ebene: verhindert
    // steile Tiefen-Klippen an entfernten Türmen, Kaminen & Dachkanten gegen den Himmel.
    float sr = (uLayerSplit > 0.5) ? 0.009 : 0.0045;
    float depth = texture2D(uDepthMap, uv).r * 0.24;
    depth += texture2D(uDepthMap, clamp(uv + vec2( sr,  0.0), 0.0, 1.0)).r * 0.11;
    depth += texture2D(uDepthMap, clamp(uv + vec2(-sr,  0.0), 0.0, 1.0)).r * 0.11;
    depth += texture2D(uDepthMap, clamp(uv + vec2(0.0,   sr), 0.0, 1.0)).r * 0.11;
    depth += texture2D(uDepthMap, clamp(uv + vec2(0.0,  -sr), 0.0, 1.0)).r * 0.11;
    depth += texture2D(uDepthMap, clamp(uv + vec2( sr,   sr), 0.0, 1.0)).r * 0.08;
    depth += texture2D(uDepthMap, clamp(uv + vec2(-sr,   sr), 0.0, 1.0)).r * 0.08;
    depth += texture2D(uDepthMap, clamp(uv + vec2( sr,  -sr), 0.0, 1.0)).r * 0.08;
    depth += texture2D(uDepthMap, clamp(uv + vec2(-sr,  -sr), 0.0, 1.0)).r * 0.08;

    float d = clamp(depth, 0.0, 1.0);
    float curved = (0.25 * d) / (0.25 + (1.0 - d));
    depth = mix(d, curved, clamp(uDepthCurve, 0.0, 1.0));
    if (uLayerSplit > 0.5) {
      float bgMask = smoothstep(0.15, 0.65, texture2D(uMaskMap, uv).r);
      if (uHasMidLayer > 0.5) {
        bgMask = max(bgMask, smoothstep(0.15, 0.65, texture2D(uMidMaskMap, uv).r));
      }
      depth = mix(depth, clamp(uBgFillDepth, 0.0, 1.0), bgMask);
    }
    // Bei aktiver Ebenen-Trennung trägt die Trennung (Vorder-/Mittel-/Hintergrund)
    // den Hauptteil des 3D-Effekts -> Hintergrund-Verformung sanft dämpfen,
    // damit entfernte Kirchtürme & Architektur gerade bleiben.
    float bgScale = (uLayerSplit > 0.5) ? 0.62 : 1.0;
    vec3 displaced = position;
    displaced.z += (depth - 0.5) * uParallaxStrength * bgScale * uIsParallax * edge;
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
  uniform float uLayerDepthFloor;
  varying vec2 vUv;

  float curveDepth(float raw) {
    float d = clamp(raw, 0.0, 1.0);
    float curved = (0.25 * d) / (0.25 + (1.0 - d));
    return mix(d, curved, clamp(uDepthCurve, 0.0, 1.0));
  }

  float sampleDepthCurved(vec2 p) {
    return curveDepth(texture2D(uDepthMap, clamp(p, 0.0, 1.0)).r);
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

    // Dünne Objekt-Spitzen (z. B. Turmspitzen, Masten, Antennen) nicht in den
    // fernen Himmel abreißen lassen: Tiefe an die zusammenhängende Ebenen-Tiefe binden.
    if (uLayerDepthFloor > 0.001) {
      depth = max(depth, curveDepth(uLayerDepthFloor));
    }

    vec3 displaced = position;
    displaced.z += (depth - 0.5) * uParallaxStrength * uIsParallax * edge + uFgLift * edge;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

// Gemeinsame non-destruktive historische Look-Presets (Phase 11.3):
// 0 = Original, 1 = Archiv-Warm, 2 = Silbergelatine S/W, 3 = Kontrast sanft auffrischen
const LOOK_PRESET_INDEX = {
  original: 0,
  archive_warm: 1,
  silver_gelatin: 2,
  soft_contrast: 3,
};

const LOOK_PRESET_GLSL = `
  vec3 applyLookPreset(vec3 col, float preset) {
    if (preset < 0.5) return col;
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    if (preset < 1.5) {
      // Archiv-Warm: dezente warme Patina, leicht gedämpfte Sättigung, sanfte Tiefen
      vec3 muted = mix(vec3(luma), col, 0.84);
      vec3 warm = muted * vec3(1.055, 1.005, 0.905) + vec3(0.014, 0.008, -0.004);
      vec3 scurve = warm * warm * (3.0 - 2.0 * warm);
      return clamp(mix(warm, scurve, 0.16), 0.0, 1.0);
    }
    if (preset < 2.5) {
      // Silbergelatine S/W: feine Tonwert-S-Kurve + dezenter warmer Papier-Glanz in Lichtern
      float c = mix(luma, luma * luma * (3.0 - 2.0 * luma), 0.28);
      vec3 darkTint = vec3(0.97, 0.98, 1.01);
      vec3 lightTint = vec3(1.02, 1.005, 0.965);
      return clamp(vec3(c) * mix(darkTint, lightTint, smoothstep(0.18, 0.85, c)), 0.0, 1.0);
    }
    // Kontrast sanft auffrischen: leichte S-Kurve + dezente Farbauffrischung ohne Clipping
    vec3 scurve = col * col * (3.0 - 2.0 * col);
    vec3 boosted = mix(col, scurve, 0.26);
    float bLuma = dot(boosted, vec3(0.299, 0.587, 0.114));
    return clamp(mix(vec3(bLuma), boosted, 1.08), 0.0, 1.0);
  }
`;

// Vorher/Nachher-Vergleich („Damals & Heute“, Phase 11.4):
// 0 = horizontaler Vorhang, 1 = vertikaler Vorhang, 2 = sanfte Überblendung
const COMPARE_MODE_INDEX = {
  wipe_h: 0,
  wipe_v: 1,
  fade: 2,
};

const COMPARE_GLSL = `
  vec3 applyCompareBlend(
    vec3 baseCol,
    vec3 cmpCol,
    vec2 uv,
    float enabled,
    float mode,
    float progress,
    float softness,
    float divider
  ) {
    if (enabled < 0.5) return baseCol;
    float p = clamp(progress, 0.0, 1.0);
    if (mode > 1.5) {
      return mix(baseCol, cmpCol, p);
    }
    float coord = (mode < 0.5) ? uv.x : (1.0 - uv.y);
    float s = max(0.002, softness);
    float edgePos = mix(-s, 1.0 + s, p);
    float mask = 1.0 - smoothstep(edgePos - s, edgePos + s, coord);
    vec3 mixed = mix(baseCol, cmpCol, mask);
    if (divider > 0.5 && p > 0.005 && p < 0.995) {
      float lineDist = abs(coord - edgePos);
      float lineAlpha = (1.0 - smoothstep(0.001, 0.0035, lineDist)) * 0.65;
      mixed = mix(mixed, vec3(0.96, 0.94, 0.89), lineAlpha);
    }
    return mixed;
  }
`;

const FG_FRAG = `
  uniform sampler2D uMap;
  uniform sampler2D uMaskMap;
  uniform vec2 uMaskTexelSize;
  uniform float uGrainAmount;
  uniform float uGrainSize;
  uniform float uVignetteAmount;
  uniform float uLookPreset;
  uniform float uTime;
  uniform float uAspect;
  uniform sampler2D uDepthMap;
  uniform float uRackFocusEnabled;
  uniform float uFocusDepth;
  uniform float uRackFocusStrength;
  uniform float uRackFocusRange;
  uniform float uRelightAmount;
  uniform vec3 uLightDir;
  uniform sampler2D uCompareMap;
  uniform float uCompareEnabled;
  uniform float uCompareMode;
  uniform float uCompareProgress;
  uniform float uCompareSoftness;
  uniform float uCompareDivider;
  varying vec2 vUv;
${LOOK_PRESET_GLSL}
${COMPARE_GLSL}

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

    // Masken-gewichtetes Tiefen-Bokeh für Vorder-/Mittelgrund (Rack Focus 14.2):
    // sampelt nur Pixel innerhalb derselben Ebene, damit kein Hintergrund-Saum einblutet.
    if (uRackFocusEnabled > 0.5) {
      float pixDepth = texture2D(uDepthMap, vUv).r;
      float coc = max(0.0, abs(pixDepth - uFocusDepth) - uRackFocusRange);
      float blurR = clamp(coc * uRackFocusStrength * 1.4, 0.0, 0.016);
      if (blurR > 0.0004) {
        vec2 aScale = vec2(1.0 / max(uAspect, 0.25), 1.0);
        vec3 bSum = col * 0.24;
        float wSum = 0.24;
        for (int ring = 0; ring < 2; ring++) {
          float rad = blurR * (ring == 0 ? 0.55 : 1.0);
          float rw = (ring == 0 ? 0.10 : 0.09);
          vec2 o0 = vec2( 1.0,  0.0) * rad * aScale;
          vec2 o1 = vec2(-1.0,  0.0) * rad * aScale;
          vec2 o2 = vec2( 0.0,  1.0) * rad * aScale;
          vec2 o3 = vec2( 0.0, -1.0) * rad * aScale;
          vec2 o4 = vec2( 0.707,  0.707) * rad * aScale;
          vec2 o5 = vec2(-0.707,  0.707) * rad * aScale;
          vec2 o6 = vec2( 0.707, -0.707) * rad * aScale;
          vec2 o7 = vec2(-0.707, -0.707) * rad * aScale;
          vec2 u0 = clamp(vUv + o0, 0.0, 1.0); float w0 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u0).r) * rw; bSum += texture2D(uMap, u0).rgb * w0; wSum += w0;
          vec2 u1 = clamp(vUv + o1, 0.0, 1.0); float w1 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u1).r) * rw; bSum += texture2D(uMap, u1).rgb * w1; wSum += w1;
          vec2 u2 = clamp(vUv + o2, 0.0, 1.0); float w2 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u2).r) * rw; bSum += texture2D(uMap, u2).rgb * w2; wSum += w2;
          vec2 u3 = clamp(vUv + o3, 0.0, 1.0); float w3 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u3).r) * rw; bSum += texture2D(uMap, u3).rgb * w3; wSum += w3;
          vec2 u4 = clamp(vUv + o4, 0.0, 1.0); float w4 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u4).r) * rw; bSum += texture2D(uMap, u4).rgb * w4; wSum += w4;
          vec2 u5 = clamp(vUv + o5, 0.0, 1.0); float w5 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u5).r) * rw; bSum += texture2D(uMap, u5).rgb * w5; wSum += w5;
          vec2 u6 = clamp(vUv + o6, 0.0, 1.0); float w6 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u6).r) * rw; bSum += texture2D(uMap, u6).rgb * w6; wSum += w6;
          vec2 u7 = clamp(vUv + o7, 0.0, 1.0); float w7 = smoothstep(0.25, 0.75, texture2D(uMaskMap, u7).r) * rw; bSum += texture2D(uMap, u7).rgb * w7; wSum += w7;
        }
        col = bSum / max(wSum, 0.001);
      }
    }

    if (uCompareEnabled > 0.5) {
      vec3 cmpCol = texture2D(uCompareMap, vUv).rgb;
      col = applyCompareBlend(col, cmpCol, vUv, uCompareEnabled, uCompareMode, uCompareProgress, uCompareSoftness, uCompareDivider);
    }

    col = applyLookPreset(col, uLookPreset);

    // Subtiler 3D-Licht-Sweep aus der Tiefenkarte (Normal-Map-Relief, 14.3)
    if (uRelightAmount > 0.001) {
      vec2 nStep = vec2(0.003 / max(uAspect, 0.25), 0.003);
      float dL = texture2D(uDepthMap, clamp(vUv - vec2(nStep.x, 0.0), 0.0, 1.0)).r;
      float dR = texture2D(uDepthMap, clamp(vUv + vec2(nStep.x, 0.0), 0.0, 1.0)).r;
      float dD = texture2D(uDepthMap, clamp(vUv - vec2(0.0, nStep.y), 0.0, 1.0)).r;
      float dU = texture2D(uDepthMap, clamp(vUv + vec2(0.0, nStep.y), 0.0, 1.0)).r;
      vec3 norm = normalize(vec3((dL - dR) * 3.2, (dD - dU) * 3.2, 0.55));
      float ndotl = clamp(dot(norm, normalize(uLightDir)), 0.0, 1.0);
      float diff = 1.0 + (ndotl - 0.52) * 0.42 * uRelightAmount;
      float sheen = pow(ndotl, 6.0) * 0.09 * uRelightAmount;
      col = col * diff + vec3(1.0, 0.96, 0.88) * sheen;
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
  uniform sampler2D uDepthMap;
  uniform sampler2D uMaskMap;
  uniform sampler2D uMidMaskMap;
  uniform float uHasMidLayer;
  uniform float uLayerSplit;
  uniform float uBgFillDepth;
  uniform float uRackFocusEnabled;
  uniform float uFocusDepth;
  uniform float uRackFocusStrength;
  uniform float uRackFocusRange;
  uniform float uRelightAmount;
  uniform vec3 uLightDir;
  uniform float uLayerShadowAmount;
  uniform float uGrainAmount;
  uniform float uGrainSize;
  uniform float uVignetteAmount;
  uniform float uLookPreset;
  uniform float uTime;
  uniform sampler2D uPaperClean;
  uniform sampler2D uInkMask;
  uniform sampler2D uRevealMap;
  uniform float uRevealEnabled;
  uniform float uRevealProgress;
  uniform float uRevealSoftness;
  uniform sampler2D uCompareMap;
  uniform float uCompareEnabled;
  uniform float uCompareMode;
  uniform float uCompareProgress;
  uniform float uCompareSoftness;
  uniform float uCompareDivider;
  varying vec2 vUv;
${LOOK_PRESET_GLSL}
${COMPARE_GLSL}

  vec3 sampleBlur(sampler2D tex, vec2 uv, float r) {
    if (r < 0.00025) {
      return texture2D(tex, uv).rgb;
    }
    vec2 aspectScale = vec2(1.0 / max(uAspect, 0.25), 1.0);
    vec3 sum = texture2D(tex, uv).rgb * 0.20;
    sum += texture2D(tex, clamp(uv + vec2( 1.0,  0.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(tex, clamp(uv + vec2(-1.0,  0.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(tex, clamp(uv + vec2( 0.0,  1.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(tex, clamp(uv + vec2( 0.0, -1.0) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(tex, clamp(uv + vec2( 0.7,  0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(tex, clamp(uv + vec2(-0.7,  0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(tex, clamp(uv + vec2( 0.7, -0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    sum += texture2D(tex, clamp(uv + vec2(-0.7, -0.7) * r * aspectScale, 0.0, 1.0)).rgb * 0.10;
    return sum;
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec3 sampleBokeh(sampler2D tex, vec2 uv, float r) {
    if (r < 0.0004) return texture2D(tex, uv).rgb;
    vec2 aScale = vec2(1.0 / max(uAspect, 0.25), 1.0);
    vec3 sum = texture2D(tex, uv).rgb * 0.16;
    float r1 = r * 0.52;
    sum += texture2D(tex, clamp(uv + vec2( 1.0,  0.0) * r1 * aScale, 0.0, 1.0)).rgb * 0.06;
    sum += texture2D(tex, clamp(uv + vec2(-1.0,  0.0) * r1 * aScale, 0.0, 1.0)).rgb * 0.06;
    sum += texture2D(tex, clamp(uv + vec2( 0.0,  1.0) * r1 * aScale, 0.0, 1.0)).rgb * 0.06;
    sum += texture2D(tex, clamp(uv + vec2( 0.0, -1.0) * r1 * aScale, 0.0, 1.0)).rgb * 0.06;
    sum += texture2D(tex, clamp(uv + vec2( 0.707,  0.707) * r1 * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2(-0.707,  0.707) * r1 * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2( 0.707, -0.707) * r1 * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2(-0.707, -0.707) * r1 * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2( 1.0,  0.0) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2(-1.0,  0.0) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2( 0.0,  1.0) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2( 0.0, -1.0) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2( 0.707,  0.707) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2(-0.707,  0.707) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2( 0.707, -0.707) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    sum += texture2D(tex, clamp(uv + vec2(-0.707, -0.707) * r * aScale, 0.0, 1.0)).rgb * 0.05;
    return sum;
  }

  void main() {
    vec3 col;
    float blurR = 0.0;
    if (uRackFocusEnabled > 0.5) {
      float pixDepth = texture2D(uDepthMap, vUv).r;
      if (uLayerSplit > 0.5) {
        float bgMask = smoothstep(0.15, 0.65, texture2D(uMaskMap, vUv).r);
        if (uHasMidLayer > 0.5) {
          bgMask = max(bgMask, smoothstep(0.15, 0.65, texture2D(uMidMaskMap, vUv).r));
        }
        pixDepth = mix(pixDepth, clamp(uBgFillDepth, 0.0, 1.0), bgMask);
      }
      float coc = max(0.0, abs(pixDepth - uFocusDepth) - uRackFocusRange);
      blurR = clamp(coc * uRackFocusStrength * 1.4, 0.0, 0.016);
      col = sampleBokeh(uMap, vUv, blurR);
    } else {
      float focusDist = length((vUv - uFocusUv) * vec2(uAspect, 1.0));
      blurR = clamp(max(0.0, focusDist - uFocusRadius) * uDofAmount, 0.0, 0.012);
      col = sampleBlur(uMap, vUv, blurR);
    }

    // Weicher Ebenen-Kontaktschatten hinter Vorder-/Mittelgrund (14.3)
    if (uLayerSplit > 0.5 && uLayerShadowAmount > 0.001) {
      vec2 aScale = vec2(1.0 / max(uAspect, 0.25), 1.0);
      vec2 shBase = vUv - uLightDir.xy * vec2(0.018, 0.018) * aScale;
      vec2 shOff = vec2(0.007, 0.007) * aScale;
      float s0 = texture2D(uMaskMap, clamp(shBase, 0.0, 1.0)).r;
      float s1 = texture2D(uMaskMap, clamp(shBase + vec2( shOff.x, 0.0), 0.0, 1.0)).r;
      float s2 = texture2D(uMaskMap, clamp(shBase + vec2(-shOff.x, 0.0), 0.0, 1.0)).r;
      float s3 = texture2D(uMaskMap, clamp(shBase + vec2(0.0,  shOff.y), 0.0, 1.0)).r;
      float s4 = texture2D(uMaskMap, clamp(shBase + vec2(0.0, -shOff.y), 0.0, 1.0)).r;
      float shMask = (s0 * 0.32 + (s1 + s2 + s3 + s4) * 0.17);
      if (uHasMidLayer > 0.5) {
        float m0 = texture2D(uMidMaskMap, clamp(shBase, 0.0, 1.0)).r;
        float m1 = texture2D(uMidMaskMap, clamp(shBase + vec2( shOff.x, 0.0), 0.0, 1.0)).r;
        float m2 = texture2D(uMidMaskMap, clamp(shBase + vec2(-shOff.x, 0.0), 0.0, 1.0)).r;
        float m3 = texture2D(uMidMaskMap, clamp(shBase + vec2(0.0,  shOff.y), 0.0, 1.0)).r;
        float m4 = texture2D(uMidMaskMap, clamp(shBase + vec2(0.0, -shOff.y), 0.0, 1.0)).r;
        float shMid = (m0 * 0.32 + (m1 + m2 + m3 + m4) * 0.17);
        shMask = max(shMask, shMid * 0.8);
      }
      col *= 1.0 - smoothstep(0.08, 0.85, shMask) * uLayerShadowAmount * 0.42;
    }

    // Subtiler 3D-Licht-Sweep aus der Tiefenkarte (Normal-Map-Relief, 14.3)
    if (uRelightAmount > 0.001) {
      vec2 nStep = vec2(0.003 / max(uAspect, 0.25), 0.003);
      float relightMask = 1.0;
      if (uLayerSplit > 0.5) {
        // Im aufgefüllten Bereich hinter freigestellten Motiven Relief-Licht ausblenden,
        // damit die alte Tiefen-Silhouette keinen Geister-Umriss in den Himmel prägt.
        vec2 mStep = nStep * 3.5;
        float mMax = max(
          texture2D(uMaskMap, vUv).r,
          max(
            max(texture2D(uMaskMap, clamp(vUv + vec2( mStep.x, 0.0), 0.0, 1.0)).r,
                texture2D(uMaskMap, clamp(vUv - vec2( mStep.x, 0.0), 0.0, 1.0)).r),
            max(texture2D(uMaskMap, clamp(vUv + vec2(0.0,  mStep.y), 0.0, 1.0)).r,
                texture2D(uMaskMap, clamp(vUv - vec2(0.0,  mStep.y), 0.0, 1.0)).r)
          )
        );
        if (uHasMidLayer > 0.5) {
          float mmMax = max(
            texture2D(uMidMaskMap, vUv).r,
            max(
              max(texture2D(uMidMaskMap, clamp(vUv + vec2( mStep.x, 0.0), 0.0, 1.0)).r,
                  texture2D(uMidMaskMap, clamp(vUv - vec2( mStep.x, 0.0), 0.0, 1.0)).r),
              max(texture2D(uMidMaskMap, clamp(vUv + vec2(0.0,  mStep.y), 0.0, 1.0)).r,
                  texture2D(uMidMaskMap, clamp(vUv - vec2(0.0,  mStep.y), 0.0, 1.0)).r)
            )
          );
          mMax = max(mMax, mmMax);
        }
        relightMask = 1.0 - smoothstep(0.02, 0.30, mMax);
      }
      float dL = texture2D(uDepthMap, clamp(vUv - vec2(nStep.x, 0.0), 0.0, 1.0)).r;
      float dR = texture2D(uDepthMap, clamp(vUv + vec2(nStep.x, 0.0), 0.0, 1.0)).r;
      float dD = texture2D(uDepthMap, clamp(vUv - vec2(0.0, nStep.y), 0.0, 1.0)).r;
      float dU = texture2D(uDepthMap, clamp(vUv + vec2(0.0, nStep.y), 0.0, 1.0)).r;
      vec3 norm = normalize(vec3((dL - dR) * 3.2, (dD - dU) * 3.2, 0.55));
      float ndotl = clamp(dot(norm, normalize(uLightDir)), 0.0, 1.0);
      float effRelight = uRelightAmount * relightMask;
      float diff = 1.0 + (ndotl - 0.52) * 0.42 * effRelight;
      float sheen = pow(ndotl, 6.0) * 0.09 * effRelight;
      col = col * diff + vec3(1.0, 0.96, 0.88) * sheen;
    }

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

    // „Damals & Heute“ / Restaurierungs-Vergleich (Phase 11.4)
    if (uCompareEnabled > 0.5) {
      vec3 cmpCol = sampleBlur(uCompareMap, vUv, blurR);
      col = applyCompareBlend(col, cmpCol, vUv, uCompareEnabled, uCompareMode, uCompareProgress, uCompareSoftness, uCompareDivider);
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

    // Historischer Look (non-destruktiv)
    col = applyLookPreset(col, uLookPreset);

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
  uniform float uLookPreset;
  uniform float uTime;
  uniform sampler2D uCompareMap;
  uniform float uCompareEnabled;
  uniform float uCompareMode;
  uniform float uCompareProgress;
  uniform float uCompareSoftness;
  uniform float uCompareDivider;
  varying vec2 vUv;
${LOOK_PRESET_GLSL}
${COMPARE_GLSL}

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec2 sampleUv = mix(uUvMin, uUvMax, vUv);
    vec3 col = texture2D(uMap, sampleUv).rgb;
    if (uCompareEnabled > 0.5) {
      vec3 cmpCol = texture2D(uCompareMap, sampleUv).rgb;
      col = applyCompareBlend(col, cmpCol, sampleUv, uCompareEnabled, uCompareMode, uCompareProgress, uCompareSoftness, uCompareDivider);
    }
    col = applyLookPreset(col, uLookPreset);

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
      rackFocusEnabled: false,
      rackFocusStart: 0.80,
      rackFocusEnd: 0.20,
      rackFocusStrength: 0.014,
      rackFocusRange: 0.14,
      dimStrength: 0.46,
      grainAmount: 0.02,
      vignetteAmount: 0.22,
      highlightAlways: false,
      handheld: true,
      lookPreset: 'original',
      atmosphereEnabled: false,
      atmosphereAmount: 0.45,
      relightAmount: 0.0,
      layerShadowAmount: 0.0,
      holdStartSec: 0.0,
      holdEndSec: 0.0,
      fadeInSec: 0.0,
      fadeOutSec: 0.0,
      fadeColor: 'black',
    },
    keyframes: {
      // Abgestimmter Doku-Standard (synchron zu app/main.py): ruhiger
      // frontaler Push-in mit leichtem seitlichem Winkelwechsel.
      start: { pos: [-0.06, 0.01, 1.54], target: [0.0, 0.0, 0.0], fov: 34 },
      end: { pos: [0.06, -0.01, 1.40], target: [0.0, 0.0, 0.0], fov: 33 },
      mid: null,
      midHold: 0.15,
      easing: 'ease_in_out',
    },
    handwriting: {
      enabled: false,
      sensitivity: 0.5,
      softness: 0.025,
      endHoldSec: 1.5,
      zoomOutEnd: true,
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
    caption: {
      enabled: false,
      title: '',
      subtitle: '',
      credit: '',
      position: 'bottom_left',
      start_t: 0.08,
      end_t: 0.88,
    },
    compare: {
      enabled: false,
      mode: 'wipe_h',
      softness: 0.04,
      reverse: false,
      divider: true,
      start_t: 0.08,
      end_t: 0.92,
    },
  };
  let captionVersion = 0;
  let lastCaptionPreviewKey = '';
  let safeFrameRect = { left: 0, top: 0, width: 0, height: 0 };

  function normalizeCompare(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validModes = ['wipe_h', 'wipe_v', 'fade'];
    const mode = validModes.includes(src.mode) ? src.mode : 'wipe_h';
    let soft = typeof src.softness === 'number' && Number.isFinite(src.softness) ? src.softness : 0.04;
    soft = Math.max(0.005, Math.min(0.20, soft));
    let s = typeof src.start_t === 'number' && Number.isFinite(src.start_t) ? src.start_t : 0.08;
    let e = typeof src.end_t === 'number' && Number.isFinite(src.end_t) ? src.end_t : 0.92;
    s = Math.max(0, Math.min(0.95, s));
    e = Math.max(s + 0.05, Math.min(1.0, e));
    return {
      enabled: !!src.enabled,
      mode,
      softness: Math.round(soft * 1000) / 1000,
      reverse: !!src.reverse,
      divider: src.divider !== false,
      start_t: Math.round(s * 100) / 100,
      end_t: Math.round(e * 100) / 100,
    };
  }

  let captionPreviewLang = 'de'; // 'de' | 'en' (Vorschau-Sprache für zweisprachige Bauchbinde, 16.3)

  function normalizeCaption(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validPos = ['bottom_left', 'bottom_center', 'bottom_right'];
    const pos = validPos.includes(src.position) ? src.position : 'bottom_left';
    let s = typeof src.start_t === 'number' && Number.isFinite(src.start_t) ? src.start_t : 0.08;
    let e = typeof src.end_t === 'number' && Number.isFinite(src.end_t) ? src.end_t : 0.88;
    s = Math.max(0, Math.min(0.95, s));
    e = Math.max(s + 0.05, Math.min(1.0, e));
    return {
      enabled: !!src.enabled,
      title: typeof src.title === 'string' ? src.title.slice(0, 120) : '',
      subtitle: typeof src.subtitle === 'string' ? src.subtitle.slice(0, 140) : '',
      credit: typeof src.credit === 'string' ? src.credit.slice(0, 140) : '',
      en_enabled: !!src.en_enabled,
      title_en: typeof src.title_en === 'string' ? src.title_en.slice(0, 120) : '',
      subtitle_en: typeof src.subtitle_en === 'string' ? src.subtitle_en.slice(0, 140) : '',
      credit_en: typeof src.credit_en === 'string' ? src.credit_en.slice(0, 140) : '',
      position: pos,
      start_t: Math.round(s * 100) / 100,
      end_t: Math.round(e * 100) / 100,
    };
  }

  function hasBilingualCaption(cap) {
    if (!cap || !cap.enabled || !cap.en_enabled) return false;
    return !!(
      (cap.title_en && cap.title_en.trim())
      || (cap.subtitle_en && cap.subtitle_en.trim())
      || (cap.credit_en && cap.credit_en.trim())
    );
  }

  function resolveCaptionForLang(cap, lang) {
    if (!cap) return cap;
    if (lang === 'en' && cap.en_enabled) {
      return {
        ...cap,
        title: (cap.title_en && cap.title_en.trim()) ? cap.title_en : cap.title,
        subtitle: (cap.subtitle_en && cap.subtitle_en.trim()) ? cap.subtitle_en : cap.subtitle,
        credit: (cap.credit_en && cap.credit_en.trim()) ? cap.credit_en : cap.credit,
      };
    }
    return cap;
  }

  function hasCaptionText(cap) {
    if (!cap || !cap.enabled) return false;
    return !!(
      (cap.title && cap.title.trim())
      || (cap.subtitle && cap.subtitle.trim())
      || (cap.credit && cap.credit.trim())
    );
  }

  function computeCaptionAlpha(progress, startT, endT) {
    const s = Math.max(0, Math.min(0.95, Number(startT) || 0));
    const e = Math.max(s + 0.05, Math.min(1.0, Number(endT) || 1));
    if (progress < s || progress > e) return 0;
    const span = e - s;
    const fade = Math.min(0.08, span * 0.25);
    let a = 1;
    if (s > 0.001 && progress < s + fade) {
      const u = Math.max(0, Math.min(1, (progress - s) / fade));
      a = Math.min(a, u * u * (3 - 2 * u));
    }
    if (e < 0.999 && progress > e - fade) {
      const u = Math.max(0, Math.min(1, (e - progress) / fade));
      a = Math.min(a, u * u * (3 - 2 * u));
    }
    return a;
  }

  function wrapCaptionLines(ctx, text, maxWidth) {
    const clean = String(text || '').trim().replace(/\s+/g, ' ');
    if (!clean) return [];
    const words = clean.split(' ');
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = current + ' ' + words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
    return lines;
  }

  // Gemeinsamer 2D-Renderer für Bauchbinde / Bildnachweis (Vorschau im Safe-Frame & MP4-Export)
  function drawCaptionOverlay(ctx, w, h, cap, progress) {
    if (!hasCaptionText(cap) || w < 4 || h < 4) return;
    const alpha = computeCaptionAlpha(progress, cap.start_t, cap.end_t);
    if (alpha <= 0.002) return;

    const ref = Math.min(w, h);
    const fontFamily = 'system-ui, -apple-system, "Segoe UI", Roboto, "Liberation Sans", sans-serif';
    const titleSize = Math.max(12, Math.round(ref * 0.036));
    const subSize = Math.max(10, Math.round(ref * 0.0235));
    const creditSize = Math.max(9, Math.round(ref * 0.018));

    const pos = cap.position || 'bottom_left';
    const isPortrait = w < h;
    const marginX = Math.round(w * (isPortrait ? 0.065 : 0.055));
    const marginBottom = Math.round(h * 0.052);
    const barGap = Math.round(ref * 0.016);
    const barW = Math.max(2, Math.round(ref * 0.0042));
    const maxTextW = Math.max(60, w - marginX * 2 - (pos === 'bottom_center' ? 0 : barW + barGap));

    const blocks = [];
    if (cap.title && cap.title.trim()) {
      ctx.font = `600 ${titleSize}px ${fontFamily}`;
      const lines = wrapCaptionLines(ctx, cap.title, maxTextW);
      blocks.push({ kind: 'title', lines, size: titleSize, lineH: Math.round(titleSize * 1.24), font: ctx.font, color: '#f8fafc', gapAfter: Math.round(ref * 0.007) });
    }
    if (cap.subtitle && cap.subtitle.trim()) {
      ctx.font = `400 ${subSize}px ${fontFamily}`;
      const lines = wrapCaptionLines(ctx, cap.subtitle, maxTextW);
      blocks.push({ kind: 'subtitle', lines, size: subSize, lineH: Math.round(subSize * 1.28), font: ctx.font, color: '#e2e8f0', gapAfter: Math.round(ref * 0.008) });
    }
    if (cap.credit && cap.credit.trim()) {
      ctx.font = `400 ${creditSize}px ${fontFamily}`;
      const lines = wrapCaptionLines(ctx, cap.credit, maxTextW);
      blocks.push({ kind: 'credit', lines, size: creditSize, lineH: Math.round(creditSize * 1.3), font: ctx.font, color: 'rgba(226, 232, 240, 0.86)', gapAfter: 0 });
    }
    if (!blocks.length) return;

    let totalH = 0;
    blocks.forEach((b, idx) => {
      totalH += b.lines.length * b.lineH;
      if (idx < blocks.length - 1) totalH += b.gapAfter;
    });

    const slideY = (1 - alpha) * Math.round(ref * 0.012);
    const blockBottom = h - marginBottom + slideY;
    const blockTop = blockBottom - totalH;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Dezenter Verlauf am unteren Bildrand für kontraststarke Lesbarkeit auf hellen & dunklen Motiven
    const scrimPadTop = Math.round(ref * 0.085);
    const scrimTop = Math.max(0, blockTop - scrimPadTop);
    const grad = ctx.createLinearGradient(0, scrimTop, 0, h);
    grad.addColorStop(0, 'rgba(10, 12, 16, 0.0)');
    grad.addColorStop(0.45, 'rgba(10, 12, 16, 0.42)');
    grad.addColorStop(1, 'rgba(10, 12, 16, 0.76)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, scrimTop, w, h - scrimTop);

    // Feine goldene Akzent-Linie (links/rechts vertikal, zentriert horizontal)
    ctx.fillStyle = '#d9a043';
    if (pos === 'bottom_left') {
      ctx.fillRect(marginX, blockTop + Math.round(ref * 0.004), barW, Math.max(10, totalH - Math.round(ref * 0.006)));
    } else if (pos === 'bottom_right') {
      ctx.fillRect(w - marginX - barW, blockTop + Math.round(ref * 0.004), barW, Math.max(10, totalH - Math.round(ref * 0.006)));
    } else {
      const ruleW = Math.min(Math.round(ref * 0.14), Math.round(maxTextW * 0.4));
      const ruleH = Math.max(2, Math.round(ref * 0.003));
      ctx.fillRect(Math.round((w - ruleW) / 2), blockTop - Math.round(ref * 0.014), ruleW, ruleH);
    }

    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
    ctx.shadowBlur = Math.max(3, Math.round(ref * 0.008));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, Math.round(ref * 0.002));

    let textX;
    if (pos === 'bottom_center') {
      ctx.textAlign = 'center';
      textX = Math.round(w / 2);
    } else if (pos === 'bottom_right') {
      ctx.textAlign = 'right';
      textX = w - marginX - barW - barGap;
    } else {
      ctx.textAlign = 'left';
      textX = marginX + barW + barGap;
    }

    let curY = blockTop;
    blocks.forEach((b, idx) => {
      ctx.font = b.font;
      ctx.fillStyle = b.color;
      for (const line of b.lines) {
        ctx.fillText(line, textX, curY);
        curY += b.lineH;
      }
      if (idx < blocks.length - 1) curY += b.gapAfter;
    });

    ctx.restore();
  }

  function hasClipFade() {
    return ((state.effects.fadeInSec || 0) > 0.01) || ((state.effects.fadeOutSec || 0) > 0.01);
  }

  function computeMotionProgress(progress) {
    const dur = Math.max(0.5, state.duration || 6.0);
    let hs = Math.max(0, Math.min(5, Number(state.effects.holdStartSec) || 0));
    let he = Math.max(0, Math.min(5, Number(state.effects.holdEndSec) || 0));
    if (hs <= 0.001 && he <= 0.001) return progress;
    const maxHold = Math.max(0, dur - 0.25);
    if (hs + he > maxHold && (hs + he) > 0) {
      const scale = maxHold / (hs + he);
      hs *= scale;
      he *= scale;
    }
    const tStart = hs / dur;
    const tEnd = 1.0 - (he / dur);
    const span = Math.max(0.05, tEnd - tStart);
    return Math.max(0, Math.min(1, (progress - tStart) / span));
  }

  function computeClipFadeAlpha(progress) {
    const dur = Math.max(0.5, state.duration || 6.0);
    const fi = Math.max(0, Math.min(dur * 0.45, Number(state.effects.fadeInSec) || 0));
    const fo = Math.max(0, Math.min(dur * 0.45, Number(state.effects.fadeOutSec) || 0));
    const tSec = progress * dur;
    const aIn = fi > 0.01 ? Math.max(0, 1.0 - tSec / fi) : 0.0;
    const aOut = fo > 0.01 ? Math.max(0, 1.0 - (dur - tSec) / fo) : 0.0;
    const raw = Math.max(aIn, aOut);
    return raw * raw * (3.0 - 2.0 * raw);
  }

  function drawClipFadeOverlay(ctx, w, h, progress) {
    const a = computeClipFadeAlpha(progress);
    if (a <= 0.002) return;
    ctx.save();
    ctx.fillStyle = state.effects.fadeColor === 'white'
      ? `rgba(255,255,255,${a.toFixed(4)})`
      : `rgba(0,0,0,${a.toFixed(4)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function renderCaptionPreview(progress) {
    const capCanvas = el('caption-overlay');
    if (!capCanvas) return;
    const activeCap = resolveCaptionForLang(state.caption, captionPreviewLang);
    const showCap = hasCaptionText(activeCap);
    const showFade = hasClipFade();
    if (isExporting || selectMode || (!showCap && !showFade) || safeFrameRect.width < 4 || safeFrameRect.height < 4) {
      if (!capCanvas.classList.contains('hidden')) {
        capCanvas.classList.add('hidden');
        lastCaptionPreviewKey = '';
      }
      return;
    }
    capCanvas.classList.remove('hidden');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(2, Math.round(safeFrameRect.width * dpr));
    const ph = Math.max(2, Math.round(safeFrameRect.height * dpr));
    if (capCanvas.width !== pw || capCanvas.height !== ph) {
      capCanvas.width = pw;
      capCanvas.height = ph;
      lastCaptionPreviewKey = '';
    }
    const alpha = showCap ? computeCaptionAlpha(progress, activeCap.start_t, activeCap.end_t) : 0;
    const fadeAlpha = showFade ? computeClipFadeAlpha(progress) : 0;
    const fadeCol = state.effects.fadeColor === 'white' ? 'w' : 'b';
    const key = `${captionVersion}:${captionPreviewLang}:${pw}x${ph}:${alpha.toFixed(3)}:${fadeAlpha.toFixed(3)}:${fadeCol}`;
    if (key === lastCaptionPreviewKey) return;
    lastCaptionPreviewKey = key;
    const ctx = capCanvas.getContext('2d');
    ctx.clearRect(0, 0, pw, ph);
    if (showCap && alpha > 0.002) {
      drawCaptionOverlay(ctx, pw, ph, activeCap, progress);
    }
    if (showFade && fadeAlpha > 0.002) {
      drawClipFadeOverlay(ctx, pw, ph, progress);
    }
  }

  let baseTex = null;
  let depthTex = null;
  let maskTex = null;
  let midMaskTex = null;
  let midCleanTex = null;
  let bgCleanTex = null;
  let compareTex = null;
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
  let midMesh = null;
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
      uMidMaskMap: { value: null },
      uHasMidLayer: { value: 0.0 },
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
      uRackFocusEnabled: { value: 0.0 },
      uFocusDepth: { value: 0.5 },
      uRackFocusStrength: { value: state.effects.rackFocusStrength },
      uRackFocusRange: { value: state.effects.rackFocusRange },
      uRelightAmount: { value: 0.0 },
      uLightDir: { value: new THREE.Vector3(-0.5, 0.55, 0.65) },
      uLayerShadowAmount: { value: 0.0 },
      uGrainAmount: { value: state.effects.grainAmount },
      uGrainSize: { value: 1.5 },
      uVignetteAmount: { value: state.effects.vignetteAmount },
      uLookPreset: { value: 0.0 },
      uTime: { value: 0.0 },
      uPaperClean: { value: null },
      uInkMask: { value: null },
      uRevealMap: { value: null },
      uRevealEnabled: { value: 0.0 },
      uRevealProgress: { value: 0.0 },
      uRevealSoftness: { value: state.handwriting.softness },
      uCompareMap: { value: null },
      uCompareEnabled: { value: 0.0 },
      uCompareMode: { value: 0.0 },
      uCompareProgress: { value: 0.0 },
      uCompareSoftness: { value: state.compare.softness },
      uCompareDivider: { value: 1.0 },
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
      uLookPreset: { value: 0.0 },
      uTime: { value: 0.0 },
      uCompareMap: { value: null },
      uCompareEnabled: { value: 0.0 },
      uCompareMode: { value: 0.0 },
      uCompareProgress: { value: 0.0 },
      uCompareSoftness: { value: state.compare.softness },
      uCompareDivider: { value: 1.0 },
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
      uLayerDepthFloor: { value: 0.0 },
      uGrainAmount: { value: state.effects.grainAmount },
      uGrainSize: { value: 1.5 },
      uVignetteAmount: { value: state.effects.vignetteAmount },
      uLookPreset: { value: 0.0 },
      uTime: { value: 0.0 },
      uAspect: { value: state.aspect },
      uRackFocusEnabled: { value: 0.0 },
      uFocusDepth: { value: 0.5 },
      uRackFocusStrength: { value: state.effects.rackFocusStrength },
      uRackFocusRange: { value: state.effects.rackFocusRange },
      uRelightAmount: { value: 0.0 },
      uLightDir: { value: new THREE.Vector3(-0.5, 0.55, 0.65) },
      uCompareMap: { value: null },
      uCompareEnabled: { value: 0.0 },
      uCompareMode: { value: 0.0 },
      uCompareProgress: { value: 0.0 },
      uCompareSoftness: { value: state.compare.softness },
      uCompareDivider: { value: 1.0 },
    },
  });

  const midMat = new THREE.ShaderMaterial({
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
      uFgLift: { value: state.effects.fgLift * 0.45 },
      uLayerDepthFloor: { value: 0.0 },
      uGrainAmount: { value: state.effects.grainAmount },
      uGrainSize: { value: 1.5 },
      uVignetteAmount: { value: state.effects.vignetteAmount },
      uLookPreset: { value: 0.0 },
      uTime: { value: 0.0 },
      uAspect: { value: state.aspect },
      uRackFocusEnabled: { value: 0.0 },
      uFocusDepth: { value: 0.5 },
      uRackFocusStrength: { value: state.effects.rackFocusStrength },
      uRackFocusRange: { value: state.effects.rackFocusRange },
      uRelightAmount: { value: 0.0 },
      uLightDir: { value: new THREE.Vector3(-0.5, 0.55, 0.65) },
      uCompareMap: { value: null },
      uCompareEnabled: { value: 0.0 },
      uCompareMode: { value: 0.0 },
      uCompareProgress: { value: 0.0 },
      uCompareSoftness: { value: state.compare.softness },
      uCompareDivider: { value: 1.0 },
    },
  });

  // --- Deterministische 3D-Atmosphäre: tiefenabhängige Staubpartikel & Lichtschein (Phase 11.3) ---
  function createAtmosphereGroup() {
    const group = new THREE.Group();
    group.visible = false;
    group.renderOrder = 20;

    // Deterministischer PRNG (Mulberry32, fester Seed -> reproduzierbare Exporte)
    let seed = 18480318;
    const rand = () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const count = 92;
    const positions = new Float32Array(count * 3);
    const params = new Float32Array(count * 4); // [phase, size, speed, depthFactor]
    for (let i = 0; i < count; i++) {
      const bx = (rand() - 0.5) * 2.5;
      const by = (rand() - 0.5) * 1.7;
      // Tiefenverteilung vor der Bildebene: 0.08 (Hintergrund) .. 0.88 (Vordergrund)
      const depthFactor = rand();
      const bz = 0.08 + depthFactor * 0.80;
      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = bz;
      params[i * 4] = rand() * Math.PI * 2.0;
      // Vordergrund größer & weicher, Hintergrund feiner
      params[i * 4 + 1] = 2.6 + rand() * 3.2 + depthFactor * 7.5;
      // Vordergrund schneller, Hintergrund langsamer
      params[i * 4 + 2] = (0.35 + rand() * 0.45) * (0.55 + depthFactor * 1.35);
      params[i * 4 + 3] = depthFactor;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute('aParams', new THREE.BufferAttribute(params, 4));

    const dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0.0 },
        uIntensity: { value: 0.45 },
        uViewportH: { value: 720.0 },
      },
      vertexShader: `
        attribute vec4 aParams;
        uniform float uTime;
        uniform float uViewportH;
        varying float vAlpha;
        varying float vSoftness;
        void main() {
          float phase = aParams.x;
          float baseSize = aParams.y;
          float speed = aParams.z;
          float depthF = aParams.w;

          vec3 p = position;
          // Sanftes deterministisches Schweben & Aufsteigen mit weichem Wrap-Around
          p.x += sin(uTime * 0.28 * speed + phase) * (0.045 + 0.055 * depthF);
          p.y = mod(p.y + uTime * 0.022 * speed + 0.85, 1.70) - 0.85;
          p.y += cos(uTime * 0.22 * speed + phase * 1.3) * 0.025;
          p.z += sin(uTime * 0.18 * speed + phase * 0.7) * 0.03;

          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float dist = max(-mvPosition.z, 0.35);
          gl_PointSize = clamp(baseSize * (uViewportH / 720.0) / dist, 1.5, 42.0);

          float twinkle = 0.62 + 0.38 * sin(uTime * (0.7 + 0.5 * speed) + phase * 2.1);
          float edgeFade = smoothstep(0.85, 0.62, abs(p.y));
          vAlpha = twinkle * edgeFade * mix(0.28, 0.42, depthF);
          vSoftness = mix(1.4, 2.6, depthF);
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        varying float vAlpha;
        varying float vSoftness;
        void main() {
          float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
          if (r > 1.0) discard;
          float shape = pow(1.0 - r, vSoftness);
          float a = shape * vAlpha * uIntensity * 0.85;
          gl_FragColor = vec4(1.0, 0.95, 0.84, a);
        }
      `,
    });

    const points = new THREE.Points(pGeo, dustMat);
    points.frustumCulled = false;
    group.add(points);

    // Dezenter schräger Museums-Lichtschein
    const glowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0.0 },
        uIntensity: { value: 0.45 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          // Sanfter diagonaler Lichtstrahl von oben links
          float diag = (vUv.x * 0.72 + (1.0 - vUv.y) * 0.68);
          float drift = 0.03 * sin(uTime * 0.32);
          float beam1 = exp(-pow((diag - (0.34 + drift)) / 0.24, 2.0));
          float beam2 = exp(-pow((diag - (0.62 - drift * 0.7)) / 0.30, 2.0)) * 0.55;
          float topFade = smoothstep(0.05, 0.95, vUv.y);
          float edgeMask = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
          float a = (beam1 + beam2) * topFade * edgeMask * uIntensity * 0.075;
          gl_FragColor = vec4(1.0, 0.93, 0.78, a);
        }
      `,
    });
    const glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), glowMat);
    glowMesh.position.set(0, 0, 0.42);
    group.add(glowMesh);

    scene.add(group);
    return { group, dustMat, glowMat };
  }
  const atmosphere = createAtmosphereGroup();

  function computeLayerDepthFloor(depTex, mskTex) {
    if (!depTex || !mskTex || !depTex.image || !mskTex.image) return 0.0;
    try {
      const sz = 128;
      const dc = document.createElement('canvas');
      dc.width = sz;
      dc.height = sz;
      const dctx = dc.getContext('2d');
      dctx.drawImage(depTex.image, 0, 0, sz, sz);
      const dData = dctx.getImageData(0, 0, sz, sz).data;

      const mc = document.createElement('canvas');
      mc.width = sz;
      mc.height = sz;
      const mctx = mc.getContext('2d');
      mctx.drawImage(mskTex.image, 0, 0, sz, sz);
      const mData = mctx.getImageData(0, 0, sz, sz).data;

      const samples = [];
      for (let i = 0; i < sz * sz; i++) {
        if (mData[i * 4] >= 128) {
          samples.push(dData[i * 4] / 255.0);
        }
      }
      if (samples.length < 8) return 0.0;
      samples.sort((a, b) => a - b);
      const median = samples[Math.floor(samples.length * 0.50)];
      return Math.max(0.0, median - 0.06);
    } catch (_) {
      return 0.0;
    }
  }

  function updateLayerDepthFloors() {
    fgMat.uniforms.uLayerDepthFloor.value = computeLayerDepthFloor(depthTex, maskTex);
    midMat.uniforms.uLayerDepthFloor.value = computeLayerDepthFloor(depthTex, midMaskTex);
  }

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
    updateLayerDepthFloors();
  }

  function setBgCleanTexture(newTex) {
    if (bgCleanTex && bgCleanTex !== newTex) bgCleanTex.dispose();
    bgCleanTex = newTex || null;
  }

  function setMidMaskTexture(newTex) {
    if (midMaskTex && midMaskTex !== newTex) midMaskTex.dispose();
    midMaskTex = newTex || null;
    mainMat.uniforms.uMidMaskMap.value = midMaskTex;
    midMat.uniforms.uMaskMap.value = midMaskTex;
    updateLayerDepthFloors();
  }

  function setMidCleanTexture(newTex) {
    if (midCleanTex && midCleanTex !== newTex) midCleanTex.dispose();
    midCleanTex = newTex || null;
  }

  function setCompareTexture(newTex) {
    if (compareTex && compareTex !== newTex) compareTex.dispose();
    compareTex = newTex || null;
    mainMat.uniforms.uCompareMap.value = compareTex;
    cutoutMat.uniforms.uCompareMap.value = compareTex;
    midMat.uniforms.uCompareMap.value = compareTex;
    fgMat.uniforms.uCompareMap.value = compareTex;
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
    // Mehrfach-Glättung: Y folgt ruhig dem Zeilenfluss nach unten,
    // X wird stark geglättet, damit Zeilenumbrüche kein Links/Rechts-Zittern erzeugen.
    let xs = raw.map((pt) => pt.x);
    let ys = raw.map((pt) => pt.y);
    const smooth1D = (arr, passes) => {
      let cur = arr;
      for (let p = 0; p < passes; p++) {
        const next = new Array(cur.length);
        for (let i = 0; i < cur.length; i++) {
          const prevV = cur[Math.max(0, i - 1)];
          const nextV = cur[Math.min(cur.length - 1, i + 1)];
          next[i] = prevV * 0.25 + cur[i] * 0.5 + nextV * 0.25;
        }
        cur = next;
      }
      return cur;
    };
    xs = smooth1D(xs, 18);
    ys = smooth1D(ys, 6);
    revealTrack = raw.map((_, idx) => ({ x: xs[idx], y: ys[idx] }));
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
    if (midMesh) {
      scene.remove(midMesh);
      midMesh.geometry.dispose();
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
    const midGeo = new THREE.PlaneGeometry(planeW, planeH, 256, 256);
    midMesh = new THREE.Mesh(midGeo, midMat);
    midMesh.renderOrder = 1;
    midMesh.visible = false;
    scene.add(midMesh);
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
    uniform float uLookPreset;
    uniform float uTime;
    varying vec2 vUv;
${LOOK_PRESET_GLSL}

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
      col = applyLookPreset(col, uLookPreset);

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
        uLookPreset: { value: 0.0 },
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
      updateLayerDepthFloors();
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

  function normalizeSingleKf(kf, fallback) {
    const src = kf && typeof kf === 'object' ? kf : fallback;
    const p = Array.isArray(src.pos) && src.pos.length >= 3 ? src.pos : fallback.pos;
    const t = Array.isArray(src.target) && src.target.length >= 3 ? src.target : fallback.target;
    return {
      pos: [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 1.5],
      target: [Number(t[0]) || 0, Number(t[1]) || 0, Number(t[2]) || 0],
      fov: Number(src.fov) || fallback.fov || 34,
    };
  }

  function normalizeKeyframes(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const defStart = { pos: [-0.06, 0.01, 1.54], target: [0.0, 0.0, 0.0], fov: 34 };
    const defEnd = { pos: [0.06, -0.01, 1.40], target: [0.0, 0.0, 0.0], fov: 33 };
    const start = normalizeSingleKf(src.start, defStart);
    const end = normalizeSingleKf(src.end, defEnd);
    const mid = src.mid && typeof src.mid === 'object' && Array.isArray(src.mid.pos)
      ? normalizeSingleKf(src.mid, start)
      : null;
    const holdRaw = typeof src.midHold === 'number' && Number.isFinite(src.midHold) ? src.midHold : 0.15;
    const midHold = Math.max(0, Math.min(0.45, holdRaw));
    const easing = src.easing === 'linear' ? 'linear' : 'ease_in_out';
    return { start, end, mid, midHold, easing };
  }

  function applyCamEase(u, easing) {
    const c = Math.max(0, Math.min(1, u));
    return easing === 'linear' ? c : easeInOutCubic(c);
  }

  function lerpKf(a, b, s) {
    return {
      pos: [
        a.pos[0] + (b.pos[0] - a.pos[0]) * s,
        a.pos[1] + (b.pos[1] - a.pos[1]) * s,
        a.pos[2] + (b.pos[2] - a.pos[2]) * s,
      ],
      target: [
        a.target[0] + (b.target[0] - a.target[0]) * s,
        a.target[1] + (b.target[1] - a.target[1]) * s,
        a.target[2] + (b.target[2] - a.target[2]) * s,
      ],
      fov: a.fov + (b.fov - a.fov) * s,
    };
  }

  function evaluateCameraKeyframes(kf, progress) {
    const ks = kf.start;
    const ke = kf.end;
    const easing = kf.easing === 'linear' ? 'linear' : 'ease_in_out';
    if (!kf.mid) {
      return lerpKf(ks, ke, applyCamEase(progress, easing));
    }
    const hold = Math.max(0, Math.min(0.45, Number(kf.midHold) || 0));
    const t1 = (1 - hold) * 0.5;
    const t2 = t1 + hold;
    if (progress <= t1) {
      const u = t1 > 1e-6 ? progress / t1 : 1;
      return lerpKf(ks, kf.mid, applyCamEase(u, easing));
    }
    if (progress < t2) {
      return {
        pos: [kf.mid.pos[0], kf.mid.pos[1], kf.mid.pos[2]],
        target: [kf.mid.target[0], kf.mid.target[1], kf.mid.target[2]],
        fov: kf.mid.fov,
      };
    }
    const u = (1 - t2) > 1e-6 ? (progress - t2) / (1 - t2) : 1;
    return lerpKf(kf.mid, ke, applyCamEase(u, easing));
  }

  function applyCustomPreset(preset) {
    if (!preset) return;
    if (preset.mode === 'document' || preset.mode === 'photo_parallax') {
      state.mode = preset.mode;
    }
    if (preset.keyframes && preset.keyframes.start && preset.keyframes.end) {
      state.keyframes = normalizeKeyframes(preset.keyframes);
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
    const capCanvas = el('caption-overlay');
    if (!frame) return;
    if (isExporting) {
      frame.style.display = 'none';
      if (capCanvas) capCanvas.classList.add('hidden');
      return;
    }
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
    const rw = Math.round(w);
    const rh = Math.round(h);
    const rl = Math.round((sw - w) / 2);
    const rt = Math.round((sh - h) / 2);
    frame.style.width = rw + 'px';
    frame.style.height = rh + 'px';
    frame.style.left = rl + 'px';
    frame.style.top = rt + 'px';
    safeFrameRect = { left: rl, top: rt, width: rw, height: rh };
    if (capCanvas) {
      capCanvas.style.left = rl + 'px';
      capCanvas.style.top = rt + 'px';
      capCanvas.style.width = rw + 'px';
      capCanvas.style.height = rh + 'px';
      lastCaptionPreviewKey = '';
    }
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
    const rfOnEl = el('rack-focus-enabled');
    const rfCtrlEl = el('rack-focus-controls');
    const rfStartEl = el('rack-focus-start');
    const rfEndEl = el('rack-focus-end');
    const rfStrEl = el('rack-focus-strength');
    if (rfOnEl) rfOnEl.checked = !!state.effects.rackFocusEnabled;
    if (rfCtrlEl) {
      const showRf = !!state.effects.rackFocusEnabled && !isDoc;
      rfCtrlEl.classList.toggle('hidden', !showRf);
      rfCtrlEl.style.display = showRf ? 'flex' : 'none';
    }
    if (rfStartEl) rfStartEl.value = typeof state.effects.rackFocusStart === 'number' ? state.effects.rackFocusStart : 0.80;
    if (rfEndEl) rfEndEl.value = typeof state.effects.rackFocusEnd === 'number' ? state.effects.rackFocusEnd : 0.20;
    if (rfStrEl) rfStrEl.value = typeof state.effects.rackFocusStrength === 'number' ? state.effects.rackFocusStrength : 0.014;
    if (el('val-rack-start')) el('val-rack-start').textContent = `${Math.round((parseFloat(rfStartEl?.value) || 0) * 100)} %`;
    if (el('val-rack-end')) el('val-rack-end').textContent = `${Math.round((parseFloat(rfEndEl?.value) || 0) * 100)} %`;
    if (el('val-rack-strength')) {
      const rfVal = parseFloat(rfStrEl?.value) || 0.014;
      el('val-rack-strength').textContent = `${Math.round((rfVal / 0.025) * 100)} %`;
    }
    el('dim-strength').value = state.effects.dimStrength;
    el('dim-strength').disabled = !isDoc;
    el('dim-mode-hint').textContent = isDoc ? '(ab Fahrtbeginn oder Checkbox)' : '(nur Dokumenten-Modus)';
    el('grain-amount').value = state.effects.grainAmount;
    el('vignette-amount').value = state.effects.vignetteAmount;
    el('handheld').checked = state.effects.handheld;
    const lookVal = Object.prototype.hasOwnProperty.call(LOOK_PRESET_INDEX, state.effects.lookPreset)
      ? state.effects.lookPreset
      : 'original';
    if (el('look-preset')) el('look-preset').value = lookVal;
    const atmoOn = !!state.effects.atmosphereEnabled;
    const atmoAmt = typeof state.effects.atmosphereAmount === 'number' && Number.isFinite(state.effects.atmosphereAmount)
      ? state.effects.atmosphereAmount
      : 0.45;
    if (el('atmosphere-enabled')) el('atmosphere-enabled').checked = atmoOn;
    if (el('atmosphere-controls')) el('atmosphere-controls').classList.toggle('hidden', !atmoOn);
    if (el('atmosphere-amount')) el('atmosphere-amount').value = atmoAmt;
    if (el('val-atmo')) el('val-atmo').textContent = `${Math.round(atmoAmt * 100)} %`;
    el('duration').value = state.duration;
    if (el('transport-duration')) el('transport-duration').value = state.duration;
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
    const relightEl = el('relight-amount');
    if (relightEl) {
      relightEl.value = typeof state.effects.relightAmount === 'number' ? state.effects.relightAmount : 0.0;
      if (el('val-relight')) el('val-relight').textContent = `${Math.round(parseFloat(relightEl.value) * 100)} %`;
    }
    const lShadowEl = el('layer-shadow-amount');
    if (lShadowEl) {
      lShadowEl.value = typeof state.effects.layerShadowAmount === 'number' ? state.effects.layerShadowAmount : 0.0;
      if (el('val-layer-shadow')) el('val-layer-shadow').textContent = `${Math.round(parseFloat(lShadowEl.value) * 100)} %`;
    }
    if (el('hold-start-sec')) el('hold-start-sec').value = typeof state.effects.holdStartSec === 'number' ? state.effects.holdStartSec : 0;
    if (el('hold-end-sec')) el('hold-end-sec').value = typeof state.effects.holdEndSec === 'number' ? state.effects.holdEndSec : 0;
    if (el('fade-in-sec')) el('fade-in-sec').value = typeof state.effects.fadeInSec === 'number' ? state.effects.fadeInSec : 0;
    if (el('fade-out-sec')) el('fade-out-sec').value = typeof state.effects.fadeOutSec === 'number' ? state.effects.fadeOutSec : 0;
    if (el('fade-color')) el('fade-color').value = state.effects.fadeColor === 'white' ? 'white' : 'black';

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
    if (el('caption-enabled')) el('caption-enabled').checked = !!state.caption.enabled;
    if (el('caption-fields')) el('caption-fields').classList.toggle('hidden', !state.caption.enabled);
    if (el('caption-title')) el('caption-title').value = state.caption.title || '';
    if (el('caption-subtitle')) el('caption-subtitle').value = state.caption.subtitle || '';
    if (el('caption-credit')) el('caption-credit').value = state.caption.credit || '';
    if (el('caption-en-enabled')) el('caption-en-enabled').checked = !!state.caption.en_enabled;
    if (el('caption-en-fields')) el('caption-en-fields').classList.toggle('hidden', !state.caption.en_enabled);
    if (el('caption-title-en')) el('caption-title-en').value = state.caption.title_en || '';
    if (el('caption-subtitle-en')) el('caption-subtitle-en').value = state.caption.subtitle_en || '';
    if (el('caption-credit-en')) el('caption-credit-en').value = state.caption.credit_en || '';
    if (!state.caption.en_enabled && captionPreviewLang !== 'de') {
      captionPreviewLang = 'de';
      document.querySelectorAll('[data-caption-preview-lang]').forEach((b) => {
        b.classList.toggle('active', b.dataset.captionPreviewLang === 'de');
      });
    }
    if (typeof updateBilingualExportUi === 'function') updateBilingualExportUi();
    if (el('caption-position')) el('caption-position').value = state.caption.position || 'bottom_left';
    const dur = Math.max(1, state.duration || 6);
    if (el('caption-start-t')) el('caption-start-t').value = (Math.round(state.caption.start_t * dur * 10) / 10).toFixed(1);
    if (el('caption-end-t')) el('caption-end-t').value = (Math.round(state.caption.end_t * dur * 10) / 10).toFixed(1);
    // Vorher / Nachher (Damals & Heute, Phase 11.4)
    const hasCompare = !!compareTex;
    if (el('btn-compare-delete')) el('btn-compare-delete').classList.toggle('hidden', !hasCompare);
    if (el('compare-controls')) el('compare-controls').classList.toggle('hidden', !hasCompare);
    if (el('compare-status')) {
      el('compare-status').textContent = hasCompare
        ? (state.assets.compare ? `Vergleichsbild geladen (${state.assets.compare}).` : 'Lokales Vergleichsbild geladen.')
        : 'Zweites deckungsgleiches Bild (z. B. Heute / nach Restaurierung) für Vorher/Nachher-Wipe laden.';
    }
    if (el('compare-enabled')) el('compare-enabled').checked = !!state.compare.enabled;
    if (el('compare-mode')) el('compare-mode').value = state.compare.mode || 'wipe_h';
    if (el('compare-wipe-opts')) el('compare-wipe-opts').classList.toggle('hidden', state.compare.mode === 'fade');
    if (el('compare-softness')) el('compare-softness').value = state.compare.softness;
    if (el('val-compare-soft')) el('val-compare-soft').textContent = `${Math.round((state.compare.softness / 0.20) * 100)} %`;
    if (el('compare-divider')) el('compare-divider').checked = state.compare.divider !== false;
    if (el('compare-reverse')) el('compare-reverse').checked = !!state.compare.reverse;
    if (el('compare-start-t')) el('compare-start-t').value = (Math.round(state.compare.start_t * dur * 10) / 10).toFixed(1);
    if (el('compare-end-t')) el('compare-end-t').value = (Math.round(state.compare.end_t * dur * 10) / 10).toFixed(1);
    // Dokument-Module: Aktiv-Badges aktualisieren
    if (el('badge-doc')) el('badge-doc').classList.toggle('hidden', !(state.cutout.enabled || state.effects.highlightEnabled));
    if (el('badge-hw')) el('badge-hw').classList.toggle('hidden', !state.handwriting.enabled);
    if (el('badge-ann')) {
      const annCount = Array.isArray(state.annotations) ? state.annotations.length : 0;
      el('badge-ann').textContent = annCount > 0 ? `${annCount} aktiv` : 'Aktiv';
      el('badge-ann').classList.toggle('hidden', annCount === 0);
    }
    if (el('badge-fold')) el('badge-fold').classList.toggle('hidden', !state.paperFold.enabled);
    if (el('badge-compare')) el('badge-compare').classList.toggle('hidden', !(hasCompare && state.compare.enabled));
    if (el('badge-caption')) el('badge-caption').classList.toggle('hidden', !hasCaptionText(state.caption));
    const hasMid = !!(state.keyframes && state.keyframes.mid);
    if (el('cam-easing')) el('cam-easing').value = (state.keyframes && state.keyframes.easing === 'linear') ? 'linear' : 'ease_in_out';
    if (el('cam-mid-empty')) el('cam-mid-empty').classList.toggle('hidden', hasMid);
    if (el('cam-mid-controls')) el('cam-mid-controls').classList.toggle('hidden', !hasMid);
    if (el('cam-mid-summary')) {
      el('cam-mid-summary').textContent = hasMid
        ? 'Zwischenstopp aktiv (3-Punkt-Fahrt)'
        : 'Zwischenstopp hinzufügen (3-Punkt-Fahrt)';
    }
    const holdPct = Math.round(((state.keyframes && typeof state.keyframes.midHold === 'number') ? state.keyframes.midHold : 0.15) * 100);
    if (el('cam-mid-hold')) el('cam-mid-hold').value = holdPct;
    if (el('val-mid-hold')) el('val-mid-hold').textContent = `${holdPct} %`;
    if (!isDoc && annDrawMode) setAnnDrawMode(false);
    renderAnnotationsListUi();
    if (el('hw-enabled')) el('hw-enabled').checked = !!state.handwriting.enabled;
    if (el('hw-sensitivity')) el('hw-sensitivity').value = state.handwriting.sensitivity;
    if (el('val-hw-sens')) el('val-hw-sens').textContent = `${Math.round(state.handwriting.sensitivity * 100)} %`;
    if (el('hw-softness')) el('hw-softness').value = state.handwriting.softness;
    if (el('val-hw-soft')) el('val-hw-soft').textContent = `${Math.round((state.handwriting.softness / 0.08) * 100)} %`;
    const hwHoldSec = typeof state.handwriting.endHoldSec === 'number' && Number.isFinite(state.handwriting.endHoldSec)
      ? Math.max(0, Math.min(8, state.handwriting.endHoldSec))
      : 1.5;
    if (el('hw-end-hold')) el('hw-end-hold').value = hwHoldSec;
    if (el('val-hw-hold')) el('val-hw-hold').textContent = `${formatDe(hwHoldSec, 1)} s`;
    if (el('hw-zoom-out-end')) el('hw-zoom-out-end').checked = state.handwriting.zoomOutEnd !== false;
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
        keyframes: normalizeKeyframes(state.keyframes),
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
    setMidMaskTexture(null);
    setMidCleanTexture(null);
    setBgCleanTexture(null);
    setCompareTexture(null);
    setHandwritingTextures(null, null, null);
    state.handwriting.enabled = false;
    state.compare.enabled = false;
    state.annotations = [];
    annotationsVersion++;
    if (annDrawMode) setAnnDrawMode(false);
    state.assets = {
      original: null, work: null, stage: null, depth: null,
      mask: null, mask_candidates: [], mask_selected: null, bg_clean: null,
      mask_mid: null, mask_mid_candidates: [], mask_mid_selected: null, mid_clean: null,
      ink_mask: null, paper_clean: null, reveal_map: null, compare: null,
    };
    lastInpaintedMask = null;
    bgDirty = false;
    projectDirty = false;
    updateDirtyUi();
    resetHistoryToCurrent();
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
      syncDocModulesOpenState();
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
  {
    const rfOn = el('rack-focus-enabled');
    if (rfOn) {
      rfOn.addEventListener('change', () => {
        state.effects.rackFocusEnabled = rfOn.checked;
        projectDirty = true;
        updateDirtyUi();
        syncUiFromState();
      });
    }
    const rfStart = el('rack-focus-start');
    if (rfStart) {
      rfStart.addEventListener('input', () => {
        state.effects.rackFocusStart = parseFloat(rfStart.value);
        if (el('val-rack-start')) el('val-rack-start').textContent = `${Math.round(state.effects.rackFocusStart * 100)} %`;
        projectDirty = true;
        updateDirtyUi();
      });
    }
    const rfEnd = el('rack-focus-end');
    if (rfEnd) {
      rfEnd.addEventListener('input', () => {
        state.effects.rackFocusEnd = parseFloat(rfEnd.value);
        if (el('val-rack-end')) el('val-rack-end').textContent = `${Math.round(state.effects.rackFocusEnd * 100)} %`;
        projectDirty = true;
        updateDirtyUi();
      });
    }
    const rfStr = el('rack-focus-strength');
    if (rfStr) {
      rfStr.addEventListener('input', () => {
        state.effects.rackFocusStrength = parseFloat(rfStr.value);
        if (el('val-rack-strength')) el('val-rack-strength').textContent = `${Math.round((state.effects.rackFocusStrength / 0.025) * 100)} %`;
        projectDirty = true;
        updateDirtyUi();
      });
    }
    const rfSwap = el('btn-rack-focus-swap');
    if (rfSwap) {
      rfSwap.addEventListener('click', () => {
        const tmp = typeof state.effects.rackFocusStart === 'number' ? state.effects.rackFocusStart : 0.80;
        state.effects.rackFocusStart = typeof state.effects.rackFocusEnd === 'number' ? state.effects.rackFocusEnd : 0.20;
        state.effects.rackFocusEnd = tmp;
        projectDirty = true;
        updateDirtyUi();
        syncUiFromState();
      });
    }
  }
  bindEffectSlider('dim-strength', 'dimStrength');
  bindEffectSlider('grain-amount', 'grainAmount');
  bindEffectSlider('vignette-amount', 'vignetteAmount');
  {
    const rl = el('relight-amount');
    if (rl) {
      rl.addEventListener('input', () => {
        state.effects.relightAmount = parseFloat(rl.value) || 0.0;
        if (el('val-relight')) el('val-relight').textContent = `${Math.round(state.effects.relightAmount * 100)} %`;
        projectDirty = true;
        updateDirtyUi();
      });
    }
    const ls = el('layer-shadow-amount');
    if (ls) {
      ls.addEventListener('input', () => {
        state.effects.layerShadowAmount = parseFloat(ls.value) || 0.0;
        if (el('val-layer-shadow')) el('val-layer-shadow').textContent = `${Math.round(state.effects.layerShadowAmount * 100)} %`;
        projectDirty = true;
        updateDirtyUi();
      });
    }
    const bindTimingNum = (id, key, maxVal) => {
      const inp = el(id);
      if (!inp) return;
      inp.addEventListener('input', () => {
        const v = Math.max(0, Math.min(maxVal, parseFloat(inp.value) || 0));
        state.effects[key] = v;
        lastCaptionPreviewKey = '';
        projectDirty = true;
        updateDirtyUi();
      });
    };
    bindTimingNum('hold-start-sec', 'holdStartSec', 5);
    bindTimingNum('hold-end-sec', 'holdEndSec', 5);
    bindTimingNum('fade-in-sec', 'fadeInSec', 4);
    bindTimingNum('fade-out-sec', 'fadeOutSec', 4);
    const fc = el('fade-color');
    if (fc) {
      fc.addEventListener('change', () => {
        state.effects.fadeColor = fc.value === 'white' ? 'white' : 'black';
        lastCaptionPreviewKey = '';
        projectDirty = true;
        updateDirtyUi();
      });
    }
  }
  el('handheld').addEventListener('change', () => {
    state.effects.handheld = el('handheld').checked;
    projectDirty = true;
    updateDirtyUi();
  });
  el('look-preset')?.addEventListener('change', (e) => {
    const val = e.target.value;
    state.effects.lookPreset = Object.prototype.hasOwnProperty.call(LOOK_PRESET_INDEX, val) ? val : 'original';
    projectDirty = true;
    updateDirtyUi();
  });
  el('atmosphere-enabled')?.addEventListener('change', (e) => {
    state.effects.atmosphereEnabled = !!e.target.checked;
    if (el('atmosphere-controls')) el('atmosphere-controls').classList.toggle('hidden', !state.effects.atmosphereEnabled);
    projectDirty = true;
    updateDirtyUi();
  });
  el('atmosphere-amount')?.addEventListener('input', (e) => {
    const v = Math.max(0.1, Math.min(1.0, parseFloat(e.target.value) || 0.45));
    state.effects.atmosphereAmount = v;
    if (el('val-atmo')) el('val-atmo').textContent = `${Math.round(v * 100)} %`;
    projectDirty = true;
    updateDirtyUi();
  });

  function syncDocModulesOpenState() {
    if (state.mode !== 'document') return;
    const pDoc = el('panel-doc');
    const pHw = el('panel-handwriting');
    const pAnn = el('panel-annotations');
    const pFold = el('panel-paperfold');
    if (pDoc) pDoc.open = !!(state.cutout.enabled && !state.handwriting.enabled && !state.paperFold.enabled);
    if (pHw) pHw.open = !!state.handwriting.enabled;
    if (pFold) pFold.open = !!state.paperFold.enabled;
    if (pAnn) pAnn.open = !!(Array.isArray(state.annotations) && state.annotations.length > 0);
  }

  el('duration').addEventListener('change', () => {
    state.duration = Math.max(1.0, Math.min(30.0, parseFloat(el('duration').value) || 6.0));
    el('duration').value = state.duration;
    if (el('transport-duration')) el('transport-duration').value = state.duration;
    if (el('caption-start-t')) el('caption-start-t').value = (Math.round(state.caption.start_t * state.duration * 10) / 10).toFixed(1);
    if (el('caption-end-t')) el('caption-end-t').value = (Math.round(state.caption.end_t * state.duration * 10) / 10).toFixed(1);
    if (el('compare-start-t')) el('compare-start-t').value = (Math.round(state.compare.start_t * state.duration * 10) / 10).toFixed(1);
    if (el('compare-end-t')) el('compare-end-t').value = (Math.round(state.compare.end_t * state.duration * 10) / 10).toFixed(1);
    projectDirty = true;
    updateDirtyUi();
  });
  el('transport-duration')?.addEventListener('change', () => {
    const v = Math.max(1.0, Math.min(30.0, parseFloat(el('transport-duration').value) || 6.0));
    el('duration').value = v;
    el('duration').dispatchEvent(new Event('change'));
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
  el('cam-easing')?.addEventListener('change', (e) => {
    state.keyframes.easing = e.target.value === 'linear' ? 'linear' : 'ease_in_out';
    projectDirty = true;
    updateDirtyUi();
  });
  const captureCurrentAsMid = (triggerBtn, toastMsg) => {
    state.playing = false;
    playBtn.textContent = 'Play';
    state.keyframes.mid = {
      pos: [Number(liveCam.pos.x.toFixed(3)), Number(liveCam.pos.y.toFixed(3)), Number(liveCam.pos.z.toFixed(3))],
      target: [Number(liveCam.target.x.toFixed(3)), Number(liveCam.target.y.toFixed(3)), Number(liveCam.target.z.toFixed(3))],
      fov: liveCam.fov,
    };
    if (typeof state.keyframes.midHold !== 'number') state.keyframes.midHold = 0.15;
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
    if (triggerBtn) flashButtonSuccess(triggerBtn, '✓ Übernommen', 1500);
    showToast(toastMsg, 'ok', 1600);
  };
  el('btn-add-mid')?.addEventListener('click', () => {
    captureCurrentAsMid(el('btn-set-mid'), 'Zwischenstopp aus aktueller Ansicht gesetzt.');
  });
  el('btn-set-mid')?.addEventListener('click', () => {
    captureCurrentAsMid(el('btn-set-mid'), 'Zwischenstopp aktualisiert.');
  });
  el('btn-remove-mid')?.addEventListener('click', () => {
    state.keyframes.mid = null;
    liveCam.manualOverride = false;
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
    showToast('Zwischenstopp entfernt (2-Punkt-Fahrt).', 'ok', 1600);
  });
  el('btn-view-mid')?.addEventListener('click', () => {
    if (!state.keyframes.mid) return;
    setLiveCamFromKeyframe(state.keyframes.mid);
    setCamStatus('Vorschau: Zwischenstopp');
  });
  el('cam-mid-hold')?.addEventListener('input', (e) => {
    const pct = Math.max(0, Math.min(40, parseInt(e.target.value, 10) || 0));
    state.keyframes.midHold = pct / 100;
    if (el('val-mid-hold')) el('val-mid-hold').textContent = `${pct} %`;
    projectDirty = true;
    updateDirtyUi();
  });
  // ---------- Auto-Regisseur: Automatische Motiv-Kameraführung (15.3) ----------
  function detectSubjectFocusBox() {
    if (state.mode === 'document' && state.cutout && state.cutout.enabled) {
      return {
        cx: Math.max(0.05, Math.min(0.95, Number(state.cutout.x) || 0.5)),
        cy: Math.max(0.05, Math.min(0.95, Number(state.cutout.y) || 0.5)),
        bw: Math.max(0.10, Math.min(0.90, Number(state.cutout.w) || 0.35)),
        bh: Math.max(0.10, Math.min(0.90, Number(state.cutout.h) || 0.35)),
        source: 'Fokusfeld',
      };
    }

    const S = 128;
    const sampleImageData = (img) => {
      if (!img) return null;
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      if (w < 2 || h < 2) return null;
      const c = document.createElement('canvas');
      c.width = S;
      c.height = S;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, S, S);
      return ctx.getImageData(0, 0, S, S).data;
    };

    if (maskTex && maskTex.image) {
      const data = sampleImageData(maskTex.image);
      if (data) {
        let sumX = 0, sumY = 0, count = 0;
        let minX = S, maxX = 0, minY = S, maxY = 0;
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            const v = data[(y * S + x) * 4];
            if (v > 128) {
              sumX += x; sumY += y; count++;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (count > 20) {
          return {
            cx: (sumX / count + 0.5) / S,
            cy: (sumY / count + 0.5) / S,
            bw: Math.max(0.12, (maxX - minX + 1) / S),
            bh: Math.max(0.12, (maxY - minY + 1) / S),
            source: 'Vordergrund-Maske',
          };
        }
      }
    }

    if (depthTex && depthTex.image) {
      const data = sampleImageData(depthTex.image);
      if (data) {
        const vals = new Uint8Array(S * S);
        const hist = new Int32Array(256);
        for (let i = 0; i < S * S; i++) {
          const v = data[i * 4];
          vals[i] = v;
          hist[v]++;
        }
        let acc = 0;
        let thresh = 180;
        const targetCount = Math.floor(S * S * 0.20);
        for (let b = 255; b >= 0; b--) {
          acc += hist[b];
          if (acc >= targetCount) { thresh = b; break; }
        }
        let sumX = 0, sumY = 0, sumW = 0;
        let minX = S, maxX = 0, minY = S, maxY = 0;
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            const v = vals[y * S + x];
            if (v >= thresh && v > 20) {
              const w = (v - thresh + 1);
              sumX += x * w; sumY += y * w; sumW += w;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (sumW > 0) {
          return {
            cx: (sumX / sumW + 0.5) / S,
            cy: (sumY / sumW + 0.5) / S,
            bw: Math.max(0.15, (maxX - minX + 1) / S),
            bh: Math.max(0.15, (maxY - minY + 1) / S),
            source: 'Tiefenkarte',
          };
        }
      }
    }

    if (baseTex && baseTex.image) {
      const data = sampleImageData(baseTex.image);
      if (data) {
        let sumX = 0, sumY = 0, sumW = 0;
        for (let y = 1; y < S - 1; y++) {
          for (let x = 1; x < S - 1; x++) {
            const i = (y * S + x) * 4;
            const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            const iR = i + 4;
            const iD = i + S * 4;
            const lumR = 0.299 * data[iR] + 0.587 * data[iR + 1] + 0.114 * data[iR + 2];
            const lumD = 0.299 * data[iD] + 0.587 * data[iD + 1] + 0.114 * data[iD + 2];
            const grad = Math.abs(lum - lumR) + Math.abs(lum - lumD);
            if (grad > 12) {
              sumX += x * grad; sumY += y * grad; sumW += grad;
            }
          }
        }
        if (sumW > 0) {
          return {
            cx: (sumX / sumW + 0.5) / S,
            cy: (sumY / sumW + 0.5) / S,
            bw: 0.45,
            bh: 0.45,
            source: 'Bild-Schwerpunkt',
          };
        }
      }
    }

    return { cx: 0.5, cy: 0.5, bw: 0.5, bh: 0.5, source: 'Bildmitte' };
  }

  function runAutoDirectorFraming() {
    const subj = detectSubjectFocusBox();
    const fov = 34;
    const tanHalf = Math.tan((fov * Math.PI) / 360);
    const outAspect = Math.max(0.4, safeFrameRect.width / Math.max(1, safeFrameRect.height));
    const fitZ = Math.min(planeH / (2 * tanHalf), planeW / (2 * tanHalf * outAspect));
    const startZ = Math.max(0.75, fitZ * 0.94);

    const subjSpan = Math.max(subj.bw, subj.bh);
    const zoomFactor = Math.max(0.68, Math.min(0.86, 0.62 + subjSpan * 0.35));
    const endZ = Math.max(0.55, startZ * zoomFactor);

    const clampTarget = (tx, ty, z) => {
      const visH = 2 * z * tanHalf;
      const visW = visH * outAspect;
      const maxX = Math.max(0, (planeW - visW) * 0.48);
      const maxY = Math.max(0, (planeH - visH) * 0.48);
      return [
        Math.max(-maxX, Math.min(maxX, tx)),
        Math.max(-maxY, Math.min(maxY, ty)),
      ];
    };

    const rawTx = (subj.cx - 0.5) * planeW;
    const rawTy = (0.5 - subj.cy) * planeH;
    const [endTx, endTy] = clampTarget(rawTx * 0.72, rawTy * 0.65, endZ);
    const [startTx, startTy] = clampTarget(rawTx * 0.18, rawTy * 0.18, startZ);

    const sideSign = Math.abs(rawTx) > 0.06 ? (rawTx > 0 ? 1 : -1) : 1;
    const parallaxOffset = state.mode === 'document' ? 0.04 : 0.09;

    state.keyframes.start = {
      pos: [
        Number((startTx - sideSign * parallaxOffset).toFixed(4)),
        Number((startTy + 0.015).toFixed(4)),
        Number(startZ.toFixed(4)),
      ],
      target: [Number(startTx.toFixed(4)), Number(startTy.toFixed(4)), 0.0],
      fov,
    };
    state.keyframes.end = {
      pos: [
        Number((endTx + sideSign * parallaxOffset * 0.55).toFixed(4)),
        Number((endTy - 0.01).toFixed(4)),
        Number(endZ.toFixed(4)),
      ],
      target: [Number(endTx.toFixed(4)), Number(endTy.toFixed(4)), 0.0],
      fov: Math.max(30, fov - 1),
    };
    state.keyframes.mid = null;

    liveCam.manualOverride = false;
    state.progress = 0.0;
    scrub.value = '0.000';
    projectDirty = true;
    updateDirtyUi();
    syncUiFromState();
    renderAtProgress(0.0);
    camStatusFromProgress();

    const btn = el('btn-auto-director');
    if (btn) flashButtonSuccess(btn, '✓ Ausgerichtet', 1800);
    const msg = `Auto-Regisseur: Kamera auf ${subj.source} ausgerichtet (${Math.round(subj.cx * 100)} % / ${Math.round(subj.cy * 100)} %).`;
    setActionStatus(msg, 'ok');
    showToast(msg, 'ok', 2800);
  }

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
    const autoDirBtn = el('btn-auto-director');
    if (autoDirBtn) {
      autoDirBtn.addEventListener('click', () => {
        runAutoDirectorFraming();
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
        compare: state.assets.compare || null,
      },
      cutout: state.cutout,
      effects: state.effects,
      keyframes: state.keyframes,
      handwriting: state.handwriting,
      annotations: state.annotations,
      paperFold: state.paperFold,
      caption: state.caption,
      compare: state.compare,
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
      const dur = Math.max(1.0, state.duration || 6.0);
      const startSec = Math.max(0, parseFloat(el('ann-start-t')?.value) || 0.9);
      const endSec = Math.max(startSec + 0.2, parseFloat(el('ann-end-t')?.value) || Math.min(dur, startSec + 2.4));
      const startT = Math.max(0, Math.min(0.95, startSec / dur));
      const endT = Math.max(startT + 0.05, Math.min(1.0, endSec / dur));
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
  const projectSearchEl = el('project-search');
  const clearProjectSearchBtn = el('btn-clear-project-search');
  const projectCountEl = el('project-count');
  const projectTagFiltersEl = el('project-tag-filters');
  const projectListEl = el('project-list');
  const projectTagsEditorEl = el('project-tags-editor');
  const projectActiveTagsEl = el('project-active-tags');
  const projectTagInputEl = el('project-tag-input');
  const addProjectTagBtn = el('btn-add-project-tag');
  const projModeFilterBtns = Array.from(document.querySelectorAll('[data-proj-mode]'));
  let allProjects = [];
  let projectSearchQuery = '';
  let projectModeFilter = 'all';
  let projectTagFilter = '';
  let activeProjectTags = [];
  const backendControls = [
    el('btn-refresh-projects'), el('project-search'), el('backend-upload'), el('backend-project-name'),
    el('btn-create-project'), el('depth-backend'), el('btn-run-depth'), el('btn-save-project'),
  ];
  const selectOverlayEl = el('select-overlay');
  const selectOverlayCtx = selectOverlayEl ? selectOverlayEl.getContext('2d') : null;
  const selToolBtns = Array.from(document.querySelectorAll('#segment-fieldset [data-tool]'));
  const depthToolBtns = Array.from(document.querySelectorAll('#depth-fieldset [data-tool]'));
  const isDepthPaintTool = (tool) => (
    tool === 'depth_near'
    || tool === 'depth_far'
    || tool === 'depth_flatten'
    || tool === 'depth_smooth'
    || tool === 'depth_pick'
  );
  const maskCandidatesEl = el('mask-candidates');
  let backendOnline = false;
  let aiJobRunning = false;
  let batchRunning = false;
  let hardwareProfileInfo = null;
  let selectMode = false;
  let maskTintColor = 'green'; // Markierungsfarbe für die Masken-Vorschau ('green' | 'magenta')
  let maskViewMode = 'both'; // Ansicht der Masken-Vorschau ('both' | 'fill' | 'contour')
  const selState = {
    activeLayer: 'fg',          // 'fg' (Vordergrund) | 'mid' (optionaler Mittelgrund, 13.1)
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
    brushStroke: null,          // { mode: 'add'|'erase'|'near'|'far', radius, strength?, points: [[x, y], ...] }
    brushHoverPx: null,         // [cx, cy] in Overlay-CSS-Pixeln für Pinsel-Vorschaukreis
    depthBrushRadius: 48,
    depthBrushStrength: 0.18,
    depthOverlayOpacity: 0.55,
    depthTargetValue: 0.5,
    depthCanUndo: false,
    depthHasOrig: false,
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

  function getActiveLayer() {
    return selState.activeLayer === 'mid' ? 'mid' : 'fg';
  }

  function setActiveLayer(layer) {
    const next = layer === 'mid' ? 'mid' : 'fg';
    const changed = selState.activeLayer !== next;
    selState.activeLayer = next;
    if (changed) {
      selState.points = [];
      selState.box = null;
      selState.dragStart = null;
      selState.dragCurrent = null;
      selState.lastScores = [];
      resetMaskMorphUi();
    }
    const tex = next === 'mid' ? midMaskTex : maskTex;
    selState.maskTintCanvas = (tex && tex.image) ? buildMaskTintCanvas(tex.image) : null;
    selState.maskDistMap = null;
    selState.maskSdf = null;
    selState.liveMorphCanvas = null;
    selState.inpaintPreviewCanvas = null;
    selState.inpaintPreviewKey = '';
    renderMaskCandidates();
    updateSegmentControls();
    if (selectMode) drawSelectOverlay();
  }

  function updateSegmentControls() {
    const canInteract = backendOnline && !!activeProjectId && !aiJobRunning && !isExporting;
    const hasPrompt = selState.points.length > 0 || !!selState.box;
    const hasMask = !!(state.assets && state.assets.mask) || !!maskTex;
    const hasMidMask = !!(state.assets && state.assets.mask_mid) || !!midMaskTex;
    const hasMidClean = !!(state.assets && state.assets.mid_clean) || !!midCleanTex;
    const activeLayer = getActiveLayer();
    const activeHasMask = activeLayer === 'mid' ? hasMidMask : hasMask;
    const hasDepth = !!(state.assets && state.assets.depth) || !!depthTex;
    const depthPaintMode = selectMode && isDepthPaintTool(selState.tool);

    const depthBtn = el('btn-run-depth');
    if (depthBtn) depthBtn.disabled = !backendOnline || aiJobRunning || isExporting;
    const depthPaintBtn = el('btn-depth-paint');
    if (depthPaintBtn) {
      depthPaintBtn.disabled = !(canInteract && hasDepth);
      depthPaintBtn.textContent = depthPaintMode ? 'Tiefen-Pinsel schließen' : 'Tiefenkarte korrigieren (Pinsel)';
      depthPaintBtn.classList.toggle('is-active', depthPaintMode);
    }
    const depthPaintControls = el('depth-paint-controls');
    if (depthPaintControls) depthPaintControls.hidden = !depthPaintMode;
    for (const btn of depthToolBtns) {
      btn.disabled = !(canInteract && hasDepth);
      btn.classList.toggle('is-active', btn.dataset.tool === selState.tool);
    }
    const depthUndoBtn = el('btn-depth-undo');
    if (depthUndoBtn) depthUndoBtn.disabled = !(canInteract && hasDepth && selState.depthCanUndo);
    const depthResetBtn = el('btn-depth-reset');
    if (depthResetBtn) depthResetBtn.disabled = !(canInteract && hasDepth && selState.depthHasOrig);
    const depthFilterBtn = el('btn-depth-filter');
    if (depthFilterBtn) depthFilterBtn.disabled = !(canInteract && hasDepth);
    const flattenRow = el('depth-flatten-row');
    if (flattenRow) flattenRow.hidden = !(depthPaintMode && (selState.tool === 'depth_flatten' || selState.tool === 'depth_pick'));
    const targetValEl = el('depth-target-val');
    if (targetValEl) targetValEl.textContent = `${Math.round((selState.depthTargetValue || 0) * 100)} %`;
    const upscaleBtn = el('btn-upscale-stage');
    if (upscaleBtn) upscaleBtn.disabled = !canInteract;
    const autoSegBtn = el('btn-auto-segment');
    if (autoSegBtn) autoSegBtn.disabled = !canInteract;
    const doneInpBtn = el('btn-select-done-inpaint');
    if (doneInpBtn) {
      doneInpBtn.disabled = !(canInteract && hasMask);
      doneInpBtn.classList.toggle('hidden', depthPaintMode);
    }

    const toggleBtn = el('btn-toggle-select');
    if (toggleBtn) {
      const fgSelActive = selectMode && !depthPaintMode && activeLayer === 'fg';
      toggleBtn.disabled = !canInteract;
      toggleBtn.textContent = fgSelActive ? 'Auswahl-Modus schließen' : '1. Auswahl-Modus öffnen';
      toggleBtn.classList.toggle('is-active', fgSelActive);
    }
    const midSelBtn = el('btn-mid-select');
    if (midSelBtn) {
      const midSelActive = selectMode && !depthPaintMode && activeLayer === 'mid';
      midSelBtn.disabled = !(canInteract && hasMask);
      midSelBtn.textContent = midSelActive ? 'Mittelgrund schließen' : 'Mittelgrund auswählen';
      midSelBtn.classList.toggle('is-active', midSelActive);
    }
    const midDelBtn = el('btn-mid-delete');
    if (midDelBtn) {
      const hasMidCands = !!((state.assets && state.assets.mask_mid_candidates) || []).length;
      midDelBtn.disabled = !(canInteract && (hasMidMask || hasMidClean || hasMidCands));
    }
    const midStatusEl = el('mid-layer-status');
    if (midStatusEl) {
      if (!hasMask) {
        midStatusEl.textContent = 'Zuerst oben das Hauptmotiv (Vordergrund) freistellen.';
      } else if (hasMidMask && hasMidClean && !bgDirty) {
        midStatusEl.textContent = '3-Ebenen-Parallax aktiv (Vorder-, Mittel- & Hintergrund).';
      } else if (hasMidMask) {
        midStatusEl.textContent = 'Mittelgrund markiert – jetzt „3. Hintergrund auffüllen“ starten.';
      } else {
        midStatusEl.textContent = 'Noch kein Mittelgrund freigestellt.';
      }
    }
    const midCandEl = el('mid-mask-candidates');
    if (midCandEl) {
      for (const btn of midCandEl.querySelectorAll('button')) {
        btn.disabled = !canInteract;
      }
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
    if (invertBtn) invertBtn.disabled = !(canInteract && activeHasMask);
    const brushControls = el('brush-controls');
    if (brushControls) {
      brushControls.hidden = !(selectMode && (selState.tool === 'brush_add' || selState.tool === 'brush_erase'));
    }
    const zoomResetBtn = el('btn-sel-zoom-reset');
    if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round((selState.zoom || 1) * 100)} %`;
    // Morph-Slider nur bei aktiver Maske und Interaktion freischalten.
    const morphSlider = el('mask-morph');
    if (morphSlider) morphSlider.disabled = !(canInteract && activeHasMask);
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
      if (isDepthPaintTool(selState.tool)) {
        floatUndoBtn.disabled = !(hasInteract && selState.depthCanUndo);
      } else if (selState.tool === 'vector') {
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
    if (maskCandidatesEl) {
      maskCandidatesEl.innerHTML = '';
      const cands = (state.assets && Array.isArray(state.assets.mask_candidates))
        ? state.assets.mask_candidates
        : [];
      const selected = state.assets ? state.assets.mask_selected : null;
      cands.forEach((filename, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const sc = getActiveLayer() === 'fg' ? selState.lastScores[idx] : undefined;
        btn.textContent = `Vorschlag ${idx + 1}`;
        btn.title = (typeof sc === 'number')
          ? `Vorschlag ${idx + 1} – Bewertung: ${sc.toFixed(2)} (${filename})`
          : filename;
        btn.classList.toggle('is-active', filename === selected);
        btn.addEventListener('click', () => selectMaskCandidate(idx, filename, 'fg'));
        maskCandidatesEl.appendChild(btn);
      });
    }
    const midCandEl = el('mid-mask-candidates');
    if (midCandEl) {
      midCandEl.innerHTML = '';
      const midCands = (state.assets && Array.isArray(state.assets.mask_mid_candidates))
        ? state.assets.mask_mid_candidates
        : [];
      const midSelected = state.assets ? state.assets.mask_mid_selected : null;
      midCands.forEach((filename, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const sc = getActiveLayer() === 'mid' ? selState.lastScores[idx] : undefined;
        btn.textContent = `Vorschlag ${idx + 1}`;
        btn.title = (typeof sc === 'number')
          ? `Mittelgrund-Vorschlag ${idx + 1} – Bewertung: ${sc.toFixed(2)} (${filename})`
          : filename;
        btn.classList.toggle('is-active', filename === midSelected);
        btn.addEventListener('click', () => selectMaskCandidate(idx, filename, 'mid'));
        midCandEl.appendChild(btn);
      });
    }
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
    const depthPaintMode = isDepthPaintTool(selState.tool);

    if (depthPaintMode) {
      // Halbtransparente Tiefenkarten-Vorschau über dem Arbeitsbild (hell = nah, dunkel = fern)
      if (depthTex && depthTex.image && (selState.depthOverlayOpacity || 0) > 0.005) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, selState.depthOverlayOpacity));
        ctx.drawImage(depthTex.image, dx, dy, dw, dh);
        ctx.restore();
      }
    } else {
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
    }

    // Live-Vorschau für Pinsel-/Radiergummi- oder Tiefen-Pinsel-Strich + Pinselkreis am Cursor
    if (selState.brushStroke && selState.brushStroke.points.length > 0) {
      const st = selState.brushStroke;
      const strokeW = Math.max(2, st.radius * 2 * (dw / iw));
      ctx.save();
      if (st.mode === 'near') {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.52)';
      } else if (st.mode === 'far') {
        ctx.strokeStyle = 'rgba(59, 130, 246, 0.52)';
      } else {
        ctx.strokeStyle = st.mode === 'add' ? 'rgba(34, 197, 94, 0.72)' : 'rgba(239, 68, 68, 0.72)';
      }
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
    } else if (depthPaintMode && selState.brushHoverPx) {
      const rCss = Math.max(3, (selState.depthBrushRadius || 48) * (dw / iw));
      const colorMap = {
        depth_near: '#fbbf24',
        depth_far: '#60a5fa',
        depth_flatten: '#34d399',
        depth_smooth: '#c084fc',
        depth_pick: '#f8fafc',
      };
      const color = colorMap[selState.tool] || '#fbbf24';
      ctx.save();
      ctx.strokeStyle = color;
      if (selState.tool === 'depth_pick') {
        const [hx, hy] = selState.brushHoverPx;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(hx - 10, hy); ctx.lineTo(hx + 10, hy);
        ctx.moveTo(hx, hy - 10); ctx.lineTo(hx, hy + 10);
        ctx.stroke();
      } else {
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(selState.brushHoverPx[0], selState.brushHoverPx[1], rCss, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(selState.brushHoverPx[0], selState.brushHoverPx[1], Math.max(2, rCss * 0.55), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const boxTxt = selState.box ? ' · Box' : '';
    const layerPrefix = getActiveLayer() === 'mid' ? '[Mittelgrund] ' : '';
    const depthToolLabel = selState.tool === 'depth_near'
      ? '▲ Näher (heller)'
      : selState.tool === 'depth_far'
        ? '▼ Weiter (dunkler)'
        : selState.tool === 'depth_flatten'
          ? `═ Ebnen (Ziel ${Math.round((selState.depthTargetValue || 0) * 100)} % · Alt+Klick: Pipette)`
          : selState.tool === 'depth_smooth'
            ? '≈ Glätten (Stufen weichzeichnen)'
            : '💧 Pipette: Tiefenwert anklicken';
    const mainTxt = depthPaintMode
      ? `Tiefen-Pinsel: ${depthToolLabel}`
      : (selState.tool === 'vector'
        ? vectorPaths.getHintText()
        : `${layerPrefix}Rahmen locker bis zur Boden-/Wasserkante ziehen · ${selState.points.length} Pkt.${boxTxt}`);
    const hintTxt = depthPaintMode
      ? ' · Mausrad: Zoom · Schließen für 3D-Vorschau'
      : (selState.tool === 'vector'
        ? '' // getHintText() enthält den Rechtsklick-Hinweis bereits
        : ' · Korrektur: +/− oder Rechtsklick');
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
    selState.depthCanUndo = false;
    selState.depthHasOrig = false;
    if (isDepthPaintTool(selState.tool)) selState.tool = 'box';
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
    const layer = (opts && opts.layer === 'mid') ? 'mid' : getActiveLayer();
    const isMid = layer === 'mid';
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus(isMid ? 'Mittelgrund wird freigestellt …' : 'Motiv wird freigestellt …', 'busy');
    try {
      const res = await withBusyButton(el('btn-run-segment'), isMid ? 'Stelle Mittelgrund frei …' : 'Stelle Motiv frei …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/segment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            layer,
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
      } else if (isMid) {
        state.assets.mask_mid = res.mask_asset || 'mask_mid.png';
      } else {
        state.assets.mask = res.mask_asset || 'mask.png';
      }
      const maskFile = isMid ? (state.assets.mask_mid || 'mask_mid.png') : (state.assets.mask || 'mask.png');
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, maskFile));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      if (isMid) {
        setMidMaskTexture(newMaskTex);
      } else {
        setMaskTexture(newMaskTex);
      }
      // Neue Maske passt nicht mehr zum alten Hintergrund
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      renderMaskCandidates();
      drawSelectOverlay();
      const pct = typeof res.mask_ratio === 'number' ? (res.mask_ratio * 100).toFixed(1) : '?';
      const idx = typeof res.selected_index === 'number' ? res.selected_index + 1 : 1;
      const lbl = isMid ? 'Mittelgrund' : 'Motiv';
      setActionStatus(`${lbl} freigestellt (${pct} % abgedeckt, Vorschlag ${idx}). Danach „Hintergrund auffüllen“ starten. (${timeStampHHMM()})`, 'ok');
      showToast(`${lbl} wurde freigestellt.`, 'ok');
      flashButtonSuccess(el('btn-run-segment'), '✓ Freigestellt');
    } catch (err) {
      setActionStatus('Motiv konnte nicht freigestellt werden: ' + err.message, 'error');
      showToast('Motiv konnte nicht freigestellt werden: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function selectMaskCandidate(idx, filename, layerOpt) {
    if (!activeProjectId || aiJobRunning) return;
    const layer = layerOpt === 'mid' ? 'mid' : (layerOpt === 'fg' ? 'fg' : getActiveLayer());
    const isMid = layer === 'mid';
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus(`Übernehme Vorschlag ${idx + 1} …`, 'busy');
    try {
      const candContainer = isMid ? el('mid-mask-candidates') : maskCandidatesEl;
      const candBtn = candContainer ? candContainer.querySelectorAll('button')[idx] : null;
      const res = await withBusyButton(candBtn, 'Wechsle …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/select`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename, layer }),
        })
      );
      if (activeProjectId !== pid) return;
      const maskFile = res.mask_asset || (isMid ? 'mask_mid.png' : 'mask.png');
      if (isMid) {
        state.assets.mask_mid = maskFile;
        state.assets.mask_mid_selected = res.mask_selected || filename;
        bgDirty = !!bgCleanTex;
      } else {
        state.assets.mask = maskFile;
        state.assets.mask_selected = res.mask_selected || filename;
        const activeMaskKey = state.assets.mask_selected || state.assets.mask;
        bgDirty = !!bgCleanTex && activeMaskKey !== lastInpaintedMask;
      }
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, maskFile));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      if (isMid) {
        setMidMaskTexture(newMaskTex);
      } else {
        setMaskTexture(newMaskTex);
      }
      if (getActiveLayer() === layer) {
        selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      }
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
    const layer = getActiveLayer();
    const isMid = layer === 'mid';
    try {
      await apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/morph`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta_px: deltaPx, layer }),
      });
      if (activeProjectId !== pid) return;
      const maskFile = isMid ? (state.assets.mask_mid || 'mask_mid.png') : (state.assets.mask || 'mask.png');
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, maskFile));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      if (isMid) {
        setMidMaskTexture(newMaskTex);
      } else {
        setMaskTexture(newMaskTex);
      }
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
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
      if (res.mid_clean_asset) {
        state.assets.mid_clean = res.mid_clean_asset;
        const newMidCleanTex = await loadServerTexture(serverFileUrl(pid, state.assets.mid_clean));
        if (activeProjectId !== pid) { newMidCleanTex.dispose(); return; }
        setMidCleanTexture(newMidCleanTex);
      } else {
        delete state.assets.mid_clean;
        setMidCleanTexture(null);
      }
      setSelectMode(false);
      const px = typeof res.inpainted_pixels === 'number' ? res.inpainted_pixels : '?';
      const backendLabel = res.backend_used ? ` · ${res.backend_used}` : '';
      const layerLabel = res.cascaded ? ' (3 Ebenen: Vorder-, Mittel- & Hintergrund)' : '';
      console.debug(`[inpaint] quality=${quality}, backend=${res.backend_used}, cascaded=${!!res.cascaded}, dilate=${dilate}, feather=${feather}, pixels=${px}`);
      setActionStatus(`Hintergrund ist bereit${layerLabel} (${timeStampHHMM()}${backendLabel}).`, 'ok');
      showToast(`Hintergrund wurde gefüllt${layerLabel} (${res.backend_used || 'Standard'}).`, 'ok');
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
      setMidCleanTexture(null);
      setBgCleanTexture(null);
      lastInpaintedMask = null;
      bgDirty = false;
      if (state.assets) {
        state.assets.mask = null;
        state.assets.mask_candidates = [];
        state.assets.mask_selected = null;
        state.assets.bg_clean = null;
        state.assets.mid_clean = null;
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

  async function deleteMidMaskFromServer() {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Mittelgrund-Ebene wird entfernt …', 'busy');
    try {
      await withBusyButton(el('btn-mid-delete'), 'Entferne …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/mask?layer=mid`, { method: 'DELETE' })
      );
      if (activeProjectId !== pid) return;
      setMidMaskTexture(null);
      setMidCleanTexture(null);
      if (state.assets) {
        state.assets.mask_mid = null;
        state.assets.mask_mid_candidates = [];
        state.assets.mask_mid_selected = null;
        state.assets.mid_clean = null;
      }
      if (bgCleanTex) bgDirty = true;
      if (getActiveLayer() === 'mid') setActiveLayer('fg');
      renderMaskCandidates();
      updateSegmentControls();
      setActionStatus(`Mittelgrund entfernt. Bei Bedarf Hintergrund neu auffüllen. (${timeStampHHMM()})`, 'ok');
      showToast('Mittelgrund-Ebene entfernt.', 'ok');
    } catch (err) {
      setActionStatus('Mittelgrund konnte nicht entfernt werden: ' + err.message, 'error');
      showToast('Mittelgrund konnte nicht entfernt werden: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function commitBrushStroke(stroke) {
    if (!activeProjectId || aiJobRunning || !stroke || !stroke.points.length) return;
    const layer = getActiveLayer();
    const isMid = layer === 'mid';
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    try {
      await apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/paint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strokes: [stroke], layer }),
      });
      if (activeProjectId !== pid) return;
      const maskFile = isMid ? 'mask_mid.png' : 'mask.png';
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, maskFile));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      if (isMid) {
        setMidMaskTexture(newMaskTex);
        state.assets.mask_mid = 'mask_mid.png';
        delete state.assets.mask_mid_selected;
      } else {
        setMaskTexture(newMaskTex);
        state.assets.mask = 'mask.png';
        delete state.assets.mask_selected;
      }
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      resetMaskMorphUi();
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
      drawSelectOverlay();
    } catch (err) {
      setActionStatus('Pinsel-Korrektur fehlgeschlagen: ' + err.message, 'error');
      showToast('Pinsel-Korrektur fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function commitDepthStroke(stroke) {
    if (!activeProjectId || aiJobRunning || !stroke || !stroke.points.length) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    try {
      const res = await apiJson(`/api/projects/${encodeURIComponent(pid)}/depth/paint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strokes: [stroke] }),
      });
      if (activeProjectId !== pid) return;
      const depthAsset = (res && res.depth) || 'depth_16bit.png';
      const newDepthTex = await loadServerTexture(serverFileUrl(pid, depthAsset));
      if (activeProjectId !== pid) { newDepthTex.dispose(); return; }
      setTextures(null, newDepthTex, 1, 1);
      state.assets.depth = depthAsset;
      selState.depthCanUndo = !!(res && res.can_undo);
      selState.depthHasOrig = !!(res && res.has_orig);
      drawSelectOverlay();
    } catch (err) {
      setActionStatus('Tiefen-Pinsel fehlgeschlagen: ' + err.message, 'error');
      showToast('Tiefen-Pinsel fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function undoDepthPaint(reset = false) {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    try {
      const res = await apiJson(`/api/projects/${encodeURIComponent(pid)}/depth/undo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset: !!reset }),
      });
      if (activeProjectId !== pid) return;
      const depthAsset = (res && res.depth) || 'depth_16bit.png';
      const newDepthTex = await loadServerTexture(serverFileUrl(pid, depthAsset));
      if (activeProjectId !== pid) { newDepthTex.dispose(); return; }
      setTextures(null, newDepthTex, 1, 1);
      state.assets.depth = depthAsset;
      selState.depthCanUndo = !!(res && res.can_undo);
      selState.depthHasOrig = !!(res && res.has_orig);
      drawSelectOverlay();
      const msg = reset ? 'Original-Tiefenkarte wiederhergestellt.' : 'Letzter Tiefen-Strich rückgängig gemacht.';
      setActionStatus(msg, 'ok');
      showToast(msg, 'ok', 2000);
    } catch (err) {
      setActionStatus('Tiefen-Rückgängig fehlgeschlagen: ' + err.message, 'error');
      showToast('Tiefen-Rückgängig fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  function sampleDepthAtWorkPx(pt) {
    if (!pt || !depthTex || !depthTex.image || !selState.drawRect) return null;
    const dImg = depthTex.image;
    const dw = dImg.naturalWidth || dImg.width || 0;
    const dh = dImg.naturalHeight || dImg.height || 0;
    const iw = selState.drawRect.iw || dw;
    const ih = selState.drawRect.ih || dh;
    if (dw <= 0 || dh <= 0 || iw <= 0 || ih <= 0) return null;
    const dx = Math.max(0, Math.min(dw - 1, Math.round((pt[0] / iw) * dw)));
    const dy = Math.max(0, Math.min(dh - 1, Math.round((pt[1] / ih) * dh)));
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const cctx = c.getContext('2d', { willReadFrequently: true });
    cctx.drawImage(dImg, dx, dy, 1, 1, 0, 0, 1, 1);
    const px = cctx.getImageData(0, 0, 1, 1).data;
    return Math.max(0, Math.min(1, px[0] / 255.0));
  }

  async function applyDepthBilateralFilter() {
    if (!activeProjectId || aiJobRunning) return;
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Tiefenkarte wird kanten-erhaltend geglättet …', 'busy');
    try {
      const res = await withBusyButton(el('btn-depth-filter'), 'Glätte …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/depth/filter`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ diameter: 9, sigma_color: 0.08, sigma_space: 12.0 }),
        })
      );
      if (activeProjectId !== pid) return;
      const depthAsset = (res && res.depth) || 'depth_16bit.png';
      const newDepthTex = await loadServerTexture(serverFileUrl(pid, depthAsset));
      if (activeProjectId !== pid) { newDepthTex.dispose(); return; }
      setTextures(null, newDepthTex, 1, 1);
      state.assets.depth = depthAsset;
      selState.depthCanUndo = !!(res && res.can_undo);
      selState.depthHasOrig = !!(res && res.has_orig);
      if (selectMode) drawSelectOverlay();
      setActionStatus(`Tiefenkarte kanten-erhaltend geglättet (${timeStampHHMM()}).`, 'ok');
      showToast('Tiefenkarte geglättet (Kanten erhalten).', 'ok', 2200);
    } catch (err) {
      setActionStatus('Tiefen-Filter fehlgeschlagen: ' + err.message, 'error');
      showToast('Tiefen-Filter fehlgeschlagen: ' + err.message, 'error');
    } finally {
      aiJobRunning = false;
      updateSegmentControls();
    }
  }

  async function invertMaskOnServer() {
    if (!activeProjectId || aiJobRunning) return;
    const layer = getActiveLayer();
    const isMid = layer === 'mid';
    const pid = activeProjectId;
    aiJobRunning = true;
    updateSegmentControls();
    setActionStatus('Auswahl wird umgekehrt …', 'busy');
    try {
      await withBusyButton(el('btn-invert-mask'), 'Kehre um …', () =>
        apiJson(`/api/projects/${encodeURIComponent(pid)}/mask/invert`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ layer }),
        })
      );
      if (activeProjectId !== pid) return;
      const maskFile = isMid ? 'mask_mid.png' : 'mask.png';
      const newMaskTex = await loadServerTexture(serverFileUrl(pid, maskFile));
      if (activeProjectId !== pid) { newMaskTex.dispose(); return; }
      if (isMid) {
        setMidMaskTexture(newMaskTex);
        state.assets.mask_mid = 'mask_mid.png';
        delete state.assets.mask_mid_selected;
      } else {
        setMaskTexture(newMaskTex);
        state.assets.mask = 'mask.png';
        delete state.assets.mask_selected;
      }
      selState.maskTintCanvas = buildMaskTintCanvas(newMaskTex.image);
      resetMaskMorphUi();
      lastInpaintedMask = null;
      if (bgCleanTex) bgDirty = true;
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

  // ---------- Globales Rückgängig / Wiederholen & Auf Anfang zurücksetzen ----------
  const HISTORY_MAX = 35;
  let historyStack = [];
  let historyIndex = -1;
  let savedStateSnapshot = null;
  let isApplyingHistory = false;
  let historyDebounceTimer = null;

  function captureStateSnapshot() {
    return JSON.stringify({
      mode: state.mode,
      duration: state.duration,
      loop: state.loop,
      cutout: state.cutout,
      effects: state.effects,
      keyframes: state.keyframes,
      handwriting: state.handwriting,
      annotations: state.annotations,
      paperFold: state.paperFold,
      caption: state.caption,
      compare: state.compare,
    });
  }

  function buildDefaultSettingsSnapshot() {
    return JSON.stringify({
      mode: state.mode,
      duration: 6.0,
      loop: true,
      cutout: { enabled: true, x: 0.635, y: 0.61, w: 0.27, h: 0.26, lift: 0.055 },
      effects: {
        highlightEnabled: true,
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
        lookPreset: 'original',
        atmosphereEnabled: false,
        atmosphereAmount: 0.45,
      },
      keyframes: {
        start: { pos: [-0.06, 0.01, 1.54], target: [0.0, 0.0, 0.0], fov: 34 },
        end: { pos: [0.06, -0.01, 1.40], target: [0.0, 0.0, 0.0], fov: 33 },
        mid: null,
        midHold: 0.15,
        easing: 'ease_in_out',
      },
      handwriting: {
        enabled: false, sensitivity: 0.5, softness: 0.025, endHoldSec: 1.5,
        zoomOutEnd: true, angle: 15, followCam: true, useCutoutRoi: false, useMaskOverride: false,
      },
      annotations: [],
      paperFold: { enabled: false, showSeal: true },
      caption: { enabled: false, title: '', subtitle: '', credit: '', position: 'bottom_left', start_t: 0.08, end_t: 0.88 },
      compare: { enabled: false, mode: 'wipe_h', softness: 0.04, reverse: false, divider: true, start_t: 0.08, end_t: 0.92 },
    });
  }

  function updateHistoryButtons() {
    const undoBtn = el('btn-global-undo');
    const redoBtn = el('btn-global-redo');
    const resetBtn = el('btn-global-reset');
    if (undoBtn) undoBtn.disabled = historyIndex <= 0 || isExporting;
    if (redoBtn) redoBtn.disabled = historyIndex < 0 || historyIndex >= historyStack.length - 1 || isExporting;
    if (resetBtn) resetBtn.disabled = isExporting;
  }

  function flushPendingHistory() {
    if (historyDebounceTimer) {
      clearTimeout(historyDebounceTimer);
      historyDebounceTimer = null;
      pushHistorySnapshot();
    }
  }

  function pushHistorySnapshot() {
    if (isApplyingHistory) return;
    const snap = captureStateSnapshot();
    if (historyIndex >= 0 && historyStack[historyIndex] === snap) {
      updateHistoryButtons();
      return;
    }
    if (historyIndex < historyStack.length - 1) {
      historyStack = historyStack.slice(0, historyIndex + 1);
    }
    historyStack.push(snap);
    if (historyStack.length > HISTORY_MAX) {
      historyStack.shift();
    }
    historyIndex = historyStack.length - 1;
    updateHistoryButtons();
  }

  function scheduleHistorySnapshot() {
    if (isApplyingHistory) return;
    if (historyDebounceTimer) clearTimeout(historyDebounceTimer);
    historyDebounceTimer = setTimeout(() => {
      historyDebounceTimer = null;
      pushHistorySnapshot();
    }, 220);
  }

  function resetHistoryToCurrent() {
    if (historyDebounceTimer) {
      clearTimeout(historyDebounceTimer);
      historyDebounceTimer = null;
    }
    const snap = captureStateSnapshot();
    historyStack = [snap];
    historyIndex = 0;
    savedStateSnapshot = snap;
    updateHistoryButtons();
  }

  function markHistorySaved() {
    flushPendingHistory();
    savedStateSnapshot = captureStateSnapshot();
    updateHistoryButtons();
  }

  function applyStateSnapshot(snapStr) {
    if (!snapStr) return;
    let snap;
    try { snap = JSON.parse(snapStr); } catch (_) { return; }
    isApplyingHistory = true;
    try {
      if (snap.mode) state.mode = snap.mode;
      if (typeof snap.duration === 'number') state.duration = snap.duration;
      if (typeof snap.loop === 'boolean') state.loop = snap.loop;
      if (snap.cutout) Object.assign(state.cutout, snap.cutout);
      if (snap.effects) Object.assign(state.effects, snap.effects);
      if (snap.keyframes) {
        state.keyframes.start = snap.keyframes.start;
        state.keyframes.end = snap.keyframes.end;
        state.keyframes.mid = snap.keyframes.mid || null;
        state.keyframes.midHold = typeof snap.keyframes.midHold === 'number' ? snap.keyframes.midHold : 0.15;
        state.keyframes.easing = snap.keyframes.easing || 'ease_in_out';
      }
      if (snap.handwriting) Object.assign(state.handwriting, snap.handwriting);
      if (Array.isArray(snap.annotations)) state.annotations = snap.annotations;
      if (snap.paperFold) Object.assign(state.paperFold, snap.paperFold);
      if (snap.caption) Object.assign(state.caption, snap.caption);
      if (snap.compare) Object.assign(state.compare, snap.compare);
      captionVersion++;
      annotationsVersion++;
      syncUiFromState();
      updateModeLine();
      rebuildCutoutMeshes();
      renderAtProgress(state.progress);
      projectDirty = !!activeProjectId && (savedStateSnapshot !== null && snapStr !== savedStateSnapshot);
      updateDirtyUi();
      updateHistoryButtons();
    } finally {
      isApplyingHistory = false;
    }
  }

  function undoGlobalState() {
    flushPendingHistory();
    if (historyIndex <= 0) return;
    historyIndex--;
    applyStateSnapshot(historyStack[historyIndex]);
    setActionStatus(`Rückgängig (${historyIndex + 1}/${historyStack.length}).`, 'info');
  }

  function redoGlobalState() {
    flushPendingHistory();
    if (historyIndex < 0 || historyIndex >= historyStack.length - 1) return;
    historyIndex++;
    applyStateSnapshot(historyStack[historyIndex]);
    setActionStatus(`Wiederholt (${historyIndex + 1}/${historyStack.length}).`, 'info');
  }

  function resetProjectSettingsToStart() {
    flushPendingHistory();
    const cur = captureStateSnapshot();
    const restoredSaved = !!(savedStateSnapshot && savedStateSnapshot !== cur);
    const target = restoredSaved ? savedStateSnapshot : buildDefaultSettingsSnapshot();
    if (target === cur) {
      showToast('Einstellungen sind bereits im Ausgangszustand.', 'info', 2000);
      return;
    }
    applyStateSnapshot(target);
    pushHistorySnapshot();
    const msg = restoredSaved
      ? 'Auf letzten gespeicherten Stand zurückgesetzt (mit ↶ wiederherstellbar).'
      : 'Kamera, Look & Effekte auf Standard zurückgesetzt (Bild, Tiefe & Masken bleiben erhalten).';
    setActionStatus(msg, 'ok');
    showToast(msg, 'ok', 3200);
  }

  (function initHistoryButtons() {
    const undoBtn = el('btn-global-undo');
    const redoBtn = el('btn-global-redo');
    const resetBtn = el('btn-global-reset');
    if (undoBtn) undoBtn.addEventListener('click', undoGlobalState);
    if (redoBtn) redoBtn.addEventListener('click', redoGlobalState);
    if (resetBtn) {
      let armTimer = null;
      resetBtn.addEventListener('click', () => {
        if (resetBtn.dataset.armed !== '1') {
          resetBtn.dataset.armed = '1';
          resetBtn.textContent = '↺?';
          resetBtn.classList.add('is-armed');
          showToast('Nochmal klicken zum Zurücksetzen (mit ↶ rückgängig machbar).', 'info', 2600);
          if (armTimer) clearTimeout(armTimer);
          armTimer = setTimeout(() => {
            resetBtn.dataset.armed = '';
            resetBtn.textContent = '↺';
            resetBtn.classList.remove('is-armed');
          }, 3500);
          return;
        }
        if (armTimer) clearTimeout(armTimer);
        resetBtn.dataset.armed = '';
        resetBtn.textContent = '↺';
        resetBtn.classList.remove('is-armed');
        resetProjectSettingsToStart();
      });
    }
    resetHistoryToCurrent();
  })();

  // ---------- Kompakte visuelle Mini-Timeline unter der Bühne (15.2) ----------
  let mtPlayheadEl = null;
  let mtDrag = null; // { kind: 'caption'|'compare', edge: 'start'|'end' }

  function updateMiniTimelinePlayhead(progress) {
    if (mtPlayheadEl) {
      const pct = Math.max(0, Math.min(1, progress || 0)) * 100;
      mtPlayheadEl.style.left = `${pct.toFixed(2)}%`;
    }
  }

  function renderMiniTimeline() {
    const bar = el('mini-timeline');
    if (!bar) return;
    bar.textContent = '';
    const dur = Math.max(0.5, state.duration || 6.0);

    // 1) Start-/End-Halt (Hold)
    const hs = Math.max(0, Math.min(dur * 0.48, Number(state.effects.holdStartSec) || 0));
    const he = Math.max(0, Math.min(dur * 0.48, Number(state.effects.holdEndSec) || 0));
    if (hs > 0.01) {
      const s = document.createElement('div');
      s.className = 'mt-seg mt-seg-hold';
      s.style.left = '0%';
      s.style.width = `${(hs / dur * 100).toFixed(2)}%`;
      s.title = `Start-Halt: ${hs.toFixed(1)} s`;
      bar.appendChild(s);
    }
    if (he > 0.01) {
      const s = document.createElement('div');
      s.className = 'mt-seg mt-seg-hold';
      s.style.right = '0%';
      s.style.width = `${(he / dur * 100).toFixed(2)}%`;
      s.title = `End-Halt: ${he.toFixed(1)} s`;
      bar.appendChild(s);
    }

    // 2) Fade-in / Fade-out
    const fi = Math.max(0, Math.min(dur * 0.45, Number(state.effects.fadeInSec) || 0));
    const fo = Math.max(0, Math.min(dur * 0.45, Number(state.effects.fadeOutSec) || 0));
    if (fi > 0.01) {
      const s = document.createElement('div');
      s.className = 'mt-seg mt-seg-fade-in';
      s.style.left = '0%';
      s.style.width = `${(fi / dur * 100).toFixed(2)}%`;
      bar.appendChild(s);
    }
    if (fo > 0.01) {
      const s = document.createElement('div');
      s.className = 'mt-seg mt-seg-fade-out';
      s.style.right = '0%';
      s.style.width = `${(fo / dur * 100).toFixed(2)}%`;
      bar.appendChild(s);
    }

    // 3) Bauchbinde (grüner Balken mit ziehbaren Start-/End-Handles)
    if (hasCaptionText(state.caption)) {
      const st = Math.max(0, Math.min(0.98, Number(state.caption.start_t) || 0));
      const en = Math.max(st + 0.02, Math.min(1, Number(state.caption.end_t) || 1));
      const seg = document.createElement('div');
      seg.className = 'mt-seg mt-seg-caption';
      seg.style.left = `${(st * 100).toFixed(2)}%`;
      seg.style.width = `${((en - st) * 100).toFixed(2)}%`;
      seg.title = `Bauchbinde: ${(st * dur).toFixed(1)} s – ${(en * dur).toFixed(1)} s (Ränder ziehen)`;
      bar.appendChild(seg);

      const hL = document.createElement('div');
      hL.className = 'mt-handle';
      hL.style.left = `${(st * 100).toFixed(2)}%`;
      hL.title = 'Bauchbinde Start verschieben';
      hL.addEventListener('pointerdown', (e) => { e.stopPropagation(); mtDrag = { kind: 'caption', edge: 'start' }; try { bar.setPointerCapture(e.pointerId); } catch (_) {} });
      const hR = document.createElement('div');
      hR.className = 'mt-handle';
      hR.style.left = `${(en * 100).toFixed(2)}%`;
      hR.title = 'Bauchbinde Ende verschieben';
      hR.addEventListener('pointerdown', (e) => { e.stopPropagation(); mtDrag = { kind: 'caption', edge: 'end' }; try { bar.setPointerCapture(e.pointerId); } catch (_) {} });
      bar.append(hL, hR);
    }

    // 4) Vorher/Nachher-Vergleich (blauer Balken mit ziehbaren Handles)
    if (state.compare && state.compare.enabled && compareTex) {
      const st = Math.max(0, Math.min(0.98, Number(state.compare.start_t) || 0));
      const en = Math.max(st + 0.02, Math.min(1, Number(state.compare.end_t) || 1));
      const seg = document.createElement('div');
      seg.className = 'mt-seg mt-seg-compare';
      seg.style.left = `${(st * 100).toFixed(2)}%`;
      seg.style.width = `${((en - st) * 100).toFixed(2)}%`;
      seg.title = `Vorher/Nachher-Wipe: ${(st * dur).toFixed(1)} s – ${(en * dur).toFixed(1)} s`;
      bar.appendChild(seg);

      const hL = document.createElement('div');
      hL.className = 'mt-handle';
      hL.style.left = `${(st * 100).toFixed(2)}%`;
      hL.title = 'Wipe Start verschieben';
      hL.addEventListener('pointerdown', (e) => { e.stopPropagation(); mtDrag = { kind: 'compare', edge: 'start' }; try { bar.setPointerCapture(e.pointerId); } catch (_) {} });
      const hR = document.createElement('div');
      hR.className = 'mt-handle';
      hR.style.left = `${(en * 100).toFixed(2)}%`;
      hR.title = 'Wipe Ende verschieben';
      hR.addEventListener('pointerdown', (e) => { e.stopPropagation(); mtDrag = { kind: 'compare', edge: 'end' }; try { bar.setPointerCapture(e.pointerId); } catch (_) {} });
      bar.append(hL, hR);
    }

    // 5) Dokument-Annotationen (orange Balken)
    if (state.mode === 'document' && Array.isArray(state.annotations)) {
      for (const ann of state.annotations) {
        if (!ann) continue;
        const st = Math.max(0, Math.min(0.98, Number(ann.start_t) || 0));
        const en = Math.max(st + 0.02, Math.min(1, Number(ann.end_t) || 1));
        const seg = document.createElement('div');
        seg.className = 'mt-seg mt-seg-ann';
        seg.style.left = `${(st * 100).toFixed(2)}%`;
        seg.style.width = `${((en - st) * 100).toFixed(2)}%`;
        seg.title = `Hervorhebung: ${(st * dur).toFixed(1)} s – ${(en * dur).toFixed(1)} s (Klick springt hin)`;
        seg.addEventListener('click', (e) => {
          e.stopPropagation();
          state.progress = st;
          scrub.value = st.toFixed(3);
          renderAtProgress(st);
        });
        bar.appendChild(seg);
      }
    }

    // 6) Kamera-Zwischenstopp (goldene Raute bei t = 0.5)
    if (state.keyframes && state.keyframes.mid) {
      const dm = document.createElement('div');
      dm.className = 'mt-mid-diamond';
      dm.style.left = '50%';
      dm.title = 'Kamera-Zwischenstopp (50 %) – Klick springt hin';
      dm.addEventListener('click', (e) => {
        e.stopPropagation();
        state.progress = 0.5;
        scrub.value = '0.500';
        renderAtProgress(0.5);
      });
      bar.appendChild(dm);
    }

    // 7) Playhead
    mtPlayheadEl = document.createElement('div');
    mtPlayheadEl.className = 'mt-playhead';
    bar.appendChild(mtPlayheadEl);
    updateMiniTimelinePlayhead(state.progress);
  }

  (function initMiniTimelineEvents() {
    const bar = el('mini-timeline');
    if (!bar) return;
    const xToT = (clientX) => {
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };
    bar.addEventListener('pointerdown', (e) => {
      if (mtDrag) return;
      const t = xToT(e.clientX);
      state.progress = t;
      scrub.value = t.toFixed(3);
      renderAtProgress(t);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!mtDrag) return;
      const t = Math.round(xToT(e.clientX) * 100) / 100;
      if (mtDrag.kind === 'caption') {
        if (mtDrag.edge === 'start') {
          state.caption.start_t = Math.max(0, Math.min((state.caption.end_t || 1) - 0.04, t));
        } else {
          state.caption.end_t = Math.max((state.caption.start_t || 0) + 0.04, Math.min(1, t));
        }
        captionVersion++;
      } else if (mtDrag.kind === 'compare') {
        if (mtDrag.edge === 'start') {
          state.compare.start_t = Math.max(0, Math.min((state.compare.end_t || 1) - 0.04, t));
        } else {
          state.compare.end_t = Math.max((state.compare.start_t || 0) + 0.04, Math.min(1, t));
        }
      }
      renderMiniTimeline();
      renderAtProgress(state.progress);
    });
    const finishDrag = () => {
      if (!mtDrag) return;
      mtDrag = null;
      projectDirty = true;
      updateDirtyUi();
      syncUiFromState();
    };
    bar.addEventListener('pointerup', finishDrag);
    bar.addEventListener('pointercancel', finishDrag);
  })();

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
    if (!isApplyingHistory) {
      scheduleHistorySnapshot();
    }
    updateHistoryButtons();
    renderMiniTimeline();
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
    const canManage = backendOnline && !!activeProjectId && !aiJobRunning && !isExporting && !batchRunning;
    const canImport = backendOnline && !aiJobRunning && !isExporting && !batchRunning;
    const renBtn = el('btn-rename-project');
    const delBtn = el('btn-delete-project');
    const expZipBtn = el('btn-bundle-export');
    const impZipBtn = el('btn-bundle-import');
    if (renBtn) renBtn.disabled = !canManage;
    if (delBtn) delBtn.disabled = !canManage;
    if (expZipBtn) expZipBtn.disabled = !canManage;
    if (impZipBtn) impZipBtn.disabled = !canImport;
    if (!canManage) {
      const renRow = el('rename-project-row');
      const delRow = el('delete-project-row');
      if (renRow) renRow.classList.add('hidden');
      if (delRow) delRow.classList.add('hidden');
    }
    renderActiveProjectTags();
    if (typeof updateBatchButtons === 'function') updateBatchButtons();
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

  function projectModeDisplayLabel(mode) {
    if (mode === 'photo_parallax') return 'Foto-3D';
    if (mode === 'document') return 'Dokument';
    return mode || '';
  }

  function renderProjectTagFilters() {
    if (!projectTagFiltersEl) return;
    const tagMap = new Map(); // lower -> { label, count }
    for (const p of allProjects) {
      const tags = Array.isArray(p.tags) ? p.tags : [];
      for (const t of tags) {
        const key = String(t).toLocaleLowerCase('de');
        if (!key) continue;
        const entry = tagMap.get(key);
        if (entry) entry.count += 1;
        else tagMap.set(key, { label: String(t), count: 1 });
      }
    }
    if (projectTagFilter && !tagMap.has(projectTagFilter.toLocaleLowerCase('de'))) {
      projectTagFilter = '';
    }
    projectTagFiltersEl.innerHTML = '';
    if (tagMap.size === 0) {
      projectTagFiltersEl.classList.add('hidden');
      return;
    }
    projectTagFiltersEl.classList.remove('hidden');
    const sorted = Array.from(tagMap.values()).sort((a, b) =>
      a.label.localeCompare(b.label, 'de', { sensitivity: 'base' })
    );
    for (const item of sorted) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = projectTagFilter && item.label.toLocaleLowerCase('de') === projectTagFilter.toLocaleLowerCase('de');
      btn.className = 'proj-tag-chip' + (isActive ? ' active' : '');
      btn.textContent = `#${item.label} (${item.count})`;
      btn.title = isActive ? 'Tag-Filter aufheben' : `Nach Tag „${item.label}“ filtern`;
      btn.addEventListener('click', () => {
        projectTagFilter = isActive ? '' : item.label;
        renderProjectTagFilters();
        renderProjectList();
      });
      projectTagFiltersEl.appendChild(btn);
    }
  }

  function selectProjectById(projectId) {
    if (!projectId || !backendOnline) return;
    if (projectId === activeProjectId) return;
    if (projectDirty && activeProjectId) {
      if (!confirm('Es gibt ungespeicherte Änderungen. Trotzdem zu einem anderen Projekt wechseln?')) {
        if (projectSelectEl) projectSelectEl.value = activeProjectId;
        return;
      }
    }
    if (projectSelectEl) projectSelectEl.value = projectId;
    loadProjectById(projectId);
  }

  function renderProjectList() {
    if (!projectListEl) return;
    const total = allProjects.length;
    const tokens = projectSearchQuery.trim().toLocaleLowerCase('de').split(/\s+/).filter(Boolean);
    const activeTagKey = projectTagFilter.toLocaleLowerCase('de');

    const filtered = allProjects.filter((p) => {
      if (projectModeFilter !== 'all' && p.mode !== projectModeFilter) return false;
      const tags = Array.isArray(p.tags) ? p.tags : [];
      if (activeTagKey && !tags.some((t) => String(t).toLocaleLowerCase('de') === activeTagKey)) {
        return false;
      }
      if (tokens.length > 0) {
        const haystack = [
          p.name || '',
          p.id || '',
          projectModeDisplayLabel(p.mode),
          tags.join(' '),
        ].join(' ').toLocaleLowerCase('de');
        for (const tok of tokens) {
          if (!haystack.includes(tok)) return false;
        }
      }
      return true;
    });

    if (projectCountEl) {
      const isFiltered = tokens.length > 0 || projectModeFilter !== 'all' || !!activeTagKey;
      projectCountEl.textContent = isFiltered
        ? `${filtered.length} / ${total} ${total === 1 ? 'Projekt' : 'Projekte'}`
        : `${total} ${total === 1 ? 'Projekt' : 'Projekte'}`;
    }

    projectListEl.innerHTML = '';
    if (!backendOnline) {
      const empty = document.createElement('div');
      empty.className = 'proj-empty';
      empty.textContent = 'Offline-Vorschau (kein Server erreichbar)';
      projectListEl.appendChild(empty);
      return;
    }
    if (total === 0) {
      const empty = document.createElement('div');
      empty.className = 'proj-empty';
      empty.textContent = 'Noch keine Projekte – Bild unten ablegen zum Starten.';
      projectListEl.appendChild(empty);
      return;
    }
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'proj-empty';
      empty.textContent = 'Keine Projekte für diesen Filter gefunden.';
      projectListEl.appendChild(empty);
      return;
    }

    for (const p of filtered) {
      const card = document.createElement('button');
      card.type = 'button';
      const isActive = p.id === activeProjectId;
      card.className = 'proj-card' + (isActive ? ' active' : '');
      card.setAttribute('role', 'option');
      card.setAttribute('aria-selected', isActive ? 'true' : 'false');
      card.dataset.projectId = p.id;
      card.title = p.name ? `${p.name} (${p.id})` : p.id;

      if (p.has_thumbnail !== false) {
        const img = document.createElement('img');
        img.className = 'proj-thumb';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        img.src = `/api/projects/${encodeURIComponent(p.id)}/thumbnail`;
        img.addEventListener('error', () => {
          const ph = document.createElement('div');
          ph.className = 'proj-thumb-placeholder';
          ph.textContent = 'Bild';
          img.replaceWith(ph);
        }, { once: true });
        card.appendChild(img);
      } else {
        const ph = document.createElement('div');
        ph.className = 'proj-thumb-placeholder';
        ph.textContent = 'Bild';
        card.appendChild(ph);
      }

      const meta = document.createElement('div');
      meta.className = 'proj-meta';

      const title = document.createElement('div');
      title.className = 'proj-title';
      title.textContent = p.name || p.id;
      meta.appendChild(title);

      const sub = document.createElement('div');
      sub.className = 'proj-sub';
      const modeLabel = projectModeDisplayLabel(p.mode);
      if (modeLabel) {
        const badge = document.createElement('span');
        badge.className = 'proj-mode-badge';
        badge.textContent = modeLabel;
        sub.appendChild(badge);
      }
      if (typeof p.duration === 'number' && p.duration > 0) {
        const dur = document.createElement('span');
        dur.textContent = `${p.duration.toFixed(1)} s`;
        sub.appendChild(dur);
      }
      meta.appendChild(sub);

      const tags = Array.isArray(p.tags) ? p.tags : [];
      if (tags.length > 0) {
        const tagRow = document.createElement('div');
        tagRow.className = 'proj-tags-inline';
        const maxVisible = 3;
        for (const t of tags.slice(0, maxVisible)) {
          const pill = document.createElement('span');
          pill.className = 'proj-tag-pill';
          pill.textContent = `#${t}`;
          tagRow.appendChild(pill);
        }
        if (tags.length > maxVisible) {
          const more = document.createElement('span');
          more.className = 'proj-tag-pill';
          more.textContent = `+${tags.length - maxVisible}`;
          tagRow.appendChild(more);
        }
        meta.appendChild(tagRow);
      }

      card.appendChild(meta);
      card.addEventListener('click', () => selectProjectById(p.id));
      projectListEl.appendChild(card);
    }
  }

  function renderActiveProjectTags() {
    if (!projectTagsEditorEl || !projectActiveTagsEl) return;
    const visible = backendOnline && !!activeProjectId;
    projectTagsEditorEl.classList.toggle('hidden', !visible);
    if (!visible) return;
    const canEdit = backendOnline && !!activeProjectId && !aiJobRunning && !isExporting;
    if (projectTagInputEl) projectTagInputEl.disabled = !canEdit;
    if (addProjectTagBtn) addProjectTagBtn.disabled = !canEdit;

    projectActiveTagsEl.innerHTML = '';
    if (!activeProjectTags.length) {
      const hint = document.createElement('span');
      hint.className = 'proj-count';
      hint.textContent = 'Noch keine Tags';
      projectActiveTagsEl.appendChild(hint);
      return;
    }
    for (const tag of activeProjectTags) {
      const chip = document.createElement('span');
      chip.className = 'proj-active-tag';
      const label = document.createElement('span');
      label.textContent = `#${tag}`;
      chip.appendChild(label);
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.textContent = '×';
      rm.title = `Tag „${tag}“ entfernen`;
      rm.setAttribute('aria-label', `Tag ${tag} entfernen`);
      rm.disabled = !canEdit;
      rm.addEventListener('click', () => {
        const next = activeProjectTags.filter((t) => t !== tag);
        saveActiveProjectTags(next);
      });
      chip.appendChild(rm);
      projectActiveTagsEl.appendChild(chip);
    }
  }

  async function saveActiveProjectTags(nextTags) {
    if (!activeProjectId || !backendOnline) return;
    const pid = activeProjectId;
    try {
      const updated = await apiJson(`/api/projects/${encodeURIComponent(pid)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: nextTags }),
      });
      const savedTags = Array.isArray(updated.tags) ? updated.tags.slice() : [];
      if (activeProjectId === pid) {
        activeProjectTags = savedTags;
      }
      const entry = allProjects.find((p) => p.id === pid);
      if (entry) entry.tags = savedTags.slice();
      renderActiveProjectTags();
      renderProjectTagFilters();
      renderProjectList();
    } catch (err) {
      showToast('Tags speichern fehlgeschlagen: ' + err.message, 'error');
    }
  }

  async function refreshProjectList() {
    try {
      const projects = await apiJson('/api/projects');
      allProjects = Array.isArray(projects) ? projects : [];
      projectSelectEl.innerHTML = '';
      if (allProjects.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Keine Projekte vorhanden';
        projectSelectEl.appendChild(opt);
        setBackendStatus('● Bereit · noch kein Projekt');
        renderProjectTagFilters();
        renderProjectList();
        return;
      }
      for (const p of allProjects) {
        const opt = document.createElement('option');
        opt.value = p.id;
        const label = p.name || p.id;
        const modeLabel = projectModeDisplayLabel(p.mode);
        const dur = (typeof p.duration === 'number') ? ` · ${p.duration.toFixed(1)} s` : '';
        opt.textContent = `${label}${modeLabel ? ' · ' + modeLabel : ''}${dur}`;
        opt.title = p.id;
        projectSelectEl.appendChild(opt);
      }
      if (activeProjectId && allProjects.some((p) => p.id === activeProjectId)) {
        projectSelectEl.value = activeProjectId;
      }
      setBackendStatus(`● Bereit · ${allProjects.length} ${allProjects.length === 1 ? 'Projekt' : 'Projekte'}`);
      renderProjectTagFilters();
      renderProjectList();
    } catch (err) {
      setActionStatus('Projektliste nicht abrufbar: ' + err.message, true);
    }
  }

  async function loadProjectById(projectId, silent = false) {
    if (!projectId) return;
    try {
      const project = await apiJson(`/api/projects/${encodeURIComponent(projectId)}`);
      activeProjectId = projectId;
      activeSourceLabel = project.name || projectId;
      activeProjectTags = Array.isArray(project.tags) ? project.tags.slice() : [];
      if (projectSelectEl) projectSelectEl.value = projectId;
      renderProjectList();
      renderActiveProjectTags();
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
      state.keyframes = normalizeKeyframes(project.keyframes);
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
        compare: assets.compare || null,
      };
      const hwMeta = project.handwriting && typeof project.handwriting === 'object' ? project.handwriting : {};
      state.handwriting.enabled = !!hwMeta.enabled;
      if (typeof hwMeta.sensitivity === 'number') state.handwriting.sensitivity = hwMeta.sensitivity;
      if (typeof hwMeta.softness === 'number') state.handwriting.softness = hwMeta.softness;
      if (typeof hwMeta.endHoldSec === 'number' && Number.isFinite(hwMeta.endHoldSec)) {
        state.handwriting.endHoldSec = Math.max(0, Math.min(8, hwMeta.endHoldSec));
      } else if (typeof hwMeta.endHold === 'number' && Number.isFinite(hwMeta.endHold)) {
        state.handwriting.endHoldSec = Math.max(0, Math.min(8, Math.round(hwMeta.endHold * state.duration * 2) / 2));
      } else {
        state.handwriting.endHoldSec = 1.5;
      }
      state.handwriting.zoomOutEnd = hwMeta.zoomOutEnd !== false;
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
      state.caption = normalizeCaption(project.caption);
      state.compare = normalizeCompare(project.compare);
      captionVersion++;
      lastCaptionPreviewKey = '';
      annotationsVersion++;

      liveCam.manualOverride = false;
      state.playing = false;
      playBtn.textContent = 'Play';
      syncUiFromState();
      syncDocModulesOpenState();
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
      let newMidMaskTex = null;
      if (assets.mask_mid) {
        try {
          newMidMaskTex = await loadServerTexture(serverFileUrl(projectId, assets.mask_mid));
        } catch (_) { /* Mittelgrund-Maske bleibt leer */ }
      }
      let newMidCleanTex = null;
      if (assets.mid_clean) {
        try {
          newMidCleanTex = await loadServerTexture(serverFileUrl(projectId, assets.mid_clean));
        } catch (_) { /* Mittelgrund-Inpaint bleibt leer */ }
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
      let newCompareTex = null;
      if (assets.compare) {
        try {
          newCompareTex = await loadServerTexture(serverFileUrl(projectId, assets.compare));
        } catch (_) { /* Vergleichsbild bleibt leer */ }
      }
      if (newBaseTex) {
        setTextures(newBaseTex, newDepthTex, newBaseTex.image.naturalWidth, newBaseTex.image.naturalHeight);
      } else if (newDepthTex) {
        setTextures(null, newDepthTex, 1, 1);
      }
      setMaskTexture(newMaskTex);
      setMidMaskTexture(newMidMaskTex);
      setMidCleanTexture(newMidCleanTex);
      setBgCleanTexture(newBgCleanTex);
      setCompareTexture(newCompareTex);
      setHandwritingTextures(newPaperCleanTex, newInkMaskTex, newRevealMapTex);
      syncUiFromState();
      if (newBgCleanTex) {
        lastInpaintedMask = state.assets.mask_selected || state.assets.mask || null;
        bgDirty = false;
      } else {
        lastInpaintedMask = null;
        bgDirty = false;
      }
      projectDirty = false;
      updateDirtyUi();
      resetHistoryToCurrent();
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
      selState.depthCanUndo = false;
      selState.depthHasOrig = false;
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
      caption: state.caption,
      compare: state.compare,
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
      markHistorySaved();
      updateDirtyUi();
      const entry = allProjects.find((p) => p.id === activeProjectId);
      if (entry) {
        entry.mode = state.mode;
        entry.duration = state.duration;
        renderProjectList();
      }
    } catch (err) {
      setActionStatus('Speichern fehlgeschlagen: ' + err.message, 'error');
      showToast('Speichern fehlgeschlagen: ' + err.message, 'error');
    }
  }

  async function initBackend() {
    try {
      const hw = await apiJson('/api/hardware');
      hardwareProfileInfo = hw;
      const profile = hw.profile_name || '?';
      const mode = hw.execution_mode || '?';
      const enc = hw.selected_encoder || '?';
      setBackendStatus('● Bereit');
      setSystemInfo(`Profil: ${profile} · Modus: ${mode} · Encoder: ${enc}`);
      const batchDevInfo = el('batch-device-info');
      if (batchDevInfo) {
        const bDev = hw.batch_device || hw.interactive_device || 'auto';
        const friendly = bDev === 'cuda:1'
          ? 'Bereit (nutzt automatisch die 2. Grafikkarte)'
          : (bDev === 'cpu' ? 'Bereit (CPU-Modus)' : 'Bereit (schonende Einzelverarbeitung)');
        batchDevInfo.textContent = friendly;
        batchDevInfo.title = `Technisches Profil: ${bDev} (${mode})`;
      }
      setBackendControlsEnabled(true);
      applyExportEncoderOptions(hw);
      await refreshProjectList();
      await refreshExportsList();
    } catch (err) {
      hardwareProfileInfo = null;
      setBackendStatus('● Nur Vorschau (kein Server erreichbar)', true);
      setSystemInfo('Offline-Modus (nur Browser) – KI-Funktionen und Video-Export deaktiviert.');
      const batchDevInfo = el('batch-device-info');
      if (batchDevInfo) batchDevInfo.textContent = 'Batch-Verarbeitung nur mit laufendem Server verfügbar.';
      setBackendControlsEnabled(false);
      applyExportEncoderOptions(null);
      renderProjectList();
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
          const curProj = allProjects.find((p) => p.id === activeProjectId);
          renInput.value = (curProj && curProj.name) ? curProj.name : '';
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
          activeProjectTags = [];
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
      updateSequenceClipOptions(Array.isArray(items) ? items : []);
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
        const isImage = item.kind === 'image' || /\.(jpg|jpeg|png)$/i.test(item.filename || '');
        const sizeEl = document.createElement('span');
        sizeEl.className = 'export-item-size';
        let sizeTxt = '';
        if (typeof item.size_bytes === 'number') {
          sizeTxt = item.size_bytes < 1048576
            ? Math.max(1, Math.round(item.size_bytes / 1024)) + ' KB'
            : (item.size_bytes / 1048576).toFixed(1) + ' MB';
        }
        sizeEl.textContent = sizeTxt;
        meta.append(nameEl, sizeEl);

        let previewCtrl;
        if (isImage) {
          previewCtrl = document.createElement('a');
          previewCtrl.className = 'export-dl-btn';
          previewCtrl.href = item.download_url;
          previewCtrl.target = '_blank';
          previewCtrl.rel = 'noopener';
          previewCtrl.textContent = '🖼';
          previewCtrl.title = 'Vorschaubild öffnen';
        } else {
          previewCtrl = document.createElement('button');
          previewCtrl.type = 'button';
          previewCtrl.textContent = '▶';
          previewCtrl.title = 'Im Browser abspielen';
          previewCtrl.addEventListener('click', () => {
            showExportPreview(item.download_url, item.filename);
            const vid = el('export-video-preview');
            if (vid) {
              vid.scrollIntoView({ block: 'nearest' });
              vid.play().catch(() => {});
            }
          });
        }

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
        delItemBtn.title = isImage ? 'Vorschaubild löschen' : 'Video löschen';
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
            showToast(`„${item.filename}“ gelöscht.`, 'ok', 2000);
            await refreshExportsList();
          } catch (err) {
            showToast('Löschen fehlgeschlagen: ' + err.message, 'error');
          }
        });

        row.append(meta, previewCtrl, dlA, delItemBtn);
        container.appendChild(row);
      }
    } catch (_) {
      container.innerHTML = '<div class="status-line">Export-Liste nicht abrufbar.</div>';
    }
  }

  // ---- Mini-Sequenz-Builder (12.4) ----
  let seqClips = [];
  let seqBusy = false;

  function updateSequenceClipOptions(items) {
    const sel = el('seq-clip-select');
    const addBtn = el('btn-seq-add');
    if (!sel) return;
    const videos = (items || []).filter(
      (it) => it && it.filename && /\.(mp4|mov)$/i.test(it.filename)
    );
    const prevVal = sel.value;
    sel.textContent = '';
    if (videos.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '— Keine Export-Videos —';
      sel.appendChild(opt);
      if (addBtn) addBtn.disabled = true;
    } else {
      for (const v of videos) {
        const opt = document.createElement('option');
        opt.value = v.filename;
        opt.textContent = v.filename;
        sel.appendChild(opt);
      }
      if (videos.some((v) => v.filename === prevVal)) {
        sel.value = prevVal;
      }
      if (addBtn) addBtn.disabled = !backendOnline || seqBusy || seqClips.length >= 6;
    }
    // Gelöschte Clips aus der aktiven Sequenz-Liste entfernen
    const validSet = new Set(videos.map((v) => v.filename));
    const filtered = seqClips.filter((name) => validSet.has(name));
    if (filtered.length !== seqClips.length) {
      seqClips = filtered;
    }
    renderSequenceClips();
  }

  function renderSequenceClips() {
    const listEl = el('seq-clips-list');
    const buildBtn = el('btn-build-sequence');
    const addBtn = el('btn-seq-add');
    const sel = el('seq-clip-select');
    if (!listEl) return;

    listEl.textContent = '';
    if (seqClips.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'status-line';
      empty.textContent = 'Mindestens 2 Clips hinzufügen (max. 6).';
      listEl.appendChild(empty);
    } else {
      seqClips.forEach((filename, idx) => {
        const row = document.createElement('div');
        row.className = 'export-item';

        const idxEl = document.createElement('span');
        idxEl.className = 'seq-item-idx';
        idxEl.textContent = `${idx + 1}.`;

        const meta = document.createElement('div');
        meta.className = 'export-item-meta';
        const nameEl = document.createElement('span');
        nameEl.className = 'export-item-name';
        nameEl.textContent = filename;
        nameEl.title = filename;
        meta.appendChild(nameEl);

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.textContent = '↑';
        upBtn.title = 'Nach oben';
        upBtn.disabled = idx === 0 || seqBusy;
        upBtn.addEventListener('click', () => {
          if (idx <= 0) return;
          const tmp = seqClips[idx - 1];
          seqClips[idx - 1] = seqClips[idx];
          seqClips[idx] = tmp;
          renderSequenceClips();
        });

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.textContent = '↓';
        downBtn.title = 'Nach unten';
        downBtn.disabled = idx === seqClips.length - 1 || seqBusy;
        downBtn.addEventListener('click', () => {
          if (idx >= seqClips.length - 1) return;
          const tmp = seqClips[idx + 1];
          seqClips[idx + 1] = seqClips[idx];
          seqClips[idx] = tmp;
          renderSequenceClips();
        });

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'danger-outline';
        rmBtn.textContent = '×';
        rmBtn.title = 'Aus Sequenz entfernen';
        rmBtn.disabled = seqBusy;
        rmBtn.addEventListener('click', () => {
          seqClips.splice(idx, 1);
          renderSequenceClips();
        });

        row.append(idxEl, meta, upBtn, downBtn, rmBtn);
        listEl.appendChild(row);
      });
    }

    if (buildBtn) {
      buildBtn.disabled = !backendOnline || seqBusy || seqClips.length < 2;
    }
    if (addBtn && sel) {
      addBtn.disabled = !backendOnline || seqBusy || !sel.value || seqClips.length >= 6;
    }
  }

  (function initSequenceBuilderUI() {
    const addBtn = el('btn-seq-add');
    const sel = el('seq-clip-select');
    const buildBtn = el('btn-build-sequence');
    const audioInput = el('seq-audio-file');
    const audioClearBtn = el('btn-seq-audio-clear');
    const transTypeSel = el('seq-transition-type');
    const transSecInput = el('seq-transition-sec');
    const statusEl = el('seq-status');

    if (addBtn && sel) {
      addBtn.addEventListener('click', () => {
        const val = sel.value;
        if (!val || seqClips.length >= 6) return;
        seqClips.push(val);
        renderSequenceClips();
      });
    }

    if (transTypeSel && transSecInput) {
      transTypeSel.addEventListener('change', () => {
        transSecInput.disabled = transTypeSel.value === 'cut';
      });
    }

    if (audioInput && audioClearBtn) {
      audioInput.addEventListener('change', () => {
        audioClearBtn.disabled = !(audioInput.files && audioInput.files.length > 0);
      });
      audioClearBtn.addEventListener('click', () => {
        audioInput.value = '';
        audioClearBtn.disabled = true;
      });
    }

    if (buildBtn) {
      buildBtn.addEventListener('click', async () => {
        if (!backendOnline || seqBusy || seqClips.length < 2) return;
        seqBusy = true;
        renderSequenceClips();
        if (statusEl) statusEl.textContent = 'Sequenz wird mit FFmpeg erstellt…';
        try {
          const fd = new FormData();
          fd.append('clips', JSON.stringify(seqClips));
          const tType = transTypeSel ? transTypeSel.value : 'fade';
          const tSec = tType === 'cut' ? 0 : Math.max(0, Math.min(3, parseFloat(transSecInput?.value || '0.8') || 0));
          fd.append('transition_type', tType);
          fd.append('transition_sec', String(tSec));
          fd.append('audio_fade_in_sec', String(Math.max(0, parseFloat(el('seq-audio-fade-in')?.value || '1.0') || 0)));
          fd.append('audio_fade_out_sec', String(Math.max(0, parseFloat(el('seq-audio-fade-out')?.value || '1.5') || 0)));
          fd.append('title', (el('seq-title')?.value || 'sequenz').trim() || 'sequenz');
          const encEl = el('export-encoder');
          if (encEl && !encEl.disabled && encEl.value) {
            fd.append('encoder', encEl.value);
          }
          const crfEl = el('export-quality');
          if (crfEl && crfEl.value) {
            fd.append('crf', String(parseInt(crfEl.value, 10) || 20));
          }
          if (audioInput && audioInput.files && audioInput.files[0]) {
            fd.append('audio', audioInput.files[0]);
          }

          const resp = await fetch('/api/exports/sequence', { method: 'POST', body: fd });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            throw new Error(data.detail || `HTTP ${resp.status}`);
          }

          const durTxt = typeof data.duration_sec === 'number' ? `${data.duration_sec.toFixed(1)} s` : '';
          const audioTxt = data.has_audio ? ' + Audio' : '';
          if (statusEl) {
            statusEl.textContent = `Fertig: ${data.filename} (${durTxt}${audioTxt}, ${data.encoder_used})`;
          }
          showToast(`Sequenz „${data.filename}“ erstellt.`, 'ok', 3500);
          showExportPreview(data.download_url, data.filename);
          await refreshExportsList();
        } catch (err) {
          if (statusEl) statusEl.textContent = 'Fehler: ' + err.message;
          showToast('Sequenz-Export fehlgeschlagen: ' + err.message, 'error');
        } finally {
          seqBusy = false;
          renderSequenceClips();
        }
      });
    }
  })();

  el('btn-refresh-projects').addEventListener('click', async () => {
    await refreshProjectList();
    // Nur beim manuellen Klick feedbacken (Initial-Boot bleibt leise)
    flashButtonSuccess(el('btn-refresh-projects'), '✓ Aktualisiert', 1600);
    setActionStatus(`Projektliste aktualisiert (${timeStampHHMM()}).`, 'ok');
  });
  {
    const expZipBtn = el('btn-bundle-export');
    const impZipBtn = el('btn-bundle-import');
    const impZipInput = el('bundle-import-file');
    if (expZipBtn) {
      expZipBtn.addEventListener('click', () => {
        if (!activeProjectId || !backendOnline) return;
        const a = document.createElement('a');
        a.href = `/api/projects/${encodeURIComponent(activeProjectId)}/bundle`;
        a.download = `${activeProjectId}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast('Projekt-Paket (.zip) wird heruntergeladen …', 'ok', 2200);
      });
    }
    if (impZipBtn && impZipInput) {
      impZipBtn.addEventListener('click', () => {
        if (!backendOnline || aiJobRunning || isExporting) return;
        impZipInput.value = '';
        impZipInput.click();
      });
      impZipInput.addEventListener('change', async () => {
        const file = impZipInput.files && impZipInput.files[0];
        if (!file) return;
        const fd = new FormData();
        fd.append('file', file);
        setActionStatus(`Importiere Projekt-Paket „${file.name}“ …`, 'busy');
        try {
          const res = await withBusyButton(impZipBtn, 'Importiere …', () =>
            apiJson('/api/projects/import', { method: 'POST', body: fd })
          );
          await refreshProjectList();
          if (res && res.id) {
            await loadProjectById(res.id);
          }
          const label = (res && res.name) ? res.name : (res && res.id) || file.name;
          setActionStatus(`Projekt „${label}“ importiert (${res.files_imported || '?'} Dateien).`, 'ok');
          showToast(`Projekt „${label}“ erfolgreich importiert.`, 'ok');
        } catch (err) {
          setActionStatus('Projekt-Import fehlgeschlagen: ' + err.message, 'error');
          showToast('Projekt-Import fehlgeschlagen: ' + err.message, 'error');
        } finally {
          impZipInput.value = '';
        }
      });
    }
  }
  projectSelectEl.addEventListener('change', () => {
    if (projectSelectEl.value) selectProjectById(projectSelectEl.value);
  });

  // ---------- Projekt-Suche, Modus-Filter & Tag-Editor (16.1) ----------
  if (projectSearchEl) {
    projectSearchEl.addEventListener('input', () => {
      projectSearchQuery = projectSearchEl.value;
      if (clearProjectSearchBtn) {
        clearProjectSearchBtn.classList.toggle('hidden', !projectSearchQuery);
      }
      renderProjectList();
    });
    projectSearchEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && projectSearchQuery) {
        e.preventDefault();
        projectSearchQuery = '';
        projectSearchEl.value = '';
        if (clearProjectSearchBtn) clearProjectSearchBtn.classList.add('hidden');
        renderProjectList();
      }
    });
  }
  if (clearProjectSearchBtn && projectSearchEl) {
    clearProjectSearchBtn.addEventListener('click', () => {
      projectSearchQuery = '';
      projectSearchEl.value = '';
      clearProjectSearchBtn.classList.add('hidden');
      renderProjectList();
      projectSearchEl.focus();
    });
  }
  for (const btn of projModeFilterBtns) {
    btn.addEventListener('click', () => {
      projectModeFilter = btn.dataset.projMode || 'all';
      for (const b of projModeFilterBtns) {
        b.classList.toggle('active', b === btn);
      }
      renderProjectList();
    });
  }
  if (addProjectTagBtn && projectTagInputEl) {
    const commitNewTags = () => {
      if (!activeProjectId || !backendOnline) return;
      const raw = projectTagInputEl.value;
      const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
      if (!parts.length) return;
      const next = activeProjectTags.slice();
      for (const part of parts) {
        if (!next.some((t) => t.toLocaleLowerCase('de') === part.toLocaleLowerCase('de'))) {
          next.push(part);
        }
      }
      projectTagInputEl.value = '';
      saveActiveProjectTags(next);
    };
    addProjectTagBtn.addEventListener('click', commitNewTags);
    projectTagInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitNewTags();
      }
    });
  }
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

  el('btn-toggle-select').addEventListener('click', () => {
    if (selectMode && isDepthPaintTool(selState.tool)) {
      selState.tool = 'box';
      setActiveLayer('fg');
      return;
    }
    if (selectMode && getActiveLayer() === 'mid') {
      setActiveLayer('fg');
      return;
    }
    if (!selectMode && isDepthPaintTool(selState.tool)) {
      selState.tool = 'box';
    }
    selState.activeLayer = 'fg';
    setSelectMode(!selectMode);
  });
  {
    const midSelBtn = el('btn-mid-select');
    if (midSelBtn) {
      midSelBtn.addEventListener('click', () => {
        if (selectMode && !isDepthPaintTool(selState.tool) && getActiveLayer() === 'mid') {
          setSelectMode(false);
          setActiveLayer('fg');
          return;
        }
        if (isDepthPaintTool(selState.tool)) selState.tool = 'box';
        setActiveLayer('mid');
        if (!selectMode) setSelectMode(true);
      });
    }
    const midDelBtn = el('btn-mid-delete');
    if (midDelBtn) {
      midDelBtn.addEventListener('click', deleteMidMaskFromServer);
    }
  }
  {
    const depthPaintBtn = el('btn-depth-paint');
    if (depthPaintBtn) {
      depthPaintBtn.addEventListener('click', () => {
        if (selectMode && isDepthPaintTool(selState.tool)) {
          setSelectMode(false);
          return;
        }
        if (!isDepthPaintTool(selState.tool)) selState.tool = 'depth_near';
        setSelectMode(true);
        updateSegmentControls();
        drawSelectOverlay();
      });
    }
    for (const btn of depthToolBtns) {
      btn.addEventListener('click', () => {
        selState.tool = btn.dataset.tool || 'depth_near';
        if (selectOverlayEl) selectOverlayEl.style.cursor = '';
        if (!selectMode) setSelectMode(true);
        updateSegmentControls();
        drawSelectOverlay();
      });
    }
    const dSize = el('depth-brush-size');
    const dSizeVal = el('depth-brush-size-val');
    if (dSize) {
      dSize.addEventListener('input', () => {
        selState.depthBrushRadius = Math.max(4, parseInt(dSize.value, 10) || 48);
        if (dSizeVal) dSizeVal.textContent = String(selState.depthBrushRadius);
        if (selectMode) drawSelectOverlay();
      });
    }
    const dStr = el('depth-brush-strength');
    const dStrVal = el('depth-brush-strength-val');
    if (dStr) {
      dStr.addEventListener('input', () => {
        const pct = Math.max(5, Math.min(60, parseInt(dStr.value, 10) || 18));
        selState.depthBrushStrength = pct / 100;
        if (dStrVal) dStrVal.textContent = String(pct);
      });
    }
    const dOp = el('depth-overlay-opacity');
    const dOpVal = el('depth-overlay-opacity-val');
    if (dOp) {
      dOp.addEventListener('input', () => {
        const pct = Math.max(0, Math.min(100, parseInt(dOp.value, 10) || 0));
        selState.depthOverlayOpacity = pct / 100;
        if (dOpVal) dOpVal.textContent = String(pct);
        if (selectMode) drawSelectOverlay();
      });
    }
    const dFilter = el('btn-depth-filter');
    if (dFilter) dFilter.addEventListener('click', applyDepthBilateralFilter);
    const dUndo = el('btn-depth-undo');
    if (dUndo) dUndo.addEventListener('click', () => undoDepthPaint(false));
    const dReset = el('btn-depth-reset');
    if (dReset) dReset.addEventListener('click', () => undoDepthPaint(true));
  }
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
        if (isDepthPaintTool(selState.tool)) {
          undoDepthPaint(false);
        } else if (selState.tool === 'vector') {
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
      if (isDepthPaintTool(selState.tool)) {
        if (e.button !== 0) return;
        // Pipette oder Alt+Klick: Tiefenwert am Klickpunkt aufnehmen und direkt auf "Ebnen" schalten
        if (selState.tool === 'depth_pick' || e.altKey) {
          const picked = sampleDepthAtWorkPx(pt);
          if (picked !== null) {
            selState.depthTargetValue = picked;
            selState.tool = 'depth_flatten';
            updateSegmentControls();
            drawSelectOverlay();
            showToast(`Ziel-Tiefe aufgenommen: ${Math.round(picked * 100)} %`, 'ok', 1800);
          }
          return;
        }
        const modeMap = {
          depth_near: 'near',
          depth_far: 'far',
          depth_flatten: 'flatten',
          depth_smooth: 'smooth',
        };
        const stroke = {
          mode: modeMap[selState.tool] || 'near',
          radius: selState.depthBrushRadius || 48,
          strength: selState.depthBrushStrength || 0.18,
          points: [pt],
        };
        if (stroke.mode === 'flatten') {
          stroke.target_depth = selState.depthTargetValue;
        }
        selState.brushStroke = stroke;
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
      if (selState.tool === 'brush_add' || selState.tool === 'brush_erase' || isDepthPaintTool(selState.tool)) {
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
        if (stroke.mode === 'near' || stroke.mode === 'far') {
          commitDepthStroke(stroke);
        } else {
          commitBrushStroke(stroke);
        }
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
      // Globales Rückgängig / Wiederholen (Strg+Z / Strg+Y / Strg+Shift+Z)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = (e.key || '').toLowerCase();
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
        const isTextField = (tag === 'TEXTAREA') || (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes((e.target.type || '').toLowerCase()));
        if (!isTextField && k === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            redoGlobalState();
          } else if (selectMode && isDepthPaintTool(selState.tool)) {
            if (selState.depthCanUndo) undoDepthPaint(false);
          } else if (selectMode && selState.points.length > 0) {
            selState.points.pop();
            drawSelectOverlay();
            updateSegmentControls();
          } else {
            undoGlobalState();
          }
          return;
        }
        if (!isTextField && k === 'y') {
          e.preventDefault();
          redoGlobalState();
          return;
        }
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

  // Multi-Format- & Thumbnail-Optionen im Export-Tab ein-/ausblenden
  {
    const multiCb = el('export-multi-format');
    const multiOpts = el('export-multi-options');
    const resSel = el('export-resolution');
    if (multiCb && multiOpts) {
      const syncMulti = () => {
        multiOpts.hidden = !multiCb.checked;
        if (resSel) resSel.disabled = !!multiCb.checked;
      };
      multiCb.addEventListener('change', syncMulti);
      syncMulti();
    }
    const thumbCb = el('export-thumb-enable');
    const thumbOpts = el('export-thumb-options');
    if (thumbCb && thumbOpts) {
      const syncThumb = () => { thumbOpts.hidden = !thumbCb.checked; };
      thumbCb.addEventListener('change', syncThumb);
      syncThumb();
    }
  }

  function formatTagForResolution(resStr) {
    if (resStr === '1920x1080') return '16x9';
    if (resStr === '1080x1920') return '9x16';
    if (resStr === '1080x1080') return '1x1';
    if (resStr === '1280x720') return '720p';
    return String(resStr || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
  }

  function updateBilingualExportUi() {
    const canBilingual = hasBilingualCaption(state.caption);
    const biWrap = el('export-bilingual-wrap');
    if (biWrap) biWrap.classList.toggle('hidden', !canBilingual);
  }

  async function runVideoExportForActiveProject({ signal: externalSignal = null, onFrameProgress = null, silent = false, bilingualOverride = null } = {}) {
    if (isExporting) return null;
    if (selectMode) setSelectMode(false);
    if (!activeProjectId) {
      if (!silent) setExportStatus('Kein aktives Projekt – bitte zuerst ein Projekt laden oder anlegen.', true);
      throw new Error('Kein aktives Projekt');
    }

    const fps = parseFloat(el('export-fps').value) || 25;
    const multiEnabled = !!(el('export-multi-format') && el('export-multi-format').checked);
    const targets = [];
    if (multiEnabled) {
      const checks = document.querySelectorAll('#export-multi-options input[type="checkbox"][data-export-fmt]');
      for (const cb of checks) {
        if (!cb.checked) continue;
        const resStr = cb.dataset.exportFmt || '';
        const parts = resStr.split('x');
        const w = Math.max(2, parseInt(parts[0], 10) || 1920);
        const h = Math.max(2, parseInt(parts[1], 10) || 1080);
        targets.push({ width: w, height: h, tag: cb.dataset.exportTag || formatTagForResolution(resStr) });
      }
      if (targets.length === 0) {
        if (!silent) {
          setExportStatus('Bitte mindestens ein Format für den Multi-Format-Export auswählen.', true);
          showToast('Bitte mindestens ein Export-Format anhaken.', 'error');
        }
        throw new Error('Kein Export-Format ausgewählt');
      }
    } else {
      const resStr = el('export-resolution').value;
      const parts = resStr.split('x');
      targets.push({
        width: Math.max(2, parseInt(parts[0], 10) || 1920),
        height: Math.max(2, parseInt(parts[1], 10) || 1080),
        tag: formatTagForResolution(resStr),
      });
    }

    const wantBilingual = bilingualOverride !== null
      ? !!bilingualOverride
      : (hasBilingualCaption(state.caption) && !!(el('export-bilingual') && el('export-bilingual').checked));
    const exportLangs = wantBilingual ? ['de', 'en'] : [null];
    const exportJobs = [];
    for (const target of targets) {
      for (const lang of exportLangs) {
        const jobTag = lang
          ? (targets.length > 1 ? `${target.tag}_${lang}` : lang)
          : target.tag;
        exportJobs.push({ width: target.width, height: target.height, tag: jobTag, lang });
      }
    }

    const encoder = el('export-encoder').disabled ? null : el('export-encoder').value;
    const crf = Math.min(30, Math.max(14, parseInt(el('export-quality').value, 10) || 20));
    const loopSettings = getExportLoopSettings();
    const thumbEnabled = !!(el('export-thumb-enable') && el('export-thumb-enable').checked);
    const thumbFormat = thumbEnabled ? (el('export-thumb-format')?.value || 'jpg') : 'none';
    const thumbPosMode = el('export-thumb-pos')?.value || 'mid';

    // Aktuellen Zustand sichern, um ihn nach dem Export exakt wiederherzustellen
    const prevPixelRatio = renderer.getPixelRatio();
    const prevProgress = state.progress;
    const prevPlaying = state.playing;
    const prevManualOverride = liveCam.manualOverride;
    const prevGrainSize = mainMat.uniforms.uGrainSize.value;

    const totalFrames = Math.max(2, Math.round(state.duration * fps));
    const thumbIndex = thumbEnabled
      ? (thumbPosMode === 'current'
        ? Math.max(0, Math.min(totalFrames - 1, Math.round(prevProgress * (totalFrames - 1))))
        : Math.floor(totalFrames / 2))
      : null;

    const btnExport = el('btn-export-video');
    const btnCancel = el('btn-cancel-export');
    const btnBilingual = el('btn-export-bilingual');
    const progressEl = el('export-progress');
    const dlLink = el('export-download');

    isExporting = true;
    updateSafeFrame(); // Safe-Frame während des Exports ausblenden
    liveCam.manualOverride = false;
    state.playing = false;
    playBtn.textContent = 'Play';
    renderer.setPixelRatio(1);

    exportAbortController = externalSignal ? null : new AbortController();
    const signal = externalSignal || exportAbortController.signal;
    const pid = encodeURIComponent(activeProjectId);

    btnExport.disabled = true;
    if (btnBilingual) btnBilingual.disabled = true;
    btnCancel.disabled = !!externalSignal;
    progressEl.value = 0;
    dlLink.classList.add('hidden');
    dlLink.removeAttribute('href');
    setExportStatus(
      exportJobs.length > 1
        ? `${wantBilingual ? 'Zweisprachiger Export' : 'Multi-Format-Export'} (${exportJobs.length} Versionen) wird gestartet…`
        : 'Export wird gestartet…'
    );

    let exportId = null;
    const finishedResults = [];
    try {
      const totalSteps = exportJobs.length * totalFrames;
      for (let tIdx = 0; tIdx < exportJobs.length; tIdx++) {
        if (signal.aborted) throw new DOMException('Export abgebrochen', 'AbortError');
        const job = exportJobs[tIdx];
        const outW = job.width;
        const outH = job.height;
        const prefix = exportJobs.length > 1 ? `[${tIdx + 1}/${exportJobs.length} · ${job.tag.toUpperCase()}] ` : '';
        const jobCaption = resolveCaptionForLang(state.caption, job.lang || captionPreviewLang);

        renderer.setSize(outW, outH, false);
        camera.aspect = outW / outH;
        camera.updateProjectionMatrix();
        mainMat.uniforms.uGrainSize.value = Math.max(1.0, outH / 480.0);

        const startBody = {
          fps, width: outW, height: outH, encoder, crf_or_cq: crf,
          loop_mode: loopSettings.loopMode,
          loop_count: loopSettings.loopCount,
          loop_hold_sec: loopSettings.holdSec,
          loop_fade_sec: loopSettings.fadeSec,
          format_tag: job.tag,
          thumbnail_format: thumbFormat,
        };
        if (thumbIndex !== null) startBody.thumbnail_index = thumbIndex;

        const start = await apiJson(`/api/projects/${pid}/export/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(startBody),
          signal,
        });
        exportId = start.export_id;

        let exportCompCanvas = null;
        let exportCompCtx = null;
        if (hasCaptionText(jobCaption) || hasClipFade()) {
          exportCompCanvas = document.createElement('canvas');
          exportCompCanvas.width = outW;
          exportCompCanvas.height = outH;
          exportCompCtx = exportCompCanvas.getContext('2d');
        }
        for (let i = 0; i < totalFrames; i++) {
          if (signal.aborted) throw new DOMException('Export abgebrochen', 'AbortError');
          // Deterministische Clip-Zeit: Frame i entspricht exakt der Zeit i/fps
          const progress = totalFrames > 1 ? i / (totalFrames - 1) : 0;
          renderAtProgress(progress, i / fps);
          let captureCanvas = canvas;
          if (exportCompCanvas && exportCompCtx) {
            exportCompCtx.clearRect(0, 0, outW, outH);
            exportCompCtx.drawImage(canvas, 0, 0, outW, outH);
            if (hasCaptionText(jobCaption)) {
              drawCaptionOverlay(exportCompCtx, outW, outH, jobCaption, progress);
            }
            if (hasClipFade()) {
              drawClipFadeOverlay(exportCompCtx, outW, outH, progress);
            }
            captureCanvas = exportCompCanvas;
          }
          const blob = await new Promise((resolve) => captureCanvas.toBlob(resolve, 'image/png'));
          if (!blob) throw new Error('Frame konnte nicht als PNG erzeugt werden (Canvas leer?)');
          await apiJson(`/api/projects/${pid}/export/${encodeURIComponent(exportId)}/frame/${i}`, {
            method: 'POST',
            headers: { 'Content-Type': 'image/png' },
            body: blob,
            signal,
          });
          const frac = (tIdx * totalFrames + i + 1) / totalSteps;
          progressEl.value = frac;
          setExportStatus(`${prefix}Frame ${i + 1} / ${totalFrames}`);
          if (typeof onFrameProgress === 'function') onFrameProgress(frac, i + 1, totalFrames);
        }

        setExportStatus(`${prefix}${loopSettings.loopMode !== 'none' ? 'Video & Schleife werden zusammengesetzt …' : 'Video wird kodiert …'}`);
        const fin = await apiJson(`/api/projects/${pid}/export/${encodeURIComponent(exportId)}/finish`, {
          method: 'POST',
          signal,
        });
        exportId = null; // finish hat das Arbeitsverzeichnis bereits wieder entfernt
        finishedResults.push(fin);
      }

      if (finishedResults.length === 1) {
        const fin = finishedResults[0];
        let msg = `Fertig: ${fin.filename} · ${fin.encoder_used} · ${(fin.size_bytes / 1048576).toFixed(1)} MB`;
        if (fin.fallback_triggered) msg += ' (Fallback-Encoder wurde genutzt)';
        if (typeof fin.duration_sec === 'number') msg += ` · ca. ${formatDe(fin.duration_sec, 1)} Sek.`;
        if (typeof fin.frames === 'number') msg += ` · ${formatDe(fin.frames, 0)} Frames`;
        if (fin.thumbnail_filename) msg += ` · Thumbnail: ${fin.thumbnail_filename}`;
        setExportStatus(msg);
        if (!silent) showToast(`Video-Export fertig: ${fin.filename}`, 'ok');
        showExportPreview(fin.download_url, fin.filename);
      } else {
        const names = finishedResults.map((r) => r.filename);
        const thumbs = finishedResults.filter((r) => r.thumbnail_filename).length;
        const thumbNote = thumbs > 0 ? ` + ${thumbs} Vorschaubild(er)` : '';
        const label = wantBilingual ? 'Zweisprachiger Export' : 'Multi-Format-Export';
        setExportStatus(`Fertig (${finishedResults.length} Videos${thumbNote}): ${names.join(' · ')}`);
        if (!silent) showToast(`${label} fertig (${finishedResults.length} Videos${thumbNote}).`, 'ok');
        showExportPreview(finishedResults[0].download_url, finishedResults[0].filename);
      }
      refreshExportsList();
      return finishedResults;
    } catch (err) {
      // Aufräumen: Server-Arbeitsverzeichnis löschen (ohne Signal, damit der Lösch-Request durchgeht)
      if (exportId) {
        try {
          await fetch(`/api/projects/${pid}/export/${encodeURIComponent(exportId)}`, { method: 'DELETE' });
        } catch (_) { /* Cleanup fehlgeschlagen – Backend räumt im finally selbst auf */ }
      }
      exportId = null;
      const aborted = !!(err && err.name === 'AbortError');
      if (!silent) {
        setExportStatus(aborted ? 'Export abgebrochen.' : `Export fehlgeschlagen: ${err.message}`, !aborted);
        showToast(aborted ? 'Export abgebrochen.' : `Export fehlgeschlagen: ${err.message}`, 'error');
      }
      if (finishedResults.length > 0) refreshExportsList();
      if (silent) throw err;
      return null;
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
      btnExport.disabled = !backendOnline;
      if (el('badge-caption')) el('badge-caption').classList.toggle('hidden', !hasCaptionText(state.caption));
      updateBilingualExportUi();
      progressEl.value = 0;
      renderAtProgress(prevProgress, prevProgress * state.duration);
    }
  }

  el('btn-export-video').addEventListener('click', () => {
    runVideoExportForActiveProject().catch(() => {});
  });
  el('btn-export-bilingual')?.addEventListener('click', () => {
    runVideoExportForActiveProject({ bilingualOverride: true }).catch(() => {});
  });
  el('export-bilingual')?.addEventListener('change', () => {
    updateBilingualExportUi();
  });

  // ---------- Stapelverarbeitung / Batch-Queue (16.2) ----------
  const batchFilesInput = el('batch-files');
  const btnBatchSelect = el('btn-batch-select');
  const btnBatchClear = el('btn-batch-clear');
  const btnBatchStart = el('btn-batch-start');
  const btnBatchCancel = el('btn-batch-cancel');
  const batchPresetSel = el('batch-preset');
  const batchRunDepthCb = el('batch-run-depth');
  const batchRunSegCb = el('batch-run-segment');
  const batchRunExportCb = el('batch-run-export');
  const batchTagsInput = el('batch-tags');
  const batchProgressEl = el('batch-progress');
  const batchStatusEl = el('batch-status');
  const batchQueueListEl = el('batch-queue-list');
  let batchQueueItems = []; // [{ file, name, status, detail, projectId }]
  let batchAbortController = null;

  function batchPresetMode(presetKey) {
    return (presetKey === 'doc_flyover' || presetKey === 'siegel' || presetKey === 'letter_reveal' || presetKey === 'letter_unfold')
      ? 'document'
      : 'photo_parallax';
  }

  function updateBatchButtons() {
    const idle = backendOnline && !aiJobRunning && !isExporting && !batchRunning;
    if (btnBatchSelect) btnBatchSelect.disabled = !idle;
    if (btnBatchClear) btnBatchClear.disabled = !idle || batchQueueItems.length === 0;
    const hasPending = batchQueueItems.some((it) => it.status !== 'done');
    if (btnBatchStart) btnBatchStart.disabled = !idle || !hasPending;
    if (btnBatchCancel) btnBatchCancel.disabled = !batchRunning;
  }

  function renderBatchQueueList() {
    if (!batchQueueListEl) return;
    batchQueueListEl.innerHTML = '';
    if (batchQueueItems.length === 0) {
      batchQueueListEl.classList.add('hidden');
      updateBatchButtons();
      return;
    }
    batchQueueListEl.classList.remove('hidden');
    for (const item of batchQueueItems) {
      const row = document.createElement('div');
      row.className = 'batch-item';
      const nameEl = document.createElement('span');
      nameEl.className = 'batch-item-name';
      nameEl.textContent = item.file.name;
      nameEl.title = item.file.name;
      const stEl = document.createElement('span');
      stEl.className = 'batch-item-state';
      if (item.status === 'busy') {
        stEl.classList.add('is-busy');
        stEl.textContent = item.detail || 'Läuft …';
      } else if (item.status === 'done') {
        stEl.classList.add('is-ok');
        stEl.textContent = '✓ Fertig';
      } else if (item.status === 'error') {
        stEl.classList.add('is-err');
        stEl.textContent = '✗ Fehler';
        stEl.title = item.detail || 'Fehler';
      } else if (item.status === 'aborted') {
        stEl.textContent = 'Abgebrochen';
      } else {
        stEl.textContent = 'Wartet';
      }
      row.appendChild(nameEl);
      row.appendChild(stEl);
      batchQueueListEl.appendChild(row);
    }
    updateBatchButtons();
  }

  function setBatchStatus(msg, isError = false) {
    if (!batchStatusEl) return;
    batchStatusEl.textContent = msg || '';
    batchStatusEl.classList.toggle('error', !!isError);
  }

  if (btnBatchSelect && batchFilesInput) {
    btnBatchSelect.addEventListener('click', () => {
      if (batchRunning || !backendOnline) return;
      batchFilesInput.value = '';
      batchFilesInput.click();
    });
    batchFilesInput.addEventListener('change', () => {
      const files = Array.from(batchFilesInput.files || []);
      let added = 0;
      for (const f of files) {
        const dup = batchQueueItems.some((it) => it.file.name === f.name && it.file.size === f.size);
        if (dup) continue;
        const stem = f.name.replace(/\.[^.]+$/, '').slice(0, 80);
        batchQueueItems.push({ file: f, name: stem || f.name, status: 'pending', detail: '', projectId: null });
        added++;
      }
      batchFilesInput.value = '';
      renderBatchQueueList();
      if (added > 0) {
        setBatchStatus(`${batchQueueItems.length} ${batchQueueItems.length === 1 ? 'Bild' : 'Bilder'} in der Warteschlange.`);
      }
    });
  }

  if (btnBatchClear) {
    btnBatchClear.addEventListener('click', () => {
      if (batchRunning) return;
      batchQueueItems = [];
      renderBatchQueueList();
      setBatchStatus('');
      if (batchProgressEl) {
        batchProgressEl.value = 0;
        batchProgressEl.classList.add('hidden');
      }
    });
  }

  if (btnBatchCancel) {
    btnBatchCancel.addEventListener('click', () => {
      if (batchAbortController) batchAbortController.abort();
    });
  }

  if (btnBatchStart) {
    btnBatchStart.addEventListener('click', async () => {
      if (batchRunning || aiJobRunning || isExporting || !backendOnline) return;
      const pendingItems = batchQueueItems.filter((it) => it.status !== 'done');
      if (pendingItems.length === 0) return;

      const presetKey = (batchPresetSel && batchPresetSel.value) || 'doc_flyover';
      const targetMode = batchPresetMode(presetKey);
      const runDepth = !!(batchRunDepthCb && batchRunDepthCb.checked);
      const runSegment = !!(batchRunSegCb && batchRunSegCb.checked);
      const runExport = !!(batchRunExportCb && batchRunExportCb.checked);
      const depthBackend = (el('depth-backend') && el('depth-backend').value) || 'auto';
      const batchTags = (batchTagsInput && batchTagsInput.value.trim()) || '';

      batchRunning = true;
      aiJobRunning = true;
      batchAbortController = new AbortController();
      const signal = batchAbortController.signal;
      updateProjectActionButtons();
      if (batchProgressEl) {
        batchProgressEl.classList.remove('hidden');
        batchProgressEl.value = 0;
      }

      let okCount = 0;
      let errCount = 0;
      const total = pendingItems.length;
      try {
        for (let idx = 0; idx < total; idx++) {
          const item = pendingItems[idx];
          if (signal.aborted) {
            item.status = 'aborted';
            renderBatchQueueList();
            break;
          }
          const prefix = `[${idx + 1}/${total}] ${item.name}`;
          try {
            // 1) Projekt anlegen
            item.status = 'busy';
            item.detail = 'Import …';
            renderBatchQueueList();
            setBatchStatus(`${prefix}: Bild wird importiert …`);
            const fd = new FormData();
            fd.append('file', item.file);
            fd.append('mode', targetMode);
            fd.append('name', item.name);
            if (batchTags) fd.append('tags', batchTags);
            const created = await apiJson('/api/projects', { method: 'POST', body: fd, signal });
            const pid = created.id;
            item.projectId = pid;

            // 2) KI-Pipeline auf batch_device (Tiefe + optional Auto-Freistellung + Inpaint)
            if (runDepth || runSegment) {
              item.detail = runSegment ? 'Tiefe & Freistellen …' : 'Tiefe …';
              renderBatchQueueList();
              setBatchStatus(`${prefix}: ${item.detail}`);
              await apiJson(`/api/projects/${encodeURIComponent(pid)}/batch-prepare`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  run_depth: runDepth,
                  depth_backend: depthBackend,
                  run_auto_segment: runSegment,
                  run_inpaint: runSegment,
                }),
                signal,
              });
            }

            // 3) Projekt laden, Vorlage anwenden & Einstellungen speichern
            item.detail = 'Vorlage …';
            renderBatchQueueList();
            setBatchStatus(`${prefix}: Vorlage wird angewendet …`);
            await loadProjectById(pid, true);
            applyPreset(presetKey);
            await apiJson(`/api/projects/${encodeURIComponent(pid)}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mode: state.mode,
                duration: state.duration,
                cutout: state.cutout,
                effects: state.effects,
                keyframes: state.keyframes,
              }),
              signal,
            });
            projectDirty = false;
            updateDirtyUi();

            // 4) Optionaler Video-Export
            if (runExport) {
              item.detail = 'Export 0 %';
              renderBatchQueueList();
              setBatchStatus(`${prefix}: Video-Export läuft …`);
              await runVideoExportForActiveProject({
                signal,
                silent: true,
                onFrameProgress: (frac) => {
                  const pct = Math.round(frac * 100);
                  item.detail = `Export ${pct} %`;
                  if (batchProgressEl) batchProgressEl.value = (idx + 0.35 + 0.65 * frac) / total;
                  renderBatchQueueList();
                },
              });
            }

            item.status = 'done';
            item.detail = '';
            okCount++;
            if (batchProgressEl) batchProgressEl.value = (idx + 1) / total;
            renderBatchQueueList();
          } catch (err) {
            if (err && err.name === 'AbortError') {
              item.status = 'aborted';
              item.detail = '';
              renderBatchQueueList();
              break;
            }
            item.status = 'error';
            item.detail = err ? String(err.message || err) : 'Unbekannter Fehler';
            errCount++;
            renderBatchQueueList();
            setBatchStatus(`${prefix}: Fehler – ${item.detail}`, true);
          }
        }
      } finally {
        batchRunning = false;
        aiJobRunning = false;
        const wasAborted = !!(batchAbortController && batchAbortController.signal.aborted);
        batchAbortController = null;
        updateProjectActionButtons();
        await refreshProjectList();
        await refreshExportsList();
        if (wasAborted) {
          setBatchStatus(`Stapel abgebrochen (${okCount} fertig, ${errCount} Fehler).`);
          showToast('Stapelverarbeitung abgebrochen.', 'warning');
        } else if (errCount > 0) {
          setBatchStatus(`Stapel beendet: ${okCount} fertig, ${errCount} mit Fehler.`, true);
          showToast(`Stapel beendet: ${okCount} fertig, ${errCount} Fehler.`, 'warning');
        } else {
          setBatchStatus(`Stapel abgeschlossen: ${okCount} ${okCount === 1 ? 'Projekt' : 'Projekte'} verarbeitet.`);
          showToast(`Stapel abgeschlossen (${okCount} ${okCount === 1 ? 'Projekt' : 'Projekte'}).`, 'ok');
        }
      }
    });
  }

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
    el('hw-end-hold')?.addEventListener('input', (e) => {
      const prevSec = typeof state.handwriting.endHoldSec === 'number' && Number.isFinite(state.handwriting.endHoldSec)
        ? state.handwriting.endHoldSec
        : 1.5;
      const nextSec = Math.max(0, Math.min(8, parseFloat(e.target.value) || 0));
      const delta = nextSec - prevSec;
      state.handwriting.endHoldSec = nextSec;
      // Clip-Dauer automatisch um die geänderte Lesezeit anpassen, damit die Schreibzeit konstant bleibt
      const nextDur = Math.max(Math.max(1.0, nextSec + 1.0), Math.min(30.0, Math.round((state.duration + delta) * 2) / 2));
      state.duration = nextDur;
      if (el('duration')) {
        el('duration').value = nextDur;
        el('duration').dispatchEvent(new Event('change'));
      }
      if (el('val-hw-hold')) el('val-hw-hold').textContent = `${formatDe(nextSec, 1)} s`;
      projectDirty = true;
      updateDirtyUi();
    });
    el('hw-zoom-out-end')?.addEventListener('change', (e) => {
      state.handwriting.zoomOutEnd = !!e.target.checked;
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
      const dur = Math.max(1.0, state.duration || 6.0);
      const startSec = Math.max(0, parseFloat(el('ann-start-t')?.value) || 0.9);
      const endSec = Math.max(startSec + 0.2, parseFloat(el('ann-end-t')?.value) || Math.min(dur, startSec + 2.4));
      const startT = Math.max(0, Math.min(0.95, startSec / dur));
      const endT = Math.max(startT + 0.05, Math.min(1.0, endSec / dur));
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

    // Bauchbinde / Bildnachweis (Phase 11.1 + Zweisprachigkeit DE/EN Phase 16.3)
    const onCaptionChange = () => {
      const dur = Math.max(1.0, state.duration || 6.0);
      const sSec = parseFloat(el('caption-start-t')?.value);
      const eSec = parseFloat(el('caption-end-t')?.value);
      state.caption = normalizeCaption({
        enabled: !!el('caption-enabled')?.checked,
        title: el('caption-title')?.value || '',
        subtitle: el('caption-subtitle')?.value || '',
        credit: el('caption-credit')?.value || '',
        en_enabled: !!el('caption-en-enabled')?.checked,
        title_en: el('caption-title-en')?.value || '',
        subtitle_en: el('caption-subtitle-en')?.value || '',
        credit_en: el('caption-credit-en')?.value || '',
        position: el('caption-position')?.value || 'bottom_left',
        start_t: Number.isFinite(sSec) ? sSec / dur : 0.08,
        end_t: Number.isFinite(eSec) ? eSec / dur : 0.88,
      });
      if (el('caption-fields')) el('caption-fields').classList.toggle('hidden', !state.caption.enabled);
      if (el('caption-en-fields')) el('caption-en-fields').classList.toggle('hidden', !state.caption.en_enabled);
      if (!state.caption.en_enabled && captionPreviewLang !== 'de') {
        captionPreviewLang = 'de';
        document.querySelectorAll('[data-caption-preview-lang]').forEach((b) => {
          b.classList.toggle('active', b.dataset.captionPreviewLang === 'de');
        });
      }
      if (el('badge-caption')) el('badge-caption').classList.toggle('hidden', !hasCaptionText(state.caption));
      updateBilingualExportUi();
      captionVersion++;
      lastCaptionPreviewKey = '';
      projectDirty = true;
      updateDirtyUi();
    };
    el('caption-enabled')?.addEventListener('change', onCaptionChange);
    el('caption-title')?.addEventListener('input', onCaptionChange);
    el('caption-subtitle')?.addEventListener('input', onCaptionChange);
    el('caption-credit')?.addEventListener('input', onCaptionChange);
    el('caption-en-enabled')?.addEventListener('change', onCaptionChange);
    el('caption-title-en')?.addEventListener('input', onCaptionChange);
    el('caption-subtitle-en')?.addEventListener('input', onCaptionChange);
    el('caption-credit-en')?.addEventListener('input', onCaptionChange);
    el('caption-position')?.addEventListener('change', onCaptionChange);
    document.querySelectorAll('[data-caption-preview-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lang = btn.dataset.captionPreviewLang === 'en' ? 'en' : 'de';
        captionPreviewLang = lang;
        document.querySelectorAll('[data-caption-preview-lang]').forEach((b) => {
          b.classList.toggle('active', b.dataset.captionPreviewLang === lang);
        });
        captionVersion++;
        lastCaptionPreviewKey = '';
      });
    });

    // ---------- Offline-i18n (locales/de.json & locales/en.json, Phase 16.3) ----------
    const UI_LANG_STORAGE_KEY = 'docu-motion:ui-lang';
    let currentUiLang = 'de';
    const localeCache = {};

    function applyUiLocale(dict, lang) {
      if (!dict || typeof dict !== 'object') return;
      currentUiLang = lang;
      document.documentElement.lang = lang;
      if (dict['app.title']) document.title = dict['app.title'];
      document.querySelectorAll('[data-i18n]').forEach((node) => {
        const key = node.dataset.i18n;
        if (key && typeof dict[key] === 'string') node.textContent = dict[key];
      });
      document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
        const key = node.dataset.i18nPlaceholder;
        if (key && typeof dict[key] === 'string') node.placeholder = dict[key];
      });
      document.querySelectorAll('[data-i18n-title]').forEach((node) => {
        const key = node.dataset.i18nTitle;
        if (key && typeof dict[key] === 'string') node.title = dict[key];
      });
      const langBtn = el('btn-ui-lang');
      if (langBtn) langBtn.textContent = lang.toUpperCase();
    }

    async function loadUiLocale(lang) {
      const target = lang === 'en' ? 'en' : 'de';
      try {
        if (!localeCache[target]) {
          const res = await fetch(`/locales/${target}.json`, { cache: 'no-cache' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          localeCache[target] = await res.json();
        }
        applyUiLocale(localeCache[target], target);
        try { localStorage.setItem(UI_LANG_STORAGE_KEY, target); } catch (_) {}
      } catch (_) {
        // Offline / file:// Fallback: HTML-Default (Deutsch) bleibt unverändert aktiv.
      }
    }

    el('btn-ui-lang')?.addEventListener('click', () => {
      const next = currentUiLang === 'de' ? 'en' : 'de';
      loadUiLocale(next);
    });
    {
      let savedLang = 'de';
      try { savedLang = localStorage.getItem(UI_LANG_STORAGE_KEY) || 'de'; } catch (_) {}
      loadUiLocale(savedLang);
    }
    el('caption-start-t')?.addEventListener('change', () => {
      onCaptionChange();
      const dur = Math.max(1.0, state.duration || 6.0);
      if (el('caption-start-t')) el('caption-start-t').value = (Math.round(state.caption.start_t * dur * 10) / 10).toFixed(1);
      if (el('caption-end-t')) el('caption-end-t').value = (Math.round(state.caption.end_t * dur * 10) / 10).toFixed(1);
    });
    el('caption-end-t')?.addEventListener('change', () => {
      onCaptionChange();
      const dur = Math.max(1.0, state.duration || 6.0);
      if (el('caption-start-t')) el('caption-start-t').value = (Math.round(state.caption.start_t * dur * 10) / 10).toFixed(1);
      if (el('caption-end-t')) el('caption-end-t').value = (Math.round(state.caption.end_t * dur * 10) / 10).toFixed(1);
    });

    // Vorher / Nachher („Damals & Heute“, Phase 11.4)
    el('btn-compare-upload')?.addEventListener('click', () => {
      el('compare-file-input')?.click();
    });
    el('compare-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const uploadBtn = el('btn-compare-upload');
      if (activeProjectId) {
        try {
          setActionStatus('Vergleichsbild wird hochgeladen …', 'busy');
          const fd = new FormData();
          fd.append('file', file);
          const res = await withBusyButton(uploadBtn, 'Lade hoch …', () =>
            apiJson(`/api/projects/${encodeURIComponent(activeProjectId)}/compare`, {
              method: 'POST',
              body: fd,
            })
          );
          const assetName = (res && res.asset) ? res.asset : 'compare.png';
          state.assets.compare = assetName;
          const tex = await loadServerTexture(serverFileUrl(activeProjectId, assetName));
          setCompareTexture(tex);
          state.compare.enabled = true;
          projectDirty = true;
          updateDirtyUi();
          syncUiFromState();
          setActionStatus(`Vergleichsbild geladen (${timeStampHHMM()}).`, 'ok');
          showToast('Vergleichsbild geladen und aktiviert.', 'ok');
        } catch (err) {
          setActionStatus('Vergleichsbild-Upload fehlgeschlagen: ' + err.message, 'error');
          showToast('Vergleichsbild-Upload fehlgeschlagen: ' + err.message, 'error');
        }
      } else {
        // Offline-Vorschau ohne Server-Projekt (Demo / lokale Datei)
        const url = URL.createObjectURL(file);
        try {
          const tex = await loadServerTexture(url);
          setCompareTexture(tex);
          state.assets.compare = null;
          state.compare.enabled = true;
          syncUiFromState();
          showToast('Lokales Vergleichsbild für Vorschau geladen.', 'ok');
        } catch (err) {
          showToast('Vergleichsbild nicht lesbar: ' + err.message, 'error');
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    });
    el('btn-compare-delete')?.addEventListener('click', async () => {
      if (activeProjectId) {
        try {
          await apiJson(`/api/projects/${encodeURIComponent(activeProjectId)}/compare`, { method: 'DELETE' });
        } catch (err) {
          showToast('Entfernen fehlgeschlagen: ' + err.message, 'error');
          return;
        }
      }
      setCompareTexture(null);
      state.assets.compare = null;
      state.compare.enabled = false;
      projectDirty = true;
      updateDirtyUi();
      syncUiFromState();
      showToast('Vergleichsbild entfernt.', 'ok');
    });
    const onCompareChange = () => {
      const dur = Math.max(1.0, state.duration || 6.0);
      const sSec = parseFloat(el('compare-start-t')?.value);
      const eSec = parseFloat(el('compare-end-t')?.value);
      const soft = parseFloat(el('compare-softness')?.value);
      state.compare = normalizeCompare({
        enabled: !!el('compare-enabled')?.checked,
        mode: el('compare-mode')?.value || 'wipe_h',
        softness: Number.isFinite(soft) ? soft : 0.04,
        divider: !!el('compare-divider')?.checked,
        reverse: !!el('compare-reverse')?.checked,
        start_t: Number.isFinite(sSec) ? sSec / dur : 0.08,
        end_t: Number.isFinite(eSec) ? eSec / dur : 0.92,
      });
      if (el('compare-wipe-opts')) el('compare-wipe-opts').classList.toggle('hidden', state.compare.mode === 'fade');
      if (el('val-compare-soft')) el('val-compare-soft').textContent = `${Math.round((state.compare.softness / 0.20) * 100)} %`;
      projectDirty = true;
      updateDirtyUi();
    };
    el('compare-enabled')?.addEventListener('change', onCompareChange);
    el('compare-mode')?.addEventListener('change', onCompareChange);
    el('compare-softness')?.addEventListener('input', onCompareChange);
    el('compare-divider')?.addEventListener('change', onCompareChange);
    el('compare-reverse')?.addEventListener('change', onCompareChange);
    el('compare-start-t')?.addEventListener('change', () => {
      onCompareChange();
      const dur = Math.max(1.0, state.duration || 6.0);
      if (el('compare-start-t')) el('compare-start-t').value = (Math.round(state.compare.start_t * dur * 10) / 10).toFixed(1);
      if (el('compare-end-t')) el('compare-end-t').value = (Math.round(state.compare.end_t * dur * 10) / 10).toFixed(1);
    });
    el('compare-end-t')?.addEventListener('change', () => {
      onCompareChange();
      const dur = Math.max(1.0, state.duration || 6.0);
      if (el('compare-start-t')) el('compare-start-t').value = (Math.round(state.compare.start_t * dur * 10) / 10).toFixed(1);
      if (el('compare-end-t')) el('compare-end-t').value = (Math.round(state.compare.end_t * dur * 10) / 10).toFixed(1);
    });
  }

  // Deterministisches Rendern eines einzelnen Zeitpunkts – gemeinsame Basis für
  // Live-Vorschau und Video-Export (identische Clip-Zeit => identische Frames).
  function renderAtProgress(progress, clipTimeSec) {
    const motionProgress = computeMotionProgress(progress);
    const eased = easeInOutCubic(motionProgress);
    const isDoc = state.mode === 'document';
    const revealActive = isDoc
      && !!state.handwriting.enabled
      && !!paperCleanTex
      && !!inkMaskTex
      && !!revealMapTex;
    // Lesezeit am Ende (Sekunden): Schrift endet bei (duration - endHoldSec) und bleibt danach stehen
    const hwHoldSecRaw = typeof state.handwriting.endHoldSec === 'number' && Number.isFinite(state.handwriting.endHoldSec)
      ? Math.max(0, Math.min(8, state.handwriting.endHoldSec))
      : 1.5;
    const hwHoldSecClamped = Math.min(hwHoldSecRaw, Math.max(0, state.duration - 0.5));
    const hwEndHold = state.duration > 0 ? hwHoldSecClamped / state.duration : 0;
    const hwWriteSpan = Math.max(0.15, 1.0 - hwEndHold);
    const revealNorm = Math.max(0, Math.min(1, progress / hwWriteSpan));

    if (!liveCam.manualOverride) {
      const camSample = evaluateCameraKeyframes(state.keyframes, motionProgress);
      let px = camSample.pos[0];
      let py = camSample.pos[1];
      let pz = camSample.pos[2];
      let tx = camSample.target[0];
      let ty = camSample.target[1];
      let tz = camSample.target[2];
      let fov = camSample.fov;

      // Optionale Schreib-Kamera: folgt sanft und deterministisch der aktuellen Schreibposition
      if (revealActive && state.handwriting.followCam && revealTrack.length >= 2) {
        const fIdx = Math.max(0, Math.min(revealTrack.length - 1, revealNorm * (revealTrack.length - 1)));
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(revealTrack.length - 1, i0 + 1);
        const frac = fIdx - i0;
        const wx = revealTrack[i0].x + (revealTrack[i1].x - revealTrack[i0].x) * frac;
        const wy = revealTrack[i0].y + (revealTrack[i1].y - revealTrack[i0].y) * frac;
        // Sanftes vertikales Mitgleiten entlang der Zeilen; X stark gedämpft gegen Zeilenumbruch-Zittern
        tx = tx * 0.85 + wx * 0.15;
        ty = ty * 0.58 + wy * 0.42;
        px = px * 0.88 + wx * 0.12;
        py = py * 0.65 + wy * 0.35;
      }

      // Am Ende sanft in die Totale auf den ganzen Brief herausfahren
      if (revealActive && state.handwriting.zoomOutEnd !== false) {
        const zoomStart = hwEndHold > 0.02
          ? Math.max(0, hwWriteSpan - Math.min(0.06, hwWriteSpan * 0.1))
          : 0.78;
        const zoomEnd = hwEndHold > 0.02
          ? Math.min(1.0, hwWriteSpan + hwEndHold * 0.65)
          : 1.0;
        if (progress > zoomStart) {
          const zo = easeInOutCubic(Math.max(0, Math.min(1, (progress - zoomStart) / Math.max(0.05, zoomEnd - zoomStart))));
          const resSel = el('export-resolution');
          const parts = (resSel ? resSel.value : '1920x1080').split('x');
          const targetAspect = (parseInt(parts[0], 10) || 1920) / Math.max(2, parseInt(parts[1], 10) || 1080);
          const fitFov = 34;
          const tanHalf = Math.tan((fitFov * Math.PI / 180) * 0.5);
          const zH = (planeH * 0.5) / tanHalf;
          const zW = (planeW * 0.5) / (tanHalf * targetAspect);
          const fitZ = Math.max(zH, zW) * 1.10;
          px = px + (0 - px) * zo;
          py = py + (0 - py) * zo;
          pz = pz + (fitZ - pz) * zo;
          tx = tx + (0 - tx) * zo;
          ty = ty + (0 - ty) * zo;
          tz = tz + (0 - tz) * zo;
          fov = fov + (fitFov - fov) * zo;
        }
      }

      liveCam.pos.set(px, py, pz);
      liveCam.target.set(tx, ty, tz);
      liveCam.fov = fov;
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
    // Leicht über 1.0 hinausfahren, damit auch die letzte Tintenkante vollständig trocken & scharf steht
    const softPad = Math.max(0.01, state.handwriting.softness * 2.5);
    mainMat.uniforms.uRevealProgress.value = revealNorm * (1.0 + softPad);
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
        const foldLookIdx = LOOK_PRESET_INDEX[state.effects.lookPreset] || 0;
        foldFrontMats.forEach((m, idx) => {
          m.uniforms.uMap.value = baseTex;
          m.uniforms.uShade.value = shades[idx];
          m.uniforms.uCreaseTop.value = creaseT[idx];
          m.uniforms.uCreaseBottom.value = creaseB[idx];
          m.uniforms.uGrainAmount.value = state.effects.grainAmount;
          m.uniforms.uGrainSize.value = gSize;
          m.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
          m.uniforms.uLookPreset.value = foldLookIdx;
          m.uniforms.uTime.value = clipTimeSec;
        });
        foldBackMats.forEach((m, idx) => {
          m.uniforms.uShade.value = shades[idx];
          m.uniforms.uCreaseTop.value = creaseT[idx] * 0.6;
          m.uniforms.uCreaseBottom.value = creaseB[idx] * 0.6;
          m.uniforms.uGrainAmount.value = state.effects.grainAmount;
          m.uniforms.uGrainSize.value = gSize;
          m.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
          m.uniforms.uLookPreset.value = foldLookIdx;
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
    const lookIdx = LOOK_PRESET_INDEX[state.effects.lookPreset] || 0;
    mainMat.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
    mainMat.uniforms.uLookPreset.value = lookIdx;
    mainMat.uniforms.uTime.value = clipTimeSec;

    // Vorher / Nachher („Damals & Heute“, Phase 11.4)
    const compareActive = !!state.compare.enabled && !!compareTex && !foldActive;
    const cmpStart = typeof state.compare.start_t === 'number' ? state.compare.start_t : 0.08;
    const cmpEnd = typeof state.compare.end_t === 'number' ? state.compare.end_t : 0.92;
    const cmpSpan = Math.max(0.01, cmpEnd - cmpStart);
    const cmpRaw = Math.max(0, Math.min(1, (progress - cmpStart) / cmpSpan));
    const cmpEased = easeInOutCubic(cmpRaw);
    const cmpProg = state.compare.reverse ? (1.0 - cmpEased) : cmpEased;
    const cmpModeIdx = COMPARE_MODE_INDEX[state.compare.mode] ?? 0;
    const cmpSoft = typeof state.compare.softness === 'number' ? state.compare.softness : 0.04;
    const cmpDiv = state.compare.divider !== false ? 1.0 : 0.0;

    mainMat.uniforms.uCompareEnabled.value = compareActive ? 1.0 : 0.0;
    mainMat.uniforms.uCompareMode.value = cmpModeIdx;
    mainMat.uniforms.uCompareProgress.value = cmpProg;
    mainMat.uniforms.uCompareSoftness.value = cmpSoft;
    mainMat.uniforms.uCompareDivider.value = cmpDiv;

    // Cutout-Material jeden Frame mit denselben Werten synchronisieren,
    // damit das schwebende Rechteck nicht wie ein heller Aufkleber wirkt.
    cutoutMat.uniforms.uGrainAmount.value = state.effects.grainAmount;
    cutoutMat.uniforms.uGrainSize.value = Math.max(1.0, canvas.height / 480.0);
    cutoutMat.uniforms.uVignetteAmount.value = state.effects.vignetteAmount;
    cutoutMat.uniforms.uLookPreset.value = lookIdx;
    cutoutMat.uniforms.uTime.value = clipTimeSec;
    cutoutMat.uniforms.uCompareEnabled.value = compareActive ? 1.0 : 0.0;
    cutoutMat.uniforms.uCompareMode.value = cmpModeIdx;
    cutoutMat.uniforms.uCompareProgress.value = cmpProg;
    cutoutMat.uniforms.uCompareSoftness.value = cmpSoft;
    cutoutMat.uniforms.uCompareDivider.value = cmpDiv;

    // Deterministische 3D-Atmosphäre (Staubpartikel & Lichtschein)
    if (atmosphere && atmosphere.group) {
      const atmoOn = !!state.effects.atmosphereEnabled;
      atmosphere.group.visible = atmoOn;
      if (atmoOn) {
        const atmoAmt = typeof state.effects.atmosphereAmount === 'number' ? state.effects.atmosphereAmount : 0.45;
        atmosphere.dustMat.uniforms.uTime.value = clipTimeSec;
        atmosphere.dustMat.uniforms.uIntensity.value = atmoAmt;
        atmosphere.dustMat.uniforms.uViewportH.value = Math.max(240.0, canvas.height || 720.0);
        atmosphere.glowMat.uniforms.uTime.value = clipTimeSec;
        atmosphere.glowMat.uniforms.uIntensity.value = atmoAmt;
      }
    }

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
    const midActive = splitActive && !!midMaskTex && !!midCleanTex;
    mainMat.uniforms.uMap.value = splitActive ? bgCleanTex : baseTex;
    mainMat.uniforms.uLayerSplit.value = splitActive ? 1.0 : 0.0;
    mainMat.uniforms.uMidMaskMap.value = midMaskTex;
    mainMat.uniforms.uHasMidLayer.value = midActive ? 1.0 : 0.0;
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
    const rfActive = !isDoc && !!state.effects.rackFocusEnabled && !!depthTex;
    const rfStart = typeof state.effects.rackFocusStart === 'number' ? state.effects.rackFocusStart : 0.80;
    const rfEnd = typeof state.effects.rackFocusEnd === 'number' ? state.effects.rackFocusEnd : 0.20;
    const rfSmooth = motionProgress * motionProgress * (3.0 - 2.0 * motionProgress);
    const rfFocusDepth = rfStart + (rfEnd - rfStart) * rfSmooth;
    const rfStrength = typeof state.effects.rackFocusStrength === 'number' ? state.effects.rackFocusStrength : 0.014;
    const rfRange = typeof state.effects.rackFocusRange === 'number' ? state.effects.rackFocusRange : 0.14;
    mainMat.uniforms.uRackFocusEnabled.value = rfActive ? 1.0 : 0.0;
    mainMat.uniforms.uFocusDepth.value = rfFocusDepth;
    mainMat.uniforms.uRackFocusStrength.value = rfStrength;
    mainMat.uniforms.uRackFocusRange.value = rfRange;
    // Subtiles 3D-Licht & Ebenen-Schatten (14.3): deterministischer Licht-Sweep entlang motionProgress
    const relightAmt = (!isDoc && !!depthTex) ? Math.max(0, Math.min(1, state.effects.relightAmount || 0)) : 0;
    const layerShadowAmt = splitActive ? Math.max(0, Math.min(1, state.effects.layerShadowAmount || 0)) : 0;
    const lightX = -0.65 + 1.30 * motionProgress;
    const lightY = 0.55 - 0.12 * Math.abs(motionProgress - 0.5);
    const lightZ = 0.62;
    mainMat.uniforms.uRelightAmount.value = relightAmt;
    mainMat.uniforms.uLightDir.value.set(lightX, lightY, lightZ);
    mainMat.uniforms.uLayerShadowAmount.value = layerShadowAmt;

    if (midMesh) {
      midMesh.visible = midActive;
      if (midActive) {
        midMat.uniforms.uMap.value = midCleanTex;
        midMat.uniforms.uMaskMap.value = midMaskTex;
        const mmw = (midMaskTex.image && (midMaskTex.image.naturalWidth || midMaskTex.image.width)) || 1208;
        const mmh = (midMaskTex.image && (midMaskTex.image.naturalHeight || midMaskTex.image.height)) || 680;
        midMat.uniforms.uMaskTexelSize.value.set(1.0 / mmw, 1.0 / mmh);
        midMat.uniforms.uDepthMap.value = depthTex;
        midMat.uniforms.uIsParallax.value = mainMat.uniforms.uIsParallax.value;
        midMat.uniforms.uParallaxStrength.value = mainMat.uniforms.uParallaxStrength.value;
        midMat.uniforms.uEdgeGuard.value = mainMat.uniforms.uEdgeGuard.value;
        midMat.uniforms.uDepthCurve.value = mainMat.uniforms.uDepthCurve.value;
        midMat.uniforms.uFgLift.value = state.effects.fgLift * 0.45;
        midMat.uniforms.uGrainAmount.value = mainMat.uniforms.uGrainAmount.value;
        midMat.uniforms.uGrainSize.value = mainMat.uniforms.uGrainSize.value;
        midMat.uniforms.uVignetteAmount.value = mainMat.uniforms.uVignetteAmount.value;
        midMat.uniforms.uLookPreset.value = lookIdx;
        midMat.uniforms.uTime.value = mainMat.uniforms.uTime.value;
        midMat.uniforms.uAspect.value = state.aspect;
        midMat.uniforms.uRackFocusEnabled.value = rfActive ? 1.0 : 0.0;
        midMat.uniforms.uFocusDepth.value = rfFocusDepth;
        midMat.uniforms.uRackFocusStrength.value = rfStrength;
        midMat.uniforms.uRackFocusRange.value = rfRange;
        midMat.uniforms.uRelightAmount.value = relightAmt;
        midMat.uniforms.uLightDir.value.set(lightX, lightY, lightZ);
        midMat.uniforms.uCompareEnabled.value = compareActive ? 1.0 : 0.0;
        midMat.uniforms.uCompareMode.value = cmpModeIdx;
        midMat.uniforms.uCompareProgress.value = cmpProg;
        midMat.uniforms.uCompareSoftness.value = cmpSoft;
        midMat.uniforms.uCompareDivider.value = cmpDiv;
      }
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
        fgMat.uniforms.uLookPreset.value = lookIdx;
        fgMat.uniforms.uTime.value = mainMat.uniforms.uTime.value;
        fgMat.uniforms.uAspect.value = state.aspect;
        fgMat.uniforms.uRackFocusEnabled.value = rfActive ? 1.0 : 0.0;
        fgMat.uniforms.uFocusDepth.value = rfFocusDepth;
        fgMat.uniforms.uRackFocusStrength.value = rfStrength;
        fgMat.uniforms.uRackFocusRange.value = rfRange;
        fgMat.uniforms.uRelightAmount.value = relightAmt;
        fgMat.uniforms.uLightDir.value.set(lightX, lightY, lightZ);
        fgMat.uniforms.uCompareEnabled.value = compareActive ? 1.0 : 0.0;
        fgMat.uniforms.uCompareMode.value = cmpModeIdx;
        fgMat.uniforms.uCompareProgress.value = cmpProg;
        fgMat.uniforms.uCompareSoftness.value = cmpSoft;
        fgMat.uniforms.uCompareDivider.value = cmpDiv;
      }
    }
    timeReadout.textContent = `${(progress * state.duration).toFixed(1)} s`;
    updateMiniTimelinePlayhead(progress);
    updateCutoutOverlay();
    renderer.render(scene, camera);
    if (!isExporting) renderCaptionPreview(progress);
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
