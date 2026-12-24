// The calls the app's live view makes on a page (ready-fill/live.mjs, written for the hidden Chrome), which the page browser passes to its own debugger, and the events it sends back.
// Invariant: a call not listed here is refused (process.js cdp); the list grows only with a call live.mjs makes. Never Target.*, Browser.*, Storage.* or Network.* other than reading this page's cookies for the hand-off.
export const LIVE_CALLS = new Set(['Runtime.enable', 'Runtime.evaluate', 'Runtime.callFunctionOn', 'Page.enable', 'Page.getFrameTree', 'Page.createIsolatedWorld', 'Page.getLayoutMetrics',
  'Page.addScriptToEvaluateOnNewDocument', 'Page.setInterceptFileChooserDialog', 'Page.startScreencast', 'Page.stopScreencast', 'Page.screencastFrameAck', 'Page.captureScreenshot',
  'DOM.enable', 'DOM.getBoxModel', 'DOM.getFrameOwner', 'DOM.getNodeForLocation', 'DOM.resolveNode', 'DOM.setFileInputFiles', 'Input.dispatchMouseEvent', 'Input.dispatchKeyEvent', 'Input.insertText',
  'Network.getCookies']);
export const LIVE_EVENTS = new Set(['Page.screencastFrame', 'Page.fileChooserOpened', 'Runtime.executionContextCreated']);
