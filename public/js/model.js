const PVSystem = (() => {
  const CONSTANTS = {
    RATED_POWER: 1000,
    PANEL_EFFICIENCY: 0.18,
    CELL_TEMP_COEFFICIENT: -0.004,
    DUST_EXTINCTION_COEFFICIENT: 0.6,
    I_SC_REF: 9.0,
    I_0_REF: 1e-12,
    V_THERMAL: 0.02585,
    CELLS_PER_SERIES: 20,
    SERIES_PER_PANEL: 3,
    BYPASS_DIODE_THRESHOLD: 0.7,
    BYPASS_DIODE_VOLTAGE_DROP: 0.5,
    HOTSPOT_TEMP_BOOST: 25,
    HOTSPOT_THRESHOLD: 0.3,
    TEMPERATURE_COEFF_VOC: -0.0023,
    TEMPERATURE_COEFF_ISC: 0.0005,
  };

  class OpticalShading {
    static calculateTransmittance(dustCoverage) {
      if (dustCoverage <= 0) return 1;
      return Math.exp(-CONSTANTS.DUST_EXTINCTION_COEFFICIENT * dustCoverage);
    }

    static calculateEffectiveIrradiance(baseIrradiance, dustCoverage) {
      const transmittance = this.calculateTransmittance(dustCoverage);
      return baseIrradiance * transmittance;
    }

    static calculateDustShadingFactor(dustCoverage) {
      return 1 - dustCoverage * 0.95;
    }

    static calculateCellTemperature(irradiance, ambientTemp, windSpeed, dustCoverage) {
      const effectiveIrradiance = irradiance * (1 - dustCoverage * 0.5);
      const windCooling = windSpeed * 0.3;
      const baseTemp = ambientTemp + (effectiveIrradiance / 1000) * 30;
      const dustHeating = dustCoverage * 15 * (1 - windCooling / 20);
      return baseTemp + dustHeating;
    }

    static calculateHotSpotTemperature(irradiance, ambientTemp, dustCoverage, localDustDensity) {
      const baseTemp = this.calculateCellTemperature(irradiance, ambientTemp, 0.5, dustCoverage);
      const hotspotBoost = localDustDensity * CONSTANTS.HOTSPOT_TEMP_BOOST;
      return baseTemp + hotspotBoost;
    }

    static detectHotSpots(grid, thresholdMultiplier = 1.3) {
      const hotSpots = [];
      const rows = grid.length;
      const cols = grid[0].length;
      let sum = 0;
      let count = 0;

      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          sum += grid[i][j].dust;
          count++;
        }
      }

      const avgDust = count > 0 ? sum / count : 0;
      const threshold = avgDust * thresholdMultiplier;

      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          if (grid[i][j].dust > threshold && grid[i][j].dust > CONSTANTS.HOTSPOT_THRESHOLD) {
            hotSpots.push({ row: i, col: j, dustLevel: grid[i][j].dust });
          }
        }
      }

      return hotSpots;
    }

    static calculateTemperatureGrid(grid, irradiance, ambientTemp, windSpeed, windDir) {
      const rows = grid.length;
      const cols = grid[0].length;
      const tempGrid = [];
      const windEffects = [
        { dx: 1, dy: 0 },
        { dx: -1, dy: 0 },
        { dx: 0, dy: 1 },
        { dx: 0, dy: -1 }
      ];
      const windEffect = windEffects[windDir] || windEffects[0];

      for (let i = 0; i < rows; i++) {
        tempGrid[i] = [];
        for (let j = 0; j < cols; j++) {
          const cell = grid[i][j];
          const localDust = cell.dust;
          const neighbors = this._getNeighborTemps(tempGrid, i, j, rows, cols);
          const windCooling = Math.abs(windEffect.dx) * 0.05 * windSpeed +
                             Math.abs(windEffect.dy) * 0.05 * windSpeed;
          let temp = this.calculateCellTemperature(irradiance, ambientTemp, windSpeed * (1 - windCooling), localDust);
          if (localDust > CONSTANTS.HOTSPOT_THRESHOLD) {
            temp = this.calculateHotSpotTemperature(irradiance, ambientTemp, localDust, localDust * 0.5);
          }
          if (neighbors.length > 0) {
            const avgNeighbor = neighbors.reduce((a, b) => a + b, 0) / neighbors.length;
            temp = temp * 0.7 + avgNeighbor * 0.3;
          }
          tempGrid[i][j] = temp;
        }
      }

      return tempGrid;
    }

    static _getNeighborTemps(tempGrid, i, j, rows, cols) {
      const neighbors = [];
      const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]];
      for (const [di, dj] of directions) {
        const ni = i + di;
        const nj = j + dj;
        if (ni >= 0 && ni < rows && nj >= 0 && nj < cols && tempGrid[ni] && tempGrid[ni][nj] !== undefined) {
          neighbors.push(tempGrid[ni][nj]);
        }
      }
      return neighbors;
    }

    static calculatePowerLoss(dustCoverage, avgTemperature, ratedTemp = 25) {
      const shadingLoss = dustCoverage * 80;
      const tempLoss = Math.max(0, (avgTemperature - ratedTemp) * 0.4);
      return Math.min(95, shadingLoss + tempLoss);
    }

    static calculateActualPower(ratedPower, dustCoverage, avgTemperature, irradiance = 1000, ratedTemp = 25) {
      const irradianceFactor = irradiance / 1000;
      const tempFactor = 1 + CONSTANTS.CELL_TEMP_COEFFICIENT * (avgTemperature - ratedTemp);
      const dustFactor = 1 - dustCoverage * 0.8;
      return Math.max(0, ratedPower * irradianceFactor * tempFactor * dustFactor);
    }
  }

  class ElectricalArray {
    static calculateCellISC(irradiance, dustCoverage, temp = 25) {
      const tempFactor = 1 + CONSTANTS.TEMPERATURE_COEFF_ISC * (temp - 25);
      const dustFactor = OpticalShading.calculateDustShadingFactor(dustCoverage);
      return CONSTANTS.I_SC_REF * (irradiance / 1000) * dustFactor * tempFactor;
    }

    static calculateCellVOC(irradiance, dustCoverage, temp = 25) {
      const iSc = this.calculateCellISC(irradiance, dustCoverage, temp);
      const i0 = CONSTANTS.I_0_REF * Math.pow((temp + 273) / 298, 3) * Math.exp(38.9 * (1 - 298 / (temp + 273)));
      return CONSTANTS.V_THERMAL * Math.log(iSc / i0 + 1);
    }

    static calculateCellVoltage(current, irradiance, dustCoverage, temp = 25) {
      const iSc = this.calculateCellISC(irradiance, dustCoverage, temp);
      const i0 = CONSTANTS.I_0_REF * Math.pow((temp + 273) / 298, 3) * Math.exp(38.9 * (1 - 298 / (temp + 273)));

      if (current <= 0) {
        return CONSTANTS.V_THERMAL * Math.log(iSc / i0 + 1);
      }
      if (current < iSc) {
        const vOc = CONSTANTS.V_THERMAL * Math.log(iSc / i0 + 1);
        return vOc * (1 - Math.pow(current / iSc, 5));
      }

      const excessCurrent = current - iSc;
      return -CONSTANTS.V_THERMAL * Math.log(excessCurrent / i0 + 1);
    }

    static calculateSeriesString(cellsDust, cellsTemp, irradiance, operatingCurrent = null) {
      const cellCount = cellsDust.length;
      const cellISC = [];
      let minISC = Infinity;
      let minISCIdx = -1;

      for (let i = 0; i < cellCount; i++) {
        const iSc = this.calculateCellISC(irradiance, cellsDust[i], cellsTemp[i]);
        cellISC.push(iSc);
        if (iSc < minISC) {
          minISC = iSc;
          minISCIdx = i;
        }
      }

      const stringISC = minISC;

      if (operatingCurrent === null) {
        operatingCurrent = stringISC;
      }

      let isBypassed = false;
      let bypassedCount = 0;
      const bypassedCellsList = [];

      if (cellCount > 1 && minISCIdx >= 0) {
        let otherSum = 0;
        let otherCount = 0;
        for (let i = 0; i < cellCount; i++) {
          if (i !== minISCIdx && cellISC[i] > 0) {
            otherSum += cellISC[i];
            otherCount++;
          }
        }
        const avgOtherISC = otherCount > 0 ? otherSum / otherCount : 0;
        const mismatchRatio = avgOtherISC > 0 ? minISC / avgOtherISC : 1;

        if (mismatchRatio < 0.35 && operatingCurrent > minISC) {
          const excessCurrent = operatingCurrent - minISC;
          const reverseVoltage = -CONSTANTS.V_THERMAL * Math.log(
            excessCurrent / CONSTANTS.I_0_REF + 1
          );

          if (reverseVoltage < -CONSTANTS.BYPASS_DIODE_THRESHOLD) {
            isBypassed = true;
            bypassedCount = cellCount;
            for (let i = 0; i < cellCount; i++) bypassedCellsList.push(i);
          }
        }
      }

      if (isBypassed) {
        return {
          current: operatingCurrent,
          voltage: -CONSTANTS.BYPASS_DIODE_VOLTAGE_DROP,
          isc: stringISC,
          bypassedCount,
          bypassedCellsList,
          cellISC,
          isBypassed: true
        };
      }

      let totalVoltage = 0;
      bypassedCount = 0;
      bypassedCellsList.length = 0;

      for (let i = 0; i < cellCount; i++) {
        const vCell = this.calculateCellVoltage(operatingCurrent, irradiance, cellsDust[i], cellsTemp[i]);

        if (vCell < -CONSTANTS.BYPASS_DIODE_THRESHOLD) {
          bypassedCount++;
          bypassedCellsList.push(i);
          totalVoltage -= CONSTANTS.BYPASS_DIODE_VOLTAGE_DROP;
        } else {
          totalVoltage += vCell;
        }
      }

      return {
        current: operatingCurrent,
        voltage: Math.max(0, totalVoltage),
        isc: stringISC,
        bypassedCount,
        bypassedCellsList,
        cellISC,
        isBypassed: bypassedCount > 0
      };
    }

    static calculateStringIV(cellsDust, cellsTemp, irradiance, currentPoints = 100) {
      const cellISC = cellsDust.map((d, i) => this.calculateCellISC(irradiance, d, cellsTemp[i]));
      const minISC = Math.min(...cellISC);
      const maxISC = Math.max(...cellISC);

      const ivCurve = [];
      const extendedMax = Math.max(maxISC * 1.2, minISC * 2);
      const step = extendedMax / currentPoints;

      for (let i = 0; i <= currentPoints; i++) {
        const current = i * step;
        const result = this.calculateSeriesString(cellsDust, cellsTemp, irradiance, current);
        if (result.voltage > 0 || i === 0 || result.isBypassed) {
          ivCurve.push({
            current,
            voltage: result.isBypassed ? CONSTANTS.BYPASS_DIODE_VOLTAGE_DROP : result.voltage,
            power: current * (result.isBypassed ? -CONSTANTS.BYPASS_DIODE_VOLTAGE_DROP : result.voltage),
            isBypassed: result.isBypassed
          });
        }
      }

      return ivCurve;
    }

    static calculateStringMPP(cellsDust, cellsTemp, irradiance) {
      const ivCurve = this.calculateStringIV(cellsDust, cellsTemp, irradiance, 200);

      let maxPower = 0;
      let vmp = 0;
      let imp = 0;
      let bypassedCount = 0;

      for (const point of ivCurve) {
        if (point.power > maxPower) {
          maxPower = point.power;
          vmp = point.voltage;
          imp = point.current;
        }
      }

      const fullResult = this.calculateSeriesString(cellsDust, cellsTemp, irradiance, imp);
      bypassedCount = fullResult.bypassedCount;

      return {
        pMax: maxPower,
        vmp,
        imp,
        voc: ivCurve[0]?.voltage || 0,
        isc: ivCurve[ivCurve.length - 1]?.current || 0,
        bypassedCount,
        isBypassed: bypassedCount > 0,
        ivCurve
      };
    }

    static calculatePanelMPP(grid, irradiance, ambientTemp, tempGrid) {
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
      const cellsPerString = Math.ceil(totalCells / CONSTANTS.SERIES_PER_PANEL);

      const stringIVs = [];
      const stringData = [];
      for (let s = 0; s < CONSTANTS.SERIES_PER_PANEL; s++) {
        const start = s * cellsPerString;
        const end = Math.min(start + cellsPerString, totalCells);
        const stringDust = allCellsDust.slice(start, end);
        const stringTemp = allCellsTemp.slice(start, end);
        const ivCurve = this.calculateStringIV(stringDust, stringTemp, irradiance, 200);
        stringIVs.push(ivCurve);
        stringData.push({ dust: stringDust, temp: stringTemp, cellCount: end - start });
      }

      let maxPower = 0;
      let vmp = 0;
      let imp = 0;
      let voc = 0;
      let isc = 0;
      let totalBypassedAtMPP = 0;
      let bypassedStringsAtMPP = 0;

      const maxStringVOC = Math.max(...stringIVs.map(iv => {
        const v = iv.find(p => p.current === 0);
        return v ? v.voltage : 0;
      }));
      voc = maxStringVOC;

      const iscSum = stringData.reduce((sum, sd) => {
        const cellISC = sd.dust.map((d, i) => this.calculateCellISC(irradiance, d, sd.temp[i]));
        return sum + Math.min(...cellISC);
      }, 0);
      isc = iscSum;

      const voltageStep = Math.max(0.01, maxStringVOC / 300);
      for (let v = 0; v <= maxStringVOC * 1.1; v += voltageStep) {
        let totalCurrent = 0;
        let bypassedStringsCount = 0;
        let bypassedCellsCount = 0;

        for (let si = 0; si < stringIVs.length; si++) {
          const iv = stringIVs[si];
          let foundPoint = null;
          for (let i = iv.length - 1; i >= 0; i--) {
            if (iv[i].voltage >= v) {
              foundPoint = iv[i];
              break;
            }
          }

          if (foundPoint) {
            totalCurrent += foundPoint.current;
            if (foundPoint.isBypassed) {
              bypassedStringsCount++;
              bypassedCellsCount += stringData[si].cellCount;
            }
          }
        }

        const power = v * totalCurrent;
        if (power > maxPower) {
          maxPower = power;
          vmp = v;
          imp = totalCurrent;
          totalBypassedAtMPP = bypassedCellsCount;
          bypassedStringsAtMPP = bypassedStringsCount;
        }
      }

      // 面板级旁路检测：在MPP工作点，若某串ISC远低于面板工作电流则触发旁路
      const mppStringCurrents = [];
      for (let si = 0; si < stringIVs.length; si++) {
        const iv = stringIVs[si];
        let foundPoint = null;
        for (let i = iv.length - 1; i >= 0; i--) {
          if (iv[i].voltage >= vmp) {
            foundPoint = iv[i];
            break;
          }
        }
        mppStringCurrents.push(foundPoint ? foundPoint.current : 0);
      }

      const avgStringCurrent = mppStringCurrents.reduce((a, b) => a + b, 0) / mppStringCurrents.length;
      let panelBypassedCells = 0;
      let panelBypassedStrings = 0;

      for (let si = 0; si < stringData.length; si++) {
        const cellISC = stringData[si].dust.map((d, idx) =>
          this.calculateCellISC(irradiance, d, stringData[si].temp[idx]));
        const minISC = Math.min(...cellISC);

        // 当串ISC低于面板平均电流的35%时，该串被旁路保护
        if (minISC < avgStringCurrent * 0.35 && avgStringCurrent > 0.1) {
          panelBypassedStrings++;
          panelBypassedCells += stringData[si].cellCount;
        }
      }

      if (panelBypassedStrings > bypassedStringsAtMPP) {
        bypassedStringsAtMPP = panelBypassedStrings;
        totalBypassedAtMPP = panelBypassedCells;
      }

      return {
        pMax: maxPower,
        vmp,
        imp,
        voc,
        isc,
        fillFactor: voc > 0 && isc > 0 ? maxPower / (voc * isc) : 0,
        totalBypassed: totalBypassedAtMPP,
        bypassedStrings: bypassedStringsAtMPP,
        stringDetails: stringData.map((sd, i) => {
          const cellISC = sd.dust.map((d, idx) => this.calculateCellISC(irradiance, d, sd.temp[idx]));
          return {
            cellCount: sd.cellCount,
            minISC: Math.min(...cellISC),
            avgISC: cellISC.reduce((a, b) => a + b, 0) / cellISC.length,
            bypassed: bypassedStringsAtMPP > 0 && i < bypassedStringsAtMPP
          };
        })
      };
    }
  }

  class ParticleTransport {
    static calculateStabilityParameter(ambientTemp, surfaceTemp) {
      const deltaT = surfaceTemp - ambientTemp;
      return deltaT;
    }

    static calculateTurbulenceBurstFrequency(windSpeed, stabilityParam = null) {
      const TURBULENCE_BASE = 0.85;

      if (stabilityParam === null) {
        stabilityParam = this.calculateStabilityParameter(25, 55);
      }

      let stabilityFactor = 1.0;
      if (stabilityParam > 0) {
        stabilityFactor = 1 + 0.08 * Math.min(3, stabilityParam / 10);
      } else {
        stabilityFactor = 1 - 0.05 * Math.min(2, Math.abs(stabilityParam) / 10);
      }

      const windFactor = 1 + 0.1 * Math.log10(Math.max(1, windSpeed));

      return TURBULENCE_BASE * stabilityFactor * windFactor;
    }

    static calculateTurbulenceIntensity(windSpeed) {
      return 0.15 + 0.03 * windSpeed;
    }

    static calculateBurstMagnitude(windSpeed, stabilityParam = null) {
      const turbulenceIntensity = this.calculateTurbulenceIntensity(windSpeed);
      const burstFreq = this.calculateTurbulenceBurstFrequency(windSpeed, stabilityParam);
      return 1 + turbulenceIntensity * 1.5 * burstFreq;
    }

    static calculateEffectiveWindSpeed(windSpeed, stabilityParam = null) {
      const burstMagnitude = this.calculateBurstMagnitude(windSpeed, stabilityParam);
      return windSpeed * burstMagnitude;
    }

    static calculateDustDeposition(depositionRate, windSpeed, humidity, timeDelta) {
      const windFactor = Math.max(0.1, 1 - windSpeed * 0.06);
      const humidityFactor = 1 + humidity * 0.003;
      return depositionRate * windFactor * humidityFactor * timeDelta;
    }

    static calculateDustRemoval(windSpeed, humidity, timeDelta, stabilityParam = null) {
      const RESUSPENSION_THRESHOLD = 3.5;
      const CORRECTION_FACTOR = 0.85;

      if (windSpeed < RESUSPENSION_THRESHOLD) {
        const baseRemoval = windSpeed * 0.0005;
        const humidityFactor = Math.max(0.3, 1 - humidity * 0.005);
        return baseRemoval * humidityFactor * timeDelta;
      }

      const effectiveWindSpeed = this.calculateEffectiveWindSpeed(windSpeed, stabilityParam);
      const excessSpeed = effectiveWindSpeed - RESUSPENSION_THRESHOLD;
      const burstFreq = this.calculateTurbulenceBurstFrequency(windSpeed, stabilityParam);

      const baseRemoval = 0.003 * Math.pow(excessSpeed, 1.5) * burstFreq;
      const humidityFactor = Math.max(0.25, 1 - humidity * 0.008);
      const surfaceAdhesion = 0.002;

      return Math.max(0, (baseRemoval - surfaceAdhesion) * humidityFactor * CORRECTION_FACTOR * timeDelta);
    }

    static calculateDustCoverage(dustParticles, panelArea) {
      const totalDustArea = dustParticles.reduce((sum, p) => sum + p.area, 0);
      return Math.min(1, totalDustArea / panelArea);
    }

    static calculateTurbulentKineticEnergy(windSpeed, height = 10) {
      const frictionVelocity = windSpeed * 0.04;
      return 1.5 * Math.pow(frictionVelocity, 2);
    }
  }

  class PVSystemFacade {
    constructor(config = {}) {
      this.constants = { ...CONSTANTS, ...config };
      this.optical = OpticalShading;
      this.electrical = ElectricalArray;
      this.transport = ParticleTransport;
    }

    calculateFullPanelState(grid, irradiance, ambientTemp, windSpeed, humidity, tempGrid = null) {
      if (tempGrid === null) {
        tempGrid = this.optical.calculateTemperatureGrid(
          grid, irradiance, ambientTemp, windSpeed, 0
        );
      }

      const mppResult = this.electrical.calculatePanelMPP(
        grid, irradiance, ambientTemp, tempGrid
      );

      const hotSpots = this.optical.detectHotSpots(grid);

      return {
        ...mppResult,
        hotSpots,
        tempGrid,
        timestamp: Date.now()
      };
    }

    simulateDustStep(grid, depositionRate, windSpeed, humidity, timeDelta, stabilityParam = null) {
      const deposition = this.transport.calculateDustDeposition(
        depositionRate, windSpeed, humidity, timeDelta
      );

      const removal = this.transport.calculateDustRemoval(
        windSpeed, humidity, timeDelta, stabilityParam
      );

      return {
        deposition,
        removal,
        net: deposition - removal,
        windSpeed,
        turbulenceBurstFreq: this.transport.calculateTurbulenceBurstFrequency(windSpeed, stabilityParam)
      };
    }

    getPowerLossAnalysis(dustCoverage, avgTemperature) {
      return {
        shadingLoss: dustCoverage * 80,
        temperatureLoss: Math.max(0, (avgTemperature - 25) * 0.4),
        totalLoss: this.optical.calculatePowerLoss(dustCoverage, avgTemperature)
      };
    }
  }

  return {
    CONSTANTS,
    OpticalShading,
    ElectricalArray,
    ParticleTransport,
    PVSystemFacade,
    create: (config = {}) => new PVSystemFacade(config)
  };
})();
