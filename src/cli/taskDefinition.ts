export const taskCommands = ['check', 'run', 'build', 'test'] as const;
export type MioTaskCommand = typeof taskCommands[number];

export function taskArguments(command: unknown, target: unknown): string[] | undefined {
  const verb = taskCommands.find(item => item === command);
  if (!verb || (target !== undefined && (
    typeof target !== 'string' || target.trim() === '' || /^-|[\0\r\n]/u.test(target)
  ))) { return undefined; }
  return [verb, typeof target === 'string' ? target : verb === 'test' ? '.' : 'main.mio'];
}
