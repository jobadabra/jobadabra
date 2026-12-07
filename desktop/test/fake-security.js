// A fake macOS `security` tool for desktop tests (never the real one): keeps items in memory and reads `security -i` commands from stdin,
// split as its own parser splits them (double quotes, backslash escapes). `calls` holds every start: {cmd, args, input}.
const words = line => [...line.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map(match => (match[1] !== undefined ? match[1].replace(/\\(.)/g, '$1') : match[2]));

/** {items, calls, exec}: `exec(cmd, args, options)` stands in for execFileSync. `keeps: false` drops every add (a save the Keychain refused). */
export function fakeSecurity({keeps = true} = {}) {
  const items = {}, calls = [];
  const exec = (cmd, args, options = {}) => {
    calls.push({cmd, args, input: options.input});
    const commands = args[0] === '-i' ? String(options.input || '').split('\n').filter(Boolean).map(words) : [args];
    let out = '';
    for (const command of commands) {
      const named = flag => (command.includes(flag) ? command[command.indexOf(flag) + 1] : undefined);
      const service = named('-s'), account = named('-a');
      if (command[0] === 'add-generic-password' && keeps) items[`${service}|${account}`] = named('-w');
      if (command[0] === 'find-generic-password') {
        const key = Object.keys(items).find(found => found === `${service}|${account}` || (account === undefined && found.startsWith(`${service}|`)));
        if (!key) throw Object.assign(new Error('The specified item could not be found in the keychain.'), {status: 44});
        out = `${items[key]}\n`;
      }
    }
    return out;
  };
  return {items, calls, exec};
}
