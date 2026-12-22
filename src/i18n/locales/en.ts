export const en = {
  'actions.insertToken': 'Insert {token}',
  'actions.addImport': 'Add yobu "{module}";',
  'actions.organizeImports': 'Organize Imports',
  'autoImport.statusTsundere': 'Hmph, fixed it for you: +{added} / -{removed} yobu',
  'commands.invalidOptions': 'Invalid Mio {command} options. Check the recording, target, or build settings.',
  'status.name': 'Mio CLI and Language Server',
  'status.starting': 'Mio: Starting…',
  'status.ready': 'Mio: Ready',
  'status.disabled': 'Mio: LSP Disabled',
  'status.failed': 'Mio: LSP Failed',
  'status.stopped': 'Mio: LSP Stopped',
  'status.missing': 'Mio: CLI Missing',
  'status.invalid': 'Mio: CLI Path Invalid',
  'status.restart': 'Restart Language Server',
  'status.configure': 'Configure CLI Path or Use PATH',
  'status.install': 'Install or Update CLI',
  'install.unsupported': 'There is no managed Mio CLI installation for this extension host.',
  'install.fetching': 'Looking up Mio releases on GitHub',
  'install.noReleases': 'No verifiable Mio Full releases found for {target}.',
  'install.pickRelease': 'Select the Mio version to set in your user settings',
  'install.installing': 'Installing Mio {version}',
  'install.badChecksum': 'SHA-256 verification failed for {asset}.',
  'install.badVersion': 'The installed executable did not report Mio {version}.',
  'install.success': 'Mio {version} installed and selected.',
  'install.overridden': 'Mio {version} installed. Your workspace still selects its own CLI path.',
  'install.invalidUrl': 'Unexpected GitHub download address.',
  'install.downloadFailed': 'GitHub download failed (HTTP {status}).',
  'install.tooLarge': 'The GitHub download exceeds the size limit.',
  'project.selectFolder': 'Use This Folder',
  'project.needsFileFolder': 'Choose a folder on the extension host filesystem.',
  'project.pickTemplate': 'Select a Mio project template',
  'project.hello': 'Hello World',
  'project.function': 'Function Example',
  'project.fileExists': 'The project file already exists at {file}.',
  'trace.view': 'Inspect Trace',
  'trace.generated': 'Mio recorded a trace at {file}.',
  'trace.buildRecorded': 'The executable will write a trace to {file} when it runs.',
  'trace.running': 'Running mio {command}',

  // Common
  'common.openOutput': 'Open Output',
  'common.openSettings': 'Open Settings',
  'common.unknown': 'unknown',

  // Extension lifecycle
  'extension.activated': 'Mio — Programming Language Tools activated.',
  'extension.commandFailed': 'Mio command failed: {message}',

  // CLI resolver & service
  'cli.configuredNotExist':
    'Configured Mio CLI does not exist: {path}. Update mio.executablePath.',
  'cli.windowsBatchNotSupported':
    'Mio — Programming Language Tools only launches native executables. Configure the underlying mio.exe instead of a .cmd or .bat launcher.',
  'cli.configuredNotExecutable':
    'Mio CLI is not executable: {path}. Run chmod +x or update mio.executablePath.',
  'cli.pathNotExecutable':
    'Mio CLI was found but is not executable: {path}.',
  'cli.notFound':
    'Mio CLI was not found. Install Mio, add mio/mio.exe to PATH, or set mio.executablePath in Settings.',
  'cli.installGuide': 'Installation Guide',

  // Commands
  'commands.openMioFileFirst': 'Open a .mio file first.',
  'commands.activeNotMioFile': 'The active editor is not a Mio file.',
  'commands.saveBeforeCheck':
    'Save this file as a .mio file before running Mio check.',
  'commands.saveBeforeCommand':
    'Save this file as a .mio file before running a Mio command.',
  'commands.saveFailed': 'Failed to save {path}.',
  'commands.run.progressTitle': 'Mio: Run Current File',
  'commands.run.cancelled': 'Mio run cancelled.',
  'commands.run.succeeded': 'Mio run finished successfully.',
  'commands.run.failed': 'Mio run failed with exit code {code}.',
  'commands.build.createDirFailed':
    'Unable to create Mio output directory "{dir}": {message}',
  'commands.build.progressTitle': 'Mio: Build Current File',
  'commands.build.cancelled': 'Mio build cancelled.',
  'commands.build.succeeded': 'Mio build succeeded: {path}',
  'commands.build.revealOutput': 'Reveal Output',
  'commands.build.failed': 'Mio build failed with exit code {code}.',
  'commands.version.failed': 'Unable to read the Mio compiler version.',

  // Diagnostics
  'diagnostics.providedByLsp':
    'Mio diagnostics are provided by the Mio language server.',
  'diagnostics.passed': 'Mio check passed.',
  'diagnostics.foundProblems': 'Mio check found {count} problem(s).',
  'diagnostics.checkFailed': 'Mio check failed.',
  'diagnostics.unableToRun': 'Unable to run Mio.',

  // Formatter
  'formatter.emptyOutput':
    'Mio returned empty output for a non-empty document.',
  'formatter.checkProgressTitle': 'Checking Mio formatting',
  'formatter.upToDate': 'Mio formatting is up to date.',
  'formatter.needsFormatting': 'This Mio document needs formatting.',
  'formatter.cliUnavailable':
    '{message} Install a Mio release with fmt support or set mio.format.executable.',
  'formatter.versionTimeout':
    'Mio version check timed out after {timeoutMs} ms.',
  'formatter.versionFailed':
    'Could not determine the Mio CLI version. {stderr}',
  'formatter.timeout': 'Mio fmt timed out after {timeoutMs} ms.',
  'formatter.outputLimit': 'Mio fmt exceeded the output size limit.',
  'formatter.exitedWithError':
    'Mio fmt exited with {code} ({version}): {stderr}. Use a Mio CLI with fmt support.',
  'formatter.noDiagnostics': 'no diagnostics',
  'formatter.failed': 'Mio formatting failed: {message}',

  // Completion
  'completion.importPathDetail':
    'Mio local import path (v2.1.2 catalog / workspace)',
  'completion.smartSnippetDetail': 'Mio smart snippet',

  // Testing
  'testing.runProfile': 'Run',
  'testing.timedOut': 'mio test timed out.',
  'testing.noOutput': 'mio test produced no output.',
  'testing.compilationFailed': 'Compilation failed: {error}',
  'testing.testFailed': 'Test failed.',
} as const;
