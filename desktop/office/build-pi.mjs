import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const runtime = process.env.EIAGENT_OFFICE_RUNTIME || fileURLToPath(new URL('../../.office-runtime/', import.meta.url))
await build({
  stdin: {
    contents: `import {createGetWorkbookOverviewTool} from './src/tools/get-workbook-overview.js';
import {createReadRangeTool} from './src/tools/read-range.js';
import {createWriteCellsTool} from './src/tools/write-cells.js';
import {createFillFormulaTool} from './src/tools/fill-formula.js';
export const tools = [createGetWorkbookOverviewTool(), createReadRangeTool(), createWriteCellsTool(), createFillFormulaTool()];`,
    resolveDir: path.join(runtime, 'pi-for-excel'),
  },
  bundle: true, platform: 'browser', format: 'esm', target: 'es2022',
  outfile: path.join(runtime, 'pi-excel-tools.js'),
})
