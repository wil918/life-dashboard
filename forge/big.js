// Big numbers for Forge: scrap and costs grow past 1e308, where plain numbers stop.
// A Big is a mantissa in [1, 10) and a whole exponent: m × 10^e. Only what the game
// needs: add, sub, mul, div, pow, compare, log10. Saved as a string ("1.234e567").
const pow10 = (k) => Math.pow(10, k);
export class Big {
  constructor(m = 0, e = 0) { this.m = m; this.e = e; this.norm(); }
  norm() {
    if (!this.m || !isFinite(this.m)) { if (this.m === Infinity) { this.m = 9.99; this.e = 9e15; } else if (!this.m || isNaN(this.m)) { this.m = 0; this.e = 0; } return this; }
    const k = Math.floor(Math.log10(Math.abs(this.m)));
    if (k) { this.m /= pow10(k); this.e += k; }
    if (Math.abs(this.m) >= 10) { this.m /= 10; this.e += 1; } // rounding at the edge
    return this;
  }
  static of(x) {
    if (x instanceof Big) return x;
    if (x && typeof x === "object" && "m" in x) return new Big(+x.m, +x.e);
    if (typeof x === "string") { const i = x.search(/e/i); return i < 0 ? new Big(+x, 0) : new Big(+x.slice(0, i), +x.slice(i + 1)); }
    return new Big(+x || 0, 0);
  }
  static fromLog(l) { if (l === -Infinity || isNaN(l)) return new Big(0, 0); const e = Math.floor(l); return new Big(pow10(l - e), e); }
  get zero() { return this.m === 0; }
  log10() { return this.m > 0 ? Math.log10(this.m) + this.e : -Infinity; }
  toNumber() { return this.m * pow10(this.e); } // Infinity past 1e308
  add(b) {
    b = Big.of(b);
    if (!b.m) return this; if (!this.m) return b;
    const [hi, lo] = this.e >= b.e ? [this, b] : [b, this], d = hi.e - lo.e;
    return d > 17 ? hi : new Big(hi.m + lo.m * pow10(-d), hi.e);
  }
  sub(b) { b = Big.of(b); return this.add(new Big(-b.m, b.e)); }
  mul(b) { b = Big.of(b); return new Big(this.m * b.m, this.e + b.e); }
  div(b) { b = Big.of(b); return new Big(this.m / b.m, this.e - b.e); }
  pow(k) { return this.m > 0 ? Big.fromLog(this.log10() * k) : new Big(0, 0); }
  cmp(b) {
    b = Big.of(b);
    const sa = Math.sign(this.m), sb = Math.sign(b.m);
    if (sa !== sb) return sa > sb ? 1 : -1;
    if (!sa) return 0;
    if (this.e !== b.e) return (this.e > b.e ? 1 : -1) * sa;
    return this.m === b.m ? 0 : this.m > b.m ? 1 : -1;
  }
  gte(b) { return this.cmp(b) >= 0; } gt(b) { return this.cmp(b) > 0; }
  lt(b) { return this.cmp(b) < 0; } lte(b) { return this.cmp(b) <= 0; }
  ceil() { return this.e < 15 ? Big.of(Math.ceil(this.toNumber())) : this; }
  floor() { return this.e < 15 ? Big.of(Math.floor(this.toNumber())) : this; }
  max(b) { return this.gte(b) ? this : Big.of(b); }
  toString() { return this.e < 21 ? String(this.toNumber()) : `${this.m}e${this.e}`; }
  toJSON() { return this.toString(); }
}
export const big = (x) => Big.of(x);
