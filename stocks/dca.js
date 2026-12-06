// Average-down (dollar-cost averaging) maths for a holding that's under water.
// Pure functions; used by app.js and tested by test_dca.js (node).
(function (root) {
  // How many more shares, bought at `buyAt`, bring the average cost down to `target`?
  // qty*avg + n*buyAt = (qty + n)*target  =>  n = qty*(avg - target) / (target - buyAt)
  function sharesToReach({ qty, avg, buyAt, target }) {
    if (!(qty > 0) || !(avg > 0) || !(buyAt > 0) || !(target > 0)) return { kind: "invalid" };
    if (target >= avg) return { kind: "already" };      // even at that price with no more buying
    if (target <= buyAt) return { kind: "impossible" }; // the average can't drop to (or below) what you pay
    const exact = (qty * (avg - target)) / (target - buyAt);
    const shares = Math.ceil(exact - 1e-9);
    return { kind: "ok", exact, shares, spend: shares * buyAt, newAvg: (qty * avg + shares * buyAt) / (qty + shares) };
  }
  // What does buying `extra` shares at `buyAt` do to the average?
  function afterBuying({ qty, avg, buyAt, extra }) {
    if (!(qty > 0) || !(avg > 0) || !(buyAt > 0) || !(extra >= 0)) return null;
    return { newAvg: (qty * avg + extra * buyAt) / (qty + extra), spend: extra * buyAt };
  }
  const api = { sharesToReach, afterBuying };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DCA = api;
})(this);
