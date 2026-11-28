import { sensor } from '@kit.SensorServiceKit';
import { abilityAccessCtrl } from '@kit.AbilityKit';
import { Runtime } from '../bridge/Runtime';
import { WatchApi, MetricSample } from './WatchApi';

// Each foreground acquisition has a separate baseline: these are not daily steps.
export class MotionService {
  private active: boolean = false;
  private generation: number = 0;
  private stepsOn: boolean = false;
  private wearOn: boolean = false;
  private baseline: number = -1;
  private lastWear: number = -2;
  private lastCounter: number = -1;
  private lastEmission: number = 0;
  private segment: string = '';
  private api: WatchApi;
  private emit: (sample: MetricSample) => void;
  constructor(api: WatchApi, emit: (sample: MetricSample) => void) { this.api = api; this.emit = emit; }
  private publish(metric: string, status: string, value: number | null): void {
    if (!this.active) return;
    this.emit({ clientSampleId: this.api.id(), measuredAt: new Date().toISOString(), metric: metric,
      status: status, value: value, unit: metric === 'STEPS' ? 'count' : 'state', source: 'SENSOR_SERVICE', segmentId: this.segment });
  }
  private stepsCallback = (data: sensor.PedometerResponse): void => {
    if (!this.active) return;
    if (!Number.isInteger(data.steps) || data.steps < 0) { this.publish('STEPS', 'NO_READING', null); return; }
    if (this.baseline < 0 || data.steps < this.lastCounter) { this.baseline = data.steps; this.segment = this.api.id(); this.lastEmission = 0; }
    this.lastCounter = data.steps;
    if (Date.now() - this.lastEmission < 5000) return;
    this.lastEmission = Date.now();
    this.publish('STEPS', 'VALID', data.steps - this.baseline);
  };
  private wearCallback = (data: sensor.WearDetectionResponse): void => {
    if (!this.active) return;
    const value = [0, 1].includes(data.value) ? data.value : -1;
    if (value === this.lastWear) return;
    this.lastWear = value;
    this.publish('WEAR_STATE', [0, 1].includes(data.value) ? 'VALID' : 'NO_READING', [0, 1].includes(data.value) ? data.value : null);
  };
  async start(): Promise<void> {
    if (this.active) return;
    this.active = true; this.lastWear = -2; this.baseline = -1; this.lastCounter = -1; this.lastEmission = 0; this.segment = this.api.id();
    const generation = this.generation;
    try {
      await sensor.getSingleSensor(sensor.SensorId.WEAR_DETECTION);
      if (!this.active || generation !== this.generation) return;
      sensor.on(sensor.SensorId.WEAR_DETECTION, this.wearCallback); this.wearOn = true;
      this.publish('WEAR_STATE', 'NO_READING', null);
    } catch (_) { if (generation === this.generation) this.publish('WEAR_STATE', 'UNSUPPORTED', null); }
    try {
      if (!Runtime.context || !this.active || generation !== this.generation) return;
      const result = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(Runtime.context, ['ohos.permission.ACTIVITY_MOTION']);
      if (!this.active || generation !== this.generation) return;
      if (result.authResults.some((value: number) => value !== 0)) { this.publish('STEPS', 'PERMISSION_DENIED', null); return; }
      await sensor.getSingleSensor(sensor.SensorId.PEDOMETER);
      if (!this.active || generation !== this.generation) return;
      sensor.on(sensor.SensorId.PEDOMETER, this.stepsCallback); this.stepsOn = true;
      this.publish('STEPS', 'NO_READING', null);
    } catch (_) { if (generation === this.generation) this.publish('STEPS', 'UNSUPPORTED', null); }
  }
  stop(): void {
    const total = this.lastCounter - this.baseline;
    const valid = this.active && this.lastCounter >= this.baseline && this.baseline >= 0;
    this.lastCounter = -1;
    if (valid) this.publish('STEPS', 'VALID', total);
    this.active = false; this.generation++;
    if (this.stepsOn) { try { sensor.off(sensor.SensorId.PEDOMETER, this.stepsCallback); } catch (_) {} }
    if (this.wearOn) { try { sensor.off(sensor.SensorId.WEAR_DETECTION, this.wearCallback); } catch (_) {} }
    this.stepsOn = false; this.wearOn = false;
  }
}
