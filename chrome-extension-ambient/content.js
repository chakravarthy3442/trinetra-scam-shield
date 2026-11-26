(() => {
  if (window.__trinetraAmbientMounted) {
    return;
  }
  window.__trinetraAmbientMounted = true;

  const host = document.createElement('div');
  host.id = 'trinetra-ambient-root';
  host.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .wrapper {
      position: fixed;
      top: 16px;
      right: 18px;
      z-index: 2147483647;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 10px;
      user-select: none;
    }
    .orb-pill {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 6px 13px 6px 7px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.94);
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.35);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.32);
      cursor: grab;
      backdrop-filter: blur(10px);
      transition: transform 0.15s ease, border-color 0.2s ease;
    }
    .orb-pill:active { cursor: grabbing; }
    .orb-pill:hover { transform: translateY(-1px); }
    .orb-core {
      position: relative;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      background: radial-gradient(circle at 30% 30%, #38bdf8, #4f46e5 70%, #1e1b4b);
      box-shadow: 0 0 12px rgba(79, 70, 229, 0.6);
      transition: transform 0.12s ease, background 0.25s ease, box-shadow 0.25s ease;
      flex-shrink: 0;
    }
    .orb-ring {
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      border: 2px solid rgba(56, 189, 248, 0.55);
      opacity: 0;
      pointer-events: none;
    }
    .state-listening .orb-ring {
      opacity: 1;
      animation: trinetraPulse 1.6s infinite ease-out;
    }
    .state-analyzing .orb-core {
      background: radial-gradient(circle at 30% 30%, #93c5fd, #2563eb 70%, #1e3a8a);
      animation: trinetraSpinPulse 1.1s infinite ease-in-out;
    }
    .state-genuine .orb-core {
      background: radial-gradient(circle at 30% 30%, #6ee7b7, #059669 75%);
      box-shadow: 0 0 14px rgba(16, 185, 129, 0.7);
    }
    .state-suspicious .orb-core {
      background: radial-gradient(circle at 30% 30%, #fda4af, #e11d48 75%);
      box-shadow: 0 0 16px rgba(225, 29, 72, 0.85);
    }
    .state-suspicious .orb-ring {
      opacity: 1;
      border-color: rgba(244, 63, 94, 0.75);
      animation: trinetraPulse 1.1s infinite ease-out;
    }
    .state-inconclusive .orb-core {
      background: radial-gradient(circle at 30% 30%, #bae6fd, #334155 75%);
      box-shadow: 0 0 14px rgba(51, 65, 85, 0.7);
    }
    @keyframes trinetraPulse {
      0% { transform: scale(0.95); opacity: 0.85; }
      100% { transform: scale(1.45); opacity: 0; }
    }
    @keyframes trinetraSpinPulse {
      0%, 100% { transform: scale(0.95); }
      50% { transform: scale(1.08); }
    }
    .orb-text {
      display: flex;
      flex-direction: column;
      line-height: 1.15;
    }
    .orb-title { font-size: 12px; font-weight: 700; letter-spacing: 0.01em; }
    .orb-sub { font-size: 10px; color: #cbd5e1; }

    .popover {
      width: 356px;
      max-width: calc(100vw - 24px);
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #cbd5e1;
      border-radius: 16px;
      box-shadow: 0 20px 44px rgba(15, 23, 42, 0.28);
      overflow: hidden;
      display: none;
    }
    .popover.open { display: block; }

    .pop-head {
      background: #0f172a;
      color: #fff;
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .pop-brand { display: flex; flex-direction: column; gap: 2px; }
    .pop-brand strong { font-size: 13px; font-weight: 800; }
    .pop-brand span { font-size: 10px; color: #94a3b8; }

    .guard-toggle {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 999px;
      padding: 4px 10px;
      cursor: pointer;
      color: #fff;
      font-size: 11px;
      font-weight: 700;
    }
    .switch-track {
      width: 32px;
      height: 18px;
      border-radius: 999px;
      background: #475569;
      position: relative;
      transition: background 0.2s ease;
    }
    .switch-track.on { background: #10b981; }
    .switch-knob {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #fff;
      transition: transform 0.2s ease;
    }
    .switch-track.on .switch-knob { transform: translateX(14px); }
    .pop-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .icon-close-btn {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.08);
      color: #e2e8f0;
      display: grid;
      place-items: center;
      font-size: 13px;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
    }
    .icon-close-btn:hover {
      background: rgba(255, 255, 255, 0.2);
      color: #fff;
    }
    .orb-dismiss-btn {
      margin-left: 2px;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      border: none;
      background: rgba(255, 255, 255, 0.12);
      color: #cbd5e1;
      display: grid;
      place-items: center;
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      flex-shrink: 0;
    }
    .orb-dismiss-btn:hover {
      background: rgba(225, 29, 72, 0.85);
      color: #fff;
    }

    .pop-body {
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 75vh;
      overflow-y: auto;
    }
    .auth-banner {
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      color: #1e1b4b;
      border-radius: 10px;
      padding: 9px 10px;
      font-size: 11px;
      line-height: 1.4;
    }
    .controls-row {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .btn {
      border: none;
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      transition: opacity 0.15s ease, background 0.15s ease;
    }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary {
      flex: 1;
      background: #2563eb;
      color: #fff;
    }
    .btn-primary:hover:not(:disabled) { background: #1d4ed8; }
    .btn-outline {
      width: 100%;
      background: #fff;
      color: #0f172a;
      border: 1px solid #cbd5e1;
      font-size: 11px;
      padding: 8px 10px;
    }
    .btn-outline:hover:not(:disabled) { background: #f8fafc; }

    .rolling-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 7px 10px;
      font-size: 11px;
      color: #334155;
    }
    .meter-wrap {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .meter-meta {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #64748b;
    }
    .meter-track {
      height: 5px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .meter-fill {
      height: 100%;
      width: 0%;
      background: #4f46e5;
      transition: width 0.2s linear;
    }

    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .field label {
      display: block;
      font-size: 10px;
      font-weight: 700;
      color: #475569;
      margin-bottom: 3px;
    }
    .field input {
      width: 100%;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 6px 8px;
      font-size: 11px;
      color: #0f172a;
      background: #fff;
    }
    .settings-toggle {
      background: none;
      border: none;
      color: #64748b;
      font-size: 10px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      padding: 0;
    }
    .error-box {
      background: #fff1f2;
      border: 1px solid #fecdd3;
      color: #9f1239;
      border-radius: 9px;
      padding: 8px 10px;
      font-size: 11px;
    }
    .verdict-box {
      border-radius: 12px;
      border: 2px solid #cbd5e1;
      overflow: hidden;
    }
    .verdict-box.genuine { border-color: #6ee7b7; }
    .verdict-box.suspicious { border-color: #fda4af; }
    .verdict-box.inconclusive { border-color: #94a3b8; }

    .verdict-banner {
      padding: 9px 11px;
      color: #fff;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      font-weight: 800;
    }
    .verdict-box.genuine .verdict-banner { background: #059669; }
    .verdict-box.suspicious .verdict-banner { background: linear-gradient(90deg, #e11d48, #d97706); }
    .verdict-box.inconclusive .verdict-banner { background: #334155; color: #e0f2fe; }

    .verdict-inner {
      padding: 10px 11px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      background: #fff;
      font-size: 11px;
    }
    .safe-word-box {
      background: #fff1f2;
      border: 1px solid #fecdd3;
      color: #881337;
      border-radius: 8px;
      padding: 8px 9px;
      font-weight: 600;
      line-height: 1.35;
    }
    .score-line {
      display: flex;
      justify-content: space-between;
      color: #334155;
      font-size: 11px;
      background: #f8fafc;
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid #e2e8f0;
    }
    .disclaimer {
      font-size: 10px;
      color: #475569;
      line-height: 1.35;
    }
    .timeline-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      align-items: center;
    }
    .tl-chip {
      font-size: 10px;
      font-weight: 700;
      padding: 3px 7px;
      border-radius: 999px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      color: #334155;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .tl-chip.genuine { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
    .tl-chip.suspicious { background: #fff1f2; border-color: #fecdd3; color: #9f1239; }
    .tl-chip.inconclusive { background: #fffbeb; border-color: #fde68a; color: #92400e; }
    .hidden { display: none !important; }
  `;

  const wrapper = document.createElement('div');
  wrapper.className = 'wrapper';
  wrapper.innerHTML = `
    <div id="orbPill" class="orb-pill state-idle" title="Click to toggle Trinetra Ambient · Drag to move">
      <div id="orbCore" class="orb-core">
        <div class="orb-ring"></div>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
        </svg>
      </div>
      <div class="orb-text">
        <span class="orb-title">Trinetra Ambient</span>
        <span id="orbSub" class="orb-sub">Idle · Click to open</span>
      </div>
      <button id="dismissOrbBtn" type="button" class="orb-dismiss-btn" title="Stop listening and close Trinetra Ambient">✕</button>
    </div>

    <div id="popover" class="popover">
      <div class="pop-head">
        <div class="pop-brand">
          <strong>Trinetra Ambient</strong>
          <span id="healthLine">Meeting Voice Shield</span>
        </div>
        <div class="pop-actions">
          <button id="guardToggleBtn" type="button" class="guard-toggle">
            <span id="guardLabel">OFF</span>
            <span id="guardTrack" class="switch-track"><span class="switch-knob"></span></span>
          </button>
          <button id="closePopoverBtn" type="button" class="icon-close-btn" title="Close panel (Esc)">✕</button>
        </div>
      </div>

      <div class="pop-body">
        <div id="authBanner" class="auth-banner hidden">
          <strong>Grant Tab Audio Once:</strong> Click the <strong>Trinetra Ambient</strong> icon in Chrome's top-right toolbar once to authorize live audio capture for this tab.
        </div>

        <div class="controls-row">
          <button id="scanNowBtn" type="button" class="btn btn-primary">
            ⚡ Scan Last 12s Now
          </button>
        </div>

        <label class="rolling-row">
          <span><strong>Auto-Rolling Mode</strong> (every 12s)</span>
          <input id="autoRollingChk" type="checkbox" checked />
        </label>

        <div id="meterWrap" class="meter-wrap hidden">
          <div class="meter-meta">
            <span id="meterStatus">Listening to meeting audio...</span>
            <span id="bufferText">0.0s / 12s</span>
          </div>
          <div class="meter-track"><div id="bufferFill" class="meter-fill"></div></div>
        </div>

        <div class="field">
          <label for="transcriptInput">Suspicious Message / Chat Text (optional)</label>
          <input id="transcriptInput" type="text" placeholder='e.g., "send me money urgently via UPI"' />
        </div>

        <button id="settingsBtn" type="button" class="settings-toggle">
          ▸ Backend URL settings
        </button>
        <div id="settingsWrap" class="field hidden">
          <label for="backendInput">Backend API URL</label>
          <input id="backendInput" type="text" value="http://localhost:8000" />
        </div>

        <div id="errorBox" class="error-box hidden"></div>

        <div id="verdictBox" class="verdict-box hidden">
          <div class="verdict-banner">
            <span id="verdictBadge">-</span>
            <span id="verdictDuration"></span>
          </div>
          <div class="verdict-inner">
            <div id="safeWordBox" class="safe-word-box hidden">
              Do not send money yet. Ask for your family safe word and call back on their saved number.
            </div>
            <div class="score-line">
              <span id="scoreText">Score: -</span>
              <span id="verdictSubText">DetectifAI Aletheia</span>
            </div>
            <div id="speechCuesBox" class="safe-word-box hidden"></div>
            <div id="timelineRow" class="timeline-row hidden"></div>
            <p class="disclaimer">
              <strong>A score is evidence, not 100% proof.</strong> Call codecs or background noise can affect automated scores.
            </p>
            <button id="pdfBtn" type="button" class="btn btn-outline hidden">
              📄 Download Evidence PDF (1930)
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  shadow.appendChild(style);
  shadow.appendChild(wrapper);

  const els = {
    orbPill: shadow.getElementById('orbPill'),
    orbCore: shadow.getElementById('orbCore'),
    orbSub: shadow.getElementById('orbSub'),
    dismissOrbBtn: shadow.getElementById('dismissOrbBtn'),
    popover: shadow.getElementById('popover'),
    closePopoverBtn: shadow.getElementById('closePopoverBtn'),
    healthLine: shadow.getElementById('healthLine'),
    guardToggleBtn: shadow.getElementById('guardToggleBtn'),
    guardLabel: shadow.getElementById('guardLabel'),
    guardTrack: shadow.getElementById('guardTrack'),
    authBanner: shadow.getElementById('authBanner'),
    scanNowBtn: shadow.getElementById('scanNowBtn'),
    autoRollingChk: shadow.getElementById('autoRollingChk'),
    meterWrap: shadow.getElementById('meterWrap'),
    meterStatus: shadow.getElementById('meterStatus'),
    bufferText: shadow.getElementById('bufferText'),
    bufferFill: shadow.getElementById('bufferFill'),
    transcriptInput: shadow.getElementById('transcriptInput'),
    settingsBtn: shadow.getElementById('settingsBtn'),
    settingsWrap: shadow.getElementById('settingsWrap'),
    backendInput: shadow.getElementById('backendInput'),
    errorBox: shadow.getElementById('errorBox'),
    verdictBox: shadow.getElementById('verdictBox'),
    verdictBadge: shadow.getElementById('verdictBadge'),
    verdictDuration: shadow.getElementById('verdictDuration'),
    safeWordBox: shadow.getElementById('safeWordBox'),
    scoreText: shadow.getElementById('scoreText'),
    verdictSubText: shadow.getElementById('verdictSubText'),
    speechCuesBox: shadow.getElementById('speechCuesBox'),
    timelineRow: shadow.getElementById('timelineRow'),
    pdfBtn: shadow.getElementById('pdfBtn'),
  };

  let currentResult = null;
  let isArmed = false;

  // Draggable floating orb/pill (distinguishes click vs drag)
  let dragStart = null;
  let moved = false;

  els.orbPill.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target === els.dismissOrbBtn) return;
    const rect = wrapper.getBoundingClientRect();
    dragStart = {
      x: e.clientX,
      y: e.clientY,
      right: window.innerWidth - rect.right,
      top: rect.top,
    };
    moved = false;
    els.orbPill.setPointerCapture(e.pointerId);
  });

  els.orbPill.addEventListener('pointermove', (e) => {
    if (!dragStart) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    if (Math.hypot(dx, dy) > 5) moved = true;
    if (!moved) return;

    const nextRight = Math.max(8, Math.min(window.innerWidth - 180, dragStart.right - dx));
    const nextTop = Math.max(8, Math.min(window.innerHeight - 60, dragStart.top + dy));
    wrapper.style.right = `${nextRight}px`;
    wrapper.style.top = `${nextTop}px`;
  });

  els.orbPill.addEventListener('pointerup', (e) => {
    if (!dragStart) return;
    els.orbPill.releasePointerCapture(e.pointerId);
    const wasMoved = moved;
    dragStart = null;
    if (!wasMoved) {
      els.popover.classList.toggle('open');
    }
  });

  function applyPrefs(prefs) {
    if (!prefs) return;
    els.autoRollingChk.checked = Boolean(prefs.autoRolling);
    if (document.activeElement !== els.transcriptInput && prefs.manualTranscript != null) {
      els.transcriptInput.value = prefs.manualTranscript;
    }
    if (document.activeElement !== els.backendInput) {
      els.backendInput.value = prefs.backendUrl || 'http://localhost:8000';
    }
  }

  function applyState(state) {
    if (!state) return;
    isArmed = Boolean(state.isArmedForThisTab);
    currentResult = state.result || null;

    els.guardLabel.textContent = isArmed ? 'ON' : 'OFF';
    els.guardTrack.classList.toggle('on', isArmed);
    els.authBanner.classList.toggle('hidden', !state.needsToolbarAuth);
    els.meterWrap.classList.toggle('hidden', !isArmed);
    els.scanNowBtn.disabled = state.status === 'analyzing';

    const vState = state.verdictState || 'idle';
    els.orbPill.className = `orb-pill state-${vState}`;

    const scale = isArmed ? 1 + Math.min(0.24, (state.level || 0) / 380) : 1;
    els.orbCore.style.transform = `scale(${scale.toFixed(2)})`;

    const subMap = {
      idle: 'Idle · Click to open',
      listening: `Listening · ${Number(state.bufferedSeconds || 0).toFixed(0)}s/12s`,
      analyzing: 'Analyzing last 12s...',
      genuine: 'Likely Genuine',
      suspicious: 'Suspicious · Verify!',
      inconclusive: 'Inconclusive · Verify',
    };
    els.orbSub.textContent = subMap[vState] || 'Ready';

    if (isArmed) {
      const buf = Number(state.bufferedSeconds || 0);
      els.meterStatus.textContent =
        state.status === 'analyzing' ? 'Analyzing 12s window...' : 'Listening to tab audio...';
      els.bufferText.textContent = `${buf.toFixed(1)}s / 12s`;
      els.bufferFill.style.width = `${Math.min(100, Math.round((buf / 12) * 100))}%`;
    }

    if (state.error) {
      els.errorBox.textContent = state.error;
      els.errorBox.classList.remove('hidden');
    } else {
      els.errorBox.classList.add('hidden');
    }

    if (currentResult) {
      const label = currentResult.status_label || 'Inconclusive';
      const boxCls =
        label === 'Likely Genuine'
          ? 'genuine'
          : label === 'Suspicious / Needs Verification'
            ? 'suspicious'
            : 'inconclusive';
      els.verdictBox.className = `verdict-box ${boxCls}`;
      els.verdictBadge.textContent = label;
      els.verdictDuration.textContent =
        currentResult.duration_seconds != null ? `${currentResult.duration_seconds}s` : '';

      els.safeWordBox.classList.toggle('hidden', boxCls === 'genuine');
      const rawScore =
        typeof currentResult.score === 'number' ? currentResult.score.toFixed(3) : 'N/A';
      const rawV = (currentResult.verdict || 'unknown').toUpperCase();
      els.scoreText.textContent = `Aletheia: ${rawScore} (${rawV})`;
      els.verdictSubText.textContent =
        rawV === 'REAL' ? 'Human speech' : rawV === 'FAKE' ? 'AI-cloned' : 'Aletheia';

      const matched = currentResult.coercion_check?.matched_phrases || [];
      if (currentResult.coercion_check?.flagged || currentResult.detected_transcript) {
        els.speechCuesBox.classList.remove('hidden');
        if (currentResult.coercion_check?.flagged) {
          els.speechCuesBox.style.background = '#fffbeb';
          els.speechCuesBox.style.borderColor = '#fcd34d';
          els.speechCuesBox.style.color = '#78350f';
          const quote = currentResult.detected_transcript
            ? ` — "${currentResult.detected_transcript.slice(0, 110)}"`
            : '';
          els.speechCuesBox.textContent = `⚠️ Scam phrases (${matched.slice(0, 4).join(', ')})${quote}`;
        } else {
          els.speechCuesBox.style.background = '#f8fafc';
          els.speechCuesBox.style.borderColor = '#e2e8f0';
          els.speechCuesBox.style.color = '#334155';
          els.speechCuesBox.textContent = `Heard: "${currentResult.detected_transcript.slice(0, 120)}"`;
        }
      } else {
        els.speechCuesBox.classList.add('hidden');
      }

      els.pdfBtn.classList.toggle(
        'hidden',
        Boolean(currentResult.inconclusive_local || !currentResult.sha256_hash)
      );

      const timeline = Array.isArray(state.rollingTimeline) ? state.rollingTimeline : [];
      if (timeline.length > 0) {
        els.timelineRow.classList.remove('hidden');
        els.timelineRow.innerHTML = timeline
          .map(
            (item, idx) =>
              `<span class="tl-chip ${item.vState}" title="${item.time}">#${timeline.length - idx} ${item.score}</span>`
          )
          .join('');
      } else {
        els.timelineRow.classList.add('hidden');
      }
    } else {
      els.verdictBox.className = 'verdict-box hidden';
    }
  }

  function safeSendMessage(payload, callback) {
    if (!chrome.runtime?.id) return;
    try {
      chrome.runtime.sendMessage(payload, (resp) => {
        if (chrome.runtime.lastError) {
          return;
        }
        if (typeof callback === 'function') {
          callback(resp);
        }
      });
    } catch {
      // Ignore invalidated extension context after reload
    }
  }

  function readLiveCaptionsFromPage() {
    try {
      const selectors = [
        '.ytp-caption-segment',
        '[jsname="tgaKEf"]',
        '[data-is-auto-caption="true"]',
        '[class*="caption"]',
      ];
      const parts = [];
      for (const sel of selectors) {
        document.querySelectorAll(sel).forEach((el) => {
          const txt = (el.innerText || '').trim();
          if (txt && txt.length > 2) parts.push(txt);
        });
      }
      return Array.from(new Set(parts)).join(' ').slice(0, 600);
    } catch {
      return '';
    }
  }

  function pushPrefs() {
    const manual = els.transcriptInput.value.trim();
    const liveCaptions = manual ? '' : readLiveCaptionsFromPage();
    safeSendMessage({
      type: 'UI_UPDATE_PREFS',
      prefs: {
        autoRolling: els.autoRollingChk.checked,
        backendUrl: els.backendInput.value.trim() || 'http://localhost:8000',
        manualTranscript: manual,
        transcript: manual || liveCaptions,
      },
    });
  }

  els.closePopoverBtn.addEventListener('click', () => {
    els.popover.classList.remove('open');
  });

  els.dismissOrbBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  els.dismissOrbBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    els.popover.classList.remove('open');
    wrapper.classList.add('hidden');
    if (isArmed) {
      safeSendMessage({ type: 'UI_SET_GUARD', enabled: false });
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.popover.classList.contains('open')) {
      els.popover.classList.remove('open');
    }
  });

  els.guardToggleBtn.addEventListener('click', () => {
    safeSendMessage({
      type: 'UI_SET_GUARD',
      enabled: !isArmed,
    });
  });

  els.scanNowBtn.addEventListener('click', () => {
    pushPrefs();
    safeSendMessage({ type: 'UI_SCAN_NOW' });
  });

  els.autoRollingChk.addEventListener('change', pushPrefs);
  els.transcriptInput.addEventListener('change', pushPrefs);
  els.transcriptInput.addEventListener('input', pushPrefs);
  els.backendInput.addEventListener('change', pushPrefs);

  els.settingsBtn.addEventListener('click', () => {
    const open = !els.settingsWrap.classList.contains('hidden');
    els.settingsWrap.classList.toggle('hidden', open);
    els.settingsBtn.textContent = open
      ? '▸ Backend URL settings'
      : '▾ Backend URL settings';
  });

  els.pdfBtn.addEventListener('click', () => {
    if (!currentResult) return;
    els.pdfBtn.disabled = true;
    els.pdfBtn.textContent = 'Generating PDF...';
    safeSendMessage(
      { type: 'UI_DOWNLOAD_PDF', result: currentResult },
      (resp) => {
        els.pdfBtn.disabled = false;
        els.pdfBtn.textContent = '📄 Download Evidence PDF (1930)';
        if (!resp || !resp.ok) {
          els.errorBox.textContent = resp?.error || 'Could not generate PDF.';
          els.errorBox.classList.remove('hidden');
          return;
        }
        const binary = atob(resp.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = resp.filename || 'trinetra-evidence.pdf';
        a.click();
        URL.revokeObjectURL(url);
      }
    );
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;
    if (msg.type === 'TRINETRA_PING') {
      sendResponse({ ok: true });
      return true;
    }
    if (msg.type === 'TRINETRA_TOGGLE_POPOVER') {
      wrapper.classList.remove('hidden');
      els.popover.classList.toggle('open');
      return false;
    }
    if (msg.type === 'TRINETRA_STATE') {
      if (msg.openPopover) {
        wrapper.classList.remove('hidden');
        els.popover.classList.add('open');
      }
      applyPrefs(msg.prefs);
      applyState(msg.state);
      return false;
    }
    return false;
  });

  // Initial state & health sync
  safeSendMessage({ type: 'UI_GET_STATE' }, (resp) => {
    if (resp && resp.ok) {
      applyPrefs(resp.prefs);
      applyState(resp.state);
    }
  });

  safeSendMessage({ type: 'UI_CHECK_HEALTH' }, (resp) => {
    if (resp && resp.ok && resp.health?.detectif_configured) {
      els.healthLine.textContent = 'Backend Connected · API Ready';
    } else if (resp && resp.ok) {
      els.healthLine.textContent = 'Backend Connected · Key Missing';
    } else {
      els.healthLine.textContent = 'Backend Offline (localhost:8000)';
    }
  });
})();
