// Preloaded (node --import) into the baseline's tools while a fixture is built: the clock reads
// $ARK_PARITY_NOW, so the fixture's events and commits are dated in the past and can never be
// mistaken for what a case's run makes up.
const now = Date.parse(process.env.ARK_PARITY_NOW ?? "");
if (!Number.isNaN(now)) {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...args) {
      if (args.length === 0) super(now);
      else super(...args);
    }
    static now() {
      return now;
    }
  };
}
