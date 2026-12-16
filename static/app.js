/**
 * CareBridge Voice Engine
 * Handles Browser SpeechRecognition (STT), SpeechSynthesis (TTS),
 * and the continuous conversational state machine.
 */

// API Base URL Resolver
const getApiBase = () => {
  const urlParams = new URLSearchParams(window.location.search);
  const paramApi = urlParams.get('api');
  if (paramApi) {
    return paramApi.replace(/\/$/, "");
  }
  if (window.CAREBRIDGE_API_URL && typeof window.CAREBRIDGE_API_URL === 'string') {
    return window.CAREBRIDGE_API_URL.replace(/\/$/, "");
  }
  return "";
};

// Voice States
const State = {
  IDLE: 'IDLE',
  LISTENING: 'LISTENING',
  THINKING: 'THINKING',
  SPEAKING: 'SPEAKING',
  ENDING: 'ENDING',
  ENDED: 'ENDED'
};

class TTSAdapter {
  constructor() {
    this.synth = window.speechSynthesis;
    this.isMuted = false;
    this.currentUtterance = null;
    this.currentAudio = null;
    this.currentAudioUrl = null;
    this.audioElement = null;
    this.voice = null;
    this.lang = 'en-US';
    this._initVoice();
  }

  unlockAudio() {
    if (!this.audioElement) {
      this.audioElement = new Audio();
    }
    try {
      this.audioElement.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
      const p = this.audioElement.play();
      if (p !== undefined) {
        p.then(() => {
          this.audioElement.pause();
          this.audioElement.currentTime = 0;
        }).catch(() => {});
      }
    } catch (e) {}
  }

  setLanguage(lang) {
    this.lang = lang;
    this._initVoice();
  }

  _initVoice() {
    if (!this.synth) return;
    const loadVoices = () => {
      const voices = this.synth.getVoices();
      if (this.lang.startsWith('hi')) {
        this.voice = voices.find(v => v.lang.startsWith('hi') && (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('Swara') || v.name.includes('Madhur') || v.name.includes('Lekha')))
                     || voices.find(v => v.lang.startsWith('hi'))
                     || null;
      } else {
        this.voice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Google') || v.name.includes('Samantha') || v.name.includes('Zira') || v.name.includes('Heera') || v.name.includes('Ravi'))) 
                     || voices.find(v => v.lang.startsWith('en')) 
                     || null;
      }
    };
    loadVoices();
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = loadVoices;
    }
  }

  playAudioBase64(audioBase64, onStart, onEnd, onError) {
    if (this.isMuted) {
      if (onStart) onStart();
      setTimeout(() => { if (onEnd) onEnd(); }, 500);
      return;
    }

    this.stop();

    try {
      if (!this.audioElement) {
        this.audioElement = new Audio();
      }
      this.currentAudio = this.audioElement;

      // Decode base64 to binary and create Blob Object URL for memory efficiency
      const binaryStr = atob(audioBase64);
      const len = binaryStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const audioBlob = new Blob([bytes], { type: 'audio/wav' });
      const objectUrl = URL.createObjectURL(audioBlob);
      this.currentAudioUrl = objectUrl;
      this.audioElement.src = objectUrl;

      const cleanupUrl = () => {
        if (this.currentAudioUrl) {
          try { URL.revokeObjectURL(this.currentAudioUrl); } catch (e) {}
          this.currentAudioUrl = null;
        }
      };

      this.audioElement.onplay = () => {
        if (onStart) onStart();
      };

      this.audioElement.onended = () => {
        cleanupUrl();
        this.currentAudio = null;
        if (onEnd) onEnd();
      };

      this.audioElement.onerror = (e) => {
        cleanupUrl();
        console.warn("Audio playback error, falling back to speech synthesis:", e);
        this.currentAudio = null;
        if (onError) onError(e);
        else if (onEnd) onEnd();
      };

      const playPromise = this.audioElement.play();
      if (playPromise !== undefined) {
        playPromise.catch((err) => {
          cleanupUrl();
          console.warn("Audio autoplay blocked or failed, falling back to speech synthesis:", err);
          this.currentAudio = null;
          if (onError) onError(err);
          else if (onEnd) onEnd();
        });
      }
    } catch (e) {
      console.warn("Audio creation failed:", e);
      if (onError) onError(e);
      else if (onEnd) onEnd();
    }
  }

  async speak(text, onStart, onEnd, onError, audioBase64 = null) {
    if (this.isMuted) {
      if (onStart) onStart();
      setTimeout(() => { if (onEnd) onEnd(); }, 500);
      return;
    }

    this.stop();

    const cleanText = text.replace(/[*_#`~]/g, '').trim();
    if (!cleanText) {
      if (onEnd) onEnd();
      return;
    }

    // 1. If high-fidelity voice audio is provided (e.g. Sarvam Bulbul for Hindi)
    if (audioBase64) {
      this.playAudioBase64(audioBase64, onStart, onEnd, (err) => {
        // Fallback to browser speech synthesis if audio playback fails
        this.speakWithSynth(cleanText, onStart, onEnd, onError);
      });
      return;
    }

    // 2. Otherwise direct browser native SpeechSynthesis (instant 0ms response for English)
    this.speakWithSynth(cleanText, onStart, onEnd, onError);
  }

  speakWithSynth(cleanText, onStart, onEnd, onError) {
    if (!this.synth) {
      if (onEnd) onEnd();
      return;
    }

    this.stop();

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = this.lang || 'en-US';
    utterance.rate = (this.lang && this.lang.startsWith('hi')) ? 0.90 : 0.95;
    utterance.pitch = 1.0;
    if (this.voice) utterance.voice = this.voice;

    utterance.onstart = () => { if (onStart) onStart(); };
    utterance.onend = () => {
      this.currentUtterance = null;
      if (onEnd) onEnd();
    };
    utterance.onerror = (e) => {
      this.currentUtterance = null;
      if (onError) onError(e);
      else if (onEnd) onEnd();
    };

    this.currentUtterance = utterance;
    this.synth.speak(utterance);
  }

  stop() {
    if (this.currentAudioUrl) {
      try { URL.revokeObjectURL(this.currentAudioUrl); } catch (e) {}
      this.currentAudioUrl = null;
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch (e) {}
      this.currentAudio = null;
    }
    if (this.synth) {
      try {
        this.synth.cancel();
      } catch (e) {}
    }
    this.currentUtterance = null;
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.isMuted) this.stop();
    return this.isMuted;
  }
}

