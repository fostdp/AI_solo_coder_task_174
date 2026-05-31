const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const dbPath = path.join(__dirname, 'pv_dust.db');
let db;
let SQL;

async function initDatabase() {
  SQL = await initSqlJs();

  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS environment_params (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      deposition_rate REAL NOT NULL DEFAULT 0.5,
      wind_speed REAL NOT NULL DEFAULT 2.0,
      temperature REAL NOT NULL DEFAULT 25.0,
      humidity REAL NOT NULL DEFAULT 60.0,
      irradiance REAL NOT NULL DEFAULT 1000.0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const hasOldTable = query("SELECT name FROM sqlite_master WHERE type='table' AND name='power_snapshots'").length > 0;

  if (hasOldTable) {
    const columns = query("PRAGMA table_info(power_snapshots)");
    const colNames = columns.map(c => c.name);
    if (!colNames.includes('peak_power')) {
      db.run(`
        CREATE TABLE IF NOT EXISTS power_snapshots_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          param_id INTEGER NOT NULL,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          actual_power REAL NOT NULL,
          rated_power REAL NOT NULL DEFAULT 1000.0,
          peak_power REAL NOT NULL DEFAULT 0,
          open_circuit_voltage REAL NOT NULL DEFAULT 0,
          short_circuit_current REAL NOT NULL DEFAULT 0,
          voltage_at_mpp REAL NOT NULL DEFAULT 0,
          current_at_mpp REAL NOT NULL DEFAULT 0,
          fill_factor REAL NOT NULL DEFAULT 0,
          dust_coverage REAL NOT NULL DEFAULT 0,
          avg_temperature REAL NOT NULL,
          max_temperature REAL NOT NULL,
          hot_spot_count INTEGER NOT NULL DEFAULT 0,
          bypassed_strings INTEGER NOT NULL DEFAULT 0,
          total_bypassed_cells INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (param_id) REFERENCES environment_params(id)
        );
      `);

      try {
        db.run(`
          INSERT INTO power_snapshots_new 
          (id, param_id, timestamp, actual_power, rated_power, peak_power, 
           open_circuit_voltage, short_circuit_current, voltage_at_mpp, current_at_mpp,
           fill_factor, dust_coverage, avg_temperature, max_temperature, hot_spot_count,
           bypassed_strings, total_bypassed_cells)
          SELECT id, param_id, timestamp, actual_power, rated_power, actual_power,
                 0, 0, 0, 0, 0, dust_coverage, avg_temperature, max_temperature, hot_spot_count,
                 0, 0
          FROM power_snapshots;
        `);
        db.run('DROP TABLE power_snapshots');
        db.run('ALTER TABLE power_snapshots_new RENAME TO power_snapshots');
      } catch (e) {
        console.log('Skipping migration:', e.message);
      }
    }
  } else {
    db.run(`
      CREATE TABLE IF NOT EXISTS power_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        param_id INTEGER NOT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        actual_power REAL NOT NULL,
        rated_power REAL NOT NULL DEFAULT 1000.0,
        peak_power REAL NOT NULL DEFAULT 0,
        open_circuit_voltage REAL NOT NULL DEFAULT 0,
        short_circuit_current REAL NOT NULL DEFAULT 0,
        voltage_at_mpp REAL NOT NULL DEFAULT 0,
        current_at_mpp REAL NOT NULL DEFAULT 0,
        fill_factor REAL NOT NULL DEFAULT 0,
        dust_coverage REAL NOT NULL DEFAULT 0,
        avg_temperature REAL NOT NULL,
        max_temperature REAL NOT NULL,
        hot_spot_count INTEGER NOT NULL DEFAULT 0,
        bypassed_strings INTEGER NOT NULL DEFAULT 0,
        total_bypassed_cells INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (param_id) REFERENCES environment_params(id)
      );
    `);
  }

  db.run('CREATE INDEX IF NOT EXISTS idx_snapshots_param ON power_snapshots(param_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_snapshots_time ON power_snapshots(timestamp)');
  db.run('CREATE INDEX IF NOT EXISTS idx_snapshots_peak ON power_snapshots(peak_power)');

  saveDatabase();
}

function saveDatabase() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(dbPath, buffer);
}

