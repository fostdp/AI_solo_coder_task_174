class Renderer {
  constructor(canvas, chartCanvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.chartCanvas = chartCanvas;
    this.chartCtx = chartCanvas.getContext('2d');
    this.width = canvas.width;
    this.height = canvas.height;
  }

  render(simulation) {
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.drawBackground();
    this.drawPanels(simulation);
    this.drawDustOverlay(simulation);
    this.drawTemperatureOverlay(simulation);
    this.drawHotSpots(simulation);
    this.drawPanelBorders(simulation);
  }

  drawBackground() {
    const gradient = this.ctx.createLinearGradient(0, 0, this.width, this.height);
    gradient.addColorStop(0, '#0a0f1a');
    gradient.addColorStop(1, '#1a2332');
    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(0, 0, this.width, this.height);

    this.ctx.strokeStyle = 'rgba(0, 212, 255, 0.05)';
    this.ctx.lineWidth = 1;
    const gridSize = 30;
    for (let x = 0; x < this.width; x += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(x, 0);
      this.ctx.lineTo(x, this.height);
      this.ctx.stroke();
    }
    for (let y = 0; y < this.height; y += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(0, y);
      this.ctx.lineTo(this.width, y);
      this.ctx.stroke();
    }
  }

  drawPanels(simulation) {
    for (const panel of simulation.panels) {
      this.ctx.fillStyle = '#1a5f3c';
      this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);

      this.drawSolarCells(panel);
    }
  }

  drawSolarCells(panel) {
    const cellSize = 20;
    const cellGap = 2;
    const cellsPerRow = Math.floor(panel.width / (cellSize + cellGap));
    const cellsPerCol = Math.floor(panel.height / (cellSize + cellGap));

    this.ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    this.ctx.lineWidth = 1;

    for (let i = 0; i < cellsPerRow; i++) {
      for (let j = 0; j < cellsPerCol; j++) {
        const cx = panel.x + i * (cellSize + cellGap);
        const cy = panel.y + j * (cellSize + cellGap);

        const cellGradient = this.ctx.createLinearGradient(cx, cy, cx + cellSize, cy + cellSize);
        cellGradient.addColorStop(0, '#1e6f4a');
        cellGradient.addColorStop(1, '#14532d');

        this.ctx.fillStyle = cellGradient;
        this.ctx.fillRect(cx, cy, cellSize, cellSize);
        this.ctx.strokeRect(cx, cy, cellSize, cellSize);
      }
    }
  }

  drawDustOverlay(simulation) {
    for (const panel of simulation.panels) {
      if (panel.dustCoverage > 0.001) {
        const dustIntensity = Math.min(1, panel.dustCoverage * 2);
        this.ctx.fillStyle = `rgba(90, 74, 42, ${dustIntensity * 0.7})`;
        this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);

        this.drawDustParticles(panel, dustIntensity);
      }
    }
  }

  drawDustParticles(panel, intensity) {
    const particleCount = Math.floor(intensity * 50);
    this.ctx.fillStyle = 'rgba(120, 100, 60, 0.6)';

    for (let i = 0; i < particleCount; i++) {
      const x = panel.x + Math.random() * panel.width;
      const y = panel.y + Math.random() * panel.height;
      const radius = 1 + Math.random() * 3 * intensity;

      this.ctx.beginPath();
      this.ctx.arc(x, y, radius, 0, Math.PI * 2);
      this.ctx.fill();
    }
  }

  drawTemperatureOverlay(simulation) {
    for (const panel of simulation.panels) {
      const temp = panel.temperature;
      if (temp > 30) {
        const tempIntensity = Math.min(1, (temp - 30) / 50);
        const hue = 60 - tempIntensity * 60;
        this.ctx.fillStyle = `hsla(${hue}, 100%, 50%, ${tempIntensity * 0.3})`;
        this.ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
      }
    }
  }

  drawHotSpots(simulation) {
    for (const panel of simulation.panels) {
      if (panel.isHotSpot) {
        this.ctx.strokeStyle = '#d4380d';
        this.ctx.lineWidth = 3;
        this.ctx.strokeRect(panel.x + 2, panel.y + 2, panel.width - 4, panel.height - 4);

        this.drawHotSpotGlow(panel);
      }
    }
  }

  drawHotSpotGlow(panel) {
    const gradient = this.ctx.createRadialGradient(
      panel.x + panel.width / 2,
      panel.y + panel.height / 2,
      0,
      panel.x + panel.width / 2,
      panel.y + panel.height / 2,
      panel.width * 0.8
    );
    gradient.addColorStop(0, 'rgba(212, 56, 13, 0.4)');
    gradient.addColorStop(1, 'rgba(212, 56, 13, 0)');

    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(
      panel.x - panel.width * 0.3,
      panel.y - panel.height * 0.3,
      panel.width * 1.6,
      panel.height * 1.6
    );
  }

  drawPanelBorders(simulation) {
    for (const panel of simulation.panels) {
      this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      this.ctx.lineWidth = 2;
      this.ctx.strokeRect(panel.x, panel.y, panel.width, panel.height);

      this.drawTemperatureLabel(panel);
    }
  }

  drawTemperatureLabel(panel) {
    this.ctx.font = '10px Arial';
    this.ctx.textAlign = 'center';

    const temp = panel.temperature.toFixed(1);
    const dust = (panel.dustCoverage * 100).toFixed(0);

    this.ctx.fillStyle = panel.isHotSpot ? '#ff6b6b' : 'rgba(255, 255, 255, 0.8)';
    this.ctx.fillText(`${temp}°C`, panel.x + panel.width / 2, panel.y + panel.height - 5);

    this.ctx.fillStyle = 'rgba(180, 160, 100, 0.8)';
    this.ctx.fillText(`${dust}%`, panel.x + panel.width / 2, panel.y + 12);
  }

  drawChart(simulation) {
    const ctx = this.chartCtx;
    const width = this.chartCanvas.width;
    const height = this.chartCanvas.height;

    ctx.clearRect(0, 0, width, height);

    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#0a0f1a');
    gradient.addColorStop(1, '#1a2332');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    if (simulation.powerHistory.length < 2) return;

    const padding = 40;
    const chartWidth = width - padding * 2;
    const chartHeight = height - padding * 2;

    const history = simulation.powerHistory;
    const maxPower = Math.max(...history.map(h => h.power), simulation.ratedPower);
    const minPower = 0;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;

    for (let i = 0; i <= 5; i++) {
      const y = padding + (chartHeight / 5) * i;
      ctx.beginPath();
      ctx.moveTo(padding, y);
      ctx.lineTo(width - padding, y);
      ctx.stroke();

      const value = maxPower - (maxPower - minPower) * (i / 5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.font = '10px Arial';
      ctx.textAlign = 'right';
      ctx.fillText(value.toFixed(0) + 'W', padding - 5, y + 3);
    }

    ctx.beginPath();
    ctx.moveTo(padding, padding);
    ctx.lineTo(padding, height - padding);
    ctx.lineTo(width - padding, height - padding);
    ctx.stroke();

    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 2;
    ctx.beginPath();

    history.forEach((point, index) => {
      const x = padding + (chartWidth / (history.length - 1)) * index;
      const y = padding + chartHeight - ((point.power - minPower) / (maxPower - minPower)) * chartHeight;

      if (index === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    const lineGradient = ctx.createLinearGradient(0, 0, 0, height);
    lineGradient.addColorStop(0, 'rgba(0, 212, 255, 0.3)');
    lineGradient.addColorStop(1, 'rgba(0, 212, 255, 0)');
    ctx.fillStyle = lineGradient;
    ctx.beginPath();
    history.forEach((point, index) => {
      const x = padding + (chartWidth / (history.length - 1)) * index;
      const y = padding + chartHeight - ((point.power - minPower) / (maxPower - minPower)) * chartHeight;
      if (index === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.lineTo(padding + chartWidth, height - padding);
    ctx.lineTo(padding, height - padding);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 150, 50, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    history.forEach((point, index) => {
      const x = padding + (chartWidth / (history.length - 1)) * index;
      const y = padding + chartHeight - (point.dustCoverage / 100) * chartHeight;
      if (index === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    ctx.fillStyle = 'rgba(0, 212, 255, 0.8)';
    ctx.font = '12px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('输出功率 (W)', padding, padding - 15);

    ctx.fillStyle = 'rgba(255, 150, 50, 0.8)';
    ctx.fillText('积灰覆盖率 (%)', padding + 120, padding - 15);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.textAlign = 'center';
    ctx.fillText('时间 (s)', width / 2, height - 10);
  }
}
