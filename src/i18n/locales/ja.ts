import type { MessageCatalog } from '../types';

export const ja: MessageCatalog = {
  'actions.insertToken': '{token} を挿入',
  'actions.addImport': 'yobu "{module}"; を追加',
  'actions.organizeImports': 'インポートを整理',
  'autoImport.statusTsundere': 'べ、別にあなたのためじゃないけど整理しといたわよ：+{added} / -{removed} yobu',
  'commands.invalidOptions': 'Mio {command} のオプションが無効です。記録、ターゲット、ビルド設定を確認してください。',
  'status.name': 'Mio CLI と言語サーバー',
  'status.starting': 'Mio: 起動中…',
  'status.ready': 'Mio: 準備完了',
  'status.disabled': 'Mio: LSP 無効',
  'status.failed': 'Mio: LSP エラー',
  'status.stopped': 'Mio: LSP 停止中',
  'status.missing': 'Mio: CLI が見つかりません',
  'status.invalid': 'Mio: CLI パスが無効',
  'status.restart': '言語サーバーを再起動',
  'status.configure': 'CLI パスを設定、または PATH を使用',
  'status.install': 'CLI をインストールまたは更新',
  'install.unsupported': 'この拡張機能ホストでは Mio CLI の管理インストールを利用できません。',
  'install.fetching': 'GitHub で Mio リリースを検索しています',
  'install.noReleases': '{target} 用の検証可能な Mio Full リリースがありません。',
  'install.pickRelease': 'ユーザー設定で使用する Mio バージョンを選択',
  'install.installing': 'Mio {version} をインストールしています',
  'install.badChecksum': '{asset} の SHA-256 検証に失敗しました。',
  'install.badVersion': 'インストールした実行ファイルが Mio {version} を報告しませんでした。',
  'install.success': 'Mio {version} をインストールして選択しました。',
  'install.overridden': 'Mio {version} をインストールしました。ワークスペースでは独自の CLI パスが引き続き使用されます。',
  'install.invalidUrl': 'GitHub のダウンロード先が想定外です。',
  'install.downloadFailed': 'GitHub からのダウンロードに失敗しました (HTTP {status})。',
  'install.tooLarge': 'GitHub のダウンロードがサイズ上限を超えています。',
  'project.selectFolder': 'このフォルダーを使用',
  'project.needsFileFolder': '拡張機能ホストのファイルシステム上のフォルダーを選択してください。',
  'project.pickTemplate': 'Mio プロジェクトテンプレートを選択',
  'project.hello': 'Hello World',
  'project.function': '関数の例',
  'project.fileExists': '{file} にプロジェクトファイルが既に存在します。',
  'trace.view': 'トレースを調べる',
  'trace.generated': 'Mio のトレースを {file} に記録しました。',
  'trace.buildRecorded': '実行ファイルを起動すると、トレースが {file} に書き込まれます。',
  'trace.running': 'mio {command} を実行しています',

  // Common
  'common.openOutput': '出力を開く',
  'common.openSettings': '設定を開く',
  'common.unknown': '不明',

  // Extension lifecycle
  'extension.activated': 'Mio — Programming Language Tools が有効になりました。',
  'extension.commandFailed': 'Mio コマンドの実行に失敗しました: {message}',

  // CLI resolver & service
  'cli.configuredNotExist':
    '設定された Mio CLI が存在しません: {path}。mio.executablePath を更新してください。',
  'cli.windowsBatchNotSupported':
    'Mio — Programming Language Tools はネイティブ実行ファイルのみを起動します。.cmd や .bat ランチャーではなく、元の mio.exe を設定してください。',
  'cli.configuredNotExecutable':
    'Mio CLI に実行権限がありません: {path}。chmod +x を実行するか、mio.executablePath を更新してください。',
  'cli.pathNotExecutable':
    'Mio CLI は見つかりましたが実行できません: {path}。',
  'cli.notFound':
    'Mio CLI が見つかりませんでした。Mio をインストールするか、mio/mio.exe を PATH に追加するか、設定で mio.executablePath を指定してください。',
  'cli.installGuide': 'インストールガイド',

  // Commands
  'commands.openMioFileFirst': '先に .mio ファイルを開いてください。',
  'commands.activeNotMioFile':
    'アクティブなエディターは Mio ファイルではありません。',
  'commands.saveBeforeCheck':
    'Mio check を実行する前に、このファイルを .mio ファイルとして保存してください。',
  'commands.saveBeforeCommand':
    'Mio コマンドを実行する前に、このファイルを .mio ファイルとして保存してください。',
  'commands.saveFailed': '{path} の保存に失敗しました。',
  'commands.run.progressTitle': 'Mio: 現在のファイルを実行',
  'commands.run.cancelled': 'Mio の実行がキャンセルされました。',
  'commands.run.succeeded': 'Mio の実行が正常に完了しました。',
  'commands.run.failed':
    'Mio の実行が終了コード {code} で失敗しました。',
  'commands.build.createDirFailed':
    'Mio 出力ディレクトリ "{dir}" を作成できませんでした: {message}',
  'commands.build.progressTitle': 'Mio: 現在のファイルをビルド',
  'commands.build.cancelled': 'Mio のビルドがキャンセルされました。',
  'commands.build.succeeded': 'Mio のビルドが成功しました: {path}',
  'commands.build.revealOutput': 'ファイルを表示',
  'commands.build.failed':
    'Mio のビルドが終了コード {code} で失敗しました。',
  'commands.version.failed':
    'Mio コンパイラのバージョンを読み取れませんでした。',

  // Diagnostics
  'diagnostics.providedByLsp':
    'Mio の診断は Mio 言語サーバーによって提供されています。',
  'diagnostics.passed': 'Mio check に合格しました。',
  'diagnostics.foundProblems': 'Mio check で {count} 件の問題が見つかりました。',
  'diagnostics.checkFailed': 'Mio check に失敗しました。',
  'diagnostics.unableToRun': 'Mio を実行できませんでした。',

  // Formatter
  'formatter.emptyOutput':
    '空でないドキュメントに対して Mio が空の出力を返しました。',
  'formatter.checkProgressTitle': 'Mio のフォーマットを確認中',
  'formatter.upToDate': 'Mio のフォーマットは最新です。',
  'formatter.needsFormatting': 'この Mio ドキュメントはフォーマットが必要です。',
  'formatter.cliUnavailable':
    '{message} fmt 対応の Mio リリースをインストールするか、mio.format.executable を設定してください。',
  'formatter.versionTimeout':
    'Mio バージョン確認が {timeoutMs} ms でタイムアウトしました。',
  'formatter.versionFailed':
    'Mio CLI のバージョンを特定できませんでした。{stderr}',
  'formatter.timeout': 'Mio fmt が {timeoutMs} ms でタイムアウトしました。',
  'formatter.outputLimit': 'Mio fmt が出力サイズ制限を超えました。',
  'formatter.exitedWithError':
    'Mio fmt が {code} ({version}) で終了しました: {stderr}。fmt 対応の Mio CLI を使用してください。',
  'formatter.noDiagnostics': '診断情報なし',
  'formatter.failed': 'Mio のフォーマットに失敗しました: {message}',

  // Completion
  'completion.importPathDetail':
    'Mio ローカルインポートパス (v2.1.2 カタログ / ワークスペース)',
  'completion.smartSnippetDetail': 'Mio スマートスニペット',

  // Testing
  'testing.runProfile': '実行',
  'testing.timedOut': 'mio test がタイムアウトしました。',
  'testing.noOutput': 'mio test から出力がありませんでした。',
  'testing.compilationFailed': 'コンパイルに失敗しました: {error}',
  'testing.testFailed': 'テストに失敗しました。',
};
