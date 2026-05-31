const fs = require('fs');
const path = require('path');

const modelCode = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'model.js'),
  'utf8'
);

const script = `
${modelCode.replace('const PVSystem = (() => {', 'var PVSystem = (() => {')}
`;

eval(script);

class TestRunner {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
    this.assertions = [];
  }

  assert(condition, testName, expected, actual, detail = '') {
    const result = {
      name: testName,
      expected,
      actual: String(actual),
      passed: !!condition,
      detail
    };
    this.assertions.push(result);
    if (condition) {
      this.passed++;
    } else {
      this.failed++;
      this.failures.push(result);
    }
    const status = condition ? 'PASS' : 'FAIL';
    const icon = condition ? '  ✓' : '  ✗';
    console.log(`${icon} [${status}] ${testName}`);
    if (!condition) {
      console.log(`      期望: ${expected}`);
      console.log(`      实际: ${actual}`);
      if (detail) console.log(`      详情: ${detail}`);
    }
    return condition;
  }

  assertRange(value, min, max, testName, detail = '') {
    return this.assert(
      value >= min && value <= max,
      testName,
      `[${min}, ${max}]`,
      value.toFixed(4),
      detail
    );
  }

  assertGreater(value, threshold, testName, detail = '') {
    return this.assert(
      value > threshold,
      testName,
      `> ${threshold}`,
      value.toFixed(4),
      detail
    );
  }

  assertLess(value, threshold, testName, detail = '') {
    return this.assert(
      value < threshold,
      testName,
      `< ${threshold}`,
      value.toFixed(4),
      detail
    );
  }

  summary() {
    console.log('\n' + '='.repeat(70));
    console.log(`测试报告: 通过 ${this.passed}, 失败 ${this.failed}, 总计 ${this.passed + this.failed}`);
    console.log('='.repeat(70));

    if (this.failures.length > 0) {
      console.log('\n失败用例明细:');
      console.log('-'.repeat(50));
      this.failures.forEach((f, i) => {
        console.log(`${i + 1}. ${f.name}`);
        console.log(`   期望: ${f.expected}`);
        console.log(`   实际: ${f.actual}`);
        if (f.detail) console.log(`   详情: ${f.detail}`);
        console.log();
      });
    }

    return this.failed === 0;
  }
}

