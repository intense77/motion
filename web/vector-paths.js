// vector-paths.js — eigenständiger Vektorpfad-Controller (Multi-Pfad, v2)
//
// Reines ES-Modul ohne Build-Step und ohne globale Abhängigkeiten.
// Die Bézier-Eckenrundung (quadratische Fillets mit identischer Mathematik wie
// im Backend) und alle Hit-Test-Radien (14 px Rechtsklick, 11 px Punkt-Ziehen,
// 8 px Kante) sind 1:1 aus app.js übernommen, damit Zeichen- und
// Interaktionsgefühl exakt erhalten bleiben.
//
// Datenmodell:
//   paths: [{ id, name, mode: 'replace'|'add'|'subtract', roundness, enabled,
//             points: [{ x, y, sharp }] }]   // x/y normalisiert 0..1
//   activeId, dragIndex, hoverIndex, hoverEdge (nur auf dem aktiven Pfad),
//   nextSeq (fortlaufend für 'p1'… und 'Pfad 1'…).

const MODE_META = {
  replace: { symbol: '=', title: 'Ersetzen', color: '#f59e0b' },
  add: { symbol: '+', title: 'Hinzufügen', color: '#22c55e' },
  subtract: { symbol: '\u2212', title: 'Abziehen', color: '#ef4444' },
};

const ACTIVE_STROKE = '#38bdf8';
const ACTIVE_FILL = 'rgba(56, 189, 248, 0.16)';

function modeMeta(mode) {
  return MODE_META[mode] || MODE_META.replace;
}

// Abstand (px) von (cx, cy) zum Segment a–b (identisch zu app.js).
function distToSegmentPx(cx, cy, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const wx = cx - ax, wy = cy - ay;
  const len2 = vx * vx + vy * vy;
  let t = 0;
  if (len2 > 1e-9) t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
  return Math.hypot(cx - (ax + t * vx), cy - (ay + t * vy));
}

/**
 * Erzeugt den Vektorpfad-Controller.
 *
 * @param {object} deps
 * @param {(id: string) => Element|null} deps.el            DOM-Lookup
 * @param () => object|null deps.getDrawRect                selState.drawRect {dx,dy,dw,dh,iw,ih}
 * @param () => boolean deps.getCanInteract                 backendOnline && Projekt && kein Job
 * @param () => boolean deps.isActiveTool                   selectMode && tool === 'vector'
 * @param {(cx: number, cy: number) => [number, number]|null} deps.clientToWorkPx
 * @param () => void deps.redraw                            ruft drawSelectOverlay() auf
 * @param () => HTMLCanvasElement|null deps.getOverlayCanvas  #select-overlay
 * @param {(msg: string, kind?: string) => void} [deps.onStatus]  kurzes Feedback (optional)
 */
