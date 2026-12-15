// 平興國小創客教室｜Gigo 積木牆互動教學主程式
(function () {
  const DATA = window.GIGO_DATA;
  const STORAGE_KEY_RESET = "pingshing_gigo_reset_v1";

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
    quizIndex: 0,
    quizAnswers: new Array(DATA.quizQuestions.length).fill(null),
    speakingBtn: null
  };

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

  // ==================== 語音朗讀（Web Speech API） ====================
  function stopSpeaking() {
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

  function speakText(text, btnEl) {
    if (!("speechSynthesis" in window)) {
      alert("目前的瀏覽器不支援語音朗讀功能，請改用 Chrome 或 Edge 開啟。");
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
  }

  function initTabs() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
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

    // 全程作動影片預設 0.5x 慢動作，方便觀察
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
      // 1. 區域外框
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

      // 3. 章節跳轉卡
      const ch = document.createElement("button");
      ch.type = "button";
      ch.className = "chapter-item";
      ch.dataset.mechId = m.id;
      ch.style.setProperty("--spot-color", m.color);
      ch.innerHTML = `
        <span class="chapter-num" style="background:${m.color};">${m.num}</span>
        <span class="chapter-info">
          <div class="chapter-name">${m.shortName}</div>
          <div class="chapter-time">${formatTime(m.explainRange[0])} – ${formatTime(m.explainRange[1])}</div>
        </span>
      `;
      ch.addEventListener("click", () => selectMechanism(m.id, true));
      chapterGrid.appendChild(ch);
    });
  }

  function selectMechanism(mechId, playVideo) {
    const m = DATA.mechanisms.find((x) => x.id === mechId) || DATA.mechanisms[0];
    state.selectedMechId = m.id;

    // 高亮熱區、編號與章節
    document.querySelectorAll(".hotspot-region, .hotspot-pin, .chapter-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.mechId === m.id);
    });

    // 更新詳解卡片
    const pill = document.getElementById("mechPill");
    pill.textContent = `第 ${m.num} 關・${m.route}`;
    pill.style.background = m.badgeBg;
    pill.style.color = m.badgeText;

    document.getElementById("mechTitle").textContent = m.name;
    document.getElementById("mechSummary").textContent = m.summary;
    document.getElementById("mechKeyPoint").textContent = m.keyPoint;
    document.getElementById("mechResetTip").textContent = m.resetTip;

    const tagsEl = document.getElementById("mechPrinciples");
    tagsEl.innerHTML = m.principles.map((p) => `<span class="principle-tag">⚙️ ${p}</span>`).join("");

    if (playVideo) {
      closeCheckpointOverlay();
      const explainVideo = document.getElementById("explainVideo");
      seekAndPlay(explainVideo, m.explainRange[0]);
    }
  }

  function initExploreModule() {
    renderHotspotsAndChapters();
    selectMechanism(DATA.mechanisms[0].id, false);

    // 地圖控制開關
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

    // 卡片動作按鈕
    document.getElementById("speakMechBtn").addEventListener("click", (e) => {
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      if (!m) return;
      speakText(`第${m.num}關，${m.name}。${m.summary} ${m.keyPoint} ${m.resetTip}`, e.currentTarget);
    });

    document.getElementById("playMechExplainBtn").addEventListener("click", () => {
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      if (m) seekAndPlay(document.getElementById("explainVideo"), m.explainRange[0]);
    });

    document.getElementById("jumpMechResetBtn").addEventListener("click", () => {
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      switchTab("reset");
      if (m) {
        const stepIdx = DATA.resetSteps.findIndex((s) => m.resetRange[0] >= s.start && m.resetRange[0] < s.end);
        if (stepIdx >= 0) highlightResetStep(stepIdx);
        seekAndPlay(document.getElementById("resetVideo"), m.resetRange[0]);
      }
    });

    document.getElementById("jumpMechActionBtn").addEventListener("click", () => {
      const m = DATA.mechanisms.find((x) => x.id === state.selectedMechId);
      switchTab("action");
      if (m) seekAndPlay(document.getElementById("actionVideo"), m.actionRange[0]);
    });

    // 解說影片同步：字幕＋熱區聯動＋互動提問模式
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
      cpModeBtn.textContent = state.checkpointMode ? "💡 互動提問模式：開" : "💡 互動提問模式：關";
    });

    explainVideo.addEventListener("timeupdate", () => {
      const t = explainVideo.currentTime;

      // 字幕同步
      if (state.subtitlesEnabled.explain) {
        const line = findSubtitle("explain", t);
        if (line) explainSub.textContent = line;
      }

      // 自動聯動高亮目前講解的機關（跳轉保護期間不覆寫使用者點選）
      const seekGuard = parseInt(explainVideo.dataset.seekingUntil || "0", 10);
      const matchedMech = DATA.mechanisms.find((m) => t >= m.explainRange[0] && t < m.explainRange[1]);
      if (Date.now() > seekGuard && matchedMech && matchedMech.id !== state.selectedMechId && !explainVideo.paused) {
        selectMechanism(matchedMech.id, false);
      }

      // 互動提問模式自動暫停觸發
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
      // 如果拉回影片開頭，允許再次觸發互動提問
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
          <span class="stage-sec">${st.start.toFixed(1)}s – ${Math.min(12, st.end).toFixed(1)}s</span>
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

  // ==================== 模組 3：機關復歸 7 步驟防呆 SOP ====================
  function updateResetProgressUI() {
    const total = DATA.resetSteps.length;
    const done = state.checkedResetSteps.size;
    const pct = Math.round((done / total) * 100);

    document.getElementById("resetProgressText").textContent = `已完成 ${done} / ${total} 步（${pct}%）`;
    document.getElementById("resetProgressFill").style.width = pct + "%";
    document.getElementById("headerResetCount").textContent = `${done}/${total}`;
    document.getElementById("resetCompleteBanner").classList.toggle("show", done === total);
  }

  function highlightResetStep(idx) {
    state.activeResetStepIdx = idx;
    document.querySelectorAll(".reset-step-card").forEach((card, i) => {
      card.classList.toggle("active-step", i === idx);
    });
  }

  function renderResetSteps() {
    const listEl = document.getElementById("resetStepList");
    const resetVideo = document.getElementById("resetVideo");
    listEl.innerHTML = "";

    DATA.resetSteps.forEach((step, idx) => {
      const isChecked = state.checkedResetSteps.has(step.id);
      const card = document.createElement("div");
      card.className = `reset-step-card${isChecked ? " checked" : ""}${idx === state.activeResetStepIdx ? " active-step" : ""}`;
      card.dataset.stepIdx = String(idx);

      card.innerHTML = `
        <button class="step-check-btn" type="button" aria-label="標記步驟 ${step.stepNum} 已完成">✓</button>
        <div>
          <div class="step-head-row">
            <span class="step-badge" style="background:${step.badgeColor};">步驟 ${step.stepNum}・${step.badge}</span>
            <h3 class="step-title">${step.title}</h3>
          </div>
          <p class="step-detail">${step.detail}</p>
          <p class="step-warning">⚠️ ${step.warning}</p>
          <div class="step-actions">
            <button class="btn btn-primary btn-sm play-step-btn" type="button">▶ 看示範（${formatTime(step.start)}–${formatTime(step.end)}）</button>
            <button class="btn btn-tts btn-sm speak-step-btn" type="button">🔊 朗讀這一步</button>
          </div>
        </div>
      `;

      // 勾選按鈕
      card.querySelector(".step-check-btn").addEventListener("click", () => {
        if (state.checkedResetSteps.has(step.id)) {
          state.checkedResetSteps.delete(step.id);
          card.classList.remove("checked");
        } else {
          state.checkedResetSteps.add(step.id);
          card.classList.add("checked");
          // 自動將焦點移至下一步未完成
          if (idx + 1 < DATA.resetSteps.length) {
            highlightResetStep(idx + 1);
          }
        }
        saveResetChecks();
        updateResetProgressUI();
      });

      // 播放這步影片
      card.querySelector(".play-step-btn").addEventListener("click", () => {
        highlightResetStep(idx);
        seekAndPlay(resetVideo, step.start);
      });

      // 語音朗讀
      card.querySelector(".speak-step-btn").addEventListener("click", (e) => {
        speakText(`復歸步驟${step.stepNum}，${step.title}。${step.detail} 注意事項：${step.warning}`, e.currentTarget);
      });

      listEl.appendChild(card);
    });

    updateResetProgressUI();
  }

  function initResetModule() {
    renderResetSteps();

    const resetVideo = document.getElementById("resetVideo");
    const resetSub = document.getElementById("resetSubtitle");
    const resetSubToggle = document.getElementById("resetSubToggle");
    const resetLoopBtn = document.getElementById("resetLoopBtn");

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

      // 單步循環功能：播完該步結尾秒數自動重播該步
      if (state.resetStepLoop && !resetVideo.paused) {
        const curStep = DATA.resetSteps[state.activeResetStepIdx];
        if (curStep && t >= curStep.end) {
          resetVideo.currentTime = curStep.start;
          return;
        }
      }

      // 正常播放時自動高亮目前正在示範的步驟
      if (!state.resetStepLoop && !resetVideo.paused) {
        const idx = DATA.resetSteps.findIndex((s) => t >= s.start && t < s.end);
        if (idx >= 0 && idx !== state.activeResetStepIdx) {
          highlightResetStep(idx);
        }
      }
    });

    const resetAllChecks = () => {
      state.checkedResetSteps.clear();
      saveResetChecks();
      highlightResetStep(0);
      renderResetSteps();
    };

    document.getElementById("clearResetBtn").addEventListener("click", resetAllChecks);
    document.getElementById("resetDoneAgainBtn").addEventListener("click", resetAllChecks);
  }

  // ==================== 模組 4：創客小測驗 ====================
  function renderQuiz() {
    const qList = DATA.quizQuestions;
    const q = qList[state.quizIndex];

    // 進度點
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

    document.getElementById("quizQuestionArea").style.display = "block";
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
      fbText.textContent = (isRight ? "🎉 答對了！" : "💡 沒關係，看解析就懂了：") + q.explanation;

      nextBtn.style.display = "inline-flex";
      nextBtn.textContent = state.quizIndex === qList.length - 1 ? "查看測驗徽章 🏅" : "下一題 →";
    }
  }

  function showQuizResult() {
    const qList = DATA.quizQuestions;
    const score = qList.reduce((acc, q, i) => acc + (state.quizAnswers[i] === q.correct ? 1 : 0), 0);

    document.getElementById("quizQuestionArea").style.display = "none";
    document.getElementById("quizResultArea").style.display = "block";
    document.getElementById("headerQuizScore").textContent = `${score}/${qList.length} 分`;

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
      desc.textContent = "建議先回到「全景互動探索」和「機關復歸 SOP」邊看字幕邊複習，再來挑戰一次喔！";
    }
  }

  function initQuizModule() {
    renderQuiz();

    document.getElementById("speakQuizBtn").addEventListener("click", (e) => {
      const q = DATA.quizQuestions[state.quizIndex];
      const optsSpeech = q.options.map((o, i) => `選項${String.fromCharCode(65 + i)}，${o}`).join("。");
      speakText(`第${state.quizIndex + 1}題，${q.question}。${optsSpeech}`, e.currentTarget);
    });

    document.getElementById("quizReviewClipBtn").addEventListener("click", () => {
      const q = DATA.quizQuestions[state.quizIndex];
      if (q.reviewType === "reset") {
        switchTab("reset");
        seekAndPlay(document.getElementById("resetVideo"), q.reviewTime);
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

    // 若已部署於 http/https，自動帶入目前網址；否則帶入正式 GitHub Pages 網址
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
    initSpeedControls();
    initExploreModule();
    initActionModule();
    initResetModule();
    initQuizModule();
    initPosterModal();
  });
})();
