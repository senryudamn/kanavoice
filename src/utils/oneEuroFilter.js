class LowPassFilter {
  constructor(alpha = 1.0) {
    this.alpha = alpha;
    this.y = 0;
    this.s = 0;
    this.initialized = false;
  }

  setAlpha(alpha) {
    this.alpha = Math.min(Math.max(alpha, 0.0001), 1.0);
  }

  filter(value, alpha) {
    if (alpha !== undefined) this.setAlpha(alpha);
    let result;
    if (this.initialized) {
      result = this.alpha * value + (1.0 - this.alpha) * this.s;
    } else {
      result = value;
      this.initialized = true;
    }
    this.y = value;
    this.s = result;
    return result;
  }

  hasLastRawValue() {
    return this.initialized;
  }

  lastRawValue() {
    return this.y;
  }

  reset() {
    this.initialized = false;
  }
}

export class OneEuroFilter {
  // minCutoff: makin kecil makin stabil saat diam (tapi sedikit lebih lambat)
  // beta: makin besar makin responsif saat jari bergerak cepat
  constructor(minCutoff = 1.5, beta = 3.0, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xFilter = new LowPassFilter();
    this.dxFilter = new LowPassFilter();
    this.lastTime = null;
  }

  computeAlpha(cutoff, dt) {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }

  filter(value, timestampMs) {
    if (this.lastTime === null) {
      this.lastTime = timestampMs;
      return this.xFilter.filter(value, 1.0);
    }

    const dt = Math.max((timestampMs - this.lastTime) / 1000, 1 / 240);
    this.lastTime = timestampMs;

    const dValue = this.xFilter.hasLastRawValue()
      ? (value - this.xFilter.lastRawValue()) / dt
      : 0.0;

    const edValue = this.dxFilter.filter(dValue, this.computeAlpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edValue);

    return this.xFilter.filter(value, this.computeAlpha(cutoff, dt));
  }

  reset() {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTime = null;
  }
}