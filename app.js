// 平興國小創客教室｜Gigo 積木牆互動教學主程式（平板一頁式零捲動版）
(function () {
  const DATA = window.GIGO_DATA;
  const STORAGE_KEY_RESET = "pingshing_gigo_reset_v1";
  const STORAGE_KEY_VOICE = "pingshing_gigo_voice_v1";
  const WALL_RATIO = 2000 / 1050;

  const CHAPTER_SHORT_LABELS = [
    "垂直骨牌",
    "上升軌道",
    "單擺分流",
    "齒輪骨牌",
    "電路風車",
    "斜坡收納"
  ];

  const RESET_SHORT_LABELS = [
    "垂直骨牌",
    "起點藍球",
    "上升軌道",
    "終點取球",
    "紫色單擺",
    "七組骨牌",
    "電池斷電"
  ];

  // ==================== 狀態管理 ====================
  const state = {
    activeTab: "explore",
    selectedMechId: DATA.mechanisms[0].id,
    checkpointMode: false,
    triggeredCheckpoints: new Set(),
    activeCheckpoint: null,
    subtitlesEnabled: {
      explain: true,
      action: true,
      reset: true
    },
    activeResetStepIdx: 0,
    resetStepLoop: false,
    checkedResetSteps: loadResetChecks(),
    reviewingAfterComplete: false,
    quizIndex: 0,
    quizAnswers: new Array(DATA.quizQuestions.length).fill(null),
    voiceGender: loadVoiceGender(),
    currentAudio: null,
    currentAudioKey: null,
    speakingBtn: null
  };

  function loadVoiceGender() {
    try {
      const v = localStorage.getItem(STORAGE_KEY_VOICE);
      if (v === "female" || v === "male") return v;
    } catch (_) {}
    return "female";
  }

  function saveVoiceGender(gender) {
    try {
      localStorage.setItem(STORAGE_KEY_VOICE, gender);
    } catch (_) {}
  }

  function loadResetChecks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_RESET);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return new Set(arr);
      }
    } catch (_) {}
    return new Set();
  }

  function saveResetChecks() {
    try {
      localStorage.setItem(STORAGE_KEY_RESET, JSON.stringify(Array.from(state.checkedResetSteps)));
    } catch (_) {}
  }

  // ==================== 工具函式 ====================
  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function findSubtitle(type, currentTime) {
    const list = DATA.subtitles[type] || [];
    for (let i = 0; i < list.length; i++) {
      if (currentTime >= list[i].start && currentTime < list[i].end) {
        return list[i].text;
      }
    }
    return "";
  }

  function seekAndPlay(videoEl, timeSec) {
    if (!videoEl) return;
    videoEl.dataset.seekingUntil = String(Date.now() + 800);
    const doSeek = () => {
      try {
        videoEl.currentTime = Math.max(0, timeSec);
      } catch (_) {}
      const p = videoEl.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    };
    if (videoEl.readyState >= 1) {
      doSeek();
    } else {
      videoEl.addEventListener("loadedmetadata", doSeek, { once: true });
      videoEl.load();
    }
  }

  function pauseAllVideos(exceptId) {
    ["explainVideo", "actionVideo", "resetVideo"].forEach((id) => {
      if (id === exceptId) return;
      const v = document.getElementById(id);
      if (v && !v.paused) v.pause();
    });
  }

  // 精準計算全景圖等比尺寸，確保平板各種比例下「零裁切、零捲動、熱區零偏移」
  function fitWallMap() {
    const mapCard = document.querySelector(".map-card");
    const stage = document.getElementById("wallMapStage");
    if (!mapCard || !stage) return;

    const style = window.getComputedStyle(mapCard);
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const availW = mapCard.clientWidth - padX;
    const availH = mapCard.clientHeight - padY;
    if (availW <= 0 || availH <= 0) return;

    let w, h;
    if (availW / availH > WALL_RATIO) {
      h = Math.floor(availH);
      w = Math.floor(h * WALL_RATIO);
    } else {
      w = Math.floor(availW);
      h = Math.floor(w / WALL_RATIO);
    }
    stage.style.width = w + "px";
    stage.style.height = h + "px";
  }

  // ==================== 語音朗讀（全站使用預錄台灣自然男女聲 MP3，瀏覽器語音作為備援） ====================
  function stopSpeaking() {
    if (state.currentAudio) {
      try {
        state.currentAudio.pause();
        state.currentAudio.currentTime = 0;
      } catch (_) {}
      state.currentAudio = null;
      state.currentAudioKey = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (state.speakingBtn) {
      state.speakingBtn.classList.remove("speaking");
      if (state.speakingBtn.dataset.origLabel) {
        state.speakingBtn.textContent = state.speakingBtn.dataset.origLabel;
      }
      state.speakingBtn = null;
    }
  }

  function playVoiceAudio(audioKey, fallbackText, btnEl) {
    const wasSame = state.speakingBtn === btnEl && state.currentAudioKey === audioKey;
    stopSpeaking();
    if (wasSame) return;

    const src = `media/tts/${state.voiceGender}/${audioKey}.mp3`;
    const audio = new Audio(src);
    state.currentAudio = audio;
    state.currentAudioKey = audioKey;

    if (btnEl) {
      if (!btnEl.dataset.origLabel) btnEl.dataset.origLabel = btnEl.textContent;
      btnEl.classList.add("speaking");
      btnEl.textContent = "⏹ 停止朗讀";
      state.speakingBtn = btnEl;
    }

    audio.addEventListener("ended", stopSpeaking);
    audio.addEventListener("error", () => {
      state.currentAudio = null;
      state.currentAudioKey = null;
      if (fallbackText) speakText(fallbackText, btnEl);
    });

    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        state.currentAudio = null;
        state.currentAudioKey = null;
        if (fallbackText) speakText(fallbackText, btnEl);
      });
    }
  }

  function syncVoiceSwitchUI() {
    document.querySelectorAll(".voice-opt").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.voice === state.voiceGender);
    });
  }

  function initVoiceSwitchers() {
    syncVoiceSwitchUI();
    document.querySelectorAll(".voice-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextGender = btn.dataset.voice;
        if (!nextGender || nextGender === state.voiceGender) return;
        const activeBtn = state.speakingBtn;
        const activeKey = state.currentAudioKey;
        state.voiceGender = nextGender;
        saveVoiceGender(nextGender);
        syncVoiceSwitchUI();
        // 若正在播放語音朗讀，立即切換成新聲線重播
        if (activeBtn && activeKey) {
          stopSpeaking();
          playVoiceAudio(activeKey, "", activeBtn);
        }
      });
    });
  }

  function speakText(text, btnEl) {
    if (!("speechSynthesis" in window)) {
      alert("目前的瀏覽器不支援語音朗讀功能，請改用 Chrome、Edge 或 Safari 開啟。");
      return;
    }
    const wasSameBtn = state.speakingBtn === btnEl;
    stopSpeaking();
    if (wasSameBtn) return;

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "zh-TW";
    utter.rate = 0.96;
    utter.pitch = 1.02;

    const voices = window.speechSynthesis.getVoices();
    const twVoice = voices.find((v) => /zh[-_]TW/i.test(v.lang)) || voices.find((v) => /zh/i.test(v.lang));
    if (twVoice) utter.voice = twVoice;

    if (btnEl) {
      if (!btnEl.dataset.origLabel) btnEl.dataset.origLabel = btnEl.textContent;
      btnEl.classList.add("speaking");
      btnEl.textContent = "⏹ 停止朗讀";
      state.speakingBtn = btnEl;
    }

    utter.onend = stopSpeaking;
    utter.onerror = stopSpeaking;
    window.speechSynthesis.speak(utter);
  }

  // ==================== 頁籤切換 ====================
  function switchTab(tabName) {
    state.activeTab = tabName;
    stopSpeaking();
    pauseAllVideos();

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `panel-${tabName}`);
    });

    if (tabName === "explore") {
      requestAnimationFrame(fitWallMap);
    }
  }

  function initTabs() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    const hashTab = (window.location.hash || "").replace("#", "");
    if (["explore", "action", "reset", "quiz"].includes(hashTab)) {
      switchTab(hashTab);
    }
  }

  // ==================== 速度控制共用綁定 ====================
  function initSpeedControls() {
    document.querySelectorAll(".speed-group").forEach((group) => {
      const targetId = group.dataset.target;
      const video = document.getElementById(targetId);
      group.querySelectorAll(".speed-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rate = parseFloat(btn.dataset.rate);
          if (video) video.playbackRate = rate;
          group.querySelectorAll(".speed-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
      });
    });

    const actionVideo = document.getElementById("actionVideo");
    if (actionVideo) {
      actionVideo.playbackRate = 0.5;
      actionVideo.addEventListener("play", () => {
        const activeSpeed = document.querySelector('.speed-group[data-target="actionVideo"] .speed-btn.active');
        if (activeSpeed) actionVideo.playbackRate = parseFloat(activeSpeed.dataset.rate);
      });
    }
  }

  // ==================== 模組 1：全景互動地圖 ＋ 解說劇院 ====================
  function renderHotspotsAndChapters() {
    const container = document.getElementById("hotspotContainer");
    const chapterGrid = document.getElementById("chapterGrid");
    container.innerHTML = "";
    chapterGrid.innerHTML = "";

    DATA.mechanisms.forEach((m) => {
      // 1. 熱區虛線框
      const region = document.createElement("div");
      region.className = "hotspot-region";
      region.dataset.mechId = m.id;
      region.style.left = m.box.x + "%";
      region.style.top = m.box.y + "%";
      region.style.width = m.box.w + "%";
      region.style.height = m.box.h + "%";
      region.style.setProperty("--spot-color", m.color);
      region.title = `第 ${m.num} 關：${m.name}`;
      region.addEventListener("click", () => selectMechanism(m.id, true));
      container.appendChild(region);

      // 2. 編號按鈕
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = "hotspot-pin";
      pin.dataset.mechId = m.id;
      pin.style.left = m.pin.x + "%";
      pin.style.top = m.pin.y + "%";
      pin.style.setProperty("--spot-color", m.color);
      pin.innerHTML = `<span class="pin-num">${m.num}</span><span class="pin-label">${m.shortName}</span>`;
      pin.addEventListener("click", (e) => {
        e.stopPropagation();
        selectMechanism(m.id, true);
      });
      container.appendChild(pin);

      // 3. 精簡 6 關快速鈕
      const ch = document.createElement("button");
      ch.type = "button";
      ch.className = "chapter-item";
      ch.dataset.mechId = m.id;
      ch.style.setProperty("--spot-color", m.color);
      ch.innerHTML = `
        <span class="chapter-num" style="background:${m.color};">${m.num}</span>
        <span class="chapter-name">${CHAPTER_SHORT_LABELS[m.num - 1] || m.shortName}</span>
      `;
      ch.addEventListener("click", () => selectMechanism(m.id, true));
      chapterGrid.appendChild(ch);
    });
  }

  function selectMechanism(mechId, playVideo) {
    const m = DATA.mechanisms.find((x) => x.id === mechId) || DATA.mechanisms[0];
    state.selectedMechId = m.id;

    document.querySelectorAll(".hotspot-region, .hotspot-pin, .chapter-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.mechId === m.id);
    });

    const pill = document.getElementById("mechPill");
    pill.textContent = `第 ${m.num} 關・${m.route}`;
    pill.style.background = m.badgeBg;
    pill.style.color = m.badgeText;

    document.getElementById("mechTitle").textContent = m.name;
    document.getElementById("mechSummary").textContent = m.summary;
    document.getElementById("mechKeyPoint").textContent = m.keyPoint.replace(/^觀察重點：/, "");
    document.getElementById("mechResetTip").textContent = m.resetTip;

    const tagsEl = document.getElementById("mechPrinciples");
    tagsEl.innerHTML = m.principles.map((p) => `<span class="principle-tag">⚙️ ${p}</span>`).join("");

    if (playVideo) {
      stopSpeaking();
      closeCheckpointOverlay();
      const explainVideo = document.getElementById("explainVideo");
      seekAndPlay(explainVideo, m.explainRange[0]);
    }
  }

  function initExploreModule() {
    renderHotspotsAndChapters();
    selectMechanism(DATA.mechanisms[0].id, false);

    // 監聽視窗與地圖容器尺寸變化，自動維持等比滿版
    const mapCard = document.querySelector(".map-card");
    if (typeof ResizeObserver !== "undefined" && mapCard) {
      new ResizeObserver(() => fitWallMap()).observe(mapCard);
    }
    window.addEventListener("resize", fitWallMap);
    requestAnimationFrame(fitWallMap);

    const arrowsBtn = document.getElementById("toggleArrowsBtn");
    const flowSvg = document.getElementById("flowSvgLayer");
    arrowsBtn.addEventListener("click", () => {
      const on = arrowsBtn.classList.toggle("active");
      flowSvg.classList.toggle("hidden", !on);
    });

    const labelsBtn = document.getElementById("toggleLabelsBtn");
    const wallStage = document.getElementById("wallMapStage");
    labelsBtn.addEventListener("click", () => {
      const on = labelsBtn.classList.toggle("active");
      wallStage.classList.toggle("hide-labels", !on);
    });

    document.getElementById("speakMechBtn").addEventListener("click", (e) => {
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      if (!m) return;
      pauseAllVideos();
      const fallback = `第${m.num}關，${m.name}。${m.summary} ${m.keyPoint} ${m.resetTip}`;
      playVoiceAudio(`mech-${m.id}`, fallback, e.currentTarget);
    });

    document.getElementById("playMechExplainBtn").addEventListener("click", () => {
      stopSpeaking();
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      if (m) seekAndPlay(document.getElementById("explainVideo"), m.explainRange[0]);
    });

    document.getElementById("jumpMechResetBtn").addEventListener("click", () => {
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      switchTab("reset");
      if (m) {
        const stepIdx = DATA.resetSteps.findIndex((s) => m.resetRange[0] >= s.start && m.resetRange[0] < s.end);
        if (stepIdx >= 0) {
          state.reviewingAfterComplete = true;
          selectResetStep(stepIdx, true);
        }
      }
    });

    document.getElementById("jumpMechActionBtn").addEventListener("click", () => {
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      switchTab("action");
      if (m) seekAndPlay(document.getElementById("actionVideo"), m.actionRange[0]);
    });

    const explainVideo = document.getElementById("explainVideo");
    const explainSub = document.getElementById("explainSubtitle");
    const explainSubToggle = document.getElementById("explainSubToggle");
    const cpModeBtn = document.getElementById("checkpointModeBtn");

    explainSubToggle.addEventListener("click", () => {
      state.subtitlesEnabled.explain = !state.subtitlesEnabled.explain;
      explainSubToggle.classList.toggle("active", state.subtitlesEnabled.explain);
      explainSubToggle.textContent = state.subtitlesEnabled.explain ? "📝 字幕：開" : "📝 字幕：關";
      explainSub.classList.toggle("hidden", !state.subtitlesEnabled.explain);
    });

    cpModeBtn.addEventListener("click", () => {
      state.checkpointMode = !state.checkpointMode;
      state.triggeredCheckpoints.clear();
      cpModeBtn.classList.toggle("checkpoint-on", state.checkpointMode);
      cpModeBtn.textContent = state.checkpointMode ? "💡 互動提問：開" : "💡 互動提問：關";
    });

    explainVideo.addEventListener("timeupdate", () => {
      const t = explainVideo.currentTime;

      if (state.subtitlesEnabled.explain) {
        const line = findSubtitle("explain", t);
        if (line) explainSub.textContent = line;
      }

      const seekGuard = parseInt(explainVideo.dataset.seekingUntil || "0", 10);
      const matchedMech = DATA.mechanisms.find((m) => t >= m.explainRange[0] && t < m.explainRange[1]);
      if (Date.now() > seekGuard && matchedMech && matchedMech.id !== state.selectedMechId && !explainVideo.paused) {
        selectMechanism(matchedMech.id, false);
      }

      if (state.checkpointMode && !state.activeCheckpoint && !explainVideo.paused) {
        const cp = DATA.videoCheckpoints.find(
          (c) => !state.triggeredCheckpoints.has(c.id) && t >= c.time && t < c.time + 1.2
        );
        if (cp) {
          state.triggeredCheckpoints.add(cp.id);
          openCheckpointOverlay(cp);
        }
      }
    });

    explainVideo.addEventListener("seeked", () => {
      if (explainVideo.currentTime < 2) {
        state.triggeredCheckpoints.clear();
      }
    });

    document.getElementById("cpSkipBtn").addEventListener("click", () => {
      closeCheckpointOverlay();
      explainVideo.play().catch(() => {});
    });

    document.getElementById("cpContinueBtn").addEventListener("click", () => {
      closeCheckpointOverlay();
      explainVideo.play().catch(() => {});
    });

    document.getElementById("cpSpeakBtn").addEventListener("click", (e) => {
      const cp = state.activeCheckpoint;
      if (!cp) return;
      const fallback = `${cp.title}。${cp.question}。` + cp.options.map((o, i) => `選項${String.fromCharCode(65 + i)}，${o}`).join("。");
      playVoiceAudio(cp.id, fallback, e.currentTarget);
    });
  }

  function openCheckpointOverlay(cp) {
    const explainVideo = document.getElementById("explainVideo");
    explainVideo.pause();
    state.activeCheckpoint = cp;

    document.getElementById("cpBadge").textContent = cp.title;
    document.getElementById("cpQuestion").textContent = cp.question;

    const optsEl = document.getElementById("cpOptions");
    const fbEl = document.getElementById("cpFeedback");
    const contBtn = document.getElementById("cpContinueBtn");
    const skipBtn = document.getElementById("cpSkipBtn");

    optsEl.innerHTML = "";
    fbEl.classList.remove("show");
    fbEl.textContent = "";
    contBtn.style.display = "none";
    skipBtn.style.display = "inline-flex";

    cp.options.forEach((optText, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cp-opt-btn";
      b.textContent = `${String.fromCharCode(65 + idx)}. ${optText}`;
      b.addEventListener("click", () => {
        const allBtns = optsEl.querySelectorAll(".cp-opt-btn");
        allBtns.forEach((btn, i) => {
          btn.disabled = true;
          if (i === cp.correct) btn.classList.add("correct");
          else if (i === idx && idx !== cp.correct) btn.classList.add("wrong");
        });
        const isRight = idx === cp.correct;
        fbEl.textContent = (isRight ? "✅ " : "💡 再看一次重點：") + cp.feedback;
        fbEl.classList.add("show");
        contBtn.style.display = "inline-flex";
        skipBtn.style.display = "none";
      });
      optsEl.appendChild(b);
    });

    document.getElementById("checkpointOverlay").classList.add("show");
  }

  function closeCheckpointOverlay() {
    stopSpeaking();
    state.activeCheckpoint = null;
    document.getElementById("checkpointOverlay").classList.remove("show");
  }

  // ==================== 模組 2：12 秒全程作動觀察室 ====================
  function initActionModule() {
    const grid = document.getElementById("actionStagesGrid");
    const actionVideo = document.getElementById("actionVideo");
    const actionSub = document.getElementById("actionSubtitle");
    const actionSubToggle = document.getElementById("actionSubToggle");

    grid.innerHTML = "";
    DATA.actionStages.forEach((st) => {
      const card = document.createElement("div");
      card.className = "stage-card";
      card.dataset.stageId = st.id;
      card.style.setProperty("--stage-color", st.color);
      card.innerHTML = `
        <div class="stage-top">
          <span class="stage-route" style="background:${st.color};">${st.route}</span>
          <span class="stage-sec">${st.start.toFixed(1)}–${Math.min(12, st.end).toFixed(1)}s</span>
        </div>
        <h3 class="stage-title">${st.label}</h3>
        <p class="stage-desc">${st.desc}</p>
      `;
      card.addEventListener("click", () => {
        seekAndPlay(actionVideo, st.start);
      });
      grid.appendChild(card);
    });

    document.getElementById("actionReplayBtn").addEventListener("click", () => {
      seekAndPlay(actionVideo, 0);
    });

    document.getElementById("actionPlayToggleBtn").addEventListener("click", () => {
      if (actionVideo.paused) actionVideo.play().catch(() => {});
      else actionVideo.pause();
    });

    actionSubToggle.addEventListener("click", () => {
      state.subtitlesEnabled.action = !state.subtitlesEnabled.action;
      actionSubToggle.classList.toggle("active", state.subtitlesEnabled.action);
      actionSubToggle.textContent = state.subtitlesEnabled.action ? "📝 字幕：開" : "📝 字幕：關";
      actionSub.classList.toggle("hidden", !state.subtitlesEnabled.action);
    });

    actionVideo.addEventListener("timeupdate", () => {
      const t = actionVideo.currentTime;
      if (state.subtitlesEnabled.action) {
        const line = findSubtitle("action", t);
        if (line) actionSub.textContent = line;
      }

      DATA.actionStages.forEach((st) => {
        const el = grid.querySelector(`[data-stage-id="${st.id}"]`);
        if (!el) return;
        const isActive = t >= st.start && t < st.end;
        const isPassed = t >= st.end;
        el.classList.toggle("active", isActive);
        el.classList.toggle("passed", isPassed);
      });
    });
  }

  // ==================== 模組 3：機關復歸 7 步驟單步聚焦 SOP（免捲動） ====================
  function renderResetStepperAndFocus() {
    const strip = document.getElementById("resetStepperStrip");
    const total = DATA.resetSteps.length;
    const done = state.checkedResetSteps.size;
    const pct = Math.round((done / total) * 100);
    const allDone = done === total;

    // 進度條與頂部計數
    document.getElementById("resetProgressText").textContent = `已完成 ${done} / ${total} 步（${pct}%）`;
    document.getElementById("resetProgressFill").style.width = pct + "%";
    document.getElementById("headerResetCount").textContent = `${done}/${total}`;

    // 7 步驟快選條
    strip.innerHTML = "";
    DATA.resetSteps.forEach((step, idx) => {
      const isChecked = state.checkedResetSteps.has(step.id);
      const isActive = idx === state.activeResetStepIdx;
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = `stepper-pill${isChecked ? " checked" : ""}${isActive ? " active" : ""}`;
      pill.innerHTML = `
        <span class="stepper-circle">${isChecked ? "✓" : step.stepNum}</span>
        <span class="stepper-short">${RESET_SHORT_LABELS[idx] || ("步驟" + step.stepNum)}</span>
      `;
      pill.addEventListener("click", () => {
        state.reviewingAfterComplete = true;
        selectResetStep(idx, true);
      });
      strip.appendChild(pill);
    });

    // 決定顯示「單步聚焦卡」還是「100% 慶祝卡」
    const showCelebration = allDone && !state.reviewingAfterComplete;
    const focusCard = document.getElementById("resetFocusCard");
    const completeCard = document.getElementById("resetCompleteBanner");

    focusCard.style.display = showCelebration ? "none" : "flex";
    completeCard.classList.toggle("show", showCelebration);

    // 填寫單步聚焦卡內容
    const step = DATA.resetSteps[state.activeResetStepIdx];
    const stepChecked = state.checkedResetSteps.has(step.id);

    focusCard.classList.toggle("is-checked", stepChecked);
    const badge = document.getElementById("focusStepBadge");
    badge.textContent = `步驟 ${step.stepNum} / ${total}・${step.badge}`;
    badge.style.background = step.badgeColor;

    document.getElementById("focusStepTime").textContent = `示範片段 ${formatTime(step.start)} – ${formatTime(step.end)}`;

    const donePill = document.getElementById("focusDonePill");
    donePill.textContent = stepChecked ? "✅ 已完成" : "⬜ 待復歸";
    donePill.classList.toggle("done", stepChecked);

    document.getElementById("focusStepTitle").textContent = step.title;
    document.getElementById("focusStepDetail").textContent = step.detail;
    document.getElementById("focusStepWarning").textContent = "⚠️ 防呆提醒：" + step.warning;

    // 底部大按鈕狀態
    const checkBtn = document.getElementById("resetToggleCheckBtn");
    checkBtn.classList.toggle("is-checked", stepChecked);
    checkBtn.textContent = stepChecked ? "↩ 取消這一步勾選" : `✅ 我已完成步驟 ${step.stepNum}！`;

    document.getElementById("resetPrevBtn").disabled = state.activeResetStepIdx === 0;
    document.getElementById("resetNextBtn").disabled = state.activeResetStepIdx === total - 1;
  }

  function selectResetStep(idx, playClip) {
    state.activeResetStepIdx = Math.max(0, Math.min(DATA.resetSteps.length - 1, idx));
    stopSpeaking();
    renderResetStepperAndFocus();
    if (playClip) {
      const step = DATA.resetSteps[state.activeResetStepIdx];
      seekAndPlay(document.getElementById("resetVideo"), step.start);
    }
  }

  function initResetModule() {
    renderResetStepperAndFocus();

    const resetVideo = document.getElementById("resetVideo");
    const resetSub = document.getElementById("resetSubtitle");
    const resetSubToggle = document.getElementById("resetSubToggle");
    const resetLoopBtn = document.getElementById("resetLoopBtn");

    document.getElementById("focusPlayBtn").addEventListener("click", () => {
      stopSpeaking();
      const step = DATA.resetSteps[state.activeResetStepIdx];
      seekAndPlay(resetVideo, step.start);
    });

    document.getElementById("focusSpeakBtn").addEventListener("click", (e) => {
      pauseAllVideos();
      const step = DATA.resetSteps[state.activeResetStepIdx];
      const fallback = `復歸步驟${step.stepNum}，${step.title}。${step.detail} 防呆提醒：${step.warning}`;
      playVoiceAudio(`reset-${step.id}`, fallback, e.currentTarget);
    });

    document.getElementById("resetPrevBtn").addEventListener("click", () => {
      state.reviewingAfterComplete = true;
      selectResetStep(state.activeResetStepIdx - 1, false);
    });

    document.getElementById("resetNextBtn").addEventListener("click", () => {
      state.reviewingAfterComplete = true;
      selectResetStep(state.activeResetStepIdx + 1, false);
    });

    document.getElementById("resetToggleCheckBtn").addEventListener("click", () => {
      const step = DATA.resetSteps[state.activeResetStepIdx];
      if (state.checkedResetSteps.has(step.id)) {
        state.checkedResetSteps.delete(step.id);
        state.reviewingAfterComplete = true;
      } else {
        state.checkedResetSteps.add(step.id);
        if (state.checkedResetSteps.size === DATA.resetSteps.length) {
          state.reviewingAfterComplete = false;
        } else {
          // 自動跳到下一個尚未完成的步驟
          const nextUnchecked = DATA.resetSteps.findIndex(
            (s, i) => i > state.activeResetStepIdx && !state.checkedResetSteps.has(s.id)
          );
          const fallbackUnchecked = DATA.resetSteps.findIndex((s) => !state.checkedResetSteps.has(s.id));
          if (nextUnchecked >= 0) state.activeResetStepIdx = nextUnchecked;
          else if (fallbackUnchecked >= 0) state.activeResetStepIdx = fallbackUnchecked;
        }
      }
      saveResetChecks();
      renderResetStepperAndFocus();
    });

    document.getElementById("resetReviewStepsBtn").addEventListener("click", () => {
      state.reviewingAfterComplete = true;
      renderResetStepperAndFocus();
    });

    resetSubToggle.addEventListener("click", () => {
      state.subtitlesEnabled.reset = !state.subtitlesEnabled.reset;
      resetSubToggle.classList.toggle("active", state.subtitlesEnabled.reset);
      resetSubToggle.textContent = state.subtitlesEnabled.reset ? "📝 字幕：開" : "📝 字幕：關";
      resetSub.classList.toggle("hidden", !state.subtitlesEnabled.reset);
    });

    resetLoopBtn.addEventListener("click", () => {
      state.resetStepLoop = !state.resetStepLoop;
      resetLoopBtn.classList.toggle("active", state.resetStepLoop);
      resetLoopBtn.textContent = state.resetStepLoop ? "🔁 單步循環：開" : "🔁 單步循環：關";
    });

    resetVideo.addEventListener("timeupdate", () => {
      const t = resetVideo.currentTime;
      if (state.subtitlesEnabled.reset) {
        const line = findSubtitle("reset", t);
        if (line) resetSub.textContent = line;
      }

      if (state.resetStepLoop && !resetVideo.paused) {
        const curStep = DATA.resetSteps[state.activeResetStepIdx];
        if (curStep && t >= curStep.end) {
          resetVideo.currentTime = curStep.start;
          return;
        }
      }

      const seekGuard = parseInt(resetVideo.dataset.seekingUntil || "0", 10);
      if (!state.resetStepLoop && !resetVideo.paused && Date.now() > seekGuard) {
        const idx = DATA.resetSteps.findIndex((s) => t >= s.start && t < s.end);
        if (idx >= 0 && idx !== state.activeResetStepIdx) {
          state.activeResetStepIdx = idx;
          renderResetStepperAndFocus();
        }
      }
    });

    const resetAllChecks = () => {
      state.checkedResetSteps.clear();
      state.reviewingAfterComplete = false;
      state.activeResetStepIdx = 0;
      saveResetChecks();
      renderResetStepperAndFocus();
    };

    document.getElementById("clearResetBtn").addEventListener("click", resetAllChecks);
    document.getElementById("resetDoneAgainBtn").addEventListener("click", resetAllChecks);
  }

  // ==================== 模組 4：創客小測驗 ====================
  function renderQuiz() {
    const qList = DATA.quizQuestions;
    const q = qList[state.quizIndex];

    const dotsEl = document.getElementById("quizDots");
    dotsEl.innerHTML = "";
    qList.forEach((item, i) => {
      const dot = document.createElement("div");
      dot.className = "quiz-dot";
      if (state.quizAnswers[i] !== null) {
        dot.classList.add(state.quizAnswers[i] === item.correct ? "correct" : "wrong");
      } else if (i === state.quizIndex) {
        dot.classList.add("current");
      }
      dotsEl.appendChild(dot);
    });

    document.getElementById("quizQuestionArea").style.display = "flex";
    document.getElementById("quizResultArea").style.display = "none";

    document.getElementById("quizTag").textContent = `第 ${state.quizIndex + 1} 題・${q.tag}`;
    document.getElementById("quizQuestionText").textContent = q.question;
    document.getElementById("quizCounterText").textContent = `第 ${state.quizIndex + 1} / ${qList.length} 題`;

    const optsEl = document.getElementById("quizOptionsContainer");
    const fbBox = document.getElementById("quizFeedbackBox");
    const fbText = document.getElementById("quizFeedbackText");
    const nextBtn = document.getElementById("quizNextBtn");

    optsEl.innerHTML = "";
    fbBox.className = "quiz-feedback-box";
    nextBtn.style.display = "none";

    const answered = state.quizAnswers[state.quizIndex];

    q.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quiz-opt-btn";
      btn.innerHTML = `<span class="quiz-opt-letter">${String.fromCharCode(65 + idx)}</span><span>${opt}</span>`;

      if (answered !== null) {
        btn.disabled = true;
        if (idx === q.correct) btn.classList.add("correct");
        else if (idx === answered) btn.classList.add("wrong");
      }

      btn.addEventListener("click", () => {
        if (state.quizAnswers[state.quizIndex] !== null) return;
        state.quizAnswers[state.quizIndex] = idx;
        renderQuiz();
      });
      optsEl.appendChild(btn);
    });

    if (answered !== null) {
      const isRight = answered === q.correct;
      fbBox.className = `quiz-feedback-box show ${isRight ? "is-correct" : "is-wrong"}`;
      fbText.textContent = (isRight ? "🎉 答對了！" : "💡 解析：") + q.explanation;

      nextBtn.style.display = "inline-flex";
      nextBtn.textContent = state.quizIndex === qList.length - 1 ? "查看徽章 🏅" : "下一題 →";
    }
  }

  function showQuizResult() {
    const qList = DATA.quizQuestions;
    const score = qList.reduce((acc, q, i) => acc + (state.quizAnswers[i] === q.correct ? 1 : 0), 0);

    document.getElementById("quizQuestionArea").style.display = "none";
    document.getElementById("quizResultArea").style.display = "flex";
    document.getElementById("headerQuizScore").textContent = `${score}/${qList.length}`;

    const medal = document.getElementById("quizMedalIcon");
    const title = document.getElementById("quizResultTitle");
    const desc = document.getElementById("quizResultDesc");

    if (score === qList.length) {
      medal.textContent = "🏆";
      title.textContent = `滿分 ${score}/${qList.length}！獲得「平興創客積木大師」徽章！`;
      desc.textContent = "太強了！你完全掌握了積木牆的槓桿、單擺、齒輪減速原理與防呆復歸順序，已經可以當教室小老師囉！";
    } else if (score >= 3) {
      medal.textContent = "🏅";
      title.textContent = `答對 ${score}/${qList.length} 題！獲得「創客探索高手」徽章！`;
      desc.textContent = "表現很棒！可以再回顧一下剛剛答錯的影片片段，下次挑戰滿分過關！";
    } else {
      medal.textContent = "🌟";
      title.textContent = `答對 ${score}/${qList.length} 題！繼續加油！`;
      desc.textContent = "建議先回到「全景探索」和「復歸 SOP」邊看字幕邊複習，再來挑戰一次喔！";
    }
  }

  function initQuizModule() {
    renderQuiz();

    document.getElementById("speakQuizBtn").addEventListener("click", (e) => {
      const q = DATA.quizQuestions[state.quizIndex];
      const optsSpeech = q.options.map((o, i) => `選項${String.fromCharCode(65 + i)}，${o}`).join("。");
      const fallback = `第${state.quizIndex + 1}題，${q.question}。${optsSpeech}`;
      playVoiceAudio(`quiz-${q.id}`, fallback, e.currentTarget);
    });

    document.getElementById("quizReviewClipBtn").addEventListener("click", () => {
      const q = DATA.quizQuestions[state.quizIndex];
      if (q.reviewType === "reset") {
        switchTab("reset");
        const stepIdx = DATA.resetSteps.findIndex((s) => q.reviewTime >= s.start && q.reviewTime < s.end);
        state.reviewingAfterComplete = true;
        selectResetStep(stepIdx >= 0 ? stepIdx : 0, true);
      } else {
        switchTab("explore");
        seekAndPlay(document.getElementById("explainVideo"), q.reviewTime);
      }
    });

    document.getElementById("quizNextBtn").addEventListener("click", () => {
      stopSpeaking();
      if (state.quizIndex < DATA.quizQuestions.length - 1) {
        state.quizIndex += 1;
        renderQuiz();
      } else {
        showQuizResult();
      }
    });

    document.getElementById("quizRetryBtn").addEventListener("click", () => {
      state.quizIndex = 0;
      state.quizAnswers = new Array(DATA.quizQuestions.length).fill(null);
      renderQuiz();
    });

    document.getElementById("quizGoResetBtn").addEventListener("click", () => {
      switchTab("reset");
    });
  }

  // ==================== 牆面 QR Code 海報產生器 ====================
  function updatePosterPreview() {
    const urlInput = document.getElementById("posterUrlInput");
    const subInput = document.getElementById("posterSubInput");
    const canvas = document.getElementById("qrCanvas");
    const urlDisplay = document.getElementById("posterUrlDisplay");
    const subDisplay = document.getElementById("posterSubDisplay");

    const urlText = (urlInput.value || "").trim() || "https://mintcatnip-crypto.github.io/gigo-wall-tutorial/";
    const subText = (subInput.value || "").trim() || "平興國小創客教室｜掃碼看機關原理與 7 步驟復歸教學";

    subDisplay.textContent = subText;
    urlDisplay.textContent = "互動教學網址：" + urlText;

    if (window.OfflineQR && typeof window.OfflineQR.drawToCanvas === "function") {
      window.OfflineQR.drawToCanvas(canvas, urlText, { size: 220, margin: 3 });
    }
  }

  function initPosterModal() {
    const modal = document.getElementById("posterModal");
    const urlInput = document.getElementById("posterUrlInput");
    const subInput = document.getElementById("posterSubInput");

    if (/^https?:\/\//i.test(window.location.href)) {
      urlInput.value = window.location.href;
    } else {
      urlInput.value = "https://mintcatnip-crypto.github.io/gigo-wall-tutorial/";
    }

    document.getElementById("openPosterBtn").addEventListener("click", () => {
      pauseAllVideos();
      stopSpeaking();
      updatePosterPreview();
      modal.classList.add("show");
    });

    document.getElementById("closePosterBtn").addEventListener("click", () => {
      modal.classList.remove("show");
    });

    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.remove("show");
    });

    urlInput.addEventListener("input", updatePosterPreview);
    subInput.addEventListener("input", updatePosterPreview);

    document.getElementById("printPosterBtn").addEventListener("click", () => {
      window.print();
    });

    document.getElementById("downloadQrBtn").addEventListener("click", () => {
      const canvas = document.getElementById("qrCanvas");
      const link = document.createElement("a");
      link.download = "平興國小Gigo積木牆-QRCode.png";
      link.href = canvas.toDataURL("image/png");
      link.click();
    });
  }

  // ==================== 啟動初始化 ====================
  document.addEventListener("DOMContentLoaded", () => {
    initTabs();
    initVoiceSwitchers();
    initSpeedControls();
    initExploreModule();
    initActionModule();
    initResetModule();
    initQuizModule();
    initPosterModal();
  });
})();
