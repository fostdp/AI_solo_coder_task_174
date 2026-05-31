const SolarModel = {
  RATED_POWER: 1000,
  PANEL_EFFICIENCY: 0.18,
  CELL_TEMP_COEFFICIENT: -0.004,
  DUST_EXTINCTION_COEFFICIENT: 0.6,

  CELLS_PER_SERIES: 20,
  SERIES_PER_PANEL: 3,
  BYPASS_DIODE_THRESHOLD: 0.7,
  BYPASS_DIODE_VOLTAGE_DROP: 0.5,

  calculateCellCurrent(irradiance, dustCoverage, temp = 25) {
    const iSc_ref = 9.0;
    const tempFactor = 1 + 0.0005 * (temp - 25);
    const dustFactor = 1 - dustCoverage * 0.95;
    return iSc_ref * (irradiance / 1000) * dustFactor * tempFactor;
  },

  calculateCellVoltage(current, irradiance, dustCoverage, temp = 25) {
    const iSc = this.calculateCellCurrent(irradiance, dustCoverage, temp);
    const i0_ref = 1e-12;
    const i0 = i0_ref * Math.pow((temp + 273) / 298, 3) * Math.exp(38.9 * (1 - 298 / (temp + 273)));
    const vOc = 0.02585 * Math.log(iSc / i0 + 1);

    if (current <= 0) return vOc;
    if (current >= iSc) return 0;

    return vOc * (1 - Math.pow(current / iSc, 5));
  },

  calculateSeriesString(cellsDust, cellsTemp, irradiance) {
    const cellCount = cellsDust.length;
    let minCurrent = Infinity;
    let totalVoltage = 0;
    let bypassedCount = 0;
    const cellCurrents = [];

    for (let i = 0; i < cellCount; i++) {
      const iCell = this.calculateCellCurrent(irradiance, cellsDust[i], cellsTemp[i]);
      cellCurrents.push(iCell);
      minCurrent = Math.min(minCurrent, iCell);
    }

    const stringCurrent = minCurrent;

    for (let i = 0; i < cellCount; i++) {
      const vCell = this.calculateCellVoltage(stringCurrent, irradiance, cellsDust[i], cellsTemp[i]);

      if (vCell < -this.BYPASS_DIODE_THRESHOLD) {
        bypassedCount++;
        totalVoltage -= this.BYPASS_DIODE_VOLTAGE_DROP;
      } else {
        totalVoltage += vCell;
      }
    }

    return {
      current: stringCurrent,
      voltage: Math.max(0, totalVoltage),
      bypassedCount,
      cellCurrents,
      isBypassed: bypassedCount > 0
    };
  },

  calculatePanelMPP(grid, irradiance, ambientTemp, tempGrid) {
    const rows = grid.length;
    const cols = grid[0].length;

    const allCellsDust = [];
    const allCellsTemp = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        allCellsDust.push(grid[r][c].dust);
        allCellsTemp.push(tempGrid[r][c]);
      }
    }

    const totalCells = allCellsDust.length;
    const cellsPerString = Math.ceil(totalCells / this.SERIES_PER_PANEL);

    const strings = [];
    for (let s = 0; s < this.SERIES_PER_PANEL; s++) {
      const start = s * cellsPerString;
      const end = Math.min(start + cellsPerString, totalCells);
      const stringDust = allCellsDust.slice(start, end);
      const stringTemp = allCellsTemp.slice(start, end);
      strings.push(this.calculateSeriesString(stringDust, stringTemp, irradiance));
    }

    let maxPower = 0;
    let vmp = 0;
    let imp = 0;
    let voc = 0;
    let isc = 0;
    let totalBypassed = 0;

    const minCurrent = Math.min(...strings.map(s => s.current));
    const maxVoltage = Math.max(...strings.map(s => s.voltage));

    voc = maxVoltage;
    isc = strings.reduce((sum, s) => sum + s.current, 0);
    totalBypassed = strings.reduce((sum, s) => sum + s.bypassedCount, 0);

    for (let voltage = 0; voltage <= voc * 1.1; voltage += 0.05) {
      let totalCurrent = 0;

      for (const str of strings) {
        if (voltage <= str.voltage) {
          totalCurrent += str.current;
        }
      }

      const power = voltage * totalCurrent;
      if (power > maxPower) {
        maxPower = power;
        vmp = voltage;
        imp = totalCurrent;
      }
    }

    return {
      pMax: maxPower,
      vmp,
      imp,
      voc,
      isc,
      fillFactor: voc > 0 && isc > 0 ? maxPower / (voc * isc) : 0,
      totalBypassed,
      bypassedStrings: strings.filter(s => s.isBypassed).length,
      stringDetails: strings
    };
  },

  calculateDustRemoval(windSpeed, humidity, timeDelta) {
    const TURBULENCE_BURST_FREQUENCY = 0.85;
    const RESUSPENSION_THRESHOLD = 3.5;
    const CORRECTION_FACTOR = 0.85;

    if (windSpeed < RESUSPENSION_THRESHOLD) {
      const baseRemoval = windSpeed * 0.0005;
      const humidityFactor = Math.max(0.3, 1 - humidity * 0.005);
      return baseRemoval * humidityFactor * timeDelta;
    }

    const turbulenceIntensity = 0.15 + 0.03 * windSpeed;
    const burstMagnitude = 1 + turbulenceIntensity * 1.5;
    const effectiveWindSpeed = windSpeed * burstMagnitude;
    const excessSpeed = effectiveWindSpeed - RESUSPENSION_THRESHOLD;

    const baseRemoval = 0.003 * Math.pow(excessSpeed, 1.5) * TURBULENCE_BURST_FREQUENCY;
    const humidityFactor = Math.max(0.25, 1 - humidity * 0.008);
    const surfaceAdhesion = 0.002;

    return Math.max(0, (baseRemoval - surfaceAdhesion) * humidityFactor * CORRECTION_FACTOR * timeDelta);
  },

  calculateCellTemperature(irradiance, ambientTemp, windSpeed, dustCoverage) {
    const effectiveIrradiance = irradiance * (1 - dustCoverage * 0.5);
    const windCooling = windSpeed * 0.3;
    const baseTemp = ambientTemp + (effectiveIrradiance / 1000) * 30;
    const dustHeating = dustCoverage * 15 * (1 - windCooling / 20);
    return baseTemp + dustHeating;
  }
};

