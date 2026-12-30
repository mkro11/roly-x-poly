import type { SimEvent } from "../sim/player";

/**
 * Subtle 16-bit style WebAudio synth SFX (muted cleanly with M).
 * Unlocked safely on first user gesture and never throws in headless browsers.
 */
export class SynthSfx {
  private ctx: AudioContext | null = null;
  public muted = false;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    } catch {
      this.ctx = null;
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private tone(freqStart: number, freqEnd: number, dur: number, type: OscillatorType = "square", vol = 0.06): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + dur);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch {
      // Ignore WebAudio hiccups
    }
  }

  playEvents(events: SimEvent[]): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    for (const ev of events) {
      switch (ev.type) {
        case "jump":
          this.tone(240, 620, 0.12, "square", 0.045);
          break;
        case "wall_jump":
          this.tone(320, 740, 0.11, "square", 0.045);
          break;
        case "wall_ricochet":
          this.tone(440, 880, 0.09, "triangle", 0.05);
          break;
        case "dive_curl":
          this.tone(420, 150, 0.11, "sawtooth", 0.04);
          break;
        case "shell_bounce":
          this.tone(260, 780, 0.13, "triangle", 0.055);
          break;
        case "spring":
          this.tone(220, 960, 0.18, "square", 0.05);
          break;
        case "launch_ring":
          this.tone(380, 1280, 0.2, "sawtooth", 0.055);
          break;
        case "boost_pad":
          this.tone(300, 980, 0.16, "sawtooth", 0.05);
          break;
        case "hoop_boost":
          this.tone(520, 1040, 0.12, "sine", 0.05);
          break;
        case "slide":
          this.tone(190, 120, 0.06, "sawtooth", 0.025);
          break;
        case "roll":
          this.tone(360, 180, 0.08, "triangle", 0.045);
          break;
        case "skid":
          this.tone(160, 95, 0.06, "sawtooth", 0.025);
          break;
        case "spin_rev_charge": {
          const pitch = 240 + (ev.intensity ?? 0) * 520;
          this.tone(pitch, pitch * 1.4, 0.09, "square", 0.04);
          break;
        }
        case "spin_rev_release":
          this.tone(420, 920, 0.16, "sawtooth", 0.05);
          break;
        case "drop_curl_charge":
          this.tone(520, 880, 0.09, "triangle", 0.045);
          break;
        case "drop_curl_release":
          this.tone(320, 760, 0.14, "sawtooth", 0.05);
          break;
        case "grapple_fire":
          this.tone(540, 260, 0.06, "square", 0.032);
          break;
        case "grapple_miss":
          this.tone(240, 140, 0.06, "triangle", 0.028);
          break;
        case "grapple_latch":
          this.tone(720, 340, 0.08, "square", 0.04);
          break;
        case "grapple_release":
          this.tone(360, 660, 0.08, "triangle", 0.04);
          break;
        case "glide_start":
          this.tone(300, 460, 0.11, "sine", 0.045);
          break;
        case "glide_swoop_snap":
          this.tone(420, 1080, 0.15, "sine", 0.055);
          break;
        case "antigrav_flip":
          this.tone(220, 680, 0.16, "triangle", 0.05);
          break;
        case "zero_g_start":
          this.tone(460, 740, 0.14, "sine", 0.045);
          break;
        case "blink":
          this.tone(780, 1440, 0.08, "sine", 0.05);
          break;
        case "blink_wavedash":
          this.tone(540, 1520, 0.15, "sawtooth", 0.055);
          break;
        case "pogo_blast":
          this.tone(220, 90, 0.12, "sawtooth", 0.05);
          break;
        case "pogo_super":
          this.tone(340, 980, 0.16, "square", 0.058);
          break;
        case "drill_enter":
          this.tone(180, 95, 0.11, "sawtooth", 0.048);
          break;
        case "drill_breach":
          this.tone(240, 860, 0.18, "sawtooth", 0.058);
          break;
        case "thruster_overburn":
          this.tone(300, 1180, 0.18, "sawtooth", 0.055);
          break;
        case "aux_overheat":
          this.tone(240, 95, 0.16, "sawtooth", 0.042);
          break;
        case "gyro_roll":
          this.tone(320, 190, 0.08, "triangle", 0.04);
          break;
        case "clean_catch":
          this.tone(620, 1240, 0.1, "sine", 0.05);
          break;
        case "barrier_phase":
          this.tone(860, 1120, 0.09, "sine", 0.04);
          break;
        case "barrier_roll_smash":
          this.tone(190, 65, 0.16, "sawtooth", 0.058);
          break;
        case "barrier_drill_shatter":
          this.tone(260, 75, 0.18, "square", 0.062);
          break;
        case "land":
          if ((ev.intensity ?? 0) > 0.35) {
            this.tone(130, 70, 0.05, "triangle", 0.035);
          }
          break;
        default:
          break;
      }
    }
  }
}
