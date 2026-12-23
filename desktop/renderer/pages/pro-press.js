// The "Get Pro" press for a module that must not import the upgrade dialog (it would close an import cycle): pages/pro-upgrade-dialog.js binds openProGate here as it loads.
let gate = () => {};
/** Takes the function a Get Pro press runs; pages/pro-upgrade-dialog.js binds it as it loads. */
export const bindProPress = run => { gate = run; };
/** Runs the bound press (the upgrade dialog, or Settings -> Plan); does nothing before one is bound. */
export const pressGetPro = () => gate();
