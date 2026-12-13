"""Builds the phone page from the handbook pages: python handbook/build_page.py <out.html>"""
import json
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).parent
PAGES = [
    ("overview", "Overview", "01-overview.md"),
    ("features", "Features", "02-features.md"),
    ("design", "Design", "03-design.md"),
    ("blocks", "Building blocks", "04-building-blocks.md"),
    ("decisions", "Decisions", "05-decisions.md"),
    ("next", "Next", "06-next.md"),
    ("about", "About", "README.md"),
]

TEMPLATE = r"""<title>Anonixx Handbook</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@1,9..144,600&family=DM+Sans:wght@400;500;700&display=swap">
<style>
/* One section at a time, chip bar on top: a pocket reference that reads like the app. */
:root {
  --night: #0b0f18; --surface: #151924; --surface-alt: #1a1f2e; --line: rgba(255,255,255,.08);
  --text: #EAEAF0; --muted: #9A9AA3; --coral: #FF634A; --coral-soft: rgba(255,99,74,.14); --gold: #fbbf24;
  --serif: "Fraunces", Georgia, serif; --sans: "DM Sans", -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "SF Mono", Consolas, monospace;
  color-scheme: dark;
}
html { background: var(--night); }
body { background: var(--night); color: var(--text); font: 15px/1.6 var(--sans); }
body::before { content: ""; position: fixed; inset: 0 0 auto; height: env(safe-area-inset-top, 0px); z-index: 10; background: var(--night); }
.wrap { max-width: 720px; margin: 0 auto; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
header { padding-block: 22px 6px; display: flex; align-items: center; gap: 12px; }
.mark { width: 40px; height: 40px; border-radius: 11px; background: var(--night); border: 1px solid var(--line); display: grid; place-items: center; font: 600 26px/1 var(--serif); color: var(--coral); flex: none; }
header h1 { margin: 0; font: 600 22px/1.2 var(--serif); font-style: italic; }
header p { margin: 2px 0 0; color: var(--muted); font-size: 13px; }
nav { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5; background: var(--night); border-bottom: 1px solid var(--line); }
nav .wrap { display: flex; gap: 8px; overflow-x: auto; padding-block: 10px; scrollbar-width: none; }
nav .wrap::-webkit-scrollbar { display: none; }
nav a { flex: none; padding: 7px 14px; border-radius: 999px; background: var(--surface); border: 1px solid var(--line); color: var(--muted); font-weight: 500; font-size: 14px; text-decoration: none; }
nav a[aria-current="page"] { background: var(--coral-soft); border-color: rgba(255,99,74,.45); color: var(--coral); }
nav a:focus-visible, main a:focus-visible { outline: 2px solid var(--coral); outline-offset: 2px; }
main { padding-block: 8px 48px; }
article h1 { font: 600 30px/1.15 var(--serif); font-style: italic; margin: 18px 0 10px; text-wrap: balance; }
article h2 { font-size: 13px; letter-spacing: .08em; text-transform: uppercase; color: var(--coral); margin: 30px 0 8px; }
article h3 { font-size: 16px; margin: 22px 0 6px; }
article p, article li { max-width: 65ch; }
article ul, article ol { padding-left: 20px; }
article li { margin: 4px 0; }
article strong { color: #fff; }
article a { color: var(--coral); text-underline-offset: 3px; overflow-wrap: anywhere; }
article code { font: 12.5px var(--mono); background: var(--surface-alt); border-radius: 5px; padding: 1px 5px; overflow-wrap: anywhere; }
article pre { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 12px; overflow-x: auto; }
article pre code { background: none; padding: 0; }
.table { overflow-x: auto; margin: 12px 0; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: left; vertical-align: top; padding: 9px 12px; border-bottom: 1px solid var(--line); }
tr:last-child td { border-bottom: 0; }
th { color: var(--muted); font-weight: 500; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; background: var(--surface-alt); }
td:first-child { font-weight: 500; }
.stamp { color: var(--muted); font-size: 12px; margin-top: 36px; border-top: 1px solid var(--line); padding-top: 12px; }
@media (prefers-reduced-motion: no-preference) { article { animation: in .18s ease-out; } @keyframes in { from { opacity: .4; } } }
</style>

<header class="wrap"><div class="mark" aria-hidden="true">A</div><div><h1>Anonixx Handbook</h1><p>Everything about Anonixx, in one place.</p></div></header>
<nav aria-label="Sections"><div class="wrap" id="tabs"></div></nav>
<main class="wrap"><article id="page"></article><p class="stamp">Built from handbook/ on __DATE__. Edit the files in the project, not this page.</p></main>

<script src="https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js"></script>
<script>
const PAGES = __PAGES__;
const FILES = Object.fromEntries(PAGES.map(p => [p.file, p.id]));
const tabs = document.getElementById("tabs");
const page = document.getElementById("page");
tabs.innerHTML = PAGES.map(p => `<a href="#${p.id}" data-id="${p.id}">${p.label}</a>`).join("");

function render(md) {
  if (!window.marked) { const pre = document.createElement("pre"); pre.textContent = md; return pre.outerHTML; }
  return marked.parse(md);
}

function show() {
  const id = location.hash.slice(1);
  const p = PAGES.find(x => x.id === id) || PAGES[0];
  page.innerHTML = render(p.md);
  page.querySelectorAll("table").forEach(t => { const box = document.createElement("div"); box.className = "table"; t.replaceWith(box); box.appendChild(t); });
  page.querySelectorAll("a[href]").forEach(a => {
    const href = a.getAttribute("href");
    if (FILES[href]) a.setAttribute("href", "#" + FILES[href]);
    else if (/^https?:/.test(href)) { a.target = "_blank"; a.rel = "noopener"; }
  });
  tabs.querySelectorAll("a").forEach(a => {
    const on = a.dataset.id === p.id;
    a.toggleAttribute("aria-current", on);
    if (on) { a.setAttribute("aria-current", "page"); a.scrollIntoView({ block: "nearest", inline: "center" }); }
  });
  window.scrollTo(0, 0);
}
addEventListener("hashchange", show);
show();
</script>
"""


def main(out: str) -> None:
    pages = [
        {"id": pid, "label": label, "file": name, "md": (HERE / name).read_text(encoding="utf-8")}
        for pid, label, name in PAGES
    ]
    html = TEMPLATE.replace("__PAGES__", json.dumps(pages).replace("</", "<\\/")).replace("__DATE__", date.today().isoformat())
    Path(out).write_text(html, encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