class TestRunner {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  assert(condition, testName, expected, actual, detail = '') {
    if (condition) {
      this.passed++;
      console.log(`  ✓ PASS: ${testName}`);
    } else {
      this.failed++;
      this.failures.push({ testName, expected, actual, detail });
      console.log(`  ✗ FAIL: ${testName}`);
      console.log(`      期望: ${expected}`);
      console.log(`      实际: ${actual}`);
      if (detail) console.log(`      详情: ${detail}`);
    }
  }

  assertRange(value, min, max, testName, detail = '') {
    this.assert(
      value >= min && value <= max,
      testName,
      `${min} ~ ${max}`,
      value,
      detail
    );
  }

  assertGreaterThan(value, threshold, testName, detail = '') {
    this.assert(value > threshold, testName, `> ${threshold}`, value, detail);
  }

  assertLessThan(value, threshold, testName, detail = '') {
    this.assert(value < threshold, testName, `< ${threshold}`, value, detail);
  }

  summary() {
    console.log('\n' + '='.repeat(60));
    console.log(`测试结果: 通过 ${this.passed}, 失败 ${this.failed}`);
    console.log('='.repeat(60));

    if (this.failures.length > 0) {
      console.log('\n失败用例明细:');
      console.log('-'.repeat(40));
      this.failures.forEach((f, i) => {
        console.log(`${i + 1}. ${f.testName}`);
        console.log(`   期望: ${f.expected}`);
        console.log(`   实际: ${f.actual}`);
        if (f.detail) console.log(`   详情: ${f.detail}`);
        console.log();
      });
    }

    return this.failed === 0;
  }
}

