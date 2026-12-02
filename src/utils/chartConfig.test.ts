import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHART_VARIABLES,
  buildNormalizedDataset,
  computeNiceAxisDomain,
  planChartAxes,
  type ChartDataRow,
} from './chartConfig.ts';

test('planChartAxes creates independent auto-scaled axes for heterogeneous multi-variable combos', () => {
  const vars = ['temperature', 'apparentTemperature', 'precipitation', 'windGusts10m', 'pressureMsl']
    .map((id) => CHART_VARIABLES.find((v) => v.id === id)!)
    .filter(Boolean);

  const sampleData: ChartDataRow[] = [
    { xKey: 't1', temperature: 8.2, apparentTemperature: 6.1, precipitation: 0, windGusts10m: 24, pressureMsl: 1012.5 },
    { xKey: 't2', temperature: 14.6, apparentTemperature: 13.8, precipitation: 2.4, windGusts10m: 58, pressureMsl: 1004.2 },
    { xKey: 't3', temperature: 10.1, apparentTemperature: 8.9, precipitation: 0.6, windGusts10m: 36, pressureMsl: 1018.8 },
  ];

  const plan = planChartAxes(vars, sampleData, 'metric');

  // 4 distinct physical unit groups: temp, precip, wind, pressure
  assert.equal(plan.axes.length, 4);
  // Temperature and apparentTemperature MUST share the same axis
  assert.equal(plan.axisByVarId.temperature, plan.axisByVarId.apparentTemperature);
  // Precip, wind, and pressure each get their own axis
  assert.notEqual(plan.axisByVarId.temperature, plan.axisByVarId.precipitation);
  assert.notEqual(plan.axisByVarId.windGusts10m, plan.axisByVarId.pressureMsl);

  const pressureAxis = plan.axes.find((a) => a.unitGroup === 'pressure')!;
  // Pressure axis must zoom tightly around 1000-1025 hPa, never starting at 0
  assert.ok(pressureAxis.domain[0] >= 990 && pressureAxis.domain[0] <= 1004);
  assert.ok(pressureAxis.domain[1] >= 1020 && pressureAxis.domain[1] <= 1030);

  const precipAxis = plan.axes.find((a) => a.unitGroup === 'precip')!;
  assert.equal(precipAxis.domain[0], 0);
  assert.ok(precipAxis.domain[1] >= 2.5 && precipAxis.domain[1] <= 5);
});

test('planChartAxes separates Jet Stream 200 hPa from 10m surface wind so surface wind is not squashed', () => {
  const vars = ['windSpeed10m', 'windGusts10m', 'wind200hPa']
    .map((id) => CHART_VARIABLES.find((v) => v.id === id)!)
    .filter(Boolean);

  const sampleData: ChartDataRow[] = [
    { xKey: 't1', windSpeed10m: 15, windGusts10m: 28, wind200hPa: 185 },
    { xKey: 't2', windSpeed10m: 22, windGusts10m: 41, wind200hPa: 230 },
  ];

  const plan = planChartAxes(vars, sampleData, 'metric');
  assert.equal(plan.axes.length, 2);
  assert.equal(plan.axisByVarId.windSpeed10m, plan.axisByVarId.windGusts10m);
  assert.notEqual(plan.axisByVarId.windSpeed10m, plan.axisByVarId.wind200hPa);
});

test('computeNiceAxisDomain handles dry precipitation (all zeros) and percent bounds cleanly', () => {
  assert.deepEqual(computeNiceAxisDomain('percent', [12, 85], 'metric'), [0, 100]);
  assert.deepEqual(computeNiceAxisDomain('precip', [0, 0, 0], 'metric'), [0, 5]);
});

test('buildNormalizedDataset scales heterogeneous variables to 0..100 while preserving __raw values', () => {
  const vars = ['temperature', 'pressureMsl'].map((id) => CHART_VARIABLES.find((v) => v.id === id)!);
  const rows: ChartDataRow[] = [
    { xKey: 't1', temperature: 0, pressureMsl: 1000 },
    { xKey: 't2', temperature: 10, pressureMsl: 1010 },
    { xKey: 't3', temperature: 20, pressureMsl: 1020 },
  ];
  const norm = buildNormalizedDataset(rows, vars);
  assert.equal(norm[0].temperature, 0);
  assert.equal(norm[1].temperature, 50);
  assert.equal(norm[2].temperature, 100);
  assert.equal(norm[1].__raw_pressureMsl, 1010);
});
