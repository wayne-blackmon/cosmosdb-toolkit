import * as assert from 'assert'
import ts from 'typescript'
import path from 'path'
import { cosmosApi } from '../../providers/metadata/cosmosApi'

suite('Cosmos Metadata Validation', () => {
  test('Metadata matches checked Cosmos server-side declarations', () => {
    const declarationFile = path.resolve(__dirname, '../../../src/types/cosmos.d.ts')
    assert.ok(ts.sys.fileExists(declarationFile), `Missing server-side declarations: ${declarationFile}`)

    const program = ts.createProgram([declarationFile], {
      strict: true,
      target: ts.ScriptTarget.ES2020,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
    })

    const checker = program.getTypeChecker()
    const TARGETS = ['IContext', 'ICollection', 'IRequest', 'IResponse']
    const found = new Set<string>()

    let failures: string[] = []
    let suggestions: string[] = []

    for (const file of program.getSourceFiles()) {
      if (!file.fileName.endsWith('.d.ts')) continue

      ts.forEachChild(file, (node) => {
        if (!ts.isInterfaceDeclaration(node)) return
        if (!TARGETS.includes(node.name.text)) return

        const ifaceName = node.name.text
        found.add(ifaceName)
        const groupName = ifaceName.replace('I', '').toLowerCase() as keyof typeof cosmosApi
        const group = cosmosApi[groupName]

        if (!group) {
          failures.push(`Missing metadata group for ${ifaceName}`)
          suggestions.push(`Suggestion: Add metadata group "${groupName}" to cosmosApi.`)
          return
        }

        const sdkMethods = node.members.filter(ts.isMethodSignature)

        for (const m of sdkMethods) {
          const name = m.name.getText()
          const metaFn = group.functions.find((f: { label: string }) => f.label === name)

          const sdkParams = m.parameters.map((p: ts.ParameterDeclaration) =>
            checker.typeToString(checker.getTypeAtLocation(p)),
          )

          if (!metaFn) {
            failures.push(`${ifaceName}.${name} missing in metadata`)
            suggestions.push(
              `Suggestion: Add function "${name}" to ${groupName}.functions with signature (${sdkParams.join(', ')}).`,
            )
            continue
          }

          const metaParams = metaFn.signatures[0].parameters.map((p: { type: string }) => p.type)

          if (JSON.stringify(sdkParams) !== JSON.stringify(metaParams)) {
            failures.push(`${ifaceName}.${name} signature mismatch`)
            suggestions.push(
              `Suggestion: Update "${name}" signature in ${groupName}.functions\n` +
                `  metadata: (${metaParams.join(', ')})\n` +
                `  sdk:      (${sdkParams.join(', ')})`,
            )
          }
        }
      })
    }

    const missingInterfaces = TARGETS.filter((target) => !found.has(target))
    if (missingInterfaces.length > 0) {
      failures.push(`Missing server-side declarations: ${missingInterfaces.join(', ')}`)
    }

    if (failures.length > 0) {
      console.error('\n=== Metadata Drift Detected ===')
      console.error(failures.join('\n'))

      console.error('\n=== Suggested Fixes ===')
      console.error(suggestions.join('\n'))

      assert.fail('Metadata validation failed. See suggestions above.')
    }
  })
})
