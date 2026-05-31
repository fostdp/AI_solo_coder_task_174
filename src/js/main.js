import { PVDustSimulation } from './simulation.js';
import { Renderer } from './render.js';

let HeatmapRenderer = null;
let heatmapRenderer = null;
let heatmapLoaded = false;

async function loadHeatmapModule() {
  if (heatmapLoaded) return HeatmapRenderer;
  const mod = await import('./heatmap.js');
  HeatmapRenderer = mod.HeatmapRenderer;
  heatmapLoaded = true;
  return HeatmapRenderer;
}

class App {
  constructor() {
    this.canvas = document.getElementById('pv-canvas');
    this.chartCanvas = document.getElementById('power-chart');
    this.simulation = new PVDustSimulation(this.canvas.width, this.canvas.height);
    this.renderer = new Renderer(this.canvas, this.chartCanvas);
    this.isRunning = false;
    this.animationId = null;
    this.lastTime = 0;
    this.simSpeed = 1.0;
    this.currentParamId = null;
    this.snapshotInterval = null;
    this.apiBase = '';
    this.heatmapVisible = false;
    this.predictionVisible = false;
    this.init();
  }

  init() {
    this.bindEvents();
    this.loadConfigList();
    this.loadSnapshotList();
    this.render();
    this.updateDisplay(this.simulation.getCurrentState());
  }