export function createVectorPathsController(deps = {}) {
  const el = typeof deps.el === 'function' ? deps.el : (id) => document.getElementById(id);
  const getDrawRect = typeof deps.getDrawRect === 'function' ? deps.getDrawRect : () => null;
  const getCanInteract = typeof deps.getCanInteract === 'function' ? deps.getCanInteract : () => true;
  const isActiveTool = typeof deps.isActiveTool === 'function' ? deps.isActiveTool : () => true;
  const redraw = typeof deps.redraw === 'function' ? deps.redraw : () => {};
  const getOverlayCanvas = typeof deps.getOverlayCanvas === 'function' ? deps.getOverlayCanvas : () => null;
  const status = typeof deps.onStatus === 'function' ? deps.onStatus : () => {};

  // ---------- Zustand ----------
  let paths = [];            // [{ id, name, mode, roundness, enabled, points }]
  let activeId = null;       // ID des aktiven Pfads oder null
  let dragIndex = -1;        // Index des gerade gezogenen Punkts (nur aktiver Pfad)
  let hoverIndex = -1;       // Index des Ankerpunkts unter dem Zeiger (-1 = keiner)
  let hoverEdge = -1;        // Index der Kante unter dem Zeiger (-1 = keine)
  let nextSeq = 1;           // fortlaufend für 'p1', 'p2', … und 'Pfad 1', 'Pfad 2', …

  // ---------- Hilfsfunktionen ----------

  function getActivePath() {
    if (!activeId) return null;
    return paths.find((p) => p.id === activeId) || null;
  }

  function getPaths() {
    return paths;
  }

  function resetInteractions() {
    dragIndex = -1;
    hoverIndex = -1;
    hoverEdge = -1;
    const cv = getOverlayCanvas();
    if (cv) cv.style.cursor = '';
  }

  function refresh() {
    renderControls();
    redraw();
  }

  // Client- → Overlay-Pixel (wie bisheriges clientToOverlayPx in app.js).
  function clientToOverlayPx(clientX, clientY) {
    const cv = getOverlayCanvas();
    if (!cv) return null;
    const rect = cv.getBoundingClientRect();
    return [clientX - rect.left, clientY - rect.top];
  }

  // Index des nächstgelegenen Ankerpunkts des aktiven Pfads zu (cx, cy) oder -1.
  function findPointAt(cx, cy, hitPx) {
    const dr = getDrawRect();
    const active = getActivePath();
    if (!dr || !active || active.points.length === 0) return -1;
    let best = -1;
    let bestD = hitPx;
    for (let i = 0; i < active.points.length; i++) {
      const p = active.points[i];
      const d = Math.hypot(cx - (dr.dx + p.x * dr.dw), cy - (dr.dy + p.y * dr.dh));
      if (d <= bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // Index der nächstgelegenen Kante (Punkt i → i+1 mod n) oder -1.
  function findEdgeAt(cx, cy, hitPx) {
    const dr = getDrawRect();
    const active = getActivePath();
    if (!dr || !active || active.points.length < 2) return -1;
    const pts = active.points;
    const n = pts.length;
    let best = -1;
    let bestD = hitPx;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const d = distToSegmentPx(
        cx, cy,
        dr.dx + a.x * dr.dw, dr.dy + a.y * dr.dh,
        dr.dx + b.x * dr.dw, dr.dy + b.y * dr.dh
      );
      if (d <= bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // ---------- Pfad-Verwaltung ----------

  /**
   * Garantiert einen aktiven Pfad für einen Linksklick ins Bild:
   * - Noch gar keine Pfade → neuen Pfad anlegen (Standard 'replace').
   * - Pfade vorhanden, aber keiner aktiv → letzten Pfad aktivieren.
   */
  function ensureActivePathForClick() {
    if (activeId && paths.some((p) => p.id === activeId)) return;
    if (paths.length === 0) {
      addPath('replace');
      return;
    }
    setActivePath(paths[paths.length - 1].id);
  }

  function setActivePath(id) {
    activeId = (id && paths.some((p) => p.id === id)) ? id : null;
    resetInteractions();
    refresh();
  }

  /**
   * Legt einen neuen Pfad an, macht ihn aktiv und aktualisiert UI + Overlay.
   * @param {'replace'|'add'|'subtract'} [defaultMode]
   */
  function addPath(defaultMode) {
    const mode = MODE_META[defaultMode] ? defaultMode : 'replace';
    const seq = nextSeq++;
    const path = {
      id: 'p' + seq,
      name: 'Pfad ' + seq,
      mode,
      roundness: mode === 'subtract' ? 0 : 24,
      enabled: true,
      points: [],
    };
    paths.push(path);
    activeId = path.id;
    resetInteractions();
    refresh();
    return path;
  }

  function deletePathById(id) {
    if (!id) return;
    const idx = paths.findIndex((p) => p.id === id);
    if (idx < 0) return;
    paths.splice(idx, 1);
    if (activeId === id) {
      // Nächster verfügbarer Pfad: vorheriger Eintrag, sonst nächster, sonst null.
      const nextPath = paths[idx] || paths[idx - 1] || null;
      activeId = nextPath ? nextPath.id : null;
    }
    resetInteractions();
    refresh();
  }

  function deleteActivePath() {
    deletePathById(activeId);
  }

  function undoLastPoint() {
    const active = getActivePath();
    if (!active || active.points.length === 0) return;
    active.points.pop();
    dragIndex = -1;
    hoverIndex = -1;
    hoverEdge = -1;
    refresh();
  }

  function clearActivePoints() {
    const active = getActivePath();
    if (!active) return;
    active.points = [];
    resetInteractions();
    refresh();
    status('Pfad geleert', 'info');
  }

  function setPathMode(id, mode) {
    const p = paths.find((q) => q.id === id);
    if (!p || !MODE_META[mode]) return;
    p.mode = mode;
    refresh();
  }

  function setPathEnabled(id, enabled) {
    const p = paths.find((q) => q.id === id);
    if (!p) return;
    p.enabled = !!enabled;
    refresh();
  }

  function setPathRoundness(id, value) {
    const p = paths.find((q) => q.id === id);
    if (!p) return;
    const n = Math.round(Number(value));
    p.roundness = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
    renderControls();
    redraw();
  }

  /**
   * Übernimmt den Vektor-Mask-Zustand aus einem Projekt.
   * v2: project.vector_mask.paths (Array) — v1: project.vector_mask.points
   * (Legacy, wird als einzelner Pfad 'p1' migriert). Ohne vector_mask: reset().
   */
  function loadFromProject(project) {
    paths = [];
    activeId = null;
    nextSeq = 1;
    resetInteractions();

    const vm = project ? project.vector_mask : null;
    let raw = null;
    if (vm && Array.isArray(vm.paths)) {
      raw = vm.paths;
    } else if (vm && Array.isArray(vm.points)) {
      // Legacy-v1-Migration: einzelne Punkte-Liste → ein Pfad.
      const mode = (vm.mode === 'add' || vm.mode === 'subtract') ? vm.mode : 'replace';
      raw = [{
        id: 'p1',
        name: 'Pfad 1',
        mode,
        roundness: (typeof vm.roundness === 'number' && vm.roundness >= 0) ? vm.roundness : (mode === 'subtract' ? 0 : 24),
        enabled: true,
        points: vm.points,
      }];
    }
    if (!raw || raw.length === 0) {
      refresh();
      return;
    }

    let maxSeq = 0;
    for (const rp of raw) {
      if (!rp || typeof rp !== 'object') continue;
      let id = (typeof rp.id === 'string' && rp.id) ? rp.id : null;
      if (!id) id = 'p' + nextSeq;
      const m = /^p(\d+)$/.exec(id);
      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
      const mode = MODE_META[rp.mode] ? rp.mode : 'replace';
      const points = Array.isArray(rp.points)
        ? rp.points
            .filter((p) => p && typeof p.x === 'number' && typeof p.y === 'number')
            .map((p) => ({ x: p.x, y: p.y, sharp: !!p.sharp }))
        : [];
      paths.push({
        id,
        name: (typeof rp.name === 'string' && rp.name) ? rp.name : 'Pfad ' + (paths.length + 1),
        mode,
        roundness: (typeof rp.roundness === 'number' && rp.roundness >= 0)
          ? rp.roundness
          : (mode === 'subtract' ? 0 : 24),
        enabled: rp.enabled !== false,
        points,
      });
    }
    if (paths.length === 0) {
      refresh();
      return;
    }
    nextSeq = Math.max(nextSeq, maxSeq + 1);
    activeId = paths[paths.length - 1].id;
    refresh();
  }

  /** Setzt alles zurück (ohne vector_mask wird so auf eine leere Liste gesetzt). */
  function reset() {
    paths = [];
    activeId = null;
    nextSeq = 1;
    resetInteractions();
    refresh();
  }

  /**
   * Baut das Submit-Payload für das Backend.
   * Nur Pfade mit >= 3 Punkten gehen ans Backend; Entwürfe werden übersprungen.
   */
  function getSubmitPayload() {
    const completePaths = paths
      .filter((p) => p.points.length >= 3)
      .map((p) => ({
        id: p.id,
        name: p.name,
        mode: p.mode,
        roundness: p.roundness,
        enabled: p.enabled,
        points: p.points.map((pt) => ({ x: pt.x, y: pt.y, sharp: !!pt.sharp })),
      }));
    const activeCompleteCount = completePaths.filter((p) => p.enabled).length;
    const apply = getCanInteract() && activeCompleteCount >= 1;
    return {
      payload: { version: 2, paths: completePaths },
      skippedDrafts: paths.length - completePaths.length,
      activeCompleteCount,
      apply,
    };
  }

  // ---------- Zeichnen ----------

  // Eckpunkt-Rundung (identisch zur Fillet-Logik in app.js / Backend):
  // pro Eckpunkt Ein-/Austrittspunkte A/B, verbunden über quadraticCurveTo.
  function traceClosedPath(ctx, P, radCanvas) {
    const n = P.length;
    const A = new Array(n);
    const B = new Array(n);
    for (let i = 0; i < n; i++) {
      const cur = P[i];
      const prev = P[(i - 1 + n) % n];
      const next = P[(i + 1) % n];
      const v1x = prev.x - cur.x, v1y = prev.y - cur.y;
      const v2x = next.x - cur.x, v2y = next.y - cur.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      // Fillet-Radius gedeckelt durch halbe Kantenlängen (wie im Backend).
      // Spitze Punkte (sharp=true) bleiben exakt eckig (d = 0).
      const d = (cur.sharp || radCanvas <= 0) ? 0 : Math.min(radCanvas, 0.48 * l1, 0.48 * l2);
      A[i] = (d > 0 && l1 > 1e-6)
        ? { x: cur.x + (v1x / l1) * d, y: cur.y + (v1y / l1) * d }
        : { x: cur.x, y: cur.y };
      B[i] = (d > 0 && l2 > 1e-6)
        ? { x: cur.x + (v2x / l2) * d, y: cur.y + (v2y / l2) * d }
        : { x: cur.x, y: cur.y };
    }
    ctx.beginPath();
    ctx.moveTo(A[0].x, A[0].y);
    for (let i = 0; i < n; i++) {
      if (!P[i].sharp && radCanvas > 0) {
        ctx.quadraticCurveTo(P[i].x, P[i].y, B[i].x, B[i].y);
      }
      const nextA = A[(i + 1) % n];
      ctx.lineTo(nextA.x, nextA.y);
    }
    ctx.closePath();
  }

  function toCanvasPx(pts, dr) {
    return pts.map((p) => ({
      x: dr.dx + p.x * dr.dw,
      y: dr.dy + p.y * dr.dh,
      sharp: !!p.sharp,
    }));
  }

  // Dünne, halbtransparente Kontur für andere (deaktivierte/aktive) Pfade.
  function drawGhostPath(ctx, path, dr, scale, dashed) {
    const P = toCanvasPx(path.points, dr);
    if (P.length === 0) return;
    const meta = modeMeta(path.mode);
    ctx.save();
    ctx.strokeStyle = meta.color;
    ctx.globalAlpha = dashed ? 0.28 : 0.55;
    ctx.lineWidth = dashed ? 1 : 1.3;
    if (dashed) ctx.setLineDash([3, 5]);
    if (P.length >= 3) {
      traceClosedPath(ctx, P, path.roundness * scale);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(P[0].x, P[0].y);
      for (let i = 1; i < P.length; i++) ctx.lineTo(P[i].x, P[i].y);
      if (P.length >= 2) ctx.stroke();
    }
    ctx.restore();
  }

  // Kräftige Darstellung des aktiven Pfads: Füllung, Kontur, Kanten-Hover-
  // Marker und ziehbare Eckpunkte (sharp = Raute, rund = Kreis).
  function drawActivePath(ctx, path, dr) {
    const P = toCanvasPx(path.points, dr);
    if (!P.length) return;
    ctx.save();
    if (P.length >= 3) {
      const scale = dr.iw > 0 ? dr.dw / dr.iw : 1;
      traceClosedPath(ctx, P, path.roundness * scale);
      ctx.fillStyle = ACTIVE_FILL;
      ctx.fill();
      ctx.strokeStyle = ACTIVE_STROKE;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else if (P.length === 2) {
      ctx.beginPath();
      ctx.moveTo(P[0].x, P[0].y);
      ctx.lineTo(P[1].x, P[1].y);
      ctx.strokeStyle = ACTIVE_STROKE;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
    // Hover-Kante: kleiner Marker im Mittelpunkt als Einfüge-Hinweis.
    if (hoverEdge >= 0 && hoverEdge < P.length) {
      const a = P[hoverEdge];
      const b = P[(hoverEdge + 1) % P.length];
      ctx.beginPath();
      ctx.arc((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.fill();
    }
    // Ankerpunkte: rund = Kreis (weiß/#0ea5e9), spitz = Raute (#fbbf24).
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      const hovered = i === hoverIndex;
      ctx.beginPath();
      if (p.sharp) {
        const s = hovered ? 8 : 6;
        ctx.moveTo(p.x, p.y - s);
        ctx.lineTo(p.x + s, p.y);
        ctx.lineTo(p.x, p.y + s);
        ctx.lineTo(p.x - s, p.y);
        ctx.closePath();
        ctx.fillStyle = '#fbbf24';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(12,14,17,0.85)';
        ctx.stroke();
      } else {
        ctx.arc(p.x, p.y, hovered ? 7 : 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0ea5e9';
        ctx.stroke();
      }
      // Erster Punkt: dezenter Außenring als Start-Markierung.
      if (i === 0) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, (p.sharp ? 8 : 5) + 5, 0, Math.PI * 2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * Zeichnet alle Pfade auf das Overlay-Canvas.
   * @param {CanvasRenderingContext2D} ctx
   * @param {{dx:number,dy:number,dw:number,dh:number,iw:number,ih:number}} dr
   */
  function drawOverlay(ctx, dr) {
    if (!ctx || !dr) return;
    const scale = dr.iw > 0 ? dr.dw / dr.iw : 1;
    // 1) Andere aktive Pfade: dünne, halbtransparente Modus-Kontur.
    for (const p of paths) {
      if (p.id === activeId) continue;
      if (p.enabled) drawGhostPath(ctx, p, dr, scale, false);
    }
    // 2) Deaktivierte Pfade: sehr dezent gestrichelt.
    for (const p of paths) {
      if (!p.enabled) drawGhostPath(ctx, p, dr, scale, true);
    }
    // 3) Aktiver Pfad: kräftig mit Bézier-Vorschau, Hover-Markern, Ankerpunkten.
    const active = getActivePath();
    if (active && active.enabled) drawActivePath(ctx, active, dr);
  }

  // ---------- Pointer-Interaktion (nur auf dem aktiven Pfad) ----------

  function handlePointerDown(e) {
    if (!isActiveTool()) return;
    if (e.button !== 0 && e.button !== 2) return;
    const c = clientToOverlayPx(e.clientX, e.clientY);
    if (!c) return;
    if (e.button === 2) {
      // Rechtsklick: nächstgelegenem Ankerpunkt löschen.
      const idx = findPointAt(c[0], c[1], 14);
      if (idx >= 0) {
        const active = getActivePath();
        if (active) active.points.splice(idx, 1);
        resetInteractions();
        refresh();
      }
      return;
    }
    // Linksklick: bei erstem Klick sicherstellen, dass ein aktiver Pfad existiert.
    ensureActivePathForClick();
    const active = getActivePath();
    if (!active) return;
    const pointIdx = findPointAt(c[0], c[1], 11);
    if (pointIdx >= 0) {
      // Vorhandenen Ankerpunkt verschieben.
      dragIndex = pointIdx;
      const cv = getOverlayCanvas();
      if (cv) {
        try { cv.setPointerCapture(e.pointerId); } catch (_) { /* optional */ }
      }
      redraw();
      renderControls();
      return;
    }
    const edgeIdx = findEdgeAt(c[0], c[1], 8);
    if (edgeIdx >= 0) {
      // Kantenklick: neuen Ankerpunkt in der Kantenmitte einfügen.
      const pts = active.points;
      const a = pts[edgeIdx];
      const b = pts[(edgeIdx + 1) % pts.length];
      pts.splice(edgeIdx + 1, 0, {
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
        sharp: false,
      });
    } else {
      // Freie Fläche: neuen Ankerpunkt anhängen (normalisiert 0..1).
      const dr = getDrawRect();
      if (dr) {
        active.points.push({
          x: Math.max(0, Math.min(1, (c[0] - dr.dx) / dr.dw)),
          y: Math.max(0, Math.min(1, (c[1] - dr.dy) / dr.dh)),
          sharp: false,
        });
      }
    }
    redraw();
    renderControls();
  }

  function handlePointerMove(e) {
    if (!isActiveTool()) return;
    const c = clientToOverlayPx(e.clientX, e.clientY);
    if (!c) return;
    const dr = getDrawRect();
    const active = getActivePath();
    const cv = getOverlayCanvas();
    if (dragIndex >= 0 && dr && active) {
      const p = active.points[dragIndex];
      if (p) {
        p.x = Math.max(0, Math.min(1, (c[0] - dr.dx) / dr.dw));
        p.y = Math.max(0, Math.min(1, (c[1] - dr.dy) / dr.dh));
        redraw();
      }
      if (cv) cv.style.cursor = 'grabbing';
      return;
    }
    // Hover-Feedback: Punkt → grab, Kante → copy, frei → crosshair.
    const pointIdx = findPointAt(c[0], c[1], 11);
    const edgeIdx = pointIdx >= 0 ? -1 : findEdgeAt(c[0], c[1], 8);
    if (pointIdx !== hoverIndex || edgeIdx !== hoverEdge) {
      hoverIndex = pointIdx;
      hoverEdge = edgeIdx;
      redraw();
    }
    if (cv) cv.style.cursor = pointIdx >= 0 ? 'grab' : (edgeIdx >= 0 ? 'copy' : 'crosshair');
  }

  function finishDrag() {
    if (dragIndex < 0) return;
    dragIndex = -1;
    const cv = getOverlayCanvas();
    if (cv) cv.style.cursor = '';
    redraw();
    renderControls();
  }

  function handlePointerLeave() {
    if (hoverIndex < 0 && hoverEdge < 0) return;
    hoverIndex = -1;
    hoverEdge = -1;
    const cv = getOverlayCanvas();
    if (cv) cv.style.cursor = '';
    redraw();
  }

  function handleDoubleClick(e) {
    if (!isActiveTool()) return;
    const c = clientToOverlayPx(e.clientX, e.clientY);
    if (!c) return;
    const idx = findPointAt(c[0], c[1], 14);
    if (idx >= 0) {
      const active = getActivePath();
      if (active && active.points[idx]) {
        active.points[idx].sharp = !active.points[idx].sharp;
        redraw();
      }
    }
  }

  /** Verdrahtet alle Pointer-Events auf das Overlay-Canvas (mit if-Schutz). */
  function bindOverlay() {
    const cv = getOverlayCanvas();
    if (!cv) return;
    cv.addEventListener('contextmenu', (e) => { e.preventDefault(); });
    cv.addEventListener('pointerdown', handlePointerDown);
    cv.addEventListener('pointermove', handlePointerMove);
    cv.addEventListener('pointerup', finishDrag);
    cv.addEventListener('pointercancel', finishDrag);
    cv.addEventListener('pointerleave', handlePointerLeave);
    cv.addEventListener('dblclick', handleDoubleClick);
  }

  // ---------- UI-Sync ----------

  function makeRow(path) {
    const meta = modeMeta(path.mode);
    const can = getCanInteract();
    const isActive = path.id === activeId;

    const row = document.createElement('div');
    row.className = 'vector-path-item' + (isActive ? ' is-active' : '');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = path.enabled;
    cb.disabled = !can;
    cb.title = path.enabled ? 'Pfad deaktivieren' : 'Pfad aktivieren';
    cb.addEventListener('change', () => setPathEnabled(path.id, cb.checked));

    const nameBtn = document.createElement('button');
    nameBtn.type = 'button';
    nameBtn.className = 'vector-path-name';
    nameBtn.textContent = path.name; // sicher: textContent, nie innerHTML
    nameBtn.title = isActive ? 'Aktiver Pfad' : 'Pfad aktivieren';
    nameBtn.addEventListener('click', () => setActivePath(path.id));

    const badge = document.createElement('span');
    badge.className = 'vector-path-badge is-' + path.mode;
    badge.textContent = meta.symbol;
    badge.title = meta.title;

    const count = document.createElement('span');
    count.className = 'vector-path-count';
    count.textContent = path.points.length + ' Pkt.';

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'vector-path-del';
    del.textContent = '\u00d7'; // ×
    del.title = 'Pfad löschen';
    del.disabled = !can;
    del.addEventListener('click', () => deletePathById(path.id));

    row.append(cb, nameBtn, badge, count, del);
    return row;
  }

  /** Synchronisiert Pfad-Liste, Rundungs-Slider, Modus-Auswahl und Buttons. */
  function renderControls() {
    const can = getCanInteract();
    const active = getActivePath();

    const list = el('vector-path-list');
    if (list) {
      list.textContent = '';
      for (const p of paths) list.appendChild(makeRow(p));
    }

    const roundSlider = el('vector-roundness');
    if (roundSlider) {
      roundSlider.value = String(active ? active.roundness : 0);
      roundSlider.disabled = !can || !active;
      const valEl = el('vector-roundness-val');
      if (valEl) valEl.textContent = String(active ? active.roundness : 0);
    }

    const modeSel = el('vector-mode');
    if (modeSel) {
      modeSel.value = active ? active.mode : 'replace';
      modeSel.disabled = !can || !active;
    }

    const undoBtn = el('btn-vector-undo');
    if (undoBtn) undoBtn.disabled = !can || !active || active.points.length === 0;
    const clearBtn = el('btn-vector-clear');
    if (clearBtn) clearBtn.disabled = !can || !active || active.points.length === 0;
    const deleteBtn = el('btn-vector-delete-path');
    if (deleteBtn) deleteBtn.disabled = !can || !active;
    const addBtn = el('btn-vector-add-path');
    if (addBtn) addBtn.disabled = !can;
    const applyBtn = el('btn-vector-apply');
    if (applyBtn) applyBtn.disabled = !getSubmitPayload().apply;
  }

  /** Verdrahtet die Vektor-Steuer-elemente (alles mit if-Schutz). */
  function bindControls() {
    const addBtn = el('btn-vector-add-path');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        const modeSel = el('vector-mode');
        const preferred = modeSel && MODE_META[modeSel.value] ? modeSel.value : 'replace';
        addPath(preferred);
      });
    }
    const deleteBtn = el('btn-vector-delete-path');
    if (deleteBtn) deleteBtn.addEventListener('click', deleteActivePath);
    const roundSlider = el('vector-roundness');
    if (roundSlider) {
      roundSlider.addEventListener('input', () => {
        const active = getActivePath();
        if (!active) return;
        setPathRoundness(active.id, roundSlider.value);
      });
    }
    const modeSel = el('vector-mode');
    if (modeSel) {
      modeSel.addEventListener('change', () => {
        const active = getActivePath();
        if (active) setPathMode(active.id, modeSel.value);
      });
    }
    const undoBtn = el('btn-vector-undo');
    if (undoBtn) undoBtn.addEventListener('click', undoLastPoint);
    const clearBtn = el('btn-vector-clear');
    if (clearBtn) clearBtn.addEventListener('click', clearActivePoints);
  }

  /** Kurzer Status-String für das Overlay-Hintext-Feld. */
  function getHintText() {
    const active = getActivePath();
    if (!active) {
      return paths.length
        ? 'Kein Pfad aktiv · Klick wählt den letzten Pfad'
        : 'Vektor: Klick = Punkt · Rechtsklick = löschen';
    }
    const meta = modeMeta(active.mode);
    return `${active.name} (${meta.symbol} ${meta.title}): ${active.points.length} Pkt.`
      + ' · Klick = Punkt · Rechtsklick = löschen';
  }

  return {
    // Zustand
    getPaths,
    getActivePath,
    getActiveId: () => activeId,
    // Pfad-Verwaltung
    ensureActivePathForClick,
    setActivePath,
    addPath,
    deleteActivePath,
    deletePathById,
    undoLastPoint,
    clearActivePoints,
    setPathMode,
    setPathEnabled,
    setPathRoundness,
    loadFromProject,
    reset,
    getSubmitPayload,
    // Zeichnen & Interaktion
    drawOverlay,
    handlePointerDown,
    handlePointerMove,
    finishDrag,
    handlePointerLeave,
    handleDoubleClick,
    bindOverlay,
    // UI
    renderControls,
    bindControls,
    getHintText,
  };
}

// ---------- Animierte Dokument-Annotationen (Phase 9.3) ----------

export const ANNOTATION_KINDS = {
  underline: { label: 'Unterstreichung' },
  circle: { label: 'Einkreisung' },
  marker: { label: 'Textmarker' },
};

export const ANNOTATION_STYLES = {
  ink: { label: 'Tinte', color: 'rgba(34, 24, 16, 0.88)', widthPx: 4.5 },
  red_pencil: { label: 'Rotstift', color: 'rgba(186, 42, 34, 0.86)', widthPx: 5.5 },
  marker: { label: 'Marker', color: 'rgba(242, 206, 72, 0.42)', widthPx: 22.0 },
};

function _hashSeed(str) {
  let h = 2166136261;
  const s = String(str || 'ann');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

export function normalizeAnnotation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = ANNOTATION_KINDS[raw.kind] ? raw.kind : 'underline';
  const style = ANNOTATION_STYLES[raw.style] ? raw.style : (kind === 'marker' ? 'marker' : 'ink');
  const startT = Math.max(0, Math.min(0.95, Number(raw.start_t ?? 0.15) || 0));
  const endT = Math.max(startT + 0.05, Math.min(1.0, Number(raw.end_t ?? 0.55) || 0.55));
  const thickness = Math.max(0.4, Math.min(3.0, Number(raw.thickness ?? 1.0) || 1.0));
  const pts = Array.isArray(raw.points)
    ? raw.points
      .filter((p) => p && typeof p.x === 'number' && typeof p.y === 'number')
      .map((p) => ({ x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) }))
    : [];
  if (pts.length < 2) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : ('ann_' + Date.now().toString(36)),
    kind,
    style,
    thickness,
    start_t: Number(startT.toFixed(3)),
    end_t: Number(endT.toFixed(3)),
    points: pts,
  };
}

function _buildAnnotationPolyline(ann, w, h) {
  const seed = _hashSeed(ann.id);
  const pts = ann.points;
  const out = [];

  if (ann.kind === 'circle') {
    const p0 = pts[0];
    const p1 = pts[pts.length - 1];
    const cx = ((p0.x + p1.x) * 0.5) * w;
    const cy = ((p0.y + p1.y) * 0.5) * h;
    const rx = Math.max(w * 0.018, Math.abs(p1.x - p0.x) * w * 0.54);
    const ry = Math.max(h * 0.014, Math.abs(p1.y - p0.y) * h * 0.62);
    const steps = 64;
    const startAngle = -2.35 + (seed - 0.5) * 0.4;
    const totalAngle = Math.PI * 2.09; // leichter natürlicher Überlapp
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const a = startAngle + f * totalAngle;
      const wobble = 1.0 + 0.035 * Math.sin(a * 3.0 + seed * 12.0) + 0.02 * Math.cos(a * 5.0 - seed * 7.0);
      const spiral = 1.0 + (f - 0.5) * 0.04;
      out.push({
        x: cx + Math.cos(a) * rx * wobble * spiral,
        y: cy + Math.sin(a) * ry * wobble * spiral,
      });
    }
    return out;
  }

  // 'underline' oder 'marker': bei 2 Punkten leicht organisch unterteilen,
  // bei >2 Punkten direkt entlang des Pfads samplen.
  if (pts.length === 2) {
    const x0 = pts[0].x * w;
    const y0 = pts[0].y * h;
    const x1 = pts[1].x * w;
    const y1 = pts[1].y * h;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const nx = len > 1e-3 ? -dy / len : 0;
    const ny = len > 1e-3 ? dx / len : 1;
    const steps = Math.max(12, Math.min(48, Math.round(len / 12)));
    const amp = ann.kind === 'marker' ? 1.0 : Math.min(2.6, Math.max(0.8, len * 0.006));
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const wave = Math.sin(f * Math.PI * (2.0 + seed * 2.0) + seed * 9.0) * amp * Math.sin(f * Math.PI);
      out.push({
        x: x0 + dx * f + nx * wave,
        y: y0 + dy * f + ny * wave,
      });
    }
    return out;
  }

  for (const p of pts) {
    out.push({ x: p.x * w, y: p.y * h });
  }
  return out;
}

function _strokePartialPolyline(ctx, poly, frac) {
  if (poly.length < 2 || frac <= 0) return;
  const segLens = [];
  let total = 0;
  for (let i = 1; i < poly.length; i++) {
    const d = Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y);
    segLens.push(d);
    total += d;
  }
  if (total <= 1e-3) return;
  const targetLen = total * Math.max(0, Math.min(1, frac));

  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const seg = segLens[i];
    if (acc + seg <= targetLen) {
      ctx.lineTo(poly[i + 1].x, poly[i + 1].y);
      acc += seg;
    } else {
      const rem = seg > 1e-6 ? (targetLen - acc) / seg : 0;
      const x = poly[i].x + (poly[i + 1].x - poly[i].x) * rem;
      const y = poly[i].y + (poly[i + 1].y - poly[i].y) * rem;
      ctx.lineTo(x, y);
      break;
    }
  }
  ctx.stroke();
}

/**
 * Rendert alle animierten Dokument-Annotationen deterministisch auf ein 2D-Canvas
 * für den Zeitpunkt ``progress`` (0..1).
 */
export function renderAnnotationsToCanvas(ctx, width, height, annotations, progress, draftAnnotation = null) {
  ctx.clearRect(0, 0, width, height);
  const scale = Math.max(0.5, width / 1024);
  const list = Array.isArray(annotations) ? annotations : [];

  const drawOne = (ann, forceFull) => {
    if (!ann || !Array.isArray(ann.points) || ann.points.length < 2) return;
    let frac = 1.0;
    if (!forceFull) {
      const span = Math.max(0.01, (ann.end_t ?? 0.55) - (ann.start_t ?? 0.15));
      const raw = (progress - (ann.start_t ?? 0.15)) / span;
      if (raw <= 0) return;
      const clamped = Math.max(0, Math.min(1, raw));
      // Sanftes Ease-Out für natürlichen Feder-/Stiftzug
      frac = 1 - Math.pow(1 - clamped, 2.2);
    }
    const styleMeta = ANNOTATION_STYLES[ann.style] || ANNOTATION_STYLES.ink;
    const isMarker = ann.kind === 'marker' || ann.style === 'marker';
    const baseW = isMarker ? Math.max(16, styleMeta.widthPx) : styleMeta.widthPx;
    const poly = _buildAnnotationPolyline(ann, width, height);

    ctx.save();
    ctx.lineCap = isMarker ? 'butt' : 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = styleMeta.color;
    ctx.lineWidth = Math.max(1.5, baseW * (ann.thickness || 1.0) * scale);
    if (forceFull) {
      ctx.globalAlpha = 0.72;
      ctx.setLineDash([8 * scale, 5 * scale]);
    }
    _strokePartialPolyline(ctx, poly, frac);
    ctx.restore();
  };

  for (const ann of list) {
    drawOne(ann, false);
  }
  if (draftAnnotation) {
    drawOne(draftAnnotation, true);
  }
}

export default createVectorPathsController;
