const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const file = path.resolve(__dirname, '../../patches/code/0058-system-notification-command.patch');
const code = readFileSync(file, 'utf8').split('\n').filter(line => /^\+(?!\+|import )/.test(line)).map(line => line.slice(1)).join('\n');

function fixture() {
  const commands = new Map();
  const pending = [];
  const host = {
    showToast(options, token) {
      return new Promise((resolve, reject) => {
        pending.push({ options, token, resolve, reject });
        token.onCancellationRequested(() => resolve({ supported: true, clicked: false }));
      });
    },
  };
  class CancellationTokenSource {
    token = {
      isCancellationRequested: false,
      onCancellationRequested: listener => { this.listener = listener; },
    };
    cancel() {
      this.token.isCancellationRequested = true;
      this.listener();
    }
    dispose() { this.token.disposed = true; }
  }
  vm.runInNewContext(stripTypeScriptTypes(code), {
    IHostService: host,
    CommandsRegistry: { registerCommand: (name, handler) => commands.set(name, handler) },
    CancellationToken: { None: { onCancellationRequested() {} } },
    CancellationTokenSource,
  });
  const call = (name, ...args) => commands.get('arara.window.' + name)({ get: service => service }, ...args);
  return {
    show: id => call('showSystemNotification', 'Title', 'Body', id),
    close: id => call('closeSystemNotification', id),
    pending,
  };
}

test('cancels only the selected toast, once, without affecting unnamed toasts', { timeout: 1500 }, async () => {
  const { show, close, pending } = fixture();
  const first = show('first');
  const next = show('next');
  const untracked = show();
  assert.equal(pending.length, 3);
  assert.equal(close('unknown'), false);
  assert.equal(close('first'), true);
  assert.equal(close('first'), false);
  assert.equal((await first).clicked, false);
  assert.equal(pending[0].token.disposed, true);
  assert.equal(pending[1].token.isCancellationRequested, false);
  pending[1].resolve({ supported: true, clicked: true });
  pending[2].resolve({ supported: true, clicked: true });
  assert.equal((await next).clicked, true);
  assert.equal((await untracked).clicked, true);
  assert.equal(close('next'), false);
});

test('rejects invalid or duplicate handles and releases a failed toast', { timeout: 1500 }, async () => {
  const { show, close, pending } = fixture();
  const first = show('id');
  assert.equal(pending.length, 1);
  for (const id of [null, 1, '', ' ', 'x'.repeat(129), 'id']) {
    assert.equal((await show(id)).supported, false);
  }
  assert.equal(pending.length, 1);
  pending[0].reject(new Error('unavailable'));
  await assert.rejects(first, /unavailable/);
  assert.equal(close('id'), false);
  assert.equal(pending[0].token.disposed, true);
  const replacement = show('id');
  assert.equal(close('id'), true);
  await replacement;
});
