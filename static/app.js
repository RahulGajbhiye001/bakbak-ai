const startBtn = document.getElementById("start-btn");
const stopBtn = document.getElementById("stop-btn");
const talkBtn = document.getElementById("talk-btn");
const topicInput = document.getElementById("topic-input");
const languageSelect = document.getElementById("language-select");
const modeSelect = document.getElementById("mode-select");
const statusBadge = document.getElementById("status-badge");
const captionText = document.getElementById("caption-text");
const char1 = document.getElementById("char-1");
const char2 = document.getElementById("char-2");
const char1Mood = document.getElementById("char-1-mood");
const char2Mood = document.getElementById("char-2-mood");

let isStopped = false;
let sessionId = 0;
let currentAudio = null;
let currentAudioUrl = null;
let fallbackTimer = null;
let currentDialogues = [];
let activeRecognition = null;

const MOOD_META = {
  funny: { emoji: "🤣", label: "Funny" },
  shocked: { emoji: "😱", label: "Shocked" },
  angry: { emoji: "🤬", label: "Angry" },
  neutral: { emoji: "😎", label: "Neutral" },
  reacting: { emoji: "🤯", label: "Reacting" },
  listening: { emoji: "👂", label: "Listening" },
  idle: { emoji: "🙂", label: "Idle" },
};

const ALL_STATE_CLASSES = [
  "speaking",
  "listening",
  "reacting",
  "mood-funny",
  "mood-shocked",
  "mood-angry",
  "mood-neutral",
];

function getMoodInfo(mood) {
  const key = (mood || "neutral").toLowerCase().trim();
  return MOOD_META[key] || { emoji: "🎭", label: mood || "Neutral" };
}

function setAvatarFace(cardEl, emoji) {
  if (!cardEl) return;
  const faceEl = cardEl.querySelector(".avatar-face");
  if (faceEl) {
    faceEl.textContent = emoji;
  }
}

function applyCharacterVisual(cardEl, badgeEl, { state = "idle", mood = "neutral" }) {
  if (!cardEl) return;
  cardEl.classList.remove(...ALL_STATE_CLASSES);

  const normalizedMood = (mood || "neutral").toLowerCase().trim();
  const moodInfo = getMoodInfo(normalizedMood);

  if (state === "speaking") {
    cardEl.classList.add("speaking");
    if (["funny", "shocked", "angry", "neutral"].includes(normalizedMood)) {
      cardEl.classList.add(`mood-${normalizedMood}`);
    } else {
      cardEl.classList.add("mood-neutral");
    }
    setAvatarFace(cardEl, moodInfo.emoji);
    if (badgeEl) {
      badgeEl.textContent = `${moodInfo.emoji} ${moodInfo.label} • Speaking`;
    }
  } else if (state === "listening") {
    cardEl.classList.add("listening");
    setAvatarFace(cardEl, "👂");
    if (badgeEl) {
      badgeEl.textContent = "👂 Listening";
    }
  } else if (state === "reacting") {
    cardEl.classList.add("reacting", "mood-shocked");
    setAvatarFace(cardEl, "🤯");
    if (badgeEl) {
      badgeEl.textContent = "⚡ Reacting...";
    }
  } else {
    setAvatarFace(cardEl, "🙂");
    if (badgeEl) {
      badgeEl.textContent = "Idle";
    }
  }
}

function stopBrowserSpeech() {
  if ("speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
}

function stopRecognition() {
  if (activeRecognition) {
    try {
      activeRecognition.onresult = null;
      activeRecognition.onerror = null;
      activeRecognition.onend = null;
      activeRecognition.stop();
    } catch (_) {}
    activeRecognition = null;
  }
}

function clearTimersAndAudio() {
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.src = "";
    currentAudio = null;
  }
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }
  stopBrowserSpeech();
}

function resetCharacters() {
  applyCharacterVisual(char1, char1Mood, { state: "idle", mood: "neutral" });
  applyCharacterVisual(char2, char2Mood, { state: "idle", mood: "neutral" });
}

function setReactingState() {
  applyCharacterVisual(char1, char1Mood, { state: "reacting", mood: "shocked" });
  applyCharacterVisual(char2, char2Mood, { state: "reacting", mood: "shocked" });
}

