/** Some browsers still report the old name for India's timezone. */
const normalise = (zone: string) => (zone === "Asia/Calcutta" ? "Asia/Kolkata" : zone);

export const browserTimezone = () =>
  normalise(Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata");

/** Every timezone the browser knows, always including the one already chosen. */
export const timezoneOptions = (current: string) =>
  [...new Set([...Intl.supportedValuesOf("timeZone").map(normalise), current])].sort();
