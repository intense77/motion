// Offline-Hilfesystem & kontextsensitive Kurzhilfe für docu-motion
// Alle Inhalte liegen zentral und ohne externe Abhängigkeiten vor (vorbereitet für locales/).

export const HELP_SECTIONS = [
  {
    id: 'quickstart',
    label: 'Schnellstart',
    title: 'In 4 Schritten zum fertigen Clip',
    intro:
      'docu-motion arbeitet vollständig offline. Wähle oben links zwischen Dokumenten-Flug und Foto mit 3D-Tiefe – alle Regler lassen sich jederzeit frei anpassen.',
    groups: [
      {
        heading: 'Dokumenten-Flug (Brief, Urkunde, Karte)',
        steps: [
          {
            title: '1. Quelle laden & Vorlage wählen',
            text: 'Bild per Drag & Drop auf die Bühne oder in das Upload-Feld ziehen. Modus „Dokumenten-Flug“ sowie das gewünschte Format (16:9, 9:16 oder 1:1) wählen und eine Stil-Vorlage anklicken (z. B. Dokument-Überflug, Ausschnitt-Fokus, Brief entsteht oder Brief faltet sich auf).'
          },
          {
            title: '2. Fokus, Hervorhebungen & Kamera setzen',
            text: 'In Tab 2 den gelben Fokus-Rahmen direkt auf dem Bild verschieben und an den Ecken anpassen. Optional Zeilen-Hervorhebungen zeichnen oder „Tinte & Papier analysieren“ starten. Danach die Kamera auf Start- und End-Ansicht schieben und jeweils „Übernehmen“ klicken.'
          },
          {
            title: '3. Look & Timing abstimmen',
            text: 'In Tab 3 Hintergrund-Unschärfe, Filmkorn, Vignette und Clip-Dauer (Standard: 6 s) festlegen. Für Ausstellungsmonitore bei Bedarf eine Endlosschleife aktivieren.'
          },
          {
            title: '4. MP4-Video exportieren',
            text: 'In Tab 4 Auflösung und Qualität prüfen und auf „Video exportieren“ klicken. Fertige Clips erscheinen direkt darunter zur Vorschau und zum Herunterladen.'
          }
        ]
      },
      {
        heading: 'Foto mit 3D-Tiefe (Porträt, Szene, Gemälde)',
        steps: [
          {
            title: '1. Bild laden, Tiefe berechnen & optional freistellen',
            text: 'Bild hochladen, Modus „Foto mit 3D-Tiefe“ wählen und „Tiefe berechnen“ starten. Für besonders saubere 3D-Bewegung danach „Hauptmotiv automatisch erkennen“ (oder Auswahl-Modus) und „Hintergrund auffüllen“ ausführen.'
          },
          {
            title: '2. 3D-Wirkung & Kamerafahrt einstellen',
            text: 'In Tab 2 die 3D-Bewegungsstärke und den Vordergrund-Abstand prüfen. Start- und End-Kamera festlegen und mit der Leertaste die Bewegung testen.'
          },
          {
            title: '3. Optik & Schleife verfeinern',
            text: 'In Tab 3 Unschärfe, Filmkorn, Vignette und dezentes Kamera-Atmen abstimmen. Für Kiosk-Monitore empfiehlt sich „Ping-Pong (hin & zurück)“.'
          },
          {
            title: '4. Exportieren & sichern',
            text: 'In Tab 4 das Video rendern. Ungespeicherte Projektänderungen werden oben links mit einem gelben Punkt angezeigt und mit „Speichern“ gesichert.'
          }
        ]
      }
    ]
  },
  {
    id: 'shortcuts',
    label: 'Tastenkürzel',
    title: 'Tastenkürzel & Bedienung auf der Bühne',
    intro:
      'Die wichtigsten Kürzel funktionieren direkt auf der Bühne, solange kein Textfeld aktiv ist.',
    shortcuts: [
      { keys: ['Leertaste'], desc: 'Wiedergabe starten oder pausieren' },
      { keys: ['Esc'], desc: 'Hilfe-Dialog, Info-Fenster oder Auswahl-Modus schließen' },
      { keys: ['?'], desc: 'Dieses Hilfe-Fenster öffnen oder schließen' },
      { keys: ['Maus ziehen'], desc: 'Kamera-Ausschnitt auf der Bühne verschieben' },
      { keys: ['Mausrad', '+', '−'], desc: 'Auf der Bühne oder im Auswahl-Modus zoomen' },
      { keys: ['↺'], desc: 'Kamera-Ansicht auf Ausgangsposition zurücksetzen (unten rechts)' },
      { keys: ['Leertaste', 'Ziehen'], desc: 'Im Auswahl-Modus: hineingezoomtes Bild verschieben (Panning)' },
      { keys: ['Drag & Drop'], desc: 'Bilddatei direkt auf die Bühne ziehen legt sofort ein Projekt an' }
    ],
    notes: [
      {
        heading: 'Vektor-Pfad im Auswahl-Modus',
        text: 'Klick setzt einen Punkt · Punkt ziehen verschiebt ihn · Klick auf eine Kante fügt einen Punkt ein · Rechtsklick löscht einen Punkt · Doppelklick wechselt zwischen runder und spitzer Ecke.'
      }
    ]
  },
  {
    id: 'troubleshooting',
    label: 'Problemlösungen',
    title: 'Häufige Fragen & schnelle Lösungen',
    intro:
      'Wenn ein Ausschnitt, Rand oder Export noch nicht optimal aussieht, helfen meist diese gezielten Schritte:',
    items: [
      {
        q: 'Ränder sauberer freistellen (Halos oder Fransen am Motiv)',
        a: 'Öffne den Auswahl-Modus und korrigiere Problemstellen mit „+ Punkt“ / „− Punkt“ oder „Pinsel +“ / „Radierer −“. Unter „Feinkorrektur & Werkzeuge“ hilft es oft, „Maske anpassen (px)“ leicht ins Minus (−1 bis −3 px) zu stellen. Danach unbedingt „3. Hintergrund auffüllen“ neu starten.'
      },
      {
        q: 'Doppelkonturen oder Geisterbilder hinter dem Motiv',
        a: 'Nach jeder Änderung an der Maske muss „3. Hintergrund auffüllen“ erneut ausgeführt werden. Bei großen freigestellten Motiven die Option „Extra sauber auffüllen“ aktivieren oder unter „Erweiterte Füll-Optionen“ den Füllbereich um einige Pixel erweitern.'
      },
      {
        q: 'Ruckelfreier Loop für Ausstellungsmonitore',
        a: 'Wähle in Tab 3 unter „Endlosschleife“ den Modus „Ping-Pong (hin & zurück)“ mit 0,5–1 s Haltepause an den Enden – oder „Überblendung (vorwärts)“ für eine durchgehende Fahrtrichtung. Für besonders ruhige Kiosk-Schleifen eignet sich die Vorlage „Lebendes Bild“.'
      },
      {
        q: 'Kleine historische Scans wirken im Video unscharf',
        a: 'Klicke in Tab 1 neben der Auflösungsanzeige auf „2× schärfen“. Die Bühnen-Auflösung wird lokal verdoppelt; die Originaldatei im Projektordner bleibt unangetastet.'
      },
      {
        q: 'Durchscheinende Rückseitenschrift bei „Brief entsteht“',
        a: 'Reduziere in Tab 2 die „Tinten-Empfindlichkeit“ und klicke erneut auf „Tinte & Papier analysieren“. Bei starken Flecken kannst du störende Bereiche im Auswahl-Modus wegmaskieren und „Eigene Maske nutzen“ aktivieren.'
      },
      {
        q: 'Einzelne Gebäude, Spiegel oder Fenster wirken im 3D-Foto verzerrt',
        a: 'Öffne in Tab 1 „Tiefenkarte korrigieren (Pinsel)“. Mit „═ Ebnen“ und der Pipette (oder Alt+Klick) gibst du Fassaden oder Türmen eine gleichmäßige Tiefe ohne Stufen; „Kanten-erhaltend glätten“ beruhigt unruhige Flächen.'
      },
      {
        q: 'Viele Archiv-Scans auf einmal verarbeiten oder zweisprachig (DE/EN) ausgeben',
        a: 'Für ganze Bilderserien nutze in Tab 1 „Mehrere Bilder auf einmal (Stapelverarbeitung)“. Für Ausstellungen mit deutscher und englischer Bauchbinde aktiviere in Tab 3 unter „Titel & Bildnachweis“ die Zweitsprache Englisch – in Tab 4 erscheint dann automatisch die Option für beide Sprachdateien (_de.mp4 + _en.mp4).'
      },
      {
        q: 'Video-Export dauert lange oder bricht ab',
        a: 'Prüfe in Tab 4 unter „Experten-Optionen“, ob ein Hardware-Encoder (z. B. h264_nvenc) aktiv ist; auf Systemen ohne NVENC greift automatisch libx264. Bei sehr langen 50-FPS-Loops zuerst einen kurzen Test in 1280×720 bei 25 FPS rendern.'
      }
    ]
  },
  {
    id: 'concepts',
    label: 'Funktionen',
    title: 'Wichtige Begriffe kurz erklärt',
    intro:
      'Kompakter Überblick über die Fachbegriffe in der Seitenleiste:',
    items: [
      {
        q: 'Tiefe berechnen (Tiefenkarte)',
        a: 'Ein lokales KI-Modell schätzt für jeden Bildpunkt die Entfernung zur Kamera. Helle Bereiche liegen vorn, dunkle hinten – daraus entsteht beim Schwenken der 3D-Parallax-Effekt.'
      },
      {
        q: 'Motiv freistellen & Hintergrund auffüllen (Inpainting)',
        a: 'Trennt das Hauptmotiv sauber als eigene Ebene vom Hintergrund und füllt die dahinterliegende Lücke automatisch auf. Dadurch bewegt sich das Motiv frei vor dem Hintergrund ohne Verzerrung.'
      },
      {
        q: 'Ausschnitt-Fokus (Dokument-Modus)',
        a: 'Hebt einen markierten Bereich (z. B. Siegel, Stempel, Unterschrift) räumlich vom Blatt ab und dunkelt das Umfeld sanft ab, damit der Blick sofort geführt wird.'
      },
      {
        q: 'Ping-Pong vs. Überblendung (Endlosschleife)',
        a: 'Ping-Pong spielt den Clip vorwärts und rückwärts ab – perfekt nahtlos ohne Schnitt. Überblendung blendet das Clip-Ende weich in den Anfang über und behält die Bewegungsrichtung bei.'
      },
      {
        q: 'Safe-Frame (gestrichelter Rahmen auf der Bühne)',
        a: 'Zeigt exakt den Bildausschnitt des gewählten Video-Formats (16:9, 9:16 oder 1:1), der später im MP4-Export sichtbar ist.'
      },
      {
        q: 'Auto-Regisseur (Tab 2)',
        a: 'Richtet Start- und End-Kamera mit einem Klick automatisch auf das erkannte Hauptmotiv aus – ideal als schneller Ausgangspunkt bei Hoch- oder Querformat-Fotos.'
      }
    ]
  },
  {
    id: 'about',
    label: 'Über & Lizenzen',
    title: 'Über docu-motion & Drittanbieter-Lizenzen',
    type: 'about'
  }
];

