import { sensor } from '@kit.SensorServiceKit';
import { abilityAccessCtrl } from '@kit.AbilityKit';
import { WatchApi, HeartSample } from './WatchApi';
import { Runtime } from '../bridge/Runtime';

// No synthetic readings: unsupported sensors and absent samples remain explicit gaps.
export class HeartRateService {
  private active: boolean = false;
  private generation: number = 0;
  private heartOn: boolean = false;
  private wearOn: boolean = false;
  private wear: string = 'UNKNOWN';
  private lastReading: number = 0;
  private lastEmission: number = 0;
  private timer: number = -1;
  private api: WatchApi;
  private emit: (sample: HeartSample) => void;
  constructor(api: WatchApi, emit: (sample: HeartSample) => void) { this.api = api; this.emit = emit; }
  private publish(status: string, bpm: number | null = null): void {
    if (!this.active) return;
    this.lastEmission = Date.now();
    this.emit({ clientSampleId: this.api.id(), measuredAt: new Date().toISOString(), status: status,
      bpm: bpm, wearState: this.wear, activity: 'UNKNOWN' });
  }
  private heartCallback = (data: sensor.HeartRateResponse): void => {
    if (!this.active) return;
    const bpm = Math.round(data.heartRate);
    const valid = Number.isFinite(data.heartRate) && bpm > 0 && bpm <= 300;
    if (valid) this.lastReading = Date.now();
    if (Date.now() - this.lastEmission < 5000) return;
    if (this.wear === 'NOT_WORN') this.publish('NOT_WORN');
    else this.publish(valid ? 'VALID' : 'NO_READING', valid ? bpm : null);
  };
  private wearCallback = (data: sensor.WearDetectionResponse): void => {
    if (!this.active) return;
    const next = data.value === 1 ? 'WORN' : data.value === 0 ? 'NOT_WORN' : 'UNKNOWN';
    if (next === this.wear) return;
    this.wear = next;
    this.lastReading = 0;
    this.publish(this.wear === 'NOT_WORN' ? 'NOT_WORN' : 'NO_READING');
  };
  async start(): Promise<void> {
    this.stop(); this.active = true; this.wear = 'UNKNOWN'; this.lastReading = 0; this.lastEmission = 0;
    const generation = this.generation;
    try {
      if (!Runtime.context) return;
      const result = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(Runtime.context, ['ohos.permission.READ_HEALTH_DATA']);
      if (!this.active || generation !== this.generation) return;
      if (result.authResults.some((value: number) => value !== 0)) { this.publish('PERMISSION_DENIED'); return; }
      await sensor.getSingleSensor(sensor.SensorId.HEART_RATE);
      if (!this.active || generation !== this.generation) return;
      sensor.on(sensor.SensorId.HEART_RATE, this.heartCallback, { interval: 1000000000 });
      this.heartOn = true;
      try { sensor.on(sensor.SensorId.WEAR_DETECTION, this.wearCallback); this.wearOn = true; } catch (_) { this.wear = 'UNKNOWN'; }
      this.publish('NO_READING');
      this.timer = setInterval(() => {
        if (Date.now() - this.lastReading > 15000) this.publish(this.wear === 'NOT_WORN' ? 'NOT_WORN' : 'NO_READING');
      }, 15000);
    } catch (_) { if (this.active && generation === this.generation) this.publish('UNSUPPORTED'); }
  }
  stop(): void {
    this.active = false; this.generation++;
    if (this.timer !== -1) clearInterval(this.timer);
    this.timer = -1;
    if (this.heartOn) { try { sensor.off(sensor.SensorId.HEART_RATE, this.heartCallback); } catch (_) {} }
    if (this.wearOn) { try { sensor.off(sensor.SensorId.WEAR_DETECTION, this.wearCallback); } catch (_) {} }
    this.heartOn = false; this.wearOn = false;
  }
}
