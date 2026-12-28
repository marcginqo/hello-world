import { StringDecoder } from 'node:string_decoder';
import yauzl from 'yauzl';

export function parseLine(line: string): string[] {
  if (!line.includes('"')) return line.split(',');
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (line[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(cell);
      cell = '';
    } else cell += c;
  }
  out.push(cell);
  return out;
}

export type Row = (column: string) => string;

/**
 * Streams the named CSV files out of a GTFS zip, one row at a time, so the
 * 180 MB stop_times.txt never has to fit in memory. Missing files are skipped.
 */
export async function readZipTables(
  zipPath: string,
  tables: Record<string, (row: Row) => void>,
): Promise<void> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(zipPath, { lazyEntries: true, autoClose: false }, (err, z) =>
      err ? reject(err) : resolve(z),
    ),
  );
  try {
    const entries = new Map<string, yauzl.Entry>();
    await new Promise<void>((resolve, reject) => {
      zip.on('entry', (e: yauzl.Entry) => {
        entries.set(e.fileName, e);
        zip.readEntry();
      });
      zip.on('end', resolve);
      zip.on('error', reject);
      zip.readEntry();
    });
    // In the order given, so later tables can filter on earlier ones.
    for (const [name, onRow] of Object.entries(tables)) {
      const entry = entries.get(name);
      if (entry) await readEntry(zip, entry, onRow);
    }
  } finally {
    zip.close();
  }
}

async function readEntry(zip: yauzl.ZipFile, entry: yauzl.Entry, onRow: (row: Row) => void) {
  const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) =>
    zip.openReadStream(entry, (err, s) => (err ? reject(err) : resolve(s))),
  );
  const decoder = new StringDecoder('utf8');
  let columns: Map<string, number> | null = null;
  let rest = '';
  const handle = (raw: string) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!line) return;
    if (!columns) {
      columns = new Map(parseLine(line.replace(/^\uFEFF/, '')).map((c, i) => [c.trim(), i]));
      return;
    }
    const cells = parseLine(line);
    const index = columns;
    onRow((column) => cells[index.get(column) ?? -1] ?? '');
  };
  for await (const chunk of stream) {
    const lines = (rest + decoder.write(chunk as Buffer)).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) handle(line);
  }
  handle(rest + decoder.end());
}