export const HELP_TIPS = {
  depth: {
    title: 'Tiefe berechnen',
    body: 'Schätzt lokal per KI für jeden Bildpunkt die Entfernung zur Kamera (Vorder- vs. Hintergrund). Die entstandene Tiefenkarte erzeugt beim Kameraschwenk den 3D-Parallax-Effekt.',
    section: 'concepts'
  },
  inpaint: {
    title: 'Hintergrund auffüllen',
    body: 'Rekonstruiert automatisch die verdeckte Fläche hinter dem freigestellten Motiv. Dadurch entstehen beim seitlichen 3D-Schwenk keine Lücken oder Doppelkonturen. Nach jeder Masken-Änderung neu ausführen.',
    section: 'troubleshooting'
  },
  loop: {
    title: 'Endlosschleife (Ping-Pong & Überblendung)',
    body: 'Ping-Pong fährt nahtlos vor und zurück (ideal für Ausstellungsmonitore, optional mit kurzer Haltepause). Überblendung behält die Fahrtrichtung bei und blendet das Ende weich in den Anfang.',
    section: 'troubleshooting'
  },
  cutout: {
    title: 'Ausschnitt-Fokus',
    body: 'Hebt den gewählten Fokus-Rahmen räumlich über das Dokument und dunkelt das Umfeld sanft ab – ideal für Siegel, Stempel, Karten-Details oder Unterschriften. Rahmen einfach direkt auf dem Bild ziehen.',
    section: 'quickstart'
  }
};

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderSectionBody(section) {
  const frag = document.createDocumentFragment();

  const h3 = createEl('h3', 'help-section-title', section.title);
  frag.appendChild(h3);
  if (section.intro) {
    frag.appendChild(createEl('p', 'help-section-intro', section.intro));
  }

  if (section.groups) {
    for (const group of section.groups) {
      const card = createEl('div', 'help-group');
      card.appendChild(createEl('h4', 'help-group-title', group.heading));
      const ol = createEl('ol', 'help-step-list');
      for (const step of group.steps) {
        const li = createEl('li', 'help-step-item');
        li.appendChild(createEl('strong', 'help-step-title', step.title));
        li.appendChild(createEl('p', 'help-step-text', step.text));
        ol.appendChild(li);
      }
      card.appendChild(ol);
      frag.appendChild(card);
    }
  }

  if (section.shortcuts) {
    const table = createEl('div', 'help-shortcut-list');
    for (const sc of section.shortcuts) {
      const row = createEl('div', 'help-shortcut-row');
      const keysWrap = createEl('div', 'help-keys');
      sc.keys.forEach((k, idx) => {
        if (idx > 0) keysWrap.appendChild(createEl('span', 'help-key-sep', '+'));
        keysWrap.appendChild(createEl('kbd', 'help-kbd', k));
      });
      row.appendChild(keysWrap);
      row.appendChild(createEl('div', 'help-shortcut-desc', sc.desc));
      table.appendChild(row);
    }
    frag.appendChild(table);
  }

  if (section.notes) {
    for (const note of section.notes) {
      const box = createEl('div', 'help-note-box');
      box.appendChild(createEl('strong', '', note.heading));
      box.appendChild(createEl('p', '', note.text));
      frag.appendChild(box);
    }
  }

  if (section.items) {
    const list = createEl('div', 'help-qa-list');
    for (const item of section.items) {
      const card = createEl('div', 'help-qa-item');
      card.appendChild(createEl('h4', 'help-qa-q', item.q));
      card.appendChild(createEl('p', 'help-qa-a', item.a));
      list.appendChild(card);
    }
    frag.appendChild(list);
  }

  return frag;
}

