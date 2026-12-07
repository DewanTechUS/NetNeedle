// The NetNeedle web app talks to this plugin through window.Capacitor (see web/monitor.js),
// so this entry point only exists for tooling that expects one.
//
// Methods (all return Promises):
//   getCounters()          → { rx, tx, mobileRx, mobileTx, t }   bytes since the device started; t in ms
//   startStatusBarMeter()  → { enabled }   Android only: live speed in the status bar
//   stopStatusBarMeter()   → { enabled }
//   getStatusBarMeter()    → { enabled, supported }
export const pluginName = 'NetMonitor';
