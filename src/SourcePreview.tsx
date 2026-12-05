import {useEffect, useState} from 'react'
import 'highlight.js/styles/github.css'

const languages = new Map<string, string>()
for (const [language, extensions] of Object.entries({
  javascript: ['js', 'mjs', 'cjs', 'jsx'], typescript: ['ts', 'tsx', 'mts', 'cts'],
  python: ['py'], c: ['c', 'h'], cpp: ['cpp', 'cxx', 'cc', 'hpp'], java: ['java'],
  xml: ['html', 'xml', 'svg'], css: ['css'], json: ['json'], yaml: ['yaml', 'yml'],
  markdown: ['md', 'markdown'], bash: ['sh', 'bash'], sql: ['sql'],
})) {
  for (const extension of extensions) languages.set(extension, language)
}

const grammars: Record<string, () => Promise<{default: import('highlight.js').LanguageFn}>> = {
  javascript: () => import('highlight.js/lib/languages/javascript'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  python: () => import('highlight.js/lib/languages/python'),
  c: () => import('highlight.js/lib/languages/c'),
  cpp: () => import('highlight.js/lib/languages/cpp'),
  java: () => import('highlight.js/lib/languages/java'),
  xml: () => import('highlight.js/lib/languages/xml'),
  css: () => import('highlight.js/lib/languages/css'),
  json: () => import('highlight.js/lib/languages/json'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
  bash: () => import('highlight.js/lib/languages/bash'),
  sql: () => import('highlight.js/lib/languages/sql'),
}

export function SourcePreview({name, text}: {name: string, text: string}) {
  const [markup, setMarkup] = useState<string>()
  useEffect(() => {
    const language = languages.get(name.split('.').pop()?.toLowerCase() ?? '')
    const loadGrammar = language && grammars[language]
    if (!language || !loadGrammar) return
    let active = true
    void Promise.all([import('highlight.js/lib/core'), loadGrammar()]).then(([{default: highlighter}, grammar]) => {
      if (!active) return
      if (!highlighter.getLanguage(language)) highlighter.registerLanguage(language, grammar.default)
      setMarkup(highlighter.highlight(text, {language, ignoreIllegals: true}).value)
    }).catch(() => {})
    return () => {active = false}
  }, [name, text])

  const numbers = text.split('\n').map((_, index) => index + 1).join('\n')
  return <div className="sourcePreview">
    <pre className="lineNumbers" aria-hidden="true">{numbers}</pre>
    <pre>{markup === undefined ? <code>{text}</code> : <code dangerouslySetInnerHTML={{__html: markup}}/>}</pre>
  </div>
}