const I18N = {
  en: {
    startBtn: '🎙️ Start Conversation',
    endBtn: '🛑 End Conversation',
    doneSpeakingBtn: '✅ Done Speaking',
    sendBtn: 'Send',
    voiceOn: '🔊 AI Voice ON',
    voiceOff: '🔇 Unmute AI',
    themeDay: '☀️ Warm Day',
    themeNight: '🌙 Ambient Night',
    fontPlus: '🔠 A+ Text',
    fontNormal: '🔠 A- Text',
    transcriptTitle: '💬 Live Conversation',
    realtimeBadge: 'Real-time',
    alertsTitle: '🛡️ Caregiver Live Alerts',
    statusTitle: '📊 Structured Elder Status',
    noAlerts: 'No active safety alerts.',
    noTranscript: 'Conversation will appear here once started.',
    idlePrompt: 'Press Start Conversation to begin.',
    wakingServer: 'Connecting to server (waking up, please give it a moment)...',
    inputPlaceholder: 'Or type your reply here and press Enter...',
    summaryTitle: '📋 Caregiver End-of-Call Summary',
    copyBtn: '📋 Copy',
    copiedBtn: '✅ Copied',
    printBtn: '🖨️ Print',
    closeBtn: '✕ Close Report',
    sumOverview: 'Call Overview',
    sumKeyPoints: 'Key Observations',
    sumConcerns: 'Detected Concerns',
    sumActions: 'Suggested Caregiver Follow-Up',
    disclaimer: 'CareBridge is an AI elderly care companion and does not provide medical diagnoses, treatment plans, or medical triage. In a severe emergency, dial emergency services (112, 108, or 911).',
    statusLabels: {
      mood: 'Mood', sleep: 'Sleep', breakfast: 'Breakfast', lunch: 'Lunch',
      dinner: 'Dinner', medicationTaken: 'Medication', hydration: 'Hydration',
      painPresent: 'Pain', painLocation: 'Pain Area', painSeverity: 'Pain Level',
      dizziness: 'Dizziness', fallReported: 'Fall'
    }
  },
  hi: {
    startBtn: '🎙️ बातचीत शुरू करें',
    endBtn: '🛑 बातचीत समाप्त करें',
    doneSpeakingBtn: '✅ बोलना हो गया',
    sendBtn: 'भेजें',
    voiceOn: '🔊 आवाज़ चालू',
    voiceOff: '🔇 आवाज़ बंद',
    themeDay: '☀️ दिन मोड',
    themeNight: '🌙 रात मोड',
    fontPlus: '🔠 बड़ा टेक्स्ट',
    fontNormal: '🔠 सामान्य टेक्स्ट',
    transcriptTitle: '💬 लाइव बातचीत',
    realtimeBadge: 'रीयल-टाइम',
    alertsTitle: '🛡️ देखभालकर्ता अलर्ट',
    statusTitle: '📊 बुजुर्ग की स्थिति',
    noAlerts: 'कोई सक्रिय सुरक्षा अलर्ट नहीं है।',
    noTranscript: 'शुरू करने पर बातचीत यहाँ दिखाई देगी।',
    idlePrompt: 'बातचीत शुरू करने के लिए Start Conversation पर क्लिक करें।',
    wakingServer: 'सर्वर से जुड़ रहे हैं (कृपया एक क्षण प्रतीक्षा करें)...',
    inputPlaceholder: 'या अपना जवाब यहाँ लिखें और Enter दबाएं...',
    summaryTitle: '📋 देखभालकर्ता कॉल सारांश',
    copyBtn: '📋 कॉपी करें',
    copiedBtn: '✅ कॉपी हो गया',
    printBtn: '🖨️ प्रिंट करें',
    closeBtn: '✕ बंद करें',
    sumOverview: 'कॉल का सारांश',
    sumKeyPoints: 'मुख्य बातें',
    sumConcerns: 'पहचानी गई चिंताएँ',
    sumActions: 'देखभालकर्ता के लिए सुझाव',
    disclaimer: 'CareBridge एक AI बुजुर्ग देखभाल साथी है और यह चिकित्सीय निदान या उपचार प्रदान नहीं करता। गंभीर आपातकाल में 112 या 108 पर कॉल करें।',
    statusLabels: {
      mood: 'मूड', sleep: 'नींद', breakfast: 'नाश्ता', lunch: 'दोपहर भोजन',
      dinner: 'रात भोजन', medicationTaken: 'दवाई', hydration: 'पानी',
      painPresent: 'दर्द', painLocation: 'दर्द स्थान', painSeverity: 'दर्द स्तर',
      dizziness: 'चक्कर', fallReported: 'गिरना'
    }
  }
};