function renderAboutBody(data, onRetry) {
  const frag = document.createDocumentFragment();
  frag.appendChild(createEl('h3', 'help-section-title', 'Über docu-motion & Drittanbieter-Lizenzen'));

  if (!data) {
    const errBox = createEl('div', 'help-note-box');
    errBox.appendChild(createEl('strong', '', 'Backend nicht erreichbar (Offline-Dateiansicht)'));
    errBox.appendChild(
      createEl(
        'p',
        '',
        'Ohne laufenden lokalen Server können Profil- und Lizenzdaten nicht über /api/about geladen werden. Das vollständige Offline-Lizenzverzeichnis findest du direkt im Projektordner in THIRD_PARTY_LICENSES.md sowie config/licenses.json.'
      )
    );
    if (onRetry) {
      const retryBtn = createEl('button', 'help-retry-btn', 'Erneut laden');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', onRetry);
      errBox.appendChild(retryBtn);
    }
    frag.appendChild(errBox);
    return frag;
  }

  const appInfo = data.app || {};
  const hw = data.hardware || {};
  const gpus = Array.isArray(hw.gpus) && hw.gpus.length
    ? hw.gpus.map((g) => (g.vram_gib ? `${g.name} (${g.vram_gib} GB)` : g.name)).join(' · ')
    : 'Keine CUDA-GPU erkannt (CPU)';

  const metaCard = createEl('div', 'help-about-meta');
  const metaRows = [
    ['Anwendung', `${appInfo.name || 'docu-motion'} v${appInfo.version || '0.1.0'} · 100 % Offline`],
    ['Hardware-Profil', `${hw.profile_name || '–'} (${hw.execution_mode || '–'}, ${hw.dtype || '–'})`],
    ['Grafik / Geräte', `${gpus} · Interaktiv: ${hw.interactive_device || '–'}`],
    ['Video-Encoder', `${hw.selected_encoder || '–'}${Array.isArray(hw.available_encoders) && hw.available_encoders.length ? ` (verfügbar: ${hw.available_encoders.join(', ')})` : ''}`],
    ['Lizenzdatei', `${appInfo.license_doc || 'THIRD_PARTY_LICENSES.md'}${appInfo.updated ? ` · Stand: ${appInfo.updated}` : ''}`]
  ];
  for (const [k, v] of metaRows) {
    const row = createEl('div', 'help-about-row');
    row.appendChild(createEl('span', 'help-about-key', k));
    row.appendChild(createEl('span', 'help-about-val', v));
    metaCard.appendChild(row);
  }
  frag.appendChild(metaCard);

  if (Array.isArray(data.notes) && data.notes.length) {
    const noteBox = createEl('div', 'help-note-box');
    noteBox.appendChild(createEl('strong', '', 'Hinweise zu Offline-Betrieb & Codecs'));
    for (const n of data.notes) {
      noteBox.appendChild(createEl('p', '', n));
    }
    frag.appendChild(noteBox);
  }

  const categories = Array.isArray(data.categories) ? data.categories : [];
  for (const cat of categories) {
    const group = createEl('div', 'help-group');
    group.appendChild(createEl('h4', 'help-group-title', cat.title || 'Komponenten'));
    if (cat.description) {
      group.appendChild(createEl('p', 'help-section-intro', cat.description));
    }
    const list = createEl('div', 'help-lic-list');
    for (const item of cat.items || []) {
      const card = createEl('div', 'help-lic-item');
      const head = createEl('div', 'help-lic-head');
      head.appendChild(createEl('strong', 'help-lic-name', item.name || ''));
      if (item.license) {
        head.appendChild(createEl('span', 'help-lic-badge', item.license));
      }
      card.appendChild(head);
      if (item.usage) {
        card.appendChild(createEl('p', 'help-lic-usage', item.usage));
      }
      const subParts = [];
      if (item.copyright) subParts.push(item.copyright);
      if (item.location) subParts.push(`Ort: ${item.location}`);
      if (subParts.length) {
        card.appendChild(createEl('div', 'help-lic-sub', subParts.join(' · ')));
      }
      if (item.note) {
        card.appendChild(createEl('div', 'help-lic-note', item.note));
      }
      list.appendChild(card);
    }
    group.appendChild(list);
    frag.appendChild(group);
  }

  return frag;
}

