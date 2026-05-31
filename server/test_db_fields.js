const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'pv_dust_test.db');

async function testDatabase() {
  const SQL = await initSqlJs();

  let db;
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS power_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      param_id INTEGER NOT NULL DEFAULT 0,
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
      total_bypassed_cells INTEGER NOT NULL DEFAULT 0
    );
  `);

  console.log('表结构创建成功');

  const stmt = db.prepare(`
    INSERT INTO power_snapshots (param_id, actual_power, rated_power, peak_power,
                                  open_circuit_voltage, short_circuit_current,
                                  voltage_at_mpp, current_at_mpp, fill_factor,
                                  dust_coverage, avg_temperature, max_temperature,
                                  hot_spot_count, bypassed_strings, total_bypassed_cells)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run([0, 750.5, 1000.0, 820.3, 35.2, 28.5, 29.8, 27.5, 0.785, 15.5, 55.2, 62.3, 0, 1, 6]);
  stmt.free();

  console.log('测试数据插入成功');

  const result = db.exec('SELECT * FROM power_snapshots');
  console.log('\n查询结果:');
  if (result.length > 0) {
    const columns = result[0].columns;
    const values = result[0].values;
    console.log('列名:', columns);
    console.log('数据行数:', values.length);
    if (values.length > 0) {
      const row = values[0];
      const data = {};
      columns.forEach((col, i) => {
        data[col] = row[i];
      });
      console.log('第一行数据:', JSON.stringify(data, null, 2));
    }
  }

  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
  console.log('\n数据库已保存到:', DB_PATH);

  db.close();
}

testDatabase().catch(console.error);
