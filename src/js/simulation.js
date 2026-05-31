import { ParticleTransport, OpticalShading, ElectricalArray } from './model.js';

class PVDustSimulation {
  constructor(canvasWidth, canvasHeight) {
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
    this.panels = [];
    this.dustParticles = [];
    this.gridRows = 4;
    this.gridCols = 6;
    this.cellSize = 100;
    this.panelSpacing = 15;
    this.grid = [];
    this.tempGrid = [];
    this.depositionRate = 0.5;
    this.windSpeed = 2.0;
    this.windDir = 0;
    this.ambientTemp = 25;
    this.humidity = 60;
    this.irradiance = 1000;
    this.simTime = 0;
    this.ratedPower = 1000;
    this.powerHistory = [];
    this.maxHistoryPoints = 100;
    this.init();
  }

  init() {
    this.initPanels();
    this.initGrid();
    this.initDustParticles();
  }

  initPanels() {
    this.panels = [];
    const totalWidth = this.gridCols * this.cellSize + (this.gridCols - 1) * this.panelSpacing;
    const totalHeight = this.gridRows * this.cellSize + (this.gridRows - 1) * this.panelSpacing;
    const startX = (this.canvasWidth - totalWidth) / 2;
    const startY = (this.canvasHeight - totalHeight) / 2;

    for (let row = 0; row < this.gridRows; row++) {
      for (let col = 0; col < this.gridCols; col++) {
        const x = startX + col * (this.cellSize + this.panelSpacing);
        const y = startY + row * (this.cellSize + this.panelSpacing);
        this.panels.push({
          id: row * this.gridCols + col,
          row,
          col,
          x,
          y,
          width: this.cellSize,
          height: this.cellSize,
          dustCoverage: 0,
          temperature: 25,
          isHotSpot: false
        });
      }
    }
  }

  initGrid() {
    this.grid = [];
    for (let row = 0; row < this.gridRows; row++) {
      this.grid[row] = [];
      for (let col = 0; col < this.gridCols; col++) {
        this.grid[row][col] = {
          dust: 0,
          particles: [],
          temperature: 25,
          isHotSpot: false
        };
      }
    }
    this.tempGrid = [];
    for (let row = 0; row < this.gridRows; row++) {
      this.tempGrid[row] = [];
      for (let col = 0; col < this.gridCols; col++) {
        this.tempGrid[row][col] = 25;
      }
    }
  }

  initDustParticles() {
    this.dustParticles = [];
    const particleCount = 60;
    for (let i = 0; i < particleCount; i++) {
      this.dustParticles.push({
        x: Math.random() * this.canvasWidth,
        y: Math.random() * this.canvasHeight,
        size: 1 + Math.random() * 4,
        opacity: 0.3 + Math.random() * 0.5,
        vx: 0,
        vy: 0,
        drift: Math.random() * Math.PI * 2,
        speed: 0.3 + Math.random() * 0.8
      });
    }
  }