function runPVSystemTests() {
  const runner = new TestRunner();

  console.log('='.repeat(70));
  console.log('光伏系统框架重构验证测试 - PVSystem Unified Framework');
  console.log('='.repeat(70));

  const { OpticalShading, ElectricalArray, ParticleTransport, PVSystemFacade, CONSTANTS } = PVSystem;
  const facade = PVSystem.create();

  // ========================================================================
  // TEST 1: 单电池遮挡时整串功率非线性下降 (旁路二极管触发)
  // ========================================================================
  console.log('\n【测试1】旁路二极管模型：单电池遮挡导致功率非线性骤降');
  console.log('-'.repeat(50));

  const IRRADIANCE = 1000;
  const AMBIENT_TEMP = 25;
  const GRID_SIZE = 4;

  function buildGrid(shadowLevel) {
    const grid = [];
    const tempGrid = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      grid[r] = [];
      tempGrid[r] = [];
      for (let c = 0; c < GRID_SIZE; c++) {
        grid[r][c] = { dust: 0, isHotSpot: false };
        tempGrid[r][c] = OpticalShading.calculateCellTemperature(IRRADIANCE, AMBIENT_TEMP, 2, 0);
      }
    }
    grid[0][0].dust = shadowLevel;
    tempGrid[0][0] = OpticalShading.calculateCellTemperature(IRRADIANCE, AMBIENT_TEMP, 2, shadowLevel);
    return { grid, tempGrid };
  }

  const shadowLevels = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
  const powerByLevel = [];
  const bypassCounts = [];

  console.log('\n  遮挡程度 → 输出功率 → 旁路状态:');
  shadowLevels.forEach(level => {
    const { grid, tempGrid } = buildGrid(level);
    const mpp = ElectricalArray.calculatePanelMPP(grid, IRRADIANCE, AMBIENT_TEMP, tempGrid);
    powerByLevel.push(mpp.pMax);
    bypassCounts.push(mpp.totalBypassed);
    console.log(`    遮挡 ${(level * 100).toFixed(0)}%: P=${mpp.pMax.toFixed(2)}W, ` +
                `旁路电池=${mpp.totalBypassed}, 旁路串=${mpp.bypassedStrings}`);
  });

  const basePower = powerByLevel[0];
  runner.assertGreater(basePower, 0,
    '1.1 无遮挡时基准功率应大于0',
    `基准功率: ${basePower.toFixed(2)}W`);

  const p20 = powerByLevel[1], p40 = powerByLevel[2], p60 = powerByLevel[3];
  const p80 = powerByLevel[4], p100 = powerByLevel[5];

  const drop20_40 = p20 - p40;
  const drop40_60 = p40 - p60;
  const drop60_80 = p60 - p80;
  const drop80_100 = p80 - p100;

  console.log(`\n  功率下降幅度: 20→40:${drop20_40.toFixed(2)}W, 40→60:${drop40_60.toFixed(2)}W, ` +
              `60→80:${drop60_80.toFixed(2)}W, 80→100:${drop80_100.toFixed(2)}W`);

  const nonlinearDrop = drop40_60 > drop20_40 || drop60_80 > drop40_60 * 1.2 || drop80_100 > drop60_80 * 1.2;
  runner.assert(nonlinearDrop,
    '1.2 遮挡增加时功率下降应呈现非线性（高遮挡段下降更剧烈）',
    '下降率在高遮挡区间显著增大',
    `最大下降段: ${Math.max(drop20_40, drop40_60, drop60_80, drop80_100).toFixed(2)}W`);

  const hasBypass = bypassCounts.some(c => c > 0);
  runner.assert(hasBypass,
    '1.3 高遮挡场景应触发旁路二极管',
    'totalBypassed > 0 存在于至少一个测试点',
    bypassCounts.join(', '));

  const bypassTriggeredAtHighLevel = bypassCounts[4] > 0 || bypassCounts[5] > 0;
  runner.assert(bypassTriggeredAtHighLevel,
    '1.4 旁路二极管应在80%或100%遮挡时触发',
    '80%或100%遮挡时 totalBypassed > 0',
    `80%: ${bypassCounts[4]}, 100%: ${bypassCounts[5]}`);

  // 测试串级旁路：单串严重遮挡被旁路
  const severeGrid = [];
  const severeTempGrid = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    severeGrid[r] = [];
    severeTempGrid[r] = [];
    for (let c = 0; c < GRID_SIZE; c++) {
      if (r === 0) {
        severeGrid[r][c] = { dust: 0.95, isHotSpot: true };
        severeTempGrid[r][c] = OpticalShading.calculateHotSpotTemperature(IRRADIANCE, AMBIENT_TEMP, 0.95, 0.5);
      } else {
        severeGrid[r][c] = { dust: 0, isHotSpot: false };
        severeTempGrid[r][c] = OpticalShading.calculateCellTemperature(IRRADIANCE, AMBIENT_TEMP, 2, 0);
      }
    }
  }
  const severeResult = ElectricalArray.calculatePanelMPP(severeGrid, IRRADIANCE, AMBIENT_TEMP, severeTempGrid);
  console.log(`\n  极端局部遮挡（整行100%遮挡）: P=${severeResult.pMax.toFixed(2)}W, ` +
              `旁路串=${severeResult.bypassedStrings}, 旁路电池=${severeResult.totalBypassed}`);

  runner.assert(severeResult.bypassedStrings > 0,
    '1.5 极端局部遮挡时应触发串级旁路',
    'bypassedStrings > 0',
    `bypassedStrings: ${severeResult.bypassedStrings}`);

  const normalResult = ElectricalArray.calculatePanelMPP(
    buildGrid(0).grid, IRRADIANCE, AMBIENT_TEMP, buildGrid(0).tempGrid
  );
  const severeLoss = ((normalResult.pMax - severeResult.pMax) / normalResult.pMax) * 100;
  runner.assertGreater(severeLoss, 20,
    '1.6 极端局部遮挡功率损失应超过20%',
    `损失率: ${severeLoss.toFixed(1)}%`);

  // ========================================================================
  // TEST 2: 风速从1到8m/s变化时积灰覆盖率下降 (稳定度湍流猝发)
  // ========================================================================
  console.log('\n【测试2】颗粒输运模型：稳定度湍流猝发自清洁效应');
  console.log('-'.repeat(50));

  const HUMIDITY = 60;
  const TIME_DELTA = 1;
  const windSpeeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const removalRates = [];
  const burstFreqs = [];
  const effWindSpeeds = [];

  console.log('\n  风速 → 湍流猝发频率 → 有效风速 → 移除率:');
  windSpeeds.forEach(wind => {
    const burstFreq = ParticleTransport.calculateTurbulenceBurstFrequency(wind);
    const effWind = ParticleTransport.calculateEffectiveWindSpeed(wind);
    const removal = ParticleTransport.calculateDustRemoval(wind, HUMIDITY, TIME_DELTA);
    removalRates.push(removal);
    burstFreqs.push(burstFreq);
    effWindSpeeds.push(effWind);
    const above = wind >= 3.5 ? '(>阈值)' : '';
    console.log(`    ${wind}m/s: f_burst=${burstFreq.toFixed(3)}, v_eff=${effWind.toFixed(2)}m/s, ` +
                `移除=${removal.toFixed(6)} ${above}`);
  });

  runner.assert(removalRates[0] > 0,
    '2.1 低风速(1m/s)时应有基础灰尘移除',
    '移除率 > 0',
    `${removalRates[0].toFixed(8)}`);

  runner.assertGreater(removalRates[7], removalRates[3] * 3,
    '2.2 8m/s移除率应至少是4m/s的3倍',
    `8m/s: ${removalRates[7].toFixed(6)}, 4m/s: ${removalRates[3].toFixed(6)}, 倍率: ${(removalRates[7] / removalRates[3]).toFixed(2)}`);

  const rateAtThreshold = removalRates[3];
  const rateBelowThreshold = removalRates[2];
  runner.assertGreater(rateAtThreshold / rateBelowThreshold, 1.5,
    '2.3 超过阈值(3.5m/s)后移除率应有显著跃升',
    `阈值前后倍率: ${(rateAtThreshold / rateBelowThreshold).toFixed(2)}`);

  runner.assert(burstFreqs[7] > burstFreqs[0],
    '2.4 高风速下湍流猝发频率应高于低风速',
    `8m/s频率 > 1m/s频率`,
    `${burstFreqs[7].toFixed(3)} vs ${burstFreqs[0].toFixed(3)}`);

  runner.assert(effWindSpeeds[7] > effWindSpeeds[0],
    '2.5 有效风速应随实际风速增加而增加',
    'v_eff(8) > v_eff(1)',
    `${effWindSpeeds[7].toFixed(2)} vs ${effWindSpeeds[0].toFixed(2)}`);

  let dustCover = 0.5;
  const initialDust = dustCover;
  const SIM_STEPS = 200;
  for (let step = 0; step < SIM_STEPS; step++) {
    const wind = 8;
    const removal = ParticleTransport.calculateDustRemoval(wind, HUMIDITY, TIME_DELTA);
    dustCover = Math.max(0, dustCover - removal * 0.02);
  }
  console.log(`\n  8m/s持续${SIM_STEPS}步后积灰: ${initialDust.toFixed(4)} → ${dustCover.toFixed(4)}`);
  runner.assertLess(dustCover, initialDust * 0.85,
    '2.6 高风速持续作用下积灰覆盖率应显著下降',
    `< ${(initialDust * 0.85).toFixed(4)} (初始×0.85)`,
    dustCover.toFixed(4));

  let dustAtLowWind = initialDust;
  for (let step = 0; step < SIM_STEPS; step++) {
    const removal = ParticleTransport.calculateDustRemoval(1, HUMIDITY, TIME_DELTA);
    dustAtLowWind = Math.max(0, dustAtLowWind - removal * 0.02);
  }
  const highReduction = ((initialDust - dustCover) / initialDust) * 100;
  const lowReduction = ((initialDust - dustAtLowWind) / initialDust) * 100;
  runner.assertGreater(highReduction / Math.max(1, lowReduction), 3,
    '2.7 高风速自清洁效果应至少是低风速的3倍',
    `倍率: ${(highReduction / Math.max(1, lowReduction)).toFixed(2)}`,
    `高: ${highReduction.toFixed(1)}%, 低: ${lowReduction.toFixed(1)}%`);

  // 测试稳定度对猝发频率的影响
  const stableBurstFreq = ParticleTransport.calculateTurbulenceBurstFrequency(5,
    ParticleTransport.calculateStabilityParameter(15, 20));
  const unstableBurstFreq = ParticleTransport.calculateTurbulenceBurstFrequency(5,
    ParticleTransport.calculateStabilityParameter(35, 70));
  console.log(`\n  稳定度影响: 稳定=${stableBurstFreq.toFixed(3)}, 不稳定=${unstableBurstFreq.toFixed(3)}`);
  runner.assert(unstableBurstFreq > stableBurstFreq,
    '2.8 不稳定层结下湍流猝发频率应高于稳定层结',
    '不稳定频率 > 稳定频率',
    `${unstableBurstFreq.toFixed(3)} vs ${stableBurstFreq.toFixed(3)}`);

  // ========================================================================
  // TEST 3: 后端功率数据包含峰值功率和电学参数
  // ========================================================================
  console.log('\n【测试3】电学数据完整性：峰值功率与电学参数输出');
  console.log('-'.repeat(50));

  const testGrid = [];
  const testTempGrid = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    testGrid[r] = [];
    testTempGrid[r] = [];
    for (let c = 0; c < GRID_SIZE; c++) {
      testGrid[r][c] = { dust: 0.1 + Math.random() * 0.2, isHotSpot: false };
      testTempGrid[r][c] = OpticalShading.calculateCellTemperature(
        IRRADIANCE, AMBIENT_TEMP, 3, testGrid[r][c].dust
      );
    }
  }

  const mpp = ElectricalArray.calculatePanelMPP(testGrid, IRRADIANCE, AMBIENT_TEMP, testTempGrid);

  console.log('\n  MPP电学参数输出:');
  console.log(`    peak_power (pMax):     ${mpp.pMax.toFixed(2)} W`);
  console.log(`    open_circuit_voltage:  ${mpp.voc.toFixed(2)} V`);
  console.log(`    short_circuit_current: ${mpp.isc.toFixed(2)} A`);
  console.log(`    voltage_at_mpp:        ${mpp.vmp.toFixed(2)} V`);
  console.log(`    current_at_mpp:        ${mpp.imp.toFixed(2)} A`);
  console.log(`    fill_factor:           ${(mpp.fillFactor * 100).toFixed(2)} %`);
  console.log(`    bypassed_strings:      ${mpp.bypassedStrings}`);
  console.log(`    total_bypassed_cells:  ${mpp.totalBypassed}`);

  runner.assertGreater(mpp.pMax, 0,
    '3.1 peak_power应大于0',
    `> 0`,
    `${mpp.pMax.toFixed(2)} W`);

  runner.assertGreater(mpp.voc, 0,
    '3.2 open_circuit_voltage应大于0',
    `> 0`,
    `${mpp.voc.toFixed(2)} V`);

  runner.assertGreater(mpp.isc, 0,
    '3.3 short_circuit_current应大于0',
    `> 0`,
    `${mpp.isc.toFixed(2)} A`);

  runner.assert(mpp.vmp > 0 && mpp.vmp < mpp.voc,
    '3.4 voltage_at_mpp应在(0, voc)区间内',
    `0 < vmp < voc`,
    `vmp: ${mpp.vmp.toFixed(2)}V, voc: ${mpp.voc.toFixed(2)}V`);

  runner.assert(mpp.imp > 0 && mpp.imp <= mpp.isc,
    '3.5 current_at_mpp应在(0, isc]区间内',
    `0 < imp <= isc`,
    `imp: ${mpp.imp.toFixed(2)}A, isc: ${mpp.isc.toFixed(2)}A`);

  runner.assert(mpp.fillFactor > 0 && mpp.fillFactor <= 1,
    '3.6 fill_factor应在(0, 1]区间内',
    `0 < ff <= 1`,
    `ff: ${mpp.fillFactor.toFixed(4)}`);

  const calcPeak = mpp.vmp * mpp.imp;
  runner.assert(Math.abs(mpp.pMax - calcPeak) < mpp.pMax * 0.15,
    '3.7 peak_power应约等于vmp×imp（误差<15%）',
    `|pMax - vmp×imp| < 15%`,
    `pMax: ${mpp.pMax.toFixed(2)}, vmp×imp: ${calcPeak.toFixed(2)}`);

  runner.assert(typeof mpp.bypassedStrings === 'number',
    '3.8 bypassed_strings应为数字类型',
    'number',
    typeof mpp.bypassedStrings);

  runner.assert(typeof mpp.totalBypassed === 'number',
    '3.9 total_bypassed_cells应为数字类型',
    'number',
    typeof mpp.totalBypassed);

  const requiredFields = ['pMax', 'voc', 'isc', 'vmp', 'imp', 'fillFactor', 'bypassedStrings', 'totalBypassed'];
  const allFieldsPresent = requiredFields.every(f => f in mpp);
  runner.assert(allFieldsPresent,
    '3.10 所有必需电学字段应存在于MPP结果中',
    requiredFields.join(', '),
    Object.keys(mpp).filter(k => !['stringDetails'].includes(k)).join(', '));

  runner.assertGreater(mpp.fillFactor, 0.45,
    '3.11 填充因子应在合理范围内(>0.45)',
    `> 0.45`,
    `${mpp.fillFactor.toFixed(4)}`);

  // ========================================================================
  // TEST 4: PVSystemFacade 统一门面测试
  // ========================================================================
  console.log('\n【测试4】统一门面：PVSystemFacade三层协调工作');
  console.log('-'.repeat(50));

  const fullState = facade.calculateFullPanelState(
    testGrid, IRRADIANCE, AMBIENT_TEMP, 3, HUMIDITY, testTempGrid
  );
  console.log(`\n  完整面板状态: P=${fullState.pMax.toFixed(2)}W, FF=${(fullState.fillFactor * 100).toFixed(1)}%, ` +
              `热点=${fullState.hotSpots.length}`);

  runner.assert(fullState.hotSpots !== undefined,
    '4.1 完整状态应包含热点信息',
    'hotSpots字段存在',
    `热点数: ${fullState.hotSpots.length}`);

  runner.assert(fullState.tempGrid !== undefined,
    '4.2 完整状态应包含温度网格',
    'tempGrid字段存在',
    `温度网格尺寸: ${fullState.tempGrid.length}×${fullState.tempGrid[0]?.length || 0}`);

  runner.assert(fullState.timestamp !== undefined,
    '4.3 完整状态应包含时间戳',
    'timestamp字段存在',
    new Date(fullState.timestamp).toISOString());

  const dustStep = facade.simulateDustStep(testGrid, 0.5, 6, 60, 1);
  console.log(`  尘埃步长模拟: 沉积=${dustStep.deposition.toFixed(6)}, 移除=${dustStep.removal.toFixed(6)}, ` +
              `净=${dustStep.net.toFixed(6)}`);

  runner.assert(dustStep.net !== undefined,
    '4.4 尘埃模拟应返回净变化量',
    'net字段存在',
    dustStep.net.toFixed(6));

  runner.assert(dustStep.turbulenceBurstFreq > 0,
    '4.5 尘埃模拟应返回湍流猝发频率',
    '> 0',
    dustStep.turbulenceBurstFreq.toFixed(3));

  const lossAnalysis = facade.getPowerLossAnalysis(0.3, 55);
  console.log(`  功率损失分析: 遮挡=${lossAnalysis.shadingLoss.toFixed(1)}%, ` +
              `温度=${lossAnalysis.temperatureLoss.toFixed(1)}%, 总计=${lossAnalysis.totalLoss.toFixed(1)}%`);

  runner.assert(lossAnalysis.totalLoss > 0,
    '4.6 功率损失分析应返回正的总损失',
    '> 0',
    `${lossAnalysis.totalLoss.toFixed(2)}%`);

  runner.assert(lossAnalysis.shadingLoss >= lossAnalysis.totalLoss * 0.5,
    '4.7 遮挡损失应占总损失的主要部分',
    `>= ${(lossAnalysis.totalLoss * 0.5).toFixed(1)}%`,
    `${lossAnalysis.shadingLoss.toFixed(2)}%`);

  // ========================================================================
  // 汇总
  // ========================================================================
  return runner.summary();
}

const allPassed = runPVSystemTests();
console.log(`\n${allPassed ? '✓ 所有测试通过' : '✗ 存在测试失败'}`);
process.exit(allPassed ? 0 : 1);
