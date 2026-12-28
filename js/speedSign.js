const VALID_LIMITS = [
  5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130
];

export class SpeedSignReader {
  constructor() {
    this.worker = null;
    this.isBusy = false;
    this.lastScanTime = 0;
    this.currentLimit = null;
    this.offCanvas = document.createElement("canvas");
    this.offCtx = this.offCanvas.getContext("2d", { willReadFrequently: true });
  }

  async init() {
    if (!window.Tesseract) return;
    this.worker = await window.Tesseract.createWorker("eng", 1, {
      workerPath: "./vendor/worker.min.js",
      corePath: "./vendor/tesseract-core.wasm.js",
      langPath: "./vendor",
      cacheMethod: "none"
    });
    await this.worker.setParameters({
      tessedit_char_whitelist: "0123456789"
    });
  }

  // Поиск компактного красного пятна (знака) методом кластеризации по сетке
  findRedSignRegion(video) {
    const w = 160;
    const h = 120;
    this.offCanvas.width = w;
    this.offCanvas.height = h;
    this.offCtx.drawImage(video, 0, 0, w, h);

    const data = this.offCtx.getImageData(0, 0, w, h).data;
    const visited = new Uint8Array(w * h);

    const isRed = (x, y) => {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      // Адаптивный красный: работает и в пасмурную погоду, и на солнце
      return r > 95 && r > g * 1.45 && r > b * 1.45;
    };

    let bestCandidate = null;
    let bestScore = 0;

    // Сканируем верхние 70% кадра (где стоят знаки на столбах и растяжках)
    const maxY = Math.floor(h * 0.70);
    for (let y = 4; y < maxY; y += 2) {
      for (let x = 15; x < w - 4; x += 2) {
        const idx = y * w + x;
        if (visited[idx] || !isRed(x, y)) continue;

        // Находим границы конкретного связанного красного пятна (BFS)
        let minX = x, maxX = x, minY = y, maxYBox = y, count = 0;
        const queue = [[x, y]];
        visited[idx] = 1;

        while (queue.length > 0) {
          const [cx, cy] = queue.pop();
          count++;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxYBox) maxYBox = cy;

          // Проверяем соседей с шагом 2 пикселя для высокой скорости
          for (let dy = -2; dy <= 2; dy += 2) {
            for (let dx = -2; dx <= 2; dx += 2) {
              const nx = cx + dx, ny = cy + dy;
              if (nx >= 0 && nx < w && ny >= 0 && ny < maxY) {
                const nIdx = ny * w + nx;
                if (!visited[nIdx] && isRed(nx, ny)) {
                  visited[nIdx] = 1;
                  queue.push([nx, ny]);
                }
              }
            }
          }
        }

        const boxW = maxX - minX + 2;
        const boxH = maxYBox - minY + 2;
        const aspect = boxW / boxH;

        // Знак должен быть примерно квадратным (соотношение сторон от 0.65 до 1.45) и не слишком мелким
        if (count >= 6 && boxW >= 8 && boxH >= 8 && boxW <= 65 && aspect > 0.65 && aspect < 1.45) {
          // Предпочтение отдаём знакам в правой части дороги (обочина) и покрупнее
          const rightSideBonus = minX > w * 0.5 ? 1.5 : 1.0;
          const score = count * rightSideBonus;
          if (score > bestScore) {
            bestScore = score;
            bestCandidate = { minX, minY, boxW, boxH };
          }
        }
      }
    }

    if (!bestCandidate) return null;

    const scaleX = video.videoWidth / w;
    const scaleY = video.videoHeight / h;
    return {
      x: bestCandidate.minX * scaleX,
      y: bestCandidate.minY * scaleY,
      w: bestCandidate.boxW * scaleX,
      h: bestCandidate.boxH * scaleY
    };
  }

  async scan(video, ctx, now) {
    if (!this.worker || this.isBusy || now - this.lastScanTime < 1500) return this.currentLimit;

    const region = this.findRedSignRegion(video);
    if (!region) return this.currentLimit;

    // Подсвечиваем найденный кандидат красной рамкой, чтобы ты видел, что камера его зацепила
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 3;
    ctx.strokeRect(region.x, region.y, region.w, region.h);

    this.isBusy = true;
    this.lastScanTime = now;

    try {
      // Вырезаем центр знака (отступаем 20% от краёв, чтобы убрать красную кайму)
      const padX = region.w * 0.20;
      const padY = region.h * 0.20;
      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = 120;
      cropCanvas.height = 120;
      const cropCtx = cropCanvas.getContext("2d");

      // Чёрно-белый высококонтрастный фильтр для чёткого выделения чёрных цифр на белом фоне
      cropCtx.filter = "grayscale(100%) contrast(250%) brightness(110%)";
      cropCtx.drawImage(
        video,
        region.x + padX, region.y + padY, region.w - padX * 2, region.h - padY * 2,
        0, 0, 120, 120
      );

      const { data: { text } } = await this.worker.recognize(cropCanvas);
      const parsed = parseInt(text.replace(/\D/g, ""), 10);

      if (VALID_LIMITS.includes(parsed)) {
        this.currentLimit = parsed;
      }
    } catch (e) {
    } finally {
      this.isBusy = false;
    }

    return this.currentLimit;
  }
}
