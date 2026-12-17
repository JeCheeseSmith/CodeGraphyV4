import fs from 'node:fs';
import { createRequire } from 'node:module';

export interface SalesforceNode {
  key: string;
  parentId: number | null;
  fileId: number | null;
  name: string;
  kind: string;
  language: string;
  relativePath: string | null;
}

export interface SalesforceRelation {
  source: SalesforceNode;
  target: SalesforceNode;
  type: string;
}

export interface SalesforceFileFindings {
  symbols: SalesforceNode[];
  /** Endpoints without a file of their own (external classes, sObjects). */
  nodes: Map<string, SalesforceNode>;
  relations: SalesforceRelation[];
}

interface SqlDatabase {
  exec(sql: string): Array<{ values: unknown[][] }>;
  close(): void;
}

type SqlJsFactory = () => Promise<{ Database: new (data: Uint8Array) => SqlDatabase }>;

const rowsOf = (db: SqlDatabase, sql: string): unknown[][] => db.exec(sql)[0]?.values ?? [];

/** Reads the exported SQLite graph into findings keyed by workspace-relative file path. */
export async function readFindings(databaseFile: string): Promise<Map<string, SalesforceFileFindings>> {
  const initSqlJs = createRequire(import.meta.url)('sql.js') as SqlJsFactory;
  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.readFileSync(databaseFile));
  try {
    const filePaths = new Map(rowsOf(db, 'SELECT id, path FROM File') as Array<[number, string]>);
    const nodes = new Map<number, SalesforceNode>();
    rowsOf(
      db,
      `SELECT n.id, n.key, n.parentId, n.fileId, s.name, s.kind, s.language
       FROM Node n JOIN Symbol s ON s.nodeId = n.id`,
    ).forEach((row) => {
      const [id, key, parentId, fileId, name, kind, language] = row as [
        number, string, number | null, number | null, string, string, string | null,
      ];
      nodes.set(id, { key, parentId, fileId, name, kind, language: language ?? '', relativePath: null });
    });

    // Methods have no file of their own: they live in the file of their owner.
    nodes.forEach((node) => {
      let current: SalesforceNode | undefined = node;
      for (let depth = 0; current && depth < 10; depth++) {
        if (current.fileId !== null) {
          node.relativePath = filePaths.get(current.fileId) ?? null;
          return;
        }
        current = current.parentId === null ? undefined : nodes.get(current.parentId);
      }
    });

    const findings = new Map<string, SalesforceFileFindings>();
    const forFile = (relativePath: string): SalesforceFileFindings => {
      let entry = findings.get(relativePath);
      if (!entry) {
        entry = { symbols: [], nodes: new Map(), relations: [] };
        findings.set(relativePath, entry);
      }
      return entry;
    };
    nodes.forEach((node) => {
      if (node.relativePath) forFile(node.relativePath).symbols.push(node);
    });
    (rowsOf(db, 'SELECT sourceNodeId, targetNodeId, type FROM Edge') as Array<[number, number, string]>)
      .forEach(([from, to, type]) => {
        const source = nodes.get(from);
        const target = nodes.get(to);
        const owner = source?.relativePath ?? target?.relativePath;
        if (!source || !target || !owner) return;
        const entry = forFile(owner);
        [source, target]
          .filter((end) => !end.relativePath)
          .forEach((end) => entry.nodes.set(end.key, end));
        entry.relations.push({ source, target, type });
      });
    return findings;
  } finally {
    db.close();
  }
}
