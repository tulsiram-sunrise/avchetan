import { describe, expect, it } from 'vitest';
import { folderName } from './folder-name';

const TREE = 'content://com.android.externalstorage.documents/tree/';

describe('folderName', () => {
  it('shows the picked folder without the storage prefix', () => {
    expect(folderName(`${TREE}primary%3ADocuments%2FAvchetan`)).toBe('Documents/Avchetan');
    expect(folderName(`${TREE}1A2B-3C4D%3ABackups`)).toBe('Backups');
  });

  it('keeps a storage root and anything it can’t read as they are', () => {
    expect(folderName(`${TREE}primary%3A`)).toBe('primary:');
    expect(folderName(`${TREE}bad%E0%A4`)).toBe('bad%E0%A4');
    expect(folderName('file:///somewhere')).toBe('file:///somewhere');
  });
});
