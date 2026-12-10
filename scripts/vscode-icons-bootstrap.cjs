function installIconTheme(context, vscode) {
  const archive = vscode.Uri.joinPath(context.extensionUri, 'upstream.vsix');
  return vscode.commands.executeCommand('workbench.extensions.installExtension', archive);
}

exports.activate = context => installIconTheme(context, require('vscode'));
exports.installIconTheme = installIconTheme;
