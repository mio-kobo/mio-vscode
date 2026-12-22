import type { MessageCatalog } from '../types';

export const zhCn: MessageCatalog = {
  'actions.insertToken': '插入 {token}',
  'actions.addImport': '添加 yobu "{module}";',
  'actions.organizeImports': '组织导入',
  'autoImport.statusTsundere': '哼，顺手帮你整理好了：新增 {added} / 清理 {removed} 个 yobu',
  'commands.invalidOptions': 'Mio {command} 选项无效。请检查录制、目标或构建设置。',
  'status.name': 'Mio CLI 和语言服务器',
  'status.starting': 'Mio：正在启动…',
  'status.ready': 'Mio：就绪',
  'status.disabled': 'Mio：LSP 已禁用',
  'status.failed': 'Mio：LSP 启动失败',
  'status.stopped': 'Mio：LSP 已停止',
  'status.missing': 'Mio：未找到 CLI',
  'status.invalid': 'Mio：CLI 路径无效',
  'status.restart': '重启语言服务器',
  'status.configure': '配置 CLI 路径或使用 PATH',
  'status.install': '安装或更新 CLI',
  'install.unsupported': '当前扩展宿主不支持托管安装 Mio CLI。',
  'install.fetching': '正在从 GitHub 查询 Mio 发行版',
  'install.noReleases': '未找到适用于 {target} 且可校验的 Mio Full 发行版。',
  'install.pickRelease': '选择要写入用户设置的 Mio 版本',
  'install.installing': '正在安装 Mio {version}',
  'install.badChecksum': '{asset} 的 SHA-256 校验失败。',
  'install.badVersion': '安装的可执行文件未报告 Mio {version}。',
  'install.success': '已安装并选用 Mio {version}。',
  'install.overridden': '已安装 Mio {version}。当前工作区仍使用自己的 CLI 路径。',
  'install.invalidUrl': 'GitHub 下载地址异常。',
  'install.downloadFailed': 'GitHub 下载失败（HTTP {status}）。',
  'install.tooLarge': 'GitHub 下载内容超过大小上限。',
  'project.selectFolder': '使用此文件夹',
  'project.needsFileFolder': '请选择扩展宿主文件系统中的文件夹。',
  'project.pickTemplate': '选择 Mio 项目模板',
  'project.hello': '你好，世界',
  'project.function': '函数示例',
  'project.fileExists': '项目文件已存在于 {file}。',
  'trace.view': '查看追踪',
  'trace.generated': 'Mio 已将追踪记录写入 {file}。',
  'trace.buildRecorded': '运行生成的可执行文件时，追踪将写入 {file}。',
  'trace.running': '正在运行 mio {command}',

  // Common
  'common.openOutput': '打开输出',
  'common.openSettings': '打开设置',
  'common.unknown': '未知',

  // Extension lifecycle
  'extension.activated': 'Mio — Programming Language Tools 已激活。',
  'extension.commandFailed': 'Mio 命令执行失败：{message}',

  // CLI resolver & service
  'cli.configuredNotExist':
    '配置的 Mio CLI 不存在：{path}。请更新 mio.executablePath。',
  'cli.windowsBatchNotSupported':
    'Mio — Programming Language Tools 仅支持启动原生可执行文件。请配置底层的 mio.exe，而不是 .cmd 或 .bat 启动脚本。',
  'cli.configuredNotExecutable':
    'Mio CLI 不可执行：{path}。请运行 chmod +x 或更新 mio.executablePath。',
  'cli.pathNotExecutable': '已找到 Mio CLI，但它不可执行：{path}。',
  'cli.notFound':
    '未找到 Mio CLI。请安装 Mio、将 mio/mio.exe 添加到 PATH，或在设置中配置 mio.executablePath。',
  'cli.installGuide': '安装指南',

  // Commands
  'commands.openMioFileFirst': '请先打开一个 .mio 文件。',
  'commands.activeNotMioFile': '当前活动编辑器不是 Mio 文件。',
  'commands.saveBeforeCheck': '运行 Mio check 前请先将此文件保存为 .mio 文件。',
  'commands.saveBeforeCommand': '运行 Mio 命令前请先将此文件保存为 .mio 文件。',
  'commands.saveFailed': '保存 {path} 失败。',
  'commands.run.progressTitle': 'Mio：运行当前文件',
  'commands.run.cancelled': '已取消 Mio 运行。',
  'commands.run.succeeded': 'Mio 运行成功完成。',
  'commands.run.failed': 'Mio 运行失败，退出码为 {code}。',
  'commands.build.createDirFailed':
    '无法创建 Mio 输出目录“{dir}”：{message}',
  'commands.build.progressTitle': 'Mio：构建当前文件',
  'commands.build.cancelled': '已取消 Mio 构建。',
  'commands.build.succeeded': 'Mio 构建成功：{path}',
  'commands.build.revealOutput': '在文件管理器中显示',
  'commands.build.failed': 'Mio 构建失败，退出码为 {code}。',
  'commands.version.failed': '无法读取 Mio 编译器版本。',

  // Diagnostics
  'diagnostics.providedByLsp': 'Mio 诊断由 Mio 语言服务器提供。',
  'diagnostics.passed': 'Mio check 检查通过。',
  'diagnostics.foundProblems': 'Mio check 发现 {count} 个问题。',
  'diagnostics.checkFailed': 'Mio check 失败。',
  'diagnostics.unableToRun': '无法运行 Mio。',

  // Formatter
  'formatter.emptyOutput': 'Mio 对非空文档返回了空输出。',
  'formatter.checkProgressTitle': '正在检查 Mio 格式',
  'formatter.upToDate': 'Mio 格式已是最新。',
  'formatter.needsFormatting': '此 Mio 文档需要格式化。',
  'formatter.cliUnavailable':
    '{message} 请安装支持 fmt 的 Mio 发行版，或设置 mio.format.executable。',
  'formatter.versionTimeout': 'Mio 版本检查在 {timeoutMs} 毫秒后超时。',
  'formatter.versionFailed': '无法确定 Mio CLI 版本。{stderr}',
  'formatter.timeout': 'Mio fmt 在 {timeoutMs} 毫秒后超时。',
  'formatter.outputLimit': 'Mio fmt 超出了输出大小限制。',
  'formatter.exitedWithError':
    'Mio fmt 退出，退出码/信号为 {code}（{version}）：{stderr}。请使用支持 fmt 的 Mio CLI。',
  'formatter.noDiagnostics': '无诊断信息',
  'formatter.failed': 'Mio 格式化失败：{message}',

  // Completion
  'completion.importPathDetail': 'Mio 本地导入路径（v2.1.2 目录 / 工作区）',
  'completion.smartSnippetDetail': 'Mio 智能代码片段',

  // Testing
  'testing.runProfile': '运行',
  'testing.timedOut': 'mio test 超时。',
  'testing.noOutput': 'mio test 未产生输出。',
  'testing.compilationFailed': '编译失败：{error}',
  'testing.testFailed': '测试失败。',
};
