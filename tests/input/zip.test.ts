import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, makeZip } from '../../src/input/camera/zip';

describe('zip export', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes a file that unzip can read back', () => {
    const zip = makeZip([
      { name: 'labels.json', data: new TextEncoder().encode('{"a":1}') },
      { name: 'photos/p1.jpg', data: new Uint8Array([255, 216, 255, 217]) },
    ]);
    const dir = mkdtempSync(join(tmpdir(), 'zip-'));
    const file = join(dir, 'x.zip');
    writeFileSync(file, zip);
    const listing = execFileSync('python3', ['-c', `import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print(z.read('labels.json').decode())`, file]).toString();
    expect(listing).toContain('None');
    expect(listing).toContain('{"a":1}');
  });
});