  bindEvents() {
    document.getElementById('btn-start').addEventListener('click', () => this.start());
    document.getElementById('btn-pause').addEventListener('click', () => this.pause());
    document.getElementById('btn-reset').addEventListener('click', () => this.reset());
    document.getElementById('btn-save').addEventListener('click', () => this.saveSnapshot());
    document.getElementById('btn-load-config').addEventListener('click', () => this.loadConfigList());
    document.getElementById('btn-save-config').addEventListener('click', () => this.saveCurrentConfig());
    document.getElementById('btn-heatmap').addEventListener('click', () => this.toggleHeatmap());
    document.getElementById('btn-predict').addEventListener('click', () => this.togglePrediction());

    document.getElementById('input-deposition').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.simulation.setParams({ depositionRate: val });
      document.getElementById('val-deposition').textContent = val.toFixed(2);
    });

    document.getElementById('input-wind').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.simulation.setParams({ windSpeed: val });
      document.getElementById('val-wind').textContent = val.toFixed(1);
    });

    document.getElementById('input-temp').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.simulation.setParams({ ambientTemp: val });
      document.getElementById('val-temp').textContent = val;
    });

    document.getElementById('input-humidity').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.simulation.setParams({ humidity: val });
      document.getElementById('val-humidity').textContent = val;
    });

    document.getElementById('input-irradiance').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.simulation.setParams({ irradiance: val });
      document.getElementById('val-irradiance').textContent = val;
    });

    document.getElementById('input-wind-dir').addEventListener('change', (e) => {
      const val = parseInt(e.target.value);
      this.simulation.setParams({ windDir: val });
    });

    document.getElementById('input-speed').addEventListener('input', (e) => {
      this.simSpeed = parseFloat(e.target.value);
      document.getElementById('val-speed').textContent = this.simSpeed.toFixed(1);
    });

    document.getElementById('heatmap-mode').addEventListener('change', (e) => {
      if (heatmapRenderer) {
        heatmapRenderer.setMode(e.target.value);
        heatmapRenderer.render(this.simulation);
      }
    });

    document.querySelectorAll('.close').forEach(btn => {
      btn.addEventListener('click', () => {
        const modal = btn.closest('.modal');
        if (modal) modal.classList.add('hidden');
      });
    });

    document.querySelectorAll('.modal').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.add('hidden');
      });
    });
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastTime = performance.now();
    this.animate();
    this.snapshotInterval = setInterval(() => {
      if (this.currentParamId) {
        this.saveSnapshot();
      }
    }, 5000);
  }

  pause() {
    this.isRunning = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    if (this.snapshotInterval) {
      clearInterval(this.snapshotInterval);
      this.snapshotInterval = null;
    }
  }

  reset() {
    this.pause();
    this.simulation.reset();
    this.render();
    this.updateDisplay(this.simulation.getCurrentState());
  }

  animate() {
    if (!this.isRunning) return;

    const currentTime = performance.now();
    const rawDelta = (currentTime - this.lastTime) / 1000;
    const deltaTime = Math.min(rawDelta, 0.1) * this.simSpeed;
    this.lastTime = currentTime;

    this.simulation.update(deltaTime);
    this.render();
    this.updateDisplay(this.simulation.getCurrentState());

    this.animationId = requestAnimationFrame(() => this.animate());
  }

  render() {
    this.renderer.render(this.simulation);
    this.renderer.drawChart(this.simulation);
  }

  updateDisplay(state) {
    document.getElementById('display-power').textContent = state.actualPower.toFixed(2);
    document.getElementById('display-rated').textContent = state.ratedPower.toFixed(2);
    document.getElementById('display-coverage').textContent = state.avgDustCoverage.toFixed(2);
    document.getElementById('display-loss').textContent = state.powerLoss.toFixed(2);
    document.getElementById('display-avg-temp').textContent = state.avgTemperature.toFixed(2);
    document.getElementById('display-max-temp').textContent = state.maxTemperature.toFixed(2);
    document.getElementById('display-hotspots').textContent = state.hotSpotCount;
    document.getElementById('display-bypass').textContent = state.bypassedStrings;
    document.getElementById('display-time').textContent = Math.floor(this.simulation.simTime);
  }

  async toggleHeatmap() {
    const modal = document.getElementById('heatmap-modal');
    if (this.heatmapVisible) {
      modal.classList.add('hidden');
      this.heatmapVisible = false;
      return;
    }

    await loadHeatmapModule();
    const heatmapCanvas = document.getElementById('heatmap-canvas');
    heatmapRenderer = new HeatmapRenderer(heatmapCanvas);
    heatmapRenderer.render(this.simulation);

    modal.classList.remove('hidden');
    this.heatmapVisible = true;
  }

  async togglePrediction() {
    const panel = document.getElementById('prediction-panel');
    if (this.predictionVisible) {
      panel.style.display = 'none';
      this.predictionVisible = false;
      return;
    }

    panel.style.display = 'block';
    this.predictionVisible = true;
    this.fetchPrediction();
  }

  async fetchPrediction() {
    const content = document.getElementById('prediction-content');
    content.innerHTML = '<div style="color:#888;text-align:center;padding:20px;">分析中...</div>';

    try {
      const res = await fetch(`${this.apiBase}/api/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          param_id: this.currentParamId || 0,
          hours_ahead: 24,
          current_state: this.simulation.getCurrentState()
        })
      });

      if (!res.ok) throw new Error('API request failed');
      const data = await res.json();
      this.renderPrediction(data);
    } catch (err) {
      content.innerHTML = this._localPrediction();
    }
  }

  _localPrediction() {
    const state = this.simulation.getCurrentState();
    const history = this.simulation.powerHistory;

    let powerTrend = 'stable';
    if (history.length >= 5) {
      const recent = history.slice(-5);
      const first = recent[0].power;
      const last = recent[recent.length - 1].power;
      if (last < first * 0.95) powerTrend = 'declining';
      else if (last > first * 1.05) powerTrend = 'improving';
    }

    const dustRate = (state.avgDustCoverage / Math.max(1, this.simulation.simTime / 3600)).toFixed(2);
    const timeTo50 = state.avgDustCoverage < 50 ? ((50 - state.avgDustCoverage) / Math.max(0.01, parseFloat(dustRate))).toFixed(0) : 0;

    let cleaningPriority = 'low';
    let cleaningClass = 'pred-value';
    if (state.avgDustCoverage >= 40 || state.powerLoss >= 30) {
      cleaningPriority = 'urgent';
      cleaningClass = 'pred-danger';
    } else if (state.avgDustCoverage >= 20 || state.powerLoss >= 15) {
      cleaningPriority = 'recommended';
      cleaningClass = 'pred-warning';
    }

    const estimatedPowerIn1h = Math.max(0, state.actualPower * (1 - Math.min(0.3, state.avgDustCoverage * 0.002)));
    const estimatedPowerIn6h = Math.max(0, state.actualPower * (1 - Math.min(0.5, state.avgDustCoverage * 0.01)));
    const estimatedPowerIn24h = Math.max(0, state.actualPower * (1 - Math.min(0.7, state.avgDustCoverage * 0.03)));

    return `
      <div class="pred-row"><span class="pred-label">功率趋势</span><span class="${cleaningClass}">${powerTrend === 'declining' ? '下降' : powerTrend === 'improving' ? '上升' : '稳定'}</span></div>
      <div class="pred-row"><span class="pred-label">1小时后功率</span><span class="pred-value">${estimatedPowerIn1h.toFixed(1)} W</span></div>
      <div class="pred-row"><span class="pred-label">6小时后功率</span><span class="pred-value">${estimatedPowerIn6h.toFixed(1)} W</span></div>
      <div class="pred-row"><span class="pred-label">24小时后功率</span><span class="pred-value">${estimatedPowerIn24h.toFixed(1)} W</span></div>
      <div class="pred-row"><span class="pred-label">积灰速率</span><span class="pred-value">${dustRate} %/h</span></div>
      <div class="pred-row"><span class="pred-label">达50%积灰时间</span><span class="pred-value">${timeTo50} h</span></div>
      <div class="cleaning-rec">
        <h4>清洗建议: ${cleaningPriority === 'urgent' ? '紧急' : cleaningPriority === 'recommended' ? '推荐' : '暂不推荐'}</h4>
        <p>当前积灰覆盖率 ${state.avgDustCoverage.toFixed(1)}%，功率损失 ${state.powerLoss.toFixed(1)}%。
        ${cleaningPriority === 'urgent' ? '建议立即清洗以恢复发电效率。' :
          cleaningPriority === 'recommended' ? '建议近期安排清洗，预计可恢复约 ' + (state.powerLoss * 0.7).toFixed(1) + '% 功率。' :
          '当前损失可接受，建议继续监测。'}</p>
      </div>
    `;
  }

  renderPrediction(data) {
    const content = document.getElementById('prediction-content');
    if (!data || !data.prediction) {
      content.innerHTML = this._localPrediction();
      return;
    }

    const p = data.prediction;
    let priority = 'low', priorityClass = 'pred-value';
    if (p.cleaning_urgency === 'urgent') { priority = '紧急'; priorityClass = 'pred-danger'; }
    else if (p.cleaning_urgency === 'recommended') { priority = '推荐'; priorityClass = 'pred-warning'; }

    content.innerHTML = `
      <div class="pred-row"><span class="pred-label">预测功率(1h)</span><span class="pred-value">${p.predicted_power_1h?.toFixed(1) || '--'} W</span></div>
      <div class="pred-row"><span class="pred-label">预测功率(6h)</span><span class="pred-value">${p.predicted_power_6h?.toFixed(1) || '--'} W</span></div>
      <div class="pred-row"><span class="pred-label">预测功率(24h)</span><span class="pred-value">${p.predicted_power_24h?.toFixed(1) || '--'} W</span></div>
      <div class="pred-row"><span class="pred-label">清洗周期</span><span class="pred-value">${p.recommended_cycle_days || '--'} 天</span></div>
      <div class="pred-row"><span class="pred-label">预计恢复功率</span><span class="pred-value">${p.expected_recovery_w?.toFixed(0) || '--'} W</span></div>
      <div class="cleaning-rec">
        <h4>清洗建议: <span class="${priorityClass}">${priority}</span></h4>
        <p>${p.reasoning || '基于数据分析得出的建议。'}</p>
      </div>
    `;
  }

  async saveCurrentConfig() {
    const name = document.getElementById('config-name').value.trim();
    if (!name) {
      this.showModal('提示', '请输入配置名称');
      return;
    }

    const params = {
      name,
      deposition_rate: this.simulation.depositionRate,
      wind_speed: this.simulation.windSpeed,
      temperature: this.simulation.ambientTemp,
      humidity: this.simulation.humidity,
      irradiance: this.simulation.irradiance
    };

    try {
      const res = await fetch(`${this.apiBase}/api/params`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json();
      if (data.id) {
        this.currentParamId = data.id;
        this.showModal('成功', `配置已保存 (ID: ${data.id})`);
        this.loadConfigList();
        document.getElementById('config-name').value = '';
      }
    } catch (err) {
      this.showModal('错误', '保存配置失败: ' + err.message);
    }
  }

  async loadConfigList() {
    try {
      const res = await fetch(`${this.apiBase}/api/params`);
      const params = await res.json();
      this.renderConfigList(params);
    } catch (err) {
      console.error('加载配置列表失败:', err);
    }
  }

  renderConfigList(params) {
    const container = document.getElementById('config-list');
    container.innerHTML = '';

    if (params.length === 0) {
      container.innerHTML = '<div style="color:#666;text-align:center;padding:10px;">暂无保存的配置</div>';
      return;
    }

    params.forEach(param => {
      const item = document.createElement('div');
      item.className = 'config-item';
      item.innerHTML = `
        <div class="config-item-header">
          <span class="config-item-name">${param.name}</span>
          <div class="config-item-actions">
            <button class="btn-load" data-id="${param.id}">加载</button>
            <button class="btn-delete" data-id="${param.id}">删除</button>
          </div>
        </div>
        <div class="config-item-details">
          沉积:${param.deposition_rate?.toFixed(2)} | 风速:${param.wind_speed?.toFixed(1)}m/s | 
          温度:${param.temperature}°C | 湿度:${param.humidity}% | 辐照:${param.irradiance}W/m²
        </div>
      `;

      item.querySelector('.btn-load').addEventListener('click', () => this.loadConfig(param));
      item.querySelector('.btn-delete').addEventListener('click', () => this.deleteConfig(param.id));

      container.appendChild(item);
    });
  }

  loadConfig(param) {
    this.currentParamId = param.id;
    this.simulation.setParams({
      depositionRate: param.deposition_rate,
      windSpeed: param.wind_speed,
      ambientTemp: param.temperature,
      humidity: param.humidity,
      irradiance: param.irradiance
    });

    document.getElementById('input-deposition').value = param.deposition_rate;
    document.getElementById('val-deposition').textContent = param.deposition_rate?.toFixed(2);
    document.getElementById('input-wind').value = param.wind_speed;
    document.getElementById('val-wind').textContent = param.wind_speed?.toFixed(1);
    document.getElementById('input-temp').value = param.temperature;
    document.getElementById('val-temp').textContent = param.temperature;
    document.getElementById('input-humidity').value = param.humidity;
    document.getElementById('val-humidity').textContent = param.humidity;
    document.getElementById('input-irradiance').value = param.irradiance;
    document.getElementById('val-irradiance').textContent = param.irradiance;

    this.loadSnapshotList();
    this.showModal('成功', `已加载配置: ${param.name}`);
  }

  async deleteConfig(id) {
    if (!confirm('确定要删除此配置吗？相关的快照数据也会被删除。')) return;

    try {
      await fetch(`${this.apiBase}/api/params/${id}`, { method: 'DELETE' });
      if (this.currentParamId === id) {
        this.currentParamId = null;
      }
      this.loadConfigList();
      this.showModal('成功', '配置已删除');
    } catch (err) {
      this.showModal('错误', '删除配置失败: ' + err.message);
    }
  }

  async saveSnapshot() {
    const state = this.simulation.getCurrentState();
    const snapshot = {
      param_id: this.currentParamId || 0,
      actual_power: state.actualPower,
      rated_power: state.ratedPower,
      peak_power: state.peakPower,
      open_circuit_voltage: state.openCircuitVoltage,
      short_circuit_current: state.shortCircuitCurrent,
      voltage_at_mpp: state.voltageAtMPP,
      current_at_mpp: state.currentAtMPP,
      fill_factor: state.fillFactor,
      dust_coverage: state.avgDustCoverage,
      avg_temperature: state.avgTemperature,
      max_temperature: state.maxTemperature,
      hot_spot_count: state.hotSpotCount,
      bypassed_strings: state.bypassedStrings,
      total_bypassed_cells: state.totalBypassedCells
    };

    try {
      await fetch(`${this.apiBase}/api/snapshots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot)
      });
      this.loadSnapshotList();
    } catch (err) {
      console.error('保存快照失败:', err);
    }
  }

  async loadSnapshotList() {
    try {
      let url = `${this.apiBase}/api/snapshots`;
      if (this.currentParamId) {
        url += `?param_id=${this.currentParamId}`;
      }
      const res = await fetch(url);
      const snapshots = await res.json();
      this.renderSnapshotList(snapshots);
    } catch (err) {
      console.error('加载快照列表失败:', err);
    }
  }

  renderSnapshotList(snapshots) {
    const container = document.getElementById('snapshot-list');
    container.innerHTML = '';

    if (snapshots.length === 0) {
      container.innerHTML = '<div style="color:#666;text-align:center;padding:10px;">暂无历史快照</div>';
      return;
    }

    snapshots.slice(0, 20).forEach(snapshot => {
      const item = document.createElement('div');
      item.className = 'snapshot-item';
      const time = new Date(snapshot.timestamp).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });

      const peakInfo = snapshot.peak_power ? ` | 峰值:${snapshot.peak_power?.toFixed(0)}W` : '';
      const ffInfo = snapshot.fill_factor ? ` | FF:${(snapshot.fill_factor * 100).toFixed(1)}%` : '';
      const bypassInfo = snapshot.bypassed_strings ? ` | 旁路:${snapshot.bypassed_strings}串` : '';

      item.innerHTML = `
        <div class="snapshot-info">
          <div class="snapshot-power">${snapshot.actual_power?.toFixed(1)} W${peakInfo}</div>
          <div class="snapshot-time">${time} | 积灰:${snapshot.dust_coverage?.toFixed(1)}%${ffInfo}${bypassInfo}</div>
        </div>
      `;

      container.appendChild(item);
    });
  }

  showModal(title, message) {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-message').textContent = message;
    document.getElementById('modal').classList.remove('hidden');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
});
