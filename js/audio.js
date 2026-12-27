class AdasAudio {
  constructor() {
    this.ctx = null;
    this.lastBeepTime = 0;
    this.lastVoiceTime = 0;
  }

  async unlock() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === "suspended") await this.ctx.resume();
    // Прогреваем голосовой движок браузера
    if ("speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
    }
  }

  speak(text, voiceEnabled, cooldownMs = 3500) {
    if (!voiceEnabled || !("speechSynthesis" in window)) return;
    const now = performance.now();
    if (now - this.lastVoiceTime < cooldownMs) return;
    this.lastVoiceTime = now;

    window.speechSynthesis.cancel(); // Сбрасываем старую очередь, если есть
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "ru-RU";
    utterance.rate = 1.15; // Чуть быстрее обычного для четкости за рулем
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    window.speechSynthesis.speak(utterance);
  }

  playTone(freq, type, durationSec) {
    this.unlock();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    gain.gain.value = 0.9;

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + durationSec);
  }

  // 1. Опасное сближение (резкий писк + голос)
  triggerCollision(beepOn, voiceOn, isPerson = false) {
    const now = performance.now();
    if (beepOn && now - this.lastBeepTime >= 700) {
      this.lastBeepTime = now;
      this.playTone(1150, "sawtooth", 0.25);
    }
    this.speak(isPerson ? "Внимание! Пешеход!" : "Дистанция!", voiceOn, 3000);
  }

  // 2. Уход с полосы (двойной тон + голос)
  triggerLaneDeparture(beepOn, voiceOn) {
    const now = performance.now();
    if (beepOn && now - this.lastBeepTime >= 1500) {
      this.lastBeepTime = now;
      this.playTone(520, "triangle", 0.35);
    }
    this.speak("Полоса!", voiceOn, 4000);
  }

  // 3. Машина впереди поехала в пробке (приятный "дзынь" + голос)
  triggerTrafficGo(beepOn, voiceOn) {
    const now = performance.now();
    if (beepOn && now - this.lastBeepTime >= 2000) {
      this.lastBeepTime = now;
      this.playTone(880, "sine", 0.18);
      setTimeout(() => this.playTone(1174, "sine", 0.25), 160);
    }
    this.speak("Впереди поехали", voiceOn, 5000);
  }

  // 4. Знак СТОП / Светофор
  triggerSign(label, voiceOn) {
    this.speak(label, voiceOn, 6000);
  }

  triggerSpeeding(limit, beepOn, voiceOn) {
    const now = performance.now();
    if (beepOn && now - this.lastBeepTime >= 2000) {
        this.lastBeepTime = now;
        this.playTone(950, "square", 0.2);
    }
    this.speak(`Превышение скорости! Ограничение ${limit}`, voiceOn, 6000);
  }

}

export const adasAudio = new AdasAudio();