class CareBridgeController {
  constructor() {
    this.currentState = State.IDLE;
    this.currentCallId = null;
    this.tts = new TTSAdapter();
    this.recognition = null;
    this.silenceTimer = null;
    this.speechPauseTimer = null;
    this.accumulatedTranscript = '';
    this.isCallActive = false;
    this.chatAbortController = null;
    this.lastReport = null;
    this.callTimerInterval = null;
    this.callStartMs = null;

    this.currentLang = 'en-US';
    this.btnLang = document.getElementById('btnLang');
    this.stateBadge = document.getElementById('stateBadge');
    this.stateText = document.getElementById('stateText');
    this.callTimerEl = document.getElementById('callTimer');
    this.activeSpeechText = document.getElementById('activeSpeechText');
    this.btnStart = document.getElementById('btnStart');
    this.btnStopSpeaking = document.getElementById('btnStopSpeaking');
    this.btnEnd = document.getElementById('btnEnd');
    this.btnMute = document.getElementById('btnMute');
    this.btnTheme = document.getElementById('btnTheme');
    this.btnFontSize = document.getElementById('btnFontSize');
    this.transcriptList = document.getElementById('transcriptList');
    this.alertsContainer = document.getElementById('alertsContainer');
    this.statusIndicators = document.getElementById('statusIndicators');
    this.summaryModal = document.getElementById('summaryModal');
    this.errorBanner = document.getElementById('errorBanner');
    this.urgentBanner = document.getElementById('urgentBanner');
    this.voiceOrb = document.getElementById('voiceOrb');
    this.voiceOrbWrapper = document.getElementById('voiceOrbWrapper');
    this.voiceOrbIcon = document.getElementById('voiceOrbIcon');

    this.useSarvamSTTOnly = false;
    this.audioStream = null;
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.vadContext = null;
    this.vadMonitorId = null;

    this._initBedsideClock();
    this._initSpeechRecognition();
    this._bindEvents();
    this._applyLocale();
    this._checkServerWarmup();
  }

  _initBedsideClock() {
    const timeEl = document.getElementById('clockTime');
    const dateEl = document.getElementById('clockDate');
    if (!timeEl || !dateEl) return;

    const updateClock = () => {
      const now = new Date();
      timeEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      dateEl.textContent = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    };

    updateClock();
    setInterval(updateClock, 1000);
  }

