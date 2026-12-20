// A D1-like binding (prepare, bind, run, all, first, batch) over a real in-memory SQLite, for tests.
import { DatabaseSync } from "node:sqlite";

/**
 * Makes an empty in-memory SQLite with a D1-like binding on top.
 *
 * @returns {{testDatabase: DatabaseSync, DB: object}} the database itself, and the binding (prepare, bind, run, all, first, batch) over it
 */
export function getSqliteD1Dict() {
  const testDatabase = new DatabaseSync(":memory:");
  const getStatement = (sqlString, argumentList = []) => ({
    bind: (...boundArgumentList) => getStatement(sqlString, boundArgumentList),
    run: async () => { const { changes, lastInsertRowid } = testDatabase.prepare(sqlString).run(...argumentList); return { success: true, meta: { changes, last_row_id: Number(lastInsertRowid) } }; },
    all: async () => ({ results: testDatabase.prepare(sqlString).all(...argumentList).map((row) => ({ ...row })) }),
    first: async () => { const row = testDatabase.prepare(sqlString).get(...argumentList); return row ? { ...row } : null; },
  });
  return { testDatabase, DB: { prepare: (sqlString) => getStatement(sqlString), batch: async (statementList) => { for (const statement of statementList) await statement.run(); } } };
}
