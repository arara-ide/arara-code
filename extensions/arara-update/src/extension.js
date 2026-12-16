'use strict';

const vscode = require('vscode');
const { registerUpdate } = require('./register');
const { registerLinuxRestart } = require('./linux-restart');
const { registerCompanion } = require('./companion-register');
const { registerRsInvite } = require('./rs-invite');

function activate(context) {
  registerUpdate(context, vscode);
  registerLinuxRestart(context, vscode);
  registerCompanion(context, vscode);
  registerRsInvite(context, vscode);
}

function deactivate() {}

module.exports = { activate, deactivate };