function runTests() {
  const runner = new TestRunner();

  console.log('='.repeat(60));
  console.log('光伏板积灰模拟系统 - Bug修复验证测试');
  console.log('='.repeat(60));

  // ==================== 测试1: 单电池遮挡时整串功率非线性下降 ====================
  console.log('\n【测试1】单电池遮挡时整串功率非线性下降');
  console.log('-'.repeat(40));

  const IRRADIANCE = 1000;
  const AMBIENT_TEMP = 25;
  const CELLS_PER_STRING = 20;

  function createGridWithSingleCellShadow(shadowLevel, gridSize = 4) {
    const grid = [];
    const tempGrid = [];
    for (let r = 0; r < gridSize; r++) {
      grid[r] = [];
      tempGrid[r] = [];
      for (let c = 0; c < gridSize; c++) {
        grid[r][c] = { dust: 0, isHotSpot: false };
        tempGrid[r][c] = SolarModel.calculateCellTemperature(IRRADIANCE, AMBIENT_TEMP, 2, 0);
      }
    }
    grid[0][0].dust = shadowLevel;
    tempGrid[0][0] = SolarModel.calculateCellTemperature(IRRADIANCE, AMBIENT_TEMP, 2, shadowLevel);
    return { grid, tempGrid };
  }

  const powerAtShadowLevels = [];
  const shadowLevels = [0, 0.2, 0.4, 0.6, 0.8, 1.0];

  console.log('\n  遮挡程度 vs 输出功率:');
  shadowLevels.forEach(level => {
    const { grid, tempGrid } = createGridWithSingleCellShadow(level);
    const mpp = SolarModel.calculatePanelMPP(grid, IRRADIANCE, AMBIENT_TEMP, tempGrid);
    powerAtShadowLevels.push(mpp.pMax);
    console.log(`    遮挡 ${(level * 100).toFixed(0)}%: 功率 = ${mpp.pMax.toFixed(2)}W, 旁路串数 = ${mpp.bypassedStrings}`);
  });

  const basePower = powerAtShadowLevels[0];
  runner.assertGreaterThan(basePower, 0,
    '基准功率应大于0',
    '无遮挡时功率应为正');

  const powerAt20 = powerAtShadowLevels[1];
  const powerAt40 = powerAtShadowLevels[2];
  const powerAt60 = powerAtShadowLevels[3];
  const powerAt80 = powerAtShadowLevels[4];
  const powerAt100 = powerAtShadowLevels[5];

  const drop20to40 = powerAt20 - powerAt40;
  const drop40to60 = powerAt40 - powerAt60;
  const drop60to80 = powerAt60 - powerAt80;
  const drop80to100 = powerAt80 - powerAt100;

  console.log('\n  功率下降幅度:');
  console.log(`    20%→40%: ${drop20to40.toFixed(2)}W`);
  console.log(`    40%→60%: ${drop40to60.toFixed(2)}W`);
  console.log(`    60%→80%: ${drop60to80.toFixed(2)}W`);
  console.log(`    80%→100%: ${drop80to100.toFixed(2)}W`);

  runner.assertGreaterThan(drop40to60, drop20to40,
    '40%→60%遮挡的功率下降应大于20%→40%',
    '验证非线性下降特性');

  const hasBypassed = powerAtShadowLevels.some((p, i) => {
    const level = shadowLevels[i];
    if (level >= 0.6) {
      const { grid, tempGrid } = createGridWithSingleCellShadow(level);
      const mpp = SolarModel.calculatePanelMPP(grid, IRRADIANCE, AMBIENT_TEMP, tempGrid);
      return mpp.bypassedStrings > 0;
    }
    return false;
  });

  runner.assert(hasBypassed,
    '高遮挡度时应触发旁路二极管',
    '至少有一个高遮挡场景触发旁路',
    '旁路二极管应在严重遮挡时启动');

  const suddenDropExists = drop60to80 > drop40to60 * 1.5 || drop80to100 > drop60to80 * 1.5;
  runner.assert(suddenDropExists,
    '遮挡程度增加时应出现功率骤降',
    '功率下降率在高遮挡时应显著增加',
    '验证旁路二极管触发后的功率骤降效果');

  const maxDrop = Math.max(drop20to40, drop40to60, drop60to80, drop80to100);
  runner.assertGreaterThan(maxDrop, drop20to40,
    '最大下降幅度应大于20%→40%的下降',
    `最大下降: ${maxDrop.toFixed(2)}W vs 初始下降: ${drop20to40.toFixed(2)}W`);

  // ==================== 测试2: 风速从1到8m/s变化时积灰覆盖率下降 ====================
  console.log('\n【测试2】风速从1到8m/s变化时积灰覆盖率下降');
  console.log('-'.repeat(40));

  const HUMIDITY = 60;
  const TIME_DELTA = 1;

  console.log('\n  风速 vs 灰尘移除率 (湿度60%):');
  const windSpeeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const removalRates = [];

  windSpeeds.forEach(wind => {
    const removal = SolarModel.calculateDustRemoval(wind, HUMIDITY, TIME_DELTA);
    removalRates.push(removal);
    const isAboveThreshold = wind >= 3.5;
    console.log(`    风速 ${wind}m/s: 移除率 = ${removal.toFixed(6)} ${isAboveThreshold ? '(超过阈值)' : ''}`);
  });

  runner.assert(removalRates[0] > 0,
    '低风速(1m/s)时应有基础灰尘移除',
    `移除率 > 0`,
    `实际移除率: ${removalRates[0].toFixed(8)}`);

  runner.assertGreaterThan(removalRates[7], removalRates[3],
    '高风速(8m/s)的移除率应高于阈值附近风速(4m/s)',
    '8m/s移除率应明显大于4m/s');

  const thresholdWindIndex = 3;
  const removalAtThreshold = removalRates[thresholdWindIndex];
  const removalBelowThreshold = removalRates[2];

  runner.assertGreaterThan(removalAtThreshold, removalBelowThreshold * 5,
    '超过阈值(3.5m/s)后移除率应显著增加',
    `阈值附近移除率: ${removalAtThreshold.toFixed(6)}, 阈值前: ${removalBelowThreshold.toFixed(6)}`);

  const totalRemoval = removalRates.reduce((sum, r) => sum + r, 0);
  const avgRemoval = totalRemoval / windSpeeds.length;

  let initialDust = 0.5;
  let finalDust = initialDust;
  const simulationSteps = 100;
  for (let step = 0; step < simulationSteps; step++) {
    const wind = 8;
    const removal = SolarModel.calculateDustRemoval(wind, HUMIDITY, TIME_DELTA);
    finalDust = Math.max(0, finalDust - removal * 0.02);
  }

  console.log(`\n  8m/s持续100步后的灰尘覆盖率: ${initialDust.toFixed(4)} → ${finalDust.toFixed(4)}`);
  runner.assertLessThan(finalDust, initialDust,
    '高风速持续作用下积灰覆盖率应下降',
    `初始: ${initialDust}, 最终: ${finalDust.toFixed(4)}`);

  const dustReduction = ((initialDust - finalDust) / initialDust) * 100;
  runner.assertGreaterThan(dustReduction, 10,
    '高风速下积灰减少率应超过10%',
    `减少率: ${dustReduction.toFixed(2)}%`);

  let dustAtLowWind = initialDust;
  for (let step = 0; step < simulationSteps; step++) {
    const wind = 1;
    const removal = SolarModel.calculateDustRemoval(wind, HUMIDITY, TIME_DELTA);
    dustAtLowWind = Math.max(0, dustAtLowWind - removal * 0.02);
  }

  const lowWindReduction = ((initialDust - dustAtLowWind) / initialDust) * 100;
  runner.assertGreaterThan(dustReduction, lowWindReduction * 3,
    '高风速下的积灰减少率应至少是低风速的3倍',
    `高风速减少: ${dustReduction.toFixed(2)}%, 低风速减少: ${lowWindReduction.toFixed(2)}%`);

  // ==================== 测试3: 后端功率数据包含峰值功率 ====================
  console.log('\n【测试3】后端功率数据包含峰值功率');
  console.log('-'.repeat(40));

  const testGrid = [];
  const testTempGrid = [];
  for (let r = 0; r < 4; r++) {
    testGrid[r] = [];
    testTempGrid[r] = [];
    for (let c = 0; c < 5; c++) {
      testGrid[r][c] = { dust: 0.1 + Math.random() * 0.2, isHotSpot: false };
      testTempGrid[r][c] = SolarModel.calculateCellTemperature(IRRADIANCE, AMBIENT_TEMP, 3, testGrid[r][c].dust);
    }
  }

  const mppResult = SolarModel.calculatePanelMPP(testGrid, IRRADIANCE, AMBIENT_TEMP, testTempGrid);

  console.log('\n  MPP计算结果:');
  console.log(`    peak_power (pMax): ${mppResult.pMax.toFixed(2)}W`);
  console.log(`    open_circuit_voltage (voc): ${mppResult.voc.toFixed(2)}V`);
  console.log(`    short_circuit_current (isc): ${mppResult.isc.toFixed(2)}A`);
  console.log(`    voltage_at_mpp (vmp): ${mppResult.vmp.toFixed(2)}V`);
  console.log(`    current_at_mpp (imp): ${mppResult.imp.toFixed(2)}A`);
  console.log(`    fill_factor: ${(mppResult.fillFactor * 100).toFixed(2)}%`);
  console.log(`    bypassed_strings: ${mppResult.bypassedStrings}`);
  console.log(`    total_bypassed_cells: ${mppResult.totalBypassed}`);

  runner.assertGreaterThan(mppResult.pMax, 0,
    'peak_power应大于0',
    `峰值功率: ${mppResult.pMax.toFixed(2)}W`);

  runner.assertGreaterThan(mppResult.voc, 0,
    'open_circuit_voltage应大于0',
    `开路电压: ${mppResult.voc.toFixed(2)}V`);

  runner.assertGreaterThan(mppResult.isc, 0,
    'short_circuit_current应大于0',
    `短路电流: ${mppResult.isc.toFixed(2)}A`);

  runner.assert(mppResult.vmp > 0 && mppResult.vmp < mppResult.voc,
    'voltage_at_mpp应在0和开路电压之间',
    `0 < vmp < voc`,
    `vmp: ${mppResult.vmp.toFixed(2)}V, voc: ${mppResult.voc.toFixed(2)}V`);

  runner.assert(mppResult.imp > 0 && mppResult.imp < mppResult.isc,
    'current_at_mpp应在0和短路电流之间',
    `0 < imp < isc`,
    `imp: ${mppResult.imp.toFixed(2)}A, isc: ${mppResult.isc.toFixed(2)}A`);

  runner.assert(mppResult.fillFactor > 0 && mppResult.fillFactor < 1,
    'fill_factor应在0和1之间',
    `0 < ff < 1`,
    `ff: ${mppResult.fillFactor.toFixed(4)}`);

  const peakPowerCalculated = mppResult.vmp * mppResult.imp;
  runner.assert(Math.abs(mppResult.pMax - peakPowerCalculated) < 5,
    'peak_power应约等于vmp×imp',
    `pMax ≈ vmp × imp`,
    `pMax: ${mppResult.pMax.toFixed(2)}, vmp×imp: ${peakPowerCalculated.toFixed(2)}`);

  runner.assert(typeof mppResult.bypassedStrings === 'number',
    'bypassed_strings应为数字类型',
    '数字类型',
    `类型: ${typeof mppResult.bypassedStrings}`);

  runner.assert(typeof mppResult.totalBypassed === 'number',
    'total_bypassed_cells应为数字类型',
    '数字类型',
    `类型: ${typeof mppResult.totalBypassed}`);

  const requiredFields = ['pMax', 'voc', 'isc', 'vmp', 'imp', 'fillFactor', 'bypassedStrings', 'totalBypassed'];
  const allFieldsPresent = requiredFields.every(field => field in mppResult);
  runner.assert(allFieldsPresent,
    '所有电学数据字段应存在',
    requiredFields.join(', '),
    Object.keys(mppResult).join(', '));

  const allFieldsPositive = ['pMax', 'voc', 'isc'].every(field => mppResult[field] > 0);
  runner.assert(allFieldsPositive,
    '核心电学参数应大于0',
    'pMax, voc, isc > 0',
    `pMax: ${mppResult.pMax.toFixed(2)}, voc: ${mppResult.voc.toFixed(2)}, isc: ${mppResult.isc.toFixed(2)}`);

  // ==================== 综合验证 ====================
  console.log('\n【综合验证】');
  console.log('-'.repeat(40));

  const { grid: shadowGrid, tempGrid: shadowTempGrid } = createGridWithSingleCellShadow(0.8);
  const shadowMPP = SolarModel.calculatePanelMPP(shadowGrid, IRRADIANCE, AMBIENT_TEMP, shadowTempGrid);

  console.log('\n  严重遮挡场景(80%单电池遮挡):');
  console.log(`    峰值功率: ${shadowMPP.pMax.toFixed(2)}W`);
  console.log(`    旁路串数: ${shadowMPP.bypassedStrings}`);
  console.log(`    旁路电池数: ${shadowMPP.totalBypassed}`);

  runner.assert(shadowMPP.bypassedStrings > 0 || shadowMPP.totalBypassed > 0,
    '严重遮挡时应触发旁路二极管',
    'bypassed_strings > 0 或 total_bypassed > 0',
    `bypassedStrings: ${shadowMPP.bypassedStrings}, totalBypassed: ${shadowMPP.totalBypassed}`);

  const baselineMPP = SolarModel.calculatePanelMPP(
    createGridWithSingleCellShadow(0).grid,
    IRRADIANCE,
    AMBIENT_TEMP,
    createGridWithSingleCellShadow(0).tempGrid
  );

  const powerLoss = ((baselineMPP.pMax - shadowMPP.pMax) / baselineMPP.pMax) * 100;
  console.log(`    功率损失: ${powerLoss.toFixed(2)}%`);

  runner.assertGreaterThan(powerLoss, 5,
    '严重遮挡时功率损失应超过5%',
    `功率损失: ${powerLoss.toFixed(2)}%`);

  return runner.summary();
}

const allPassed = runTests();
process.exit(allPassed ? 0 : 1);
