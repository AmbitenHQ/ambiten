const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript')

for (const f of [
  'ambitenModel.ts',
  'relationship.ts',
  'schemaType.ts',
  'tenantIsolation.ts'
]) {
  test(`${f} syntax transpiles without diagnostics`, () => {
    const source = fs.readFileSync(path.join(__dirname, '../src', f), 'utf8')
    const result = ts.transpileModule(source, {
      fileName: f,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020
      },
      reportDiagnostics: true
    })
    assert.deepEqual(
      result.diagnostics?.map(d =>
        ts.flattenDiagnosticMessageText(d.messageText, ' ')
      ),
      []
    )
  })
}
