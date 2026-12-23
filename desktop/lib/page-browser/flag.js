// The words the app starts its page browser with (lib/page-browser/index.js), read by start.js before anything of the app is loaded.
export const FLAG = '--jobadabra-page-browser', FOLDER = '--page-folder=';
/** Pure: whether this process is a page browser, not the app. */
export const isPageBrowser = (argv = process.argv) => argv.includes(FLAG);
/** Pure: the page browser's own folder, '' when none was named. */
export const folderOf = (argv = process.argv) => (argv.find(arg => arg.startsWith(FOLDER)) || '').slice(FOLDER.length);