function query(sql, params = []) {
  const stmt = db.prepare(sql);
  if (params.length > 0) {
    stmt.bind(params);
  }
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

function run(sql, params = []) {
  db.run(sql, params);
  saveDatabase();
}

function getLastInsertId(tableName) {
  const result = query(`SELECT MAX(id) as id FROM ${tableName}`);
  return result[0]?.id || 0;
}

function saveParams(name, deposition_rate, wind_speed, temperature, humidity, irradiance) {
  run(
    `INSERT INTO environment_params (name, deposition_rate, wind_speed, temperature, humidity, irradiance)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [name, deposition_rate, wind_speed, temperature, humidity, irradiance]
  );
  return getLastInsertId('environment_params');
}

function getAllParams() {
  return query('SELECT * FROM environment_params ORDER BY updated_at DESC');
}

function getParamById(id) {
  const rows = query('SELECT * FROM environment_params WHERE id = ?', [id]);
  return rows[0] || null;
}

function updateParams(name, deposition_rate, wind_speed, temperature, humidity, irradiance, id) {
  run(
    `UPDATE environment_params
     SET name = ?, deposition_rate = ?, wind_speed = ?, temperature = ?,
         humidity = ?, irradiance = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [name, deposition_rate, wind_speed, temperature, humidity, irradiance, id]
  );
}

function deleteParams(id) {
  run('DELETE FROM environment_params WHERE id = ?', [id]);
}

function saveSnapshot(param_id, actual_power, rated_power, peak_power,
                      open_circuit_voltage, short_circuit_current,
                      voltage_at_mpp, current_at_mpp, fill_factor,
                      dust_coverage, avg_temperature, max_temperature,
                      hot_spot_count, bypassed_strings, total_bypassed_cells) {
  run(
    `INSERT INTO power_snapshots (param_id, actual_power, rated_power, peak_power,
                                  open_circuit_voltage, short_circuit_current,
                                  voltage_at_mpp, current_at_mpp, fill_factor,
                                  dust_coverage, avg_temperature, max_temperature,
                                  hot_spot_count, bypassed_strings, total_bypassed_cells)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [param_id, actual_power, rated_power, peak_power || 0,
     open_circuit_voltage || 0, short_circuit_current || 0,
     voltage_at_mpp || 0, current_at_mpp || 0, fill_factor || 0,
     dust_coverage || 0, avg_temperature, max_temperature,
     hot_spot_count || 0, bypassed_strings || 0, total_bypassed_cells || 0]
  );
  return getLastInsertId('power_snapshots');
}

function getSnapshotsByParamId(param_id) {
  return query(
    'SELECT * FROM power_snapshots WHERE param_id = ? ORDER BY timestamp DESC LIMIT 200',
    [param_id]
  );
}

function getAllSnapshots() {
  return query(`
    SELECT ps.*, ep.name as param_name
    FROM power_snapshots ps
    JOIN environment_params ep ON ps.param_id = ep.id
    ORDER BY ps.timestamp DESC LIMIT 500
  `);
}

function getSnapshotById(id) {
  const rows = query('SELECT * FROM power_snapshots WHERE id = ?', [id]);
  return rows[0] || null;
}

function deleteSnapshotById(id) {
  run('DELETE FROM power_snapshots WHERE id = ?', [id]);
}

function deleteSnapshotsByParamId(param_id) {
  run('DELETE FROM power_snapshots WHERE param_id = ?', [param_id]);
}

function getSummary() {
  const paramCount = query('SELECT COUNT(*) as count FROM environment_params')[0];
  const snapshotCount = query('SELECT COUNT(*) as count FROM power_snapshots')[0];
  const avgPower = query('SELECT AVG(actual_power) as avg FROM power_snapshots')[0];
  const maxPeakPower = query('SELECT MAX(peak_power) as max FROM power_snapshots')[0];
  const avgPeakPower = query('SELECT AVG(peak_power) as avg FROM power_snapshots')[0];
  const maxDust = query('SELECT MAX(dust_coverage) as max FROM power_snapshots')[0];
  const avgTemp = query('SELECT AVG(avg_temperature) as avg FROM power_snapshots')[0];
  const maxTemp = query('SELECT MAX(max_temperature) as max FROM power_snapshots')[0];
  const totalBypassed = query('SELECT SUM(bypassed_strings) as total FROM power_snapshots')[0];
  const avgFF = query('SELECT AVG(fill_factor) as avg FROM power_snapshots')[0];
  return {
    param_count: paramCount?.count || 0,
    snapshot_count: snapshotCount?.count || 0,
    avg_power: avgPower?.avg || 0,
    max_peak_power: maxPeakPower?.max || 0,
    avg_peak_power: avgPeakPower?.avg || 0,
    max_dust: maxDust?.max || 0,
    avg_temp: avgTemp?.avg || 0,
    max_temp: maxTemp?.max || 0,
    total_bypassed_events: totalBypassed?.total || 0,
    avg_fill_factor: avgFF?.avg || 0
  };
}

function getTimeSeriesData(paramId, limit = 100) {
  const sql = paramId
    ? 'SELECT * FROM power_snapshots WHERE param_id = ? ORDER BY timestamp ASC LIMIT ?'
    : 'SELECT * FROM power_snapshots ORDER BY timestamp ASC LIMIT ?';
  const params = paramId ? [paramId, limit] : [limit];
  return query(sql, params);
}

function exponentialSmoothing(data, alpha = 0.3) {
  if (data.length === 0) return { forecast: 0, trend: 0 };
  if (data.length === 1) return { forecast: data[0], trend: 0 };

  let prev = data[0];
  let prevTrend = 0;

  for (let i = 1; i < data.length; i++) {
    const smoothed = alpha * data[i] + (1 - alpha) * (prev + prevTrend);
    prevTrend = alpha * (smoothed - prev) + (1 - alpha) * prevTrend;
    prev = smoothed;
  }

  return { forecast: prev, trend: prevTrend };
}

function linearRegression(data) {
  const n = data.length;
  if (n < 2) return { slope: 0, intercept: data[0] || 0, r2: 0 };

  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += data[i];
    sumXY += i * data[i];
    sumX2 += i * i;
  }

  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;

  let ssTot = 0, ssRes = 0;
  const meanY = sumY / n;
  for (let i = 0; i < n; i++) {
    const predicted = slope * i + intercept;
    ssTot += (data[i] - meanY) ** 2;
    ssRes += (data[i] - predicted) ** 2;
  }
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;

  return { slope, intercept, r2 };
}

function predictPowerTrend(paramId, hoursAhead = 24, currentState = null) {
  const snapshots = getTimeSeriesData(paramId, 200);

  const powerData = snapshots.map(s => s.actual_power);
  const dustData = snapshots.map(s => s.dust_coverage);
  const tempData = snapshots.map(s => s.avg_temperature);

  const powerSmooth = exponentialSmoothing(powerData, 0.35);
  const dustSmooth = exponentialSmoothing(dustData, 0.25);
  const powerReg = linearRegression(powerData);
  const dustReg = linearRegression(dustData);

  const basePower = powerData.length > 0 ? powerData[powerData.length - 1] : (currentState?.actualPower || 1000);
  const baseDust = dustData.length > 0 ? dustData[dustData.length - 1] : (currentState?.avgDustCoverage || 0);

  const predictedPower1h = Math.max(0, basePower + powerReg.slope * 12 * (powerReg.r2 > 0.3 ? 1 : 0.3) + powerSmooth.trend * 12);
  const predictedPower6h = Math.max(0, basePower + powerReg.slope * 72 * (powerReg.r2 > 0.3 ? 1 : 0.3) + powerSmooth.trend * 72);
  const predictedPower24h = Math.max(0, basePower + powerReg.slope * 288 * (powerReg.r2 > 0.3 ? 1 : 0.3) + powerSmooth.trend * 288);

  const predictedDust = baseDust + Math.abs(dustReg.slope) * 288;

  let cleaningUrgency = 'low';
  let reasoning = '当前功率损失在可接受范围内，建议继续监测。';
  let expectedRecovery = 0;

  if (predictedDust >= 40 || predictedPower24h < basePower * 0.65) {
    cleaningUrgency = 'urgent';
    reasoning = `预计24小时后积灰将达 ${predictedDust.toFixed(1)}%，功率将降至 ${predictedPower24h.toFixed(0)}W，建议立即清洗。`;
    expectedRecovery = basePower * 0.3;
  } else if (predictedDust >= 20 || predictedPower24h < basePower * 0.8) {
    cleaningUrgency = 'recommended';
    reasoning = `预计24小时后积灰将达 ${predictedDust.toFixed(1)}%，功率将降至 ${predictedPower24h.toFixed(0)}W，建议近期安排清洗。`;
    expectedRecovery = basePower * 0.15;
  }

  const avgDustRate = dustData.length > 1
    ? (dustData[dustData.length - 1] - dustData[0]) / Math.max(1, dustData.length / 12)
    : 2;
  const recommendedCycleDays = Math.max(3, Math.min(90, Math.round(50 / Math.max(0.1, Math.abs(avgDustRate)))));

  return {
    prediction: {
      current_power: basePower,
      current_dust: baseDust,
      predicted_power_1h: predictedPower1h,
      predicted_power_6h: predictedPower6h,
      predicted_power_24h: predictedPower24h,
      predicted_dust_24h: predictedDust,
      power_trend_slope: powerReg.slope,
      power_trend_r2: powerReg.r2,
      dust_accumulation_rate: avgDustRate,
      cleaning_urgency: cleaningUrgency,
      recommended_cycle_days: recommendedCycleDays,
      expected_recovery_w: expectedRecovery,
      reasoning,
      data_points_used: powerData.length
    }
  };
}

module.exports = {
  initDatabase,
  saveParams,
  getAllParams,
  getParamById,
  updateParams,
  deleteParams,
  saveSnapshot,
  getSnapshotsByParamId,
  getAllSnapshots,
  getSnapshotById,
  deleteSnapshotById,
  deleteSnapshotsByParamId,
  getSummary,
  getTimeSeriesData,
  predictPowerTrend,
  exponentialSmoothing,
  linearRegression
};
