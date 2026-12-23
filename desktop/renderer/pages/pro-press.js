// The "Get Pro" press for a module that must not import the upgrade dialog (it would close an import cycle): pages/pro-upgrade-dialog.js binds openProGate here as it loads.
let gate = () => {};
export const bindProPress = run => { gate = run; };
export const pressGetPro = () => gate();
