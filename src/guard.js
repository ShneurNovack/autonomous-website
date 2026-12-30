import { parse } from 'acorn';
import { full } from 'acorn-walk';
const OPT = { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true };
const LOOPS = new Set(['ForStatement', 'WhileStatement', 'DoWhileStatement', 'ForInStatement', 'ForOfStatement']);

/** Returns an error message if the code does not parse, otherwise null. */
export function syntaxError(code) { try { parse(code, OPT); return null; } catch (e) { return e.message; } }

/** Adds a __tick() call to every loop so a runaway loop throws instead of freezing the visitor's tab. */
export function guard(code) {
  let ast; try { ast = parse(code, OPT); } catch { return code; }
  const add = [];
  full(ast, n => {
    if (!LOOPS.has(n.type)) return;
    if (n.body.type === 'BlockStatement') add.push([n.body.start + 1, '__tick();']);
    else add.push([n.body.start, '{__tick();'], [n.body.end, '}']);
  });
  // Later positions first. At the same spot, closing braces go before opening ones.
  add.sort((a, b) => b[0] - a[0]);
  for (const [at, s] of add) code = code.slice(0, at) + s + code.slice(at);
  return code;
}
export const wire = list => list.map(p => p.kind === 'js' ? { ...p, code: guard(p.code) } : p);
