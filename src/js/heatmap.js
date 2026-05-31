export class HeatmapRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = canvas.width;
    this.height = canvas.height;
    this.mode = 'temperature';
  }

  setMode(mode) {
    this.mode = mode;
  }

  render(simulation) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.clearRect(0, 0, w, h);

    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, '#0a0f1a');
    bgGrad.addColorStop(1, '#1a2332');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const gridRows = simulation.gridRows;
    const gridCols = simulation.gridCols;
    const cellWidth = (w - 80) / gridCols;
    const cellHeight = (h - 80) / gridRows;
    const offsetX = 40;
    const offsetY = 40;

    const data = this._extractData(simulation);

    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const value = data[r][c];
        const color = this._getValueColor(value, data);

        const x = offsetX + c * cellWidth;
        const y = offsetY + r * cellHeight;

        ctx.fillStyle = color;
        ctx.fillRect(x + 2, y + 2, cellWidth - 4, cellHeight - 4);

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 2, y + 2, cellWidth - 4, cellHeight - 4);

        ctx.fillStyle = this._getTextColor(value, data);
        ctx.font = 'bold 13px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = this._formatValue(value);
        ctx.fillText(label, x + cellWidth / 2, y + cellHeight / 2);
      }
    }

    this._drawColorBar(data);

    ctx.fillStyle = '#00d4ff';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(this._getModeLabel(), offsetX, 10);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.font = '11px Arial';
    ctx.fillText(this._getDescription(simulation), offsetX, 32);
  }

  _extractData(simulation) {
    const data = [];
    const gridRows = simulation.gridRows;
    const gridCols = simulation.gridCols;

    for (let r = 0; r < gridRows; r++) {
      data[r] = [];
      for (let c = 0; c < gridCols; c++) {
        const cell = simulation.grid[r][c];
        const temp = simulation.tempGrid[r]?.[c] ?? 25;

        switch (this.mode) {
          case 'temperature':
            data[r][c] = temp;
            break;
          case 'power':
            data[r][c] = cell.isHotSpot ? 0 : Math.max(0, 100 - cell.dust * 100 - (temp - 25) * 2);
            break;
          case 'dust':
            data[r][c] = cell.dust * 100;
            break;
          case 'voltage':
            data[r][c] = 100 - cell.dust * 80;
            break;
          default:
            data[r][c] = temp;
        }
      }
    }
    return data;
  }

  _getValueColor(value, data) {
    const { min, max } = this._getDataRange(data);
    const normalized = max > min ? (value - min) / (max - min) : 0.5;

    const colors = [
      [33, 102, 172],
      [67, 147, 195],
      [146, 197, 222],
      [247, 247, 247],
      [253, 219, 199],
      [244, 165, 130],
      [214, 96, 77],
      [178, 24, 43]
    ];

    const idx = normalized * (colors.length - 1);
    const lower = Math.floor(idx);
    const upper = Math.min(colors.length - 1, lower + 1);
    const frac = idx - lower;

    const r = Math.round(colors[lower][0] + (colors[upper][0] - colors[lower][0]) * frac);
    const g = Math.round(colors[lower][1] + (colors[upper][1] - colors[lower][1]) * frac);
    const b = Math.round(colors[lower][2] + (colors[upper][2] - colors[lower][2]) * frac);

    return `rgb(${r}, ${g}, ${b})`;
  }

  _getTextColor(value, data) {
    const { min, max } = this._getDataRange(data);
    const normalized = max > min ? (value - min) / (max - min) : 0.5;
    return normalized > 0.5 ? '#000' : '#fff';
  }

  _getDataRange(data) {
    let min = Infinity;
    let max = -Infinity;
    for (const row of data) {
      for (const v of row) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (min === Infinity) { min = 0; max = 100; }
    if (min === max) { min -= 1; max += 1; }
    return { min, max };
  }

  _formatValue(value) {
    switch (this.mode) {
      case 'temperature':
        return value.toFixed(0) + '°';
      case 'dust':
        return value.toFixed(0) + '%';
      case 'power':
        return value.toFixed(0) + '%';
      case 'voltage':
        return value.toFixed(0) + '%';
      default:
        return value.toFixed(0);
    }
  }

  _getModeLabel() {
    const labels = {
      temperature: '温度分布 (°C)',
      power: '功率密度 (%)',
      dust: '积灰密度 (%)',
      voltage: '电压分布 (%)'
    };
    return labels[this.mode] || '温度分布';
  }

  _getDescription(simulation) {
    const avgDust = (simulation.grid.flat().reduce((s, c) => s + c.dust, 0) / simulation.grid.flat().length * 100).toFixed(1);
    const avgTemp = (simulation.tempGrid.flat().reduce((s, t) => s + t, 0) / simulation.tempGrid.flat().length).toFixed(1);
    const hotSpots = simulation.grid.flat().filter(c => c.isHotSpot).length;
    return `平均积灰: ${avgDust}% | 平均温度: ${avgTemp}°C | 热斑: ${hotSpots}处`;
  }

  _drawColorBar(data) {
    const ctx = this.ctx;
    const barX = 20;
    const barY = 50;
    const barWidth = 16;
    const barHeight = this.height - 100;

    const { min, max } = this._getDataRange(data);
    const segments = 40;

    for (let i = 0; i < segments; i++) {
      const value = min + (max - min) * (1 - i / segments);
      const color = this._getValueColor(value, data);
      ctx.fillStyle = color;
      ctx.fillRect(barX, barY + (i * barHeight / segments), barWidth, barHeight / segments + 1);
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.font = '10px Arial';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(this._formatValue(max), barX + barWidth + 4, barY + 5);
    ctx.fillText(this._formatValue((min + max) / 2), barX + barWidth + 4, barY + barHeight / 2);
    ctx.fillText(this._formatValue(min), barX + barWidth + 4, barY + barHeight - 5);
  }
}

export function createHeatmapRenderer(canvas) {
  return new HeatmapRenderer(canvas);
}
