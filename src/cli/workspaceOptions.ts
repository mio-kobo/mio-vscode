import type { Uri } from 'vscode';
import * as vscode from 'vscode';
import { findBunkoRoot } from '../util/paths';
import { localeArguments } from './commandOptions';

export function cliLocaleArguments(uri?: Uri): string[] {
  return localeArguments(vscode.env.language, vscode.workspace.getConfiguration('mio', uri).get<string>('cliLanguage'));
}

export async function cliBunkoEnvironment(source: string): Promise<{ MIO_BUNKO: string } | undefined> {
  const root = await findBunkoRoot(source);
  return root ? { MIO_BUNKO: root } : undefined;
}