function setTurnState(speaker, mood) {
  if (speaker === "Character 1") {
    applyCharacterVisual(char1, char1Mood, { state: "speaking", mood });
    applyCharacterVisual(char2, char2Mood, { state: "listening", mood });
  } else if (speaker === "Character 2") {
    applyCharacterVisual(char2, char2Mood, { state: "speaking", mood });
    applyCharacterVisual(char1, char1Mood, { state: "listening", mood });
  } else {
    resetCharacters();
  }
}

function speakWithBrowserFallback(text, speaker, language) {
  return new Promise((resolve) => {
    if (isStopped || !("speechSynthesis" in window)) {
      fallbackTimer = setTimeout(resolve, Math.max(1800, text.length * 55));
      return;
    }

    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = (language || "").toLowerCase() === "english" ? "en-US" : "hi-IN";
      utter.rate = speaker === "Character 1" ? 0.98 : 1.15;
      utter.pitch = speaker === "Character 1" ? 0.9 : 1.15;

      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          clearTimeout(fallbackTimer);
          resolve();
        }
      };

      utter.onend = done;
      utter.onerror = done;
      fallbackTimer = setTimeout(done, Math.max(2500, text.length * 90));

      window.speechSynthesis.speak(utter);
    } catch (_) {
      resolve();
    }
  });
}

async function speakLine(turn, language, mode, mySession) {
  if (isStopped || mySession !== sessionId) return;

  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: turn.line,
        speaker: turn.speaker,
        mood: turn.mood,
        language,
        mode,
      }),
    });

    if (!res.ok) {
      throw new Error("TTS API error");
    }

    const blob = await res.blob();
    if (isStopped || mySession !== sessionId) return;

    if (!blob || blob.size < 200) {
      throw new Error("Empty audio blob");
    }

    const url = URL.createObjectURL(blob);
    currentAudioUrl = url;

    await new Promise((resolve) => {
      const audio = new Audio(url);
      currentAudio = audio;

      let finished = false;
      const finish = () => {
        if (!finished) {
          finished = true;
          clearTimersAndAudio();
          resolve();
        }
      };

      audio.onended = finish;
      audio.onerror = finish;

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(finish);
      }
    });
  } catch (_) {
    if (!isStopped && mySession === sessionId) {
      await speakWithBrowserFallback(turn.line, turn.speaker, language);
    }
  }
}

async function playDialogueSequence(dialogues, language, mode, mySession) {
  statusBadge.textContent = `Running (${mode} • ${dialogues.length} lines)`;

  for (let i = 0; i < dialogues.length; i++) {
    if (isStopped || mySession !== sessionId) return;

    const turn = dialogues[i];
    const moodInfo = getMoodInfo(turn.mood);
    setTurnState(turn.speaker, turn.mood);
    captionText.textContent = `[${i + 1}/${dialogues.length}] ${turn.speaker} ${moodInfo.emoji} [${moodInfo.label}]: ${turn.line}`;

    await speakLine(turn, language, mode, mySession);
  }

  if (!isStopped && mySession === sessionId) {
    clearTimersAndAudio();
    resetCharacters();
    startBtn.disabled = false;
    stopBtn.disabled = true;
    statusBadge.textContent = "Completed";
    captionText.textContent = "बातचीत पूरी हो गई! नया टॉपिक डालें या Talk से बीच में बोलें।";
  }
}

function listenFromMicOrPrompt(language) {
  return new Promise((resolve) => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRec) {
      const typed = window.prompt("आप क्या बोलना चाहते हैं? (अपनी बात लिखें):");
      resolve((typed || "").trim());
      return;
    }

    stopRecognition();
    const rec = new SpeechRec();
    activeRecognition = rec;
    const langLower = (language || "").toLowerCase();
    rec.lang = langLower === "english" ? "en-IN" : "hi-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    let gotResult = false;

    rec.onresult = (event) => {
      gotResult = true;
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      stopRecognition();
      resolve(transcript.trim());
    };

    rec.onerror = () => {
      stopRecognition();
      const typed = window.prompt("माइक नहीं चल पाया — आप अपनी बात यहाँ लिख सकते हैं:");
      resolve((typed || "").trim());
    };

    rec.onend = () => {
      stopRecognition();
      if (!gotResult) {
        resolve("");
      }
    };

    try {
      rec.start();
    } catch (_) {
      stopRecognition();
      const typed = window.prompt("आप क्या बोलना चाहते हैं? (अपनी बात लिखें):");
      resolve((typed || "").trim());
    }
  });
}