export function initHelpSystem() {
  let activeSectionId = HELP_SECTIONS[0].id;
  let lastTriggerEl = null;
  let activeTipBtn = null;
  let aboutCache = null;
  let aboutPromise = null;

  // --- Help Modal ---
  const backdrop = createEl('div', 'help-backdrop hidden');
  backdrop.id = 'help-modal';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'help-modal-title');

  const dialog = createEl('div', 'help-dialog');
  const header = createEl('div', 'help-header');
  const titleWrap = createEl('div', 'help-title-wrap');
  const titleEl = createEl('h2', 'help-modal-title', 'Hilfe & Kurzanleitung');
  titleEl.id = 'help-modal-title';
  const badgeEl = createEl('span', 'help-offline-badge', 'Offline');
  titleWrap.appendChild(titleEl);
  titleWrap.appendChild(badgeEl);

  const closeBtn = createEl('button', 'help-close-btn', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Hilfe schließen');
  closeBtn.title = 'Schließen (Esc)';
  header.appendChild(titleWrap);
  header.appendChild(closeBtn);

  const nav = createEl('div', 'help-tabs');
  nav.setAttribute('role', 'tablist');

  const body = createEl('div', 'help-body');
  const footer = createEl('div', 'help-footer');
  footer.appendChild(createEl('span', 'help-footer-hint', 'Tipp: Mit Esc schließt du dieses Fenster jederzeit.'));
  const footerClose = createEl('button', 'primary', 'Schließen');
  footerClose.type = 'button';
  footer.appendChild(footerClose);

  dialog.appendChild(header);
  dialog.appendChild(nav);
  dialog.appendChild(body);
  dialog.appendChild(footer);
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);

  const tabButtons = new Map();
  for (const sec of HELP_SECTIONS) {
    const btn = createEl('button', 'help-tab-btn', sec.label);
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.dataset.helpSection = sec.id;
    btn.addEventListener('click', () => selectSection(sec.id));
    nav.appendChild(btn);
    tabButtons.set(sec.id, btn);
  }

  function loadAboutSection(forceReload) {
    if (forceReload) {
      aboutCache = null;
      aboutPromise = null;
    }
    if (aboutCache) {
      body.innerHTML = '';
      body.appendChild(renderAboutBody(aboutCache));
      body.scrollTop = 0;
      return;
    }
    body.innerHTML = '';
    body.appendChild(createEl('h3', 'help-section-title', 'Über docu-motion & Drittanbieter-Lizenzen'));
    body.appendChild(createEl('p', 'help-section-intro', 'Lade System- und Lizenzverzeichnis …'));

    if (!aboutPromise) {
      aboutPromise = fetch('/api/about', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
    }
    aboutPromise.then((data) => {
      aboutPromise = null;
      if (data) aboutCache = data;
      if (activeSectionId !== 'about') return;
      body.innerHTML = '';
      body.appendChild(renderAboutBody(data, () => loadAboutSection(true)));
      body.scrollTop = 0;
    });
  }

  function selectSection(id) {
    const sec = HELP_SECTIONS.find((s) => s.id === id) || HELP_SECTIONS[0];
    activeSectionId = sec.id;
    for (const [sid, btn] of tabButtons.entries()) {
      const isActive = sid === sec.id;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
    if (sec.type === 'about') {
      loadAboutSection(false);
      return;
    }
    body.innerHTML = '';
    body.appendChild(renderSectionBody(sec));
    body.scrollTop = 0;
  }

  function isModalOpen() {
    return !backdrop.classList.contains('hidden');
  }

  function openModal(sectionId, triggerEl) {
    closePopover();
    lastTriggerEl = triggerEl || document.activeElement;
    selectSection(sectionId || activeSectionId);
    backdrop.classList.remove('hidden');
    closeBtn.focus();
  }

  function closeModal() {
    if (!isModalOpen()) return;
    backdrop.classList.add('hidden');
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
      lastTriggerEl.focus();
    }
    lastTriggerEl = null;
  }

  closeBtn.addEventListener('click', closeModal);
  footerClose.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  // --- Contextual Info Popover ---
  const popover = createEl('div', 'help-popover hidden');
  popover.id = 'help-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-live', 'polite');

  const popHead = createEl('div', 'help-popover-head');
  const popTitle = createEl('strong', 'help-popover-title');
  const popClose = createEl('button', 'help-popover-close', '×');
  popClose.type = 'button';
  popClose.setAttribute('aria-label', 'Info schließen');
  popHead.appendChild(popTitle);
  popHead.appendChild(popClose);

  const popBody = createEl('p', 'help-popover-body');
  const popMore = createEl('button', 'help-popover-more', 'Mehr in der Hilfe →');
  popMore.type = 'button';

  popover.appendChild(popHead);
  popover.appendChild(popBody);
  popover.appendChild(popMore);
  document.body.appendChild(popover);

  let currentTipSection = 'quickstart';

  function isPopoverOpen() {
    return !popover.classList.contains('hidden');
  }

  function closePopover() {
    if (!isPopoverOpen()) return;
    popover.classList.add('hidden');
    if (activeTipBtn) {
      activeTipBtn.setAttribute('aria-expanded', 'false');
      activeTipBtn = null;
    }
  }

  function positionPopover(anchor) {
    const rect = anchor.getBoundingClientRect();
    const pad = 10;
    popover.style.left = '0px';
    popover.style.top = '0px';
    popover.classList.remove('hidden');
    const popRect = popover.getBoundingClientRect();

    let left = rect.right + 8;
    if (left + popRect.width > window.innerWidth - pad) {
      left = Math.max(pad, rect.left - popRect.width - 8);
    }
    if (left + popRect.width > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - popRect.width - pad);
    }

    let top = rect.top - 6;
    if (top + popRect.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - popRect.height - pad);
    }
    if (top < pad) top = pad;

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  function togglePopover(tipKey, btn) {
    const tip = HELP_TIPS[tipKey];
    if (!tip) return;
    if (isPopoverOpen() && activeTipBtn === btn) {
      closePopover();
      return;
    }
    if (activeTipBtn) activeTipBtn.setAttribute('aria-expanded', 'false');
    activeTipBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    popTitle.textContent = tip.title;
    popBody.textContent = tip.body;
    currentTipSection = tip.section || 'quickstart';
    positionPopover(btn);
  }

  popClose.addEventListener('click', closePopover);
  popMore.addEventListener('click', () => {
    const trigger = activeTipBtn;
    closePopover();
    openModal(currentTipSection, trigger);
  });

  // Wire header help button
  const openBtn = document.getElementById('btn-open-help');
  if (openBtn) {
    openBtn.addEventListener('click', () => openModal(activeSectionId, openBtn));
  }

  // Wire all contextual ?-tip buttons via delegation
  document.addEventListener('click', (e) => {
    const tipBtn = e.target.closest('[data-help-tip]');
    if (tipBtn) {
      e.preventDefault();
      e.stopPropagation();
      togglePopover(tipBtn.dataset.helpTip, tipBtn);
      return;
    }
    if (isPopoverOpen() && !popover.contains(e.target)) {
      closePopover();
    }
  });

  window.addEventListener('resize', () => {
    if (isPopoverOpen() && activeTipBtn) positionPopover(activeTipBtn);
  });

  // Capture-phase keyboard handling so Esc/Space do not leak to stage/selectMode
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        if (isPopoverOpen()) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const btn = activeTipBtn;
          closePopover();
          if (btn) btn.focus();
          return;
        }
        if (isModalOpen()) {
          e.preventDefault();
          e.stopImmediatePropagation();
          closeModal();
          return;
        }
      }
      if (isModalOpen() && e.code === 'Space') {
        const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
        if (tag !== 'BUTTON' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.stopImmediatePropagation();
        }
        return;
      }
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        if (isModalOpen()) closeModal();
        else openModal(activeSectionId, openBtn);
      }
    },
    true
  );

  // Expose minimal API for future extensions (e.g. Phase 10.2 "Über & Lizenzen")
  return {
    openModal,
    closeModal,
    selectSection
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHelpSystem, { once: true });
} else {
  initHelpSystem();
}