  async _initMediaRecorder() {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        this.audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        console.warn("Microphone access for Sarvam STT:", err);
      }
    }
  }

  _startMediaRecording() {
    if (!this.audioStream) return;
    try {
      this.audioChunks = [];
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/wav');
      this.mediaRecorder = new MediaRecorder(this.audioStream, { mimeType: mime });
      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.audioChunks.push(e.data);
      };
      this.mediaRecorder.start(250);
    } catch (e) {
      console.warn("MediaRecorder start failed:", e);
    }
  }

  async _stopMediaRecordingAndTranscribe() {
    if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') return null;
    return new Promise((resolve) => {
      this.mediaRecorder.onstop = async () => {
        if (!this.audioChunks || this.audioChunks.length === 0) {
          resolve(null);
          return;
        }
        const mime = this.mediaRecorder.mimeType || 'audio/webm';
        const blob = new Blob(this.audioChunks, { type: mime });
        this.audioChunks = [];
        try {
          const apiBase = getApiBase();
          const formData = new FormData();
          formData.append('file', blob, 'user_voice.' + (mime.includes('webm') ? 'webm' : 'wav'));
          formData.append('language', this.currentLang && this.currentLang.startsWith('hi') ? 'hi-IN' : 'en-IN');
          const resp = await fetch(`${apiBase}/api/voice/stt`, {
            method: 'POST',
            body: formData
          });
          if (resp.ok) {
            const data = await resp.json();
            resolve(data.transcript || null);
            return;
          }
        } catch (err) {
          console.warn("Sarvam STT failed:", err);
        }
        resolve(null);
      };
      try {
        this.mediaRecorder.stop();
      } catch (e) {
        resolve(null);
      }
    });
  }

  _initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.info("Native Web Speech Recognition not available in this browser; engaging Sarvam AI Saaras STT.");
      this.useSarvamSTTOnly = true;
      return;
    }

    this.recognition = new SpeechRecognition();
    // Continuous recognition in WebKit Speech can occasionally drop or stall on silence
    // Setting continuous=false with instant auto-restart is universally robust across all Chrome/Edge builds
    this.recognition.continuous = false;
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 1;
    this.recognition.lang = 'en-US';

    this.recognition.onstart = () => {
      this._resetSilenceTimer();
      if (this.currentState === State.LISTENING) {
        const isHi = this.currentLang && this.currentLang.startsWith('hi');
        this.activeSpeechText.textContent = isHi ? "आपकी आवाज़ सुन रहे हैं... (कृपया बोलिए)" : "Listening to you... (speak now)";
      }
    };

    this.recognition.onresult = (event) => {
      this.tts.stop();
      this._clearSilenceTimer();

      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const item = event.results[i];
        if (item.isFinal) {
          this.accumulatedTranscript += ' ' + item[0].transcript;
        } else {
          interim += item[0].transcript;
        }
      }

      const heardSoFar = (this.accumulatedTranscript + ' ' + interim).trim();
      if (heardSoFar) {
        this.activeSpeechText.textContent = `"${heardSoFar}"`;
      }

      if (this.speechPauseTimer) {
        clearTimeout(this.speechPauseTimer);
        this.speechPauseTimer = null;
      }

      // Natural 2000ms (2.0s) conversational pause interval - waits 2 seconds after speaker stops before taking speech
      if (heardSoFar) {
        this.speechPauseTimer = setTimeout(() => {
          if (this.isCallActive && this.currentState === State.LISTENING) {
            const captured = (this.accumulatedTranscript + ' ' + interim).trim();
            if (captured) {
              this.accumulatedTranscript = '';
              this.handleUserSpoke(captured);
            }
          }
        }, 2000);
      }
    };

    this.recognition.onerror = (event) => {
      console.warn("Speech Recognition notice:", event.error);
      if (event.error === 'not-allowed') {
        this.showError("Microphone permission was denied. Please allow microphone access in your browser address bar.");
        this.transitionTo(State.IDLE);
        this.isCallActive = false;
        this.updateButtons();
      } else if (event.error === 'no-speech') {
        // Natural silence, silenceTimer will handle gently
      } else {
        if (this.isCallActive && this.currentState === State.LISTENING) {
          setTimeout(() => this.startListening(), 400);
        }
      }
    };

    this.recognition.onend = () => {
      // If recognition stopped but we are still listening, restart immediately
      if (this.isCallActive && this.currentState === State.LISTENING) {
        setTimeout(() => {
          if (this.isCallActive && this.currentState === State.LISTENING) {
            try {
              this.recognition.start();
            } catch (e) {
              // Already started or busy
            }
          }
        }, 150);
      }
    };
  }

  _bindEvents() {
    this.btnStart.addEventListener('click', () => this.startCall());
    this.btnEnd.addEventListener('click', () => this.endCall());
    if (this.voiceOrb) {
      this.voiceOrb.addEventListener('click', () => {
        if (!this.isCallActive) {
          this.startCall();
        }
      });
      this.voiceOrb.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
          e.preventDefault();
          if (!this.isCallActive) {
            this.startCall();
          }
        }
      });
    }

    const btnCloseSummary = document.getElementById('btnCloseSummary');
    if (btnCloseSummary) {
      btnCloseSummary.addEventListener('click', () => {
        this.hideSummary();
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.summaryModal && this.summaryModal.style.display !== 'none' && this.summaryModal.style.display !== '') {
          this.hideSummary();
        }
      }
    });

    this.btnMute.addEventListener('click', () => {
      this.tts.toggleMute();
      this._applyLocale();
    });

    if (this.btnStopSpeaking) {
      this.btnStopSpeaking.addEventListener('click', () => {
        if (this.isCallActive && this.currentState === State.LISTENING) {
          this.stopListening();
        }
      });
    }

    if (this.btnFontSize) {
      const applyLarge = (isLarge) => {
        document.documentElement.classList.toggle('large-text', isLarge);
        this.btnFontSize.setAttribute('aria-pressed', isLarge ? 'true' : 'false');
        this._applyLocale();
      };
      this.btnFontSize.addEventListener('click', () => {
        const next = !document.documentElement.classList.contains('large-text');
        localStorage.setItem('carebridge_large_text', next ? '1' : '0');
        applyLarge(next);
      });
      if (localStorage.getItem('carebridge_large_text') === '1') {
        applyLarge(true);
      }
    }

    const btnCopySummary = document.getElementById('btnCopySummary');
    if (btnCopySummary) {
      btnCopySummary.addEventListener('click', () => this._copySummary());
    }
    const btnPrintSummary = document.getElementById('btnPrintSummary');
    if (btnPrintSummary) {
      btnPrintSummary.addEventListener('click', () => window.print());
    }

    // Language toggle (English / Hindi)
    if (this.btnLang) {
      this.btnLang.addEventListener('click', () => this.toggleLanguage());
    }

    // Theme toggle (Warm Day / Ambient Night)
    if (this.btnTheme) {
      this.btnTheme.addEventListener('click', () => {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        if (isDark) {
          document.documentElement.removeAttribute('data-theme');
          localStorage.setItem('carebridge_theme', 'light');
        } else {
          document.documentElement.setAttribute('data-theme', 'dark');
          localStorage.setItem('carebridge_theme', 'dark');
        }
        this._applyLocale();
      });
      if (localStorage.getItem('carebridge_theme') === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
      }
    }

    // Text chat fallback form
    const textChatForm = document.getElementById('textChatForm');
    const manualInput = document.getElementById('manualInput');
    if (textChatForm && manualInput) {
      textChatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = manualInput.value.trim();
        if (!text) return;
        manualInput.value = '';
        if (!this.isCallActive) {
          // If call is not started yet, start it first then handle
          this.startCall().then(() => {
            setTimeout(() => this.handleUserSpoke(text), 1500);
          });
        } else {
          this.handleUserSpoke(text);
        }
      });
    }
  }

  _getLocale() {
    return (this.currentLang && this.currentLang.startsWith('hi')) ? I18N.hi : I18N.en;
  }

  _applyLocale() {
    const t = this._getLocale();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const isLarge = document.documentElement.classList.contains('large-text');

    if (this.btnStart) this.btnStart.textContent = t.startBtn;
    if (this.btnEnd) this.btnEnd.textContent = t.endBtn;
    if (this.btnStopSpeaking) this.btnStopSpeaking.textContent = t.doneSpeakingBtn;
    if (this.btnMute) this.btnMute.textContent = this.tts.isMuted ? t.voiceOff : t.voiceOn;
    if (this.btnTheme) this.btnTheme.textContent = isDark ? t.themeNight : t.themeDay;
    if (this.btnFontSize) this.btnFontSize.textContent = isLarge ? t.fontNormal : t.fontPlus;

    const manualInput = document.getElementById('manualInput');
    if (manualInput) manualInput.placeholder = t.inputPlaceholder;
    const btnSend = document.getElementById('btnSendText');
    if (btnSend) btnSend.textContent = t.sendBtn;

    const setElText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setElText('lblTranscriptTitle', t.transcriptTitle);
    setElText('lblRealtimeBadge', t.realtimeBadge);
    setElText('lblAlertsTitle', t.alertsTitle);
    setElText('lblStatusTitle', t.statusTitle);
    setElText('summaryTitle', t.summaryTitle);
    setElText('btnCopySummary', t.copyBtn);
    setElText('btnPrintSummary', t.printBtn);
    setElText('btnCloseSummary', t.closeBtn);
    setElText('lblSumOverview', t.sumOverview);
    setElText('lblSumKeyPoints', t.sumKeyPoints);
    setElText('lblSumConcerns', t.sumConcerns);
    setElText('lblSumActions', t.sumActions);
    setElText('disclaimerFooter', t.disclaimer);

    if (this.currentState === State.IDLE && this.activeSpeechText) {
      this.activeSpeechText.textContent = t.idlePrompt;
    }
  }

  toggleLanguage() {
    if (this.isCallActive) {
      this.showError("Please switch language before starting a conversation.");
      return;
    }
    if (this.currentLang === 'en-US') {
      this.currentLang = 'hi-IN';
      if (this.btnLang) this.btnLang.textContent = '🌐 हिन्दी';
    } else {
      this.currentLang = 'en-US';
      if (this.btnLang) this.btnLang.textContent = '🌐 English';
    }
    this._applyLocale();
    this.tts.setLanguage(this.currentLang);
    if (this.recognition) {
      this.recognition.lang = this.currentLang;
    }
  }

  _clearSilenceTimer() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  _resetSilenceTimer() {
    this._clearSilenceTimer();
    // Wait a generous 15 seconds of total silence before any gentle check-in prompt
    this.silenceTimer = setTimeout(() => {
      if (this.isCallActive && this.currentState === State.LISTENING && !this.accumulatedTranscript.trim()) {
        const isHi = this.currentLang && this.currentLang.startsWith('hi');
        const prompt = isHi
          ? "मैं आपकी बात सुन रहा हूँ। आप आराम से बोल सकते हैं।"
          : "I am still here listening. Please take your time.";
        this.stopListening();
        this.tts.speak(
          prompt,
          () => this.transitionTo(State.SPEAKING),
          () => {
            if (this.isCallActive) this.startListening();
          }
        );
      }
    }, 15000);
  }

  transitionTo(newState) {
    this.currentState = newState;
    this.stateBadge.className = `state-badge state-${newState}`;
    this.stateText.textContent = newState;

    if (this.voiceOrb) {
      this.voiceOrb.className = `voice-orb state-${newState}`;
    }
    if (this.voiceOrbWrapper) {
      this.voiceOrbWrapper.className = `voice-orb-wrapper state-${newState}`;
    }
    if (this.voiceOrbIcon) {
      if (newState === State.LISTENING) this.voiceOrbIcon.textContent = '👂';
      else if (newState === State.THINKING) this.voiceOrbIcon.textContent = '⏳';
      else if (newState === State.SPEAKING) this.voiceOrbIcon.textContent = '🔊';
      else this.voiceOrbIcon.textContent = '🎙️';
    }

    const isHi = this.currentLang && this.currentLang.startsWith('hi');
    if (newState === State.LISTENING) {
      this.tts.stop(); // Absolute silence while listening to elder
      this.activeSpeechText.textContent = isHi ? "आपकी आवाज़ सुन रहे हैं... (कृपया बोलिए)" : "Listening to you... (please speak)";
    } else if (newState === State.THINKING) {
      this.tts.stop(); // Absolute silence while backend processes LLM turn
      this.activeSpeechText.textContent = isHi ? "CareBridge सोच रहा है..." : "CareBridge is thinking...";
    } else if (newState === State.SPEAKING) {
      // Will be populated with the active question text directly
    } else if (newState === State.IDLE) {
      this.tts.stop();
      this.activeSpeechText.textContent = isHi ? "बातचीत शुरू करने के लिए Start Conversation पर क्लिक करें।" : "Press Start Conversation to begin.";
    } else if (newState === State.ENDING) {
      this.tts.stop();
      this.activeSpeechText.textContent = isHi ? "कॉल समाप्त हो रही है, रिपोर्ट तैयार की जा रही है..." : "Concluding call and preparing summary...";
    } else if (newState === State.ENDED) {
      this.tts.stop();
      this.activeSpeechText.textContent = isHi ? "बातचीत समाप्त हो गई है।" : "Conversation ended.";
    }

    this.updateButtons();
  }

  updateButtons() {
    this.btnStart.disabled = this.isCallActive;
    this.btnEnd.disabled = !this.isCallActive;
    if (this.btnStopSpeaking) {
      const showDone = this.useSarvamSTTOnly && this.isCallActive && this.currentState === State.LISTENING;
      this.btnStopSpeaking.style.display = showDone ? 'inline-flex' : 'none';
    }
  }

  _startCallTimer() {
    this._stopCallTimer();
    this.callStartMs = Date.now();
    if (this.callTimerEl) {
      this.callTimerEl.style.display = 'inline-flex';
      this.callTimerEl.textContent = '⏱ 00:00';
    }
    this.callTimerInterval = setInterval(() => {
      if (!this.callStartMs || !this.callTimerEl) return;
      const secs = Math.floor((Date.now() - this.callStartMs) / 1000);
      const mins = String(Math.floor(secs / 60)).padStart(2, '0');
      const rem = String(secs % 60).padStart(2, '0');
      this.callTimerEl.textContent = `⏱ ${mins}:${rem}`;
    }, 1000);
  }

  _stopCallTimer() {
    if (this.callTimerInterval) {
      clearInterval(this.callTimerInterval);
      this.callTimerInterval = null;
    }
    if (this.callTimerEl && !this.isCallActive) {
      this.callTimerEl.style.display = 'none';
    }
  }

  _releaseMicrophone() {
    this._stopVadMonitor();
    if (this.audioStream) {
      try {
        this.audioStream.getTracks().forEach(track => track.stop());
      } catch (e) {}
      this.audioStream = null;
    }
  }

  _startVadMonitor() {
    this._stopVadMonitor();
    if (!this.audioStream) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.vadContext = new AudioCtx();
      const source = this.vadContext.createMediaStreamSource(this.audioStream);
      const analyser = this.vadContext.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let heardSpeech = false;
      let lastSpeechMs = Date.now();

      this.vadMonitorId = setInterval(() => {
        if (!this.isCallActive || this.currentState !== State.LISTENING) {
          this._stopVadMonitor();
          return;
        }
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        if (avg > 14) {
          heardSpeech = true;
          lastSpeechMs = Date.now();
        } else if (heardSpeech && (Date.now() - lastSpeechMs) > 2000) {
          this._stopVadMonitor();
          this.stopListening();
        }
      }, 200);
    } catch (e) {
      // Fallback safely to manual Done Speaking button
    }
  }

  _stopVadMonitor() {
    if (this.vadMonitorId) {
      clearInterval(this.vadMonitorId);
      this.vadMonitorId = null;
    }
    if (this.vadContext) {
      try { this.vadContext.close(); } catch (e) {}
      this.vadContext = null;
    }
  }

  showUrgentAlert(reason) {
    if (!this.urgentBanner) return;
    const isHi = this.currentLang && this.currentLang.startsWith('hi');
    const prefix = isHi ? '🚨 तत्काल सुरक्षा अलर्ट: ' : '🚨 URGENT SAFETY ALERT: ';
    this.urgentBanner.textContent = prefix + (reason || 'Immediate caregiver attention needed.');
    this.urgentBanner.style.display = 'block';
  }

  showError(msg) {
    this.errorBanner.textContent = msg;
    this.errorBanner.style.display = 'block';
    setTimeout(() => {
      this.errorBanner.style.display = 'none';
    }, 8000);
  }

  async _checkServerWarmup() {
    const apiBase = getApiBase();
    if (!apiBase) return; // Same origin, no external warmup needed
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(`${apiBase}/api/health`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (resp.ok) {
        console.log("CareBridge backend is awake and healthy.");
      }
    } catch (e) {
      console.log("CareBridge backend may be sleeping (cold start). Initiating warm-up ping...");
      if (this.activeSpeechText && this.currentState === State.IDLE) {
        this.activeSpeechText.textContent = this._getLocale().wakingServer;
      }
      const warmInterval = setInterval(async () => {
        try {
          const check = await fetch(`${apiBase}/api/health`);
          if (check.ok) {
            clearInterval(warmInterval);
            if (this.activeSpeechText && this.currentState === State.IDLE) {
              this.activeSpeechText.textContent = this._getLocale().idlePrompt;
            }
          }
        } catch (err) {}
      }, 5000);
      setTimeout(() => clearInterval(warmInterval), 60000);
    }
  }

  async startCall() {
    try {
      this.tts.unlockAudio();
      this.hideSummary();
      this.errorBanner.style.display = 'none';
      if (this.urgentBanner) this.urgentBanner.style.display = 'none';
      this.isCallActive = true;
      this._startCallTimer();
      this.transcriptList.innerHTML = '';
      this.renderAlerts([]);
      this.transitionTo(State.THINKING);
      this.activeSpeechText.textContent = "Connecting to server (waking up if sleeping, please wait)...";

      // Determine backend origin
      const apiBase = getApiBase();
      const clientHour = new Date().getHours();
      const resp = await fetch(`${apiBase}/api/session/start`, { 
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          language: this.currentLang.startsWith('hi') ? 'hi' : 'en',
          clientHour: clientHour
        })
      });
      if (!resp.ok) throw new Error("Could not start session.");
      const data = await resp.json();

      this.currentCallId = data.callId;
      this.renderStatus(data.session.elderStatus);
      this.renderAlerts(data.session.activeConcerns || []);

      // AI initial greeting
      const greeting = data.greeting;
      this.appendTranscript('assistant', greeting);

      // Speak greeting then auto-start listening with calm 750ms interval
      this.tts.speak(
        greeting,
        () => {
          this.transitionTo(State.SPEAKING);
          this.activeSpeechText.textContent = `"${greeting}"`;
        },
        () => {
          if (this.isCallActive) {
            setTimeout(() => {
              if (this.isCallActive && this.currentState !== State.ENDED) {
                this.startListening();
              }
            }, 750);
          }
        },
        () => {
          if (this.isCallActive) {
            setTimeout(() => {
              if (this.isCallActive && this.currentState !== State.ENDED) {
                this.startListening();
              }
            }, 750);
          }
        },
        data.audio_base64
      );
    } catch (err) {
      console.error(err);
      this.showError("Failed to connect to backend server. Make sure the server is running.");
      this.isCallActive = false;
      this._stopCallTimer();
      this._releaseMicrophone();
      this.transitionTo(State.IDLE);
    }
  }

  async startListening() {
    if (!this.isCallActive) return;
    this.accumulatedTranscript = '';
    if (this.speechPauseTimer) {
      clearTimeout(this.speechPauseTimer);
      this.speechPauseTimer = null;
    }
    this.transitionTo(State.LISTENING);

    if (this.useSarvamSTTOnly) {
      if (!this.audioStream) await this._initMediaRecorder();
      this.activeSpeechText.textContent = this.currentLang.startsWith('hi')
        ? "सुन रहे हैं... बोलने के बाद 'बोलना हो गया' दबाएं।"
        : "Listening... Tap 'Done Speaking' when finished.";
      this._startMediaRecording();
      this._startVadMonitor();
      this._resetSilenceTimer();
      return;
    }

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch (e) {}
      setTimeout(() => {
        if (this.isCallActive && this.currentState === State.LISTENING) {
          try {
            this.recognition.start();
          } catch (e) {
            // In case it was already active
          }
        }
      }, 100);
    }
  }

  restartListening() {
    if (this.isCallActive && this.currentState === State.LISTENING) {
      this.startListening();
    }
  }

  stopListening() {
    this._clearSilenceTimer();
    if (this.speechPauseTimer) {
      clearTimeout(this.speechPauseTimer);
      this.speechPauseTimer = null;
    }
    if (this.useSarvamSTTOnly) {
      this._stopVadMonitor();
      this._stopMediaRecordingAndTranscribe().then((text) => {
        if (text && text.trim() && this.isCallActive) {
          this.handleUserSpoke(text.trim());
        } else if (this.isCallActive && this.currentState === State.LISTENING) {
          this.startListening();
        }
      });
    }
    if (this.recognition) {
      try { this.recognition.stop(); } catch (e) {}
    }
  }

  async handleUserSpoke(userText) {
    this.stopListening();
    this.transitionTo(State.THINKING);
    this.appendTranscript('user', userText);

    if (this.chatAbortController) {
      this.chatAbortController.abort();
    }
    this.chatAbortController = new AbortController();

    try {
      const apiBase = getApiBase();
      const resp = await fetch(`${apiBase}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId: this.currentCallId,
          message: userText
        }),
        signal: this.chatAbortController.signal
      });

      if (!this.isCallActive) return;

      if (!resp.ok) {
        throw new Error("Chat request failed");
      }

      const data = await resp.json();
      if (!this.isCallActive) return;

      // Update Live UI
      this.renderStatus(data.elderStatus);
      this.renderAlerts(data.activeConcerns);

      const aiReply = data.reply;
      this.appendTranscript('assistant', aiReply);

      // Speak AI reply -> on end, wait calm 750ms before listening again or conclude call if call_ended
      this.tts.speak(
        aiReply,
        () => {
          this.transitionTo(State.SPEAKING);
          this.activeSpeechText.textContent = `"${aiReply}"`;
        },
        () => {
          if (data.call_ended) {
            console.log("CareBridge wrap-up reached. Automatically ending call and preparing summary...");
            this.endCall();
          } else if (this.isCallActive) {
            setTimeout(() => {
              if (this.isCallActive && this.currentState !== State.ENDED) {
                this.startListening();
              }
            }, 750);
          }
        },
        () => {
          if (data.call_ended) {
            this.endCall();
          } else if (this.isCallActive) {
            setTimeout(() => {
              if (this.isCallActive && this.currentState !== State.ENDED) {
                this.startListening();
              }
            }, 750);
          }
        },
        data.audio_base64
      );

    } catch (err) {
      if (err.name === 'AbortError') {
        console.log("Chat request was aborted.");
        return;
      }
      console.error("Chat error:", err);
      // Recover gracefully - never leave stuck in THINKING
      const isHi = this.currentLang && this.currentLang.startsWith('hi');
      const fallbackMsg = isHi
        ? "माफ़ कीजिए, मुझे सुनने में थोड़ी रुकावट आई। क्या आप इसे दोबारा दोहरा सकते हैं?"
        : "I'm sorry, I had a brief moment of static. Could you say that again?";
      this.appendTranscript('assistant', fallbackMsg);
      this.tts.speak(
        fallbackMsg,
        () => this.transitionTo(State.SPEAKING),
        () => {
          if (this.isCallActive) this.startListening();
        }
      );
    }
  }

  async endCall() {
    if (!this.isCallActive) return;
    this.isCallActive = false;
    this._stopCallTimer();
    if (this.chatAbortController) {
      this.chatAbortController.abort();
      this.chatAbortController = null;
    }
    this.stopListening();
    this._releaseMicrophone();
    this.tts.stop();
    this.transitionTo(State.ENDING);

    try {
      const apiBase = getApiBase();
      const resp = await fetch(`${apiBase}/api/session/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callId: this.currentCallId })
      });

      if (!resp.ok) throw new Error("Failed to end session.");
      const data = await resp.json();

      this.transitionTo(State.ENDED);
      this.displaySummary(data.report);

    } catch (err) {
      console.error("End call error:", err);
      this.transitionTo(State.ENDED);
      this.showError("Could not retrieve summary report from server.");
    }
  }

  appendTranscript(role, text) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${role}`;

    const sender = document.createElement('div');
    sender.className = 'msg-sender';
    sender.textContent = role === 'user' ? 'Elder' : 'CareBridge';

    const content = document.createElement('div');
    content.textContent = text;

    msgDiv.appendChild(sender);
    msgDiv.appendChild(content);
    this.transcriptList.appendChild(msgDiv);
    this.transcriptList.scrollTop = this.transcriptList.scrollHeight;
  }

  renderStatus(status) {
    if (!status) return;
    const labels = this._getLocale().statusLabels;
    this.statusIndicators.innerHTML = '';
    const displayKeys = [
      { key: 'mood', label: labels.mood },
      { key: 'sleep', label: labels.sleep },
      { key: 'breakfast', label: labels.breakfast },
      { key: 'lunch', label: labels.lunch },
      { key: 'dinner', label: labels.dinner },
      { key: 'medicationTaken', label: labels.medicationTaken },
      { key: 'hydration', label: labels.hydration },
      { key: 'painPresent', label: labels.painPresent },
      { key: 'painLocation', label: labels.painLocation },
      { key: 'painSeverity', label: labels.painSeverity },
      { key: 'dizziness', label: labels.dizziness },
      { key: 'fallReported', label: labels.fallReported }
    ];

    displayKeys.forEach(item => {
      let val = status[item.key];
      if (val === true) val = "Yes";
      else if (val === false) val = "No";
      else if (val === null || val === undefined) val = "—";
      else val = String(val);

      const badge = document.createElement('div');
      badge.className = 'status-badge-item';

      const keyEl = document.createElement('span');
      keyEl.className = 'status-key';
      keyEl.textContent = `${item.label}:`;

      const valEl = document.createElement('span');
      valEl.className = 'status-val';
      valEl.textContent = val;

      badge.appendChild(keyEl);
      badge.appendChild(valEl);
      this.statusIndicators.appendChild(badge);
    });
  }

  renderAlerts(activeConcerns) {
    if (!this.alertsContainer) return;

    if (!activeConcerns || activeConcerns.length === 0) {
      this.alertsContainer.innerHTML = '';
      const emptyP = document.createElement('p');
      emptyP.className = 'empty-placeholder';
      emptyP.style.padding = '8px 0';
      emptyP.textContent = this._getLocale().noAlerts;
      this.alertsContainer.appendChild(emptyP);
      return;
    }

    const highConcern = activeConcerns.find(c => String(c.level || '').toLowerCase() === 'high');
    if (highConcern) {
      this.showUrgentAlert(highConcern.reason);
    }

    this.alertsContainer.innerHTML = '';
    activeConcerns.forEach(concern => {
      const level = String(concern.level || 'low').toLowerCase();
      const alertDiv = document.createElement('div');
      alertDiv.className = `alert-item alert-${level}`;
      const timeStr = concern.timestamp
        ? new Date(concern.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const header = document.createElement('div');
      header.className = 'alert-header';
      const lvlSpan = document.createElement('span');
      lvlSpan.textContent = `Level: ${level.toUpperCase()}`;
      const timeSpan = document.createElement('span');
      timeSpan.textContent = timeStr;
      header.appendChild(lvlSpan);
      header.appendChild(timeSpan);

      const reasonDiv = document.createElement('div');
      const reasonStrong = document.createElement('strong');
      reasonStrong.textContent = 'Reason: ';
      reasonDiv.appendChild(reasonStrong);
      reasonDiv.appendChild(document.createTextNode(concern.reason || 'Check required'));

      const actionDiv = document.createElement('div');
      const actionStrong = document.createElement('strong');
      actionStrong.textContent = 'Suggested Action: ';
      actionDiv.appendChild(actionStrong);
      actionDiv.appendChild(document.createTextNode(concern.action || 'Monitor elder'));

      alertDiv.appendChild(header);
      alertDiv.appendChild(reasonDiv);
      alertDiv.appendChild(actionDiv);
      this.alertsContainer.appendChild(alertDiv);
    });
  }

  displaySummary(report) {
    if (!report) return;
    this.lastReport = report;
    document.getElementById('sumOverallStatus').textContent = report.overall_status.replace('_', ' ');
    document.getElementById('sumOverallStatus').className = `overall-status-badge status-${report.overall_status}`;
    document.getElementById('sumOverview').textContent = report.summary;

    // Key points
    const kpList = document.getElementById('sumKeyPoints');
    kpList.innerHTML = '';
    (report.key_points || []).forEach(pt => {
      const li = document.createElement('li');
      li.textContent = pt;
      kpList.appendChild(li);
    });

    // Caregiver Actions
    const caList = document.getElementById('sumCaregiverActions');
    caList.innerHTML = '';
    (report.caregiver_actions || []).forEach(act => {
      const li = document.createElement('li');
      li.textContent = act;
      caList.appendChild(li);
    });

    // Concerns list
    const cList = document.getElementById('sumConcerns');
    cList.innerHTML = '';
    if (report.concerns && report.concerns.length > 0) {
      report.concerns.forEach(c => {
        const li = document.createElement('li');
        li.textContent = `[${String(c.level || 'low').toUpperCase()}] ${c.issue || c.reason || 'Concern noted'}`;
        cList.appendChild(li);
      });
    } else {
      const li = document.createElement('li');
      li.textContent = 'No major concerns detected during call.';
      cList.appendChild(li);
    }

    this.summaryModal.style.display = 'block';
    this.summaryModal.scrollIntoView({ behavior: 'smooth' });
  }

  async _copySummary() {
    if (!this.lastReport) return;
    const r = this.lastReport;
    const lines = [
      `CareBridge — Caregiver End-of-Call Summary`,
      `Status: ${String(r.overall_status || 'stable').replace('_', ' ').toUpperCase()}`,
      ``,
      `Overview: ${r.summary || ''}`,
      ``,
      `Key Observations:`,
      ...(r.key_points || []).map(p => `- ${p}`),
      ``,
      `Detected Concerns:`,
      ...((r.concerns && r.concerns.length) ? r.concerns.map(c => `- [${String(c.level || 'low').toUpperCase()}] ${c.issue || c.reason || 'Concern noted'}`) : ['- None']),
      ``,
      `Suggested Caregiver Follow-Up:`,
      ...(r.caregiver_actions || []).map(a => `- ${a}`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      const btn = document.getElementById('btnCopySummary');
      if (btn) {
        btn.textContent = this._getLocale().copiedBtn;
        setTimeout(() => { btn.textContent = this._getLocale().copyBtn; }, 2000);
      }
    } catch (e) {
      this.showError("Could not copy report to clipboard.");
    }
  }

  hideSummary() {
    this.summaryModal.style.display = 'none';
  }
}

// Instantiate on DOM load
window.addEventListener('DOMContentLoaded', () => {
  window.carebridge = new CareBridgeController();
});
