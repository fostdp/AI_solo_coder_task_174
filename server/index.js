const express = require('express');
const cors = require('cors');
const path = require('path');
const {
  initDatabase, saveParams, getAllParams, getParamById, updateParams, deleteParams,
  saveSnapshot, getSnapshotsByParamId, getAllSnapshots, getSnapshotById,
  deleteSnapshotById, deleteSnapshotsByParamId, getSummary,
  predictPowerTrend, getTimeSeriesData
} = require('./database');

const app = express();
const PORT = process.env.PORT || 3002;

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/params', (req, res) => {
  try {
    const rows = getAllParams();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/params/:id', (req, res) => {
  try {
    const row = getParamById(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/params', (req, res) => {
  try {
    const { name, deposition_rate, wind_speed, temperature, humidity, irradiance } = req.body;
    const id = saveParams(
      name || '默认配置',
      deposition_rate ?? 0.5,
      wind_speed ?? 2.0,
      temperature ?? 25.0,
      humidity ?? 60.0,
      irradiance ?? 1000.0
    );
    res.json({ id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/params/:id', (req, res) => {
  try {
    const { name, deposition_rate, wind_speed, temperature, humidity, irradiance } = req.body;
    const existing = getParamById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    updateParams(
      name || existing.name,
      deposition_rate ?? existing.deposition_rate,
      wind_speed ?? existing.wind_speed,
      temperature ?? existing.temperature,
      humidity ?? existing.humidity,
      irradiance ?? existing.irradiance,
      req.params.id
    );
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/params/:id', (req, res) => {
  try {
    deleteSnapshotsByParamId(req.params.id);
    deleteParams(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/snapshots', (req, res) => {
  try {
    const { param_id, actual_power, rated_power, peak_power,
            open_circuit_voltage, short_circuit_current,
            voltage_at_mpp, current_at_mpp, fill_factor,
            dust_coverage, avg_temperature, max_temperature,
            hot_spot_count, bypassed_strings, total_bypassed_cells } = req.body;
    const id = saveSnapshot(
      param_id,
      actual_power,
      rated_power ?? 1000.0,
      peak_power ?? actual_power ?? 0,
      open_circuit_voltage ?? 0,
      short_circuit_current ?? 0,
      voltage_at_mpp ?? 0,
      current_at_mpp ?? 0,
      fill_factor ?? 0,
      dust_coverage ?? 0,
      avg_temperature,
      max_temperature,
      hot_spot_count ?? 0,
      bypassed_strings ?? 0,
      total_bypassed_cells ?? 0
    );
    res.json({ id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/snapshots', (req, res) => {
  try {
    const paramId = req.query.param_id;
    if (paramId) {
      const rows = getSnapshotsByParamId(paramId);
      res.json(rows);
    } else {
      const rows = getAllSnapshots();
      res.json(rows);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/snapshots/:id', (req, res) => {
  try {
    const row = getSnapshotById(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/snapshots/:id', (req, res) => {
  try {
    deleteSnapshotById(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/summary', (req, res) => {
  try {
    res.json(getSummary());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/predict', (req, res) => {
  try {
    const { param_id, hours_ahead, current_state } = req.body;
    const result = predictPowerTrend(
      param_id || 0,
      hours_ahead || 24,
      current_state || null
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/timeseries', (req, res) => {
  try {
    const paramId = req.query.param_id;
    const limit = parseInt(req.query.limit) || 100;
    const data = getTimeSeriesData(paramId || null, limit);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cleaning-recommendation', (req, res) => {
  try {
    const paramId = req.query.param_id;
    const prediction = predictPowerTrend(paramId || null, 24, null);
    const p = prediction.prediction;
    res.json({
      urgency: p.cleaning_urgency,
      recommended_cycle_days: p.recommended_cycle_days,
      expected_recovery_w: p.expected_recovery_w,
      reasoning: p.reasoning,
      current_dust: p.current_dust,
      predicted_dust_24h: p.predicted_dust_24h
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`光伏板积灰模拟服务已启动: http://localhost:${PORT}`);
  });
}).catch(err => {
  console.error('数据库初始化失败:', err);
  process.exit(1);
});