startBtn.addEventListener("click", async () => {
  const topic = topicInput.value.trim() || "exam ka time";
  const language = languageSelect.value;
  const mode = modeSelect.value;

  sessionId += 1;
  const mySession = sessionId;

  isStopped = false;
  currentDialogues = [];
  stopRecognition();
  clearTimersAndAudio();
  startBtn.disabled = true;
  stopBtn.disabled = false;
  statusBadge.textContent = "Generating Script...";
  captionText.textContent = `"${topic}" पर (${mode}) AI स्क्रिप्ट तैयार हो रही है...`;
  resetCharacters();

  try {
    const res = await fetch("/api/generate-dialogue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, language, mode }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "कुछ गड़बड़ हुई");
    }

    if (isStopped || mySession !== sessionId) return;

    const dialogues = data.dialogues || [];
    if (dialogues.length === 0) {
      throw new Error("कोई डायलॉग नहीं मिला");
    }

    currentDialogues = [...dialogues];
    await playDialogueSequence(dialogues, language, mode, mySession);
  } catch (err) {
    if (mySession !== sessionId) return;
    clearTimersAndAudio();
    resetCharacters();
    startBtn.disabled = false;
    stopBtn.disabled = true;
    statusBadge.textContent = "Error";
    captionText.textContent = `एरर: ${err.message}`;
  }
});

stopBtn.addEventListener("click", () => {
  sessionId += 1;
  isStopped = true;
  stopRecognition();
  clearTimersAndAudio();
  resetCharacters();
  startBtn.disabled = false;
  stopBtn.disabled = true;
  statusBadge.textContent = "Stopped";
  captionText.textContent = "बातचीत रोक दी गई है।";
});

talkBtn.addEventListener("click", async () => {
  const topic = topicInput.value.trim() || "exam ka time";
  const language = languageSelect.value;
  const mode = modeSelect.value;

  sessionId += 1;
  const mySession = sessionId;
  isStopped = false;

  clearTimersAndAudio();
  resetCharacters();
  startBtn.disabled = true;
  stopBtn.disabled = false;
  statusBadge.textContent = "Listening...";
  captionText.textContent = "🎙️ माइक चालू है — अपनी बात बोलिए...";

  const userSaid = await listenFromMicOrPrompt(language);

  if (isStopped || mySession !== sessionId) return;

  if (!userSaid) {
    resetCharacters();
    startBtn.disabled = false;
    stopBtn.disabled = true;
    statusBadge.textContent = "Mic Ready";
    captionText.textContent = "कुछ सुनाई नहीं दिया — दोबारा Talk दबाकर बोलें या लिखें।";
    return;
  }

  setReactingState();
  statusBadge.textContent = "Reacting...";
  captionText.textContent = `⚡ आपने कहा: "${userSaid}" — कैरेक्टर्स रिएक्ट कर रहे हैं...`;

  try {
    const res = await fetch("/api/interrupt-dialogue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic,
        user_message: userSaid,
        language,
        mode,
        previous_dialogues: currentDialogues,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "रिस्पॉन्स जनरेट नहीं हो पाया");
    }

    if (isStopped || mySession !== sessionId) return;

    const newTurns = data.dialogues || [];
    if (newTurns.length === 0) {
      throw new Error("कोई नया डायलॉग नहीं मिला");
    }

    currentDialogues = [...currentDialogues, ...newTurns];
    await playDialogueSequence(newTurns, language, mode, mySession);
  } catch (err) {
    if (mySession !== sessionId) return;
    clearTimersAndAudio();
    resetCharacters();
    startBtn.disabled = false;
    stopBtn.disabled = true;
    statusBadge.textContent = "Error";
    captionText.textContent = `एरर: ${err.message}`;
  }
});