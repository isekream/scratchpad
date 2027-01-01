import { readFileSync } from "node:fs"

const html = readFileSync("scratchpad.html", "utf8")
const start = html.search(/function \w+\(\w+\)\{return \w+\.replace\(\/\[&<>"\]\/g/)
if (start < 0) {
  console.error("scratchpad.html is missing the HTML escape helper. Run npm run build.")
  process.exit(1)
}

let depth = 0
let end = -1
for (let i = html.indexOf("{", start); i < html.length; i++) {
  const char = html[i]
  if (char === "{") depth++
  else if (char === "}") {
    depth--
    if (depth === 0) {
      end = i + 1
      break
    }
  }
}
if (end < 0) {
  console.error("scratchpad.html escape helper is truncated. Run npm run build.")
  process.exit(1)
}

const source = html.slice(start, end)
const name = source.match(/function (\w+)/)?.[1]
if (!name) {
  console.error("scratchpad.html escape helper has no name. Run npm run build.")
  process.exit(1)
}

const escapeHtml = new Function(`${source}; return ${name}`)()
const actual = escapeHtml(`Tom & "Jerry" <b>x</b>`)
const expected = `Tom &amp; &quot;Jerry&quot; &lt;b&gt;x&lt;/b&gt;`
if (actual !== expected) {
  console.error(`scratchpad.html escape helper returned ${JSON.stringify(actual)}; expected ${JSON.stringify(expected)}. Restore entity escaping and run npm run build.`)
  process.exit(1)
}
