import test from 'node:test'; import assert from 'node:assert/strict'; import { mutate } from '../src/mutate.js';
const b = [{ kind: 'css', name: 'a', code: 'x{y:1}' }, { kind: 'html', name: 'h', code: '<p>hi hi</p>' }];
test('put, edit, drop', () => {
  const r = mutate('<thought>T \u2014 u</thought><put kind="js" name="j">\n```js\nlet a=1;\n```\n</put><edit name="a"><find>y:1</find><replace>$&y:2</replace></edit><drop name="h"/><wait seconds="99"/>', b);
  assert.equal(r.thought, 'T, u'); assert.equal(r.wait, 20);
  assert.deepEqual(r.ops, [{ drop: 'h' }, { kind: 'css', name: 'a', code: 'x{$&y:2}' }, { kind: 'js', name: 'j', code: 'let a=1;' }]);
});
test('bad edits and cut off replies are reported, not applied', () => {
  const r = mutate('<edit name="h"><find>hi</find><replace>z</replace></edit><put kind="js" name="j">while(', b);
  assert.equal(r.ops.length, 0); assert.equal(r.problems.length, 2);
});

import { guard } from '../src/guard.js';
test('loops are guarded and still behave', () => {
  let n = 0; const run = (c, t) => new Function('__tick', guard(c))(t);
  assert.equal(run('let s=0;for(let i=0;i<3;i++)for(const x of [1,2])s+=x;let k=0;do k++;while(k<4);out:while(true){break out}return s+k', () => n++), 13);
  assert.ok(n > 9);
  assert.throws(() => run('while(true);', () => { if (++n > 500) throw new Error('stop'); }), /stop/);
});
test('broken js is not saved', () => assert.equal(mutate('<put kind="js" name="j">let = ;</put>', b).ops.length, 0));