  updateDustParticles(deltaTime) {
    const windVecs = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 }
    ];
    const windVec = windVecs[this.windDir] || windVecs[0];

    for (const p of this.dustParticles) {
      const windInfluence = this.windSpeed * 0.15;
      p.vx = windVec.dx * windInfluence + Math.cos(p.drift) * p.speed * 0.3;
      p.vy = windVec.dy * windInfluence + Math.sin(p.drift) * p.speed * 0.3;

      p.x += p.vx * deltaTime * 60;
      p.y += p.vy * deltaTime * 60;
      p.drift += (Math.random() - 0.5) * 0.2 * deltaTime * 60;

      if (p.x < -10) p.x = this.canvasWidth + 10;
      if (p.x > this.canvasWidth + 10) p.x = -10;
      if (p.y < -10) p.y = this.canvasHeight + 10;
      if (p.y > this.canvasHeight + 10) p.y = -10;
    }
  }

  setParams(params) {
    if (params.depositionRate !== undefined) this.depositionRate = params.depositionRate;
    if (params.windSpeed !== undefined) this.windSpeed = params.windSpeed;
    if (params.windDir !== undefined) this.windDir = params.windDir;
    if (params.ambientTemp !== undefined) this.ambientTemp = params.ambientTemp;
    if (params.humidity !== undefined) this.humidity = params.humidity;
    if (params.irradiance !== undefined) this.irradiance = params.irradiance;
  }

  update(deltaTime) {
    this.simTime += deltaTime;
    this.depositDust(deltaTime);
    this.removeDust(deltaTime);
    this.distributeDust(deltaTime);
    this.updateDustParticles(deltaTime);
    this.updateTemperatures();
    this.updatePanels();
    this.calculatePower();
  }

  depositDust(deltaTime) {
    const deposition = ParticleTransport.calculateDustDeposition(
      this.depositionRate, this.windSpeed, this.humidity, deltaTime
    );

    for (let row = 0; row < this.gridRows; row++) {
      for (let col = 0; col < this.gridCols; col++) {
        const depositFactor = this.getDepositionFactor(row, col);
        this.grid[row][col].dust = Math.min(
          1,
          this.grid[row][col].dust + deposition * 0.002 * depositFactor
        );
      }
    }
  }

  getDepositionFactor(row, col) {
    const windEffects = [
      (r, c) => 1 + 0.3 * Math.sin(c * 0.5),
      (r, c) => 1 + 0.3 * Math.sin((this.gridCols - c - 1) * 0.5),
      (r, c) => 1 + 0.3 * Math.sin(r * 0.5),
      (r, c) => 1 + 0.3 * Math.sin((this.gridRows - r - 1) * 0.5)
    ];
    const effect = windEffects[this.windDir] || windEffects[0];
    const randomFactor = 0.8 + Math.random() * 0.4;
    return effect(row, col) * randomFactor;
  }

  removeDust(deltaTime) {
    const removal = ParticleTransport.calculateDustRemoval(this.windSpeed, this.humidity, deltaTime);

    for (let row = 0; row < this.gridRows; row++) {
      for (let col = 0; col < this.gridCols; col++) {
        const cell = this.grid[row][col];
        if (cell.dust > 0) {
          const removalFactor = this.getRemovalFactor(row, col);
          cell.dust = Math.max(0, cell.dust - removal * 0.02 * removalFactor);
        }
      }
    }
  }

  getRemovalFactor(row, col) {
    const windStrength = this.windSpeed / 15;
    const randomFactor = 0.7 + Math.random() * 0.6;
    return (1 + windStrength * 2) * randomFactor;
  }

  distributeDust(deltaTime) {
    const windEffects = [
      (r, c) => ({ sr: r, sc: Math.min(this.gridCols - 1, c + 1) }),
      (r, c) => ({ sr: r, sc: Math.max(0, c - 1) }),
      (r, c) => ({ sr: Math.min(this.gridRows - 1, r + 1), sc: c }),
      (r, c) => ({ sr: Math.max(0, r - 1), sc: c })
    ];

    const moveChance = Math.min(0.3, this.windSpeed * 0.02);

    for (let row = 0; row < this.gridRows; row++) {
      for (let col = 0; col < this.gridCols; col++) {
        const cell = this.grid[row][col];
        if (cell.dust > 0.01 && Math.random() < moveChance * deltaTime) {
          const effect = windEffects[this.windDir] || windEffects[0];
          const { sr, sc } = effect(row, col);
          const transferAmount = cell.dust * 0.1 * deltaTime;
          cell.dust -= transferAmount;
          this.grid[sr][sc].dust = Math.min(1, this.grid[sr][sc].dust + transferAmount);
        }
      }
    }
  }

  updateTemperatures() {
    this.tempGrid = OpticalShading.calculateTemperatureGrid(
      this.grid, this.irradiance, this.ambientTemp, this.windSpeed, this.windDir
    );

    const hotSpots = OpticalShading.detectHotSpots(this.grid);
    const hotSpotSet = new Set(hotSpots.map(h => `${h.row},${h.col}`));

    for (let row = 0; row < this.gridRows; row++) {
      for (let col = 0; col < this.gridCols; col++) {
        this.grid[row][col].temperature = this.tempGrid[row][col];
        this.grid[row][col].isHotSpot = hotSpotSet.has(`${row},${col}`);
      }
    }
  }

  updatePanels() {
    for (const panel of this.panels) {
      const cell = this.grid[panel.row][panel.col];
      panel.dustCoverage = cell.dust;
      panel.temperature = cell.temperature;
      panel.isHotSpot = cell.isHotSpot;
    }
  }

  calculatePower() {
    let totalDust = 0;
    let totalTemp = 0;
    let maxTemp = 0;
    let hotSpotCount = 0;

    for (let row = 0; row < this.gridRows; row++) {
      for (let col = 0; col < this.gridCols; col++) {
        const cell = this.grid[row][col];
        totalDust += cell.dust;
        totalTemp += cell.temperature;
        maxTemp = Math.max(maxTemp, cell.temperature);
        if (cell.isHotSpot) hotSpotCount++;
      }
    }

    const cellCount = this.gridRows * this.gridCols;
    const avgDust = totalDust / cellCount;
    const avgTemp = totalTemp / cellCount;

    const mppResult = ElectricalArray.calculatePanelMPP(
      this.grid, this.irradiance, this.ambientTemp, this.tempGrid
    );

    const powerScale = this.ratedPower / 250;
    const actualPower = mppResult.pMax * powerScale;
    const peakPower = mppResult.pMax * powerScale;
    const voc = mppResult.voc * (this.ratedPower / 250) * 1.4;
    const isc = mppResult.isc * (this.ratedPower / 250) * 0.28;
    const vmp = mppResult.vmp * (this.ratedPower / 250) * 1.4;
    const imp = mppResult.imp * (this.ratedPower / 250) * 0.28;

    const powerLoss = OpticalShading.calculatePowerLoss(avgDust, avgTemp);
    const bypassedStrings = mppResult.bypassedStrings;
    const totalBypassedCells = mppResult.totalBypassed;

    const result = {
      actualPower,
      ratedPower: this.ratedPower,
      peakPower,
      openCircuitVoltage: voc,
      shortCircuitCurrent: isc,
      voltageAtMPP: vmp,
      currentAtMPP: imp,
      fillFactor: mppResult.fillFactor,
      avgDustCoverage: avgDust * 100,
      avgTemperature: avgTemp,
      maxTemperature: maxTemp,
      hotSpotCount,
      bypassedStrings,
      totalBypassedCells,
      powerLoss,
      stringDetails: mppResult.stringDetails
    };

    this.powerHistory.push({
      time: this.simTime,
      power: actualPower,
      peakPower: peakPower,
      dustCoverage: avgDust * 100,
      bypassedStrings: bypassedStrings
    });

    if (this.powerHistory.length > this.maxHistoryPoints) {
      this.powerHistory.shift();
    }

    return result;
  }

  getCurrentState() {
    return this.calculatePower();
  }

  reset() {
    this.simTime = 0;
    this.powerHistory = [];
    this.dustParticles = [];
    this.initGrid();
    this.initDustParticles();
    this.updatePanels();
  }
}

export { PVDustSimulation };
