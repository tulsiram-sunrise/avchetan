import { describe, expect, it } from 'vitest';
import { contextNameOf, MAX_CONTEXT_NAME } from './title-names';

describe('contextNameOf', () => {
  it.each([
    ['Code.exe', 'main.tsx - avchetan - Visual Studio Code', 'avchetan'],
    ['Code.exe', '● main.tsx - client-site - Visual Studio Code', 'client-site'],
    ['Code.exe', 'main.tsx — avchetan (Workspace) — Visual Studio Code', 'avchetan (Workspace)'],
    ['Code.exe', 'api.ts - avchetan [SSH: build-box] - Visual Studio Code', 'avchetan'],
    ['Code - Insiders.exe', 'a.ts - avchetan - Visual Studio Code - Insiders', 'avchetan'],
    ['Cursor.exe', 'a.ts - avchetan - Cursor', 'avchetan'],
    ['VSCodium.exe', 'a.ts - avchetan - VSCodium', 'avchetan'],
    ['devenv.exe', 'Avchetan - Microsoft Visual Studio', 'Avchetan'],
    ['devenv.exe', 'Avchetan (Running) - Microsoft Visual Studio Preview', 'Avchetan'],
    ['idea64.exe', 'avchetan – Main.kt', 'avchetan'],
    ['studio64.exe', 'avchetan-android [app] – MainActivity.kt', 'avchetan-android'],
    ['Figma.exe', 'Homepage redesign – Figma', 'Homepage redesign'],
    ['Photoshop.exe', 'Adobe Photoshop 2025 - poster.psd @ 50% (RGB/8)', 'poster'],
    ['blender.exe', 'Blender [C:\\work\\scene.blend]', 'scene'],
    ['blender.exe', '*scene.blend - Blender 4.2', 'scene'],
  ])('%s: "%s" → %s', (app, title, name) => {
    expect(contextNameOf(app, title)).toBe(name);
  });

  it.each([
    // A title that can't say which folder: nothing rather than a guess.
    ['Code.exe', 'Welcome - Visual Studio Code'],
    ['Code.exe', 'Visual Studio Code'],
    ['idea64.exe', 'Welcome to IntelliJ IDEA'],
    ['idea64.exe', 'IntelliJ IDEA'],
    ['Figma.exe', 'Figma'],
    ['Photoshop.exe', 'Adobe Photoshop 2025'],
    ['blender.exe', 'Blender'],
    ['devenv.exe', 'Start Window'],
    // Never documents, pages or other apps.
    ['WINWORD.EXE', 'Quarterly report.docx - Word'],
    ['chrome.exe', 'PR #176 · avchetan · GitHub - Google Chrome'],
    ['WindowsTerminal.exe', 'C:\\work\\avchetan'],
  ])('%s: "%s" → no name', (app, title) => {
    expect(contextNameOf(app, title)).toBeNull();
  });

  it('ignores the case of the file name, and keeps at most 60 characters', () => {
    const long = 'x'.repeat(80);
    expect(contextNameOf('CODE.EXE', `a.ts - ${long} - Visual Studio Code`)).toBe(
      'x'.repeat(MAX_CONTEXT_NAME),
    );
  });
});
