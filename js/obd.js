// Стандартные сервисы и характеристики для BLE-адаптеров ELM327 (Vgate, Viecar, Konnwei и др.)
const OBD_SERVICES = [
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "000018f0-0000-1000-8000-00805f9b34fb", // Часто стоит в 2-платных ELM327 для iOS/Android
  "0000ae00-0000-1000-8000-00805f9b34fb",
  "0000fee0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f"
];

export class ObdClient {
  constructor() {
    this.device = null;
    this.txChar = null;
    this.rxChar = null;
    this.isConnected = false;
    this.rxBuffer = "";
    this.pendingResolve = null;

    this.speedKmh = null;
    this.fuelRate = null;      // Числовое значение расхода
    this.fuelUnit = "л/100";   // "л/100" на ходу или "л/ч" на месте
    this.pollTimer = null;
  }

  async connect(onStatusChange) {
    if (!navigator.bluetooth) {
      throw new Error("Web Bluetooth не поддерживается этим браузером");
    }

    this.device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: OBD_SERVICES
    });

    this.device.addEventListener("gattserverdisconnected", () => {
      this.disconnect();
      if (onStatusChange) onStatusChange(false);
    });

    const server = await this.device.gatt.connect();
    let service = null;

    for (const uuid of OBD_SERVICES) {
      try {
        service = await server.getPrimaryService(uuid);
        if (service) break;
      } catch (e) {}
    }

    if (!service) throw new Error("Не найден OBD-сервис (возможно, адаптер не BLE)");

    const chars = await service.getCharacteristics();
    for (const c of chars) {
      if (c.properties.notify || c.properties.indicate) this.rxChar = c;
      if (c.properties.write || c.properties.writeWithoutResponse) this.txChar = c;
    }

    if (!this.rxChar || !this.txChar) throw new Error("Не найдены каналы связи ELM327");

    await this.rxChar.startNotifications();
    this.rxChar.addEventListener("characteristicvaluechanged", (e) => {
      const chunk = new TextDecoder().decode(e.target.value);
      this.rxBuffer += chunk;
      // ELM327 завершает ответ символом приглашения '>'
      if (this.rxBuffer.includes(">") && this.pendingResolve) {
        const fullResp = this.rxBuffer;
        this.rxBuffer = "";
        const resolve = this.pendingResolve;
        this.pendingResolve = null;
        resolve(fullResp);
      }
    });

    // Базовая инициализация чипа ELM327
    await this.sendCommand("ATZ");   // Сброс
    await this.sendCommand("ATE0");  // Выключить эхо
    await this.sendCommand("ATL0");  // Выключить перенос строк
    await this.sendCommand("ATSP0"); // Автовыбор протокола авто

    this.isConnected = true;
    if (onStatusChange) onStatusChange(true);
    this.startPolling();
  }

  sendCommand(cmd, timeoutMs = 1500) {
    if (!this.txChar) return Promise.resolve("");
    return new Promise((resolve) => {
      this.rxBuffer = "";
      this.pendingResolve = resolve;
      const data = new TextEncoder().encode(cmd + "\r");
      this.txChar.writeValue(data).catch(() => resolve(""));

      setTimeout(() => {
        if (this.pendingResolve === resolve) {
          this.pendingResolve = null;
          resolve(this.rxBuffer);
        }
      }, timeoutMs);
    });
  }

  // Извлекаем байты ответа на команду 01 XX (ожидаем заголовок 41 XX ...)
  parseHexBytes(raw, expectedPid) {
    const clean = raw.replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
    const marker = "41" + expectedPid;
    const idx = clean.indexOf(marker);
    if (idx === -1) return null;

    const hexData = clean.slice(idx + 4);
    const bytes = [];
    for (let i = 0; i < hexData.length; i += 2) {
      bytes.push(parseInt(hexData.slice(i, i + 2), 16));
    }
    return bytes;
  }

    startPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.useDirectFuelPid = true; // Сначала пробуем точный PID 015E (по форсункам)

    this.pollTimer = setInterval(async () => {
      if (!this.isConnected) return;

      // 1. Точная скорость с датчиков колёс (PID 0D)
      const speedRaw = await this.sendCommand("010D", 800);
      const speedBytes = this.parseHexBytes(speedRaw, "0D");
      if (speedBytes && speedBytes.length >= 1 && !Number.isNaN(speedBytes[0])) {
        this.speedKmh = speedBytes[0];
      }

      let litersPerHour = null;

      // 2А. Пробуем прямой расход с форсунок ЭБУ (PID 5E)
      if (this.useDirectFuelPid) {
        const fuelRaw = await this.sendCommand("015E", 800);
        const fuelBytes = this.parseHexBytes(fuelRaw, "5E");
        if (fuelBytes && fuelBytes.length >= 2 && !Number.isNaN(fuelBytes[0])) {
          // Формула стандарта SAE J1979 для PID 5E: ((A * 256) + B) / 20 литров/час
          litersPerHour = ((fuelBytes[0] * 256) + fuelBytes[1]) / 20;
        } else if (fuelRaw.includes("NO DATA") || fuelRaw.includes("?")) {
          // Если машина не поддерживает PID 5E, больше не тратим время на его опрос
          this.useDirectFuelPid = false;
        }
      }

      // 2Б. Если PID 5E не поддерживается — считаем по датчику воздуха MAF (PID 10)
      if (litersPerHour === null && !this.useDirectFuelPid) {
        const mafRaw = await this.sendCommand("0110", 800);
        const mafBytes = this.parseHexBytes(mafRaw, "10");
        if (mafBytes && mafBytes.length >= 2 && !Number.isNaN(mafBytes[0])) {
          const mafGramsPerSec = ((mafBytes[0] * 256) + mafBytes[1]) / 100;
          litersPerHour = mafGramsPerSec * 0.3265;
        }
      }

      // 3. Переводим л/ч в л/100км на ходу (или оставляем л/ч на месте)
      if (litersPerHour !== null) {
        if (this.speedKmh !== null && this.speedKmh > 5) {
          this.fuelRate = ((litersPerHour / this.speedKmh) * 100).toFixed(1);
          this.fuelUnit = "л/100";
        } else {
          this.fuelRate = litersPerHour.toFixed(1);
          this.fuelUnit = "л/ч";
        }
      }
    }, 350);
  }


  disconnect() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.isConnected = false;
    this.speedKmh = null;
    this.fuelRate = null;
    if (this.device && this.device.gatt.connected) {
      this.device.gatt.disconnect();
    }
  }
}
