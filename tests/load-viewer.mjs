// Loads the <script> block of index.html into a vm context with a stub DOM,
// so the viewer's pure functions can be tested without a browser.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);

function stubElement() {
  const el = {
    addEventListener() {},
    classList: { toggle() {}, add() {}, remove() {} },
    style: {},
    dataset: {},
    value: "",
    innerHTML: "",
    textContent: "",
    appendChild() {},
    focus() {},
    querySelector: () => el,
    querySelectorAll: () => [],
  };
  return el;
}

export function loadViewer() {
  const html = readFileSync(new URL("index.html", root), "utf8");
  const script = html.slice(
    html.indexOf("<script>") + "<script>".length,
    html.lastIndexOf("</script>"),
  );
  const context = vm.createContext({
    document: {
      getElementById: () => stubElement(),
      querySelector: () => stubElement(),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    window: { innerWidth: 1000 },
  });
  vm.runInContext(script, context, { filename: "index.html" });
  return context;
}

export function sample(name) {
  return JSON.parse(readFileSync(new URL(`samples/${name}.json`, root), "utf8"));
}
