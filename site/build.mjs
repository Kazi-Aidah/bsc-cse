import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import posix from "node:path/posix";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import config from "./site.config.mjs";
import {
  createMarkdown,
  escapeHtml,
  getExtension,
  isImageTarget,
  renderMarkdown,
  slugify,
} from "./markdown.mjs";

const SITE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SITE_DIR, "..");
const OUTPUT = path.resolve(ROOT, config.outputDir);
const ASSET_VERSION = (() => {
  const hash = crypto.createHash("sha256");
  for (const file of ["site.css", "theme.js", "favicon.svg", "classnotes-download.js"]) {
    hash.update(fs.readFileSync(path.join(SITE_DIR, "static", file)));
  }
  return hash.digest("hex").slice(0, 8);
})();

const md = createMarkdown();
const args = new Set(process.argv.slice(2));

const IGNORE_DIRS = new Set([
  ...config.excludeDirs,
  "node_modules",
  "public",
  "site",
  ".git",
  ".github",
  ".obsidian",
  ".trash",
  ".stfolder",
  ".quartz",
  ".quartz-cache",
  "PERSONAL",
  "private",
  "templates",
]);
const IGNORE_FILES = new Set(config.excludeFiles);
const HOMEPAGE_SLUG = (config.homepage || "index").toLowerCase();

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function splitClasses(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(/\s+/);
  return list
    .flatMap((v) => String(v).split(/\s+/))
    .map((v) => v.trim().replace(/[^a-zA-Z0-9_-]/g, ""))
    .filter(Boolean);
}

function getClasses(frontmatter = {}) {
  return [
    ...splitClasses(frontmatter.cssclasses),
    ...splitClasses(frontmatter.cssclass),
  ].filter((v, i, arr) => arr.indexOf(v) === i);
}

function isPublished(frontmatter = {}) {
  return frontmatter.draft !== true && frontmatter.publish !== false;
}

function normalisePermalink(permalink) {
  if (!permalink) return null;
  let p = String(permalink).trim().replace(/^\/+|\/+$/g, "");
  p = p.replace(/\.html$/i, "");
  if (!p) return null;
  return `${p}/index.html`;
}

function relativeHref(fromOutPath, toOutPath) {
  const fromDir = posix.dirname(fromOutPath);
  let rel = posix.relative(fromDir, toOutPath);
  if (!rel) rel = posix.basename(toOutPath);
  return rel
    .split("/")
    .map((segment) => {
      if (!segment || segment === "." || segment === "..") return segment;
      return encodeURIComponent(segment);
    })
    .join("/");
}

async function walk(dir, rel = "") {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const files = [];
  for (const entry of entries) {
    const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".") || IGNORE_DIRS.has(entry.name)) continue;
      files.push(...(await walk(path.join(dir, entry.name), entryRel)));
    } else if (entry.isFile()) {
      if (entry.name.startsWith(".") && entry.name !== ".nojekyll") continue;
      if (IGNORE_FILES.has(entry.name)) continue;
      files.push(entryRel);
    }
  }
  return files;
}

function titleFromPage(page) {
  if (page.frontmatter && typeof page.frontmatter.title === "string" && page.frontmatter.title.trim()) {
    return page.frontmatter.title.trim();
  }
  return page.base;
}

function breadcrumbsFor(page, pagesByOutPath) {
  const crumbs = [];
  const home = pagesByOutPath.get("index.html");
  if (home) crumbs.push({ label: "Home", href: relativeHref(page.outPath, "index.html") });

  // Ancestor folders, shallow to deep.
  const parts = page.relNoExt ? page.relNoExt.split("/") : [];
  const folderParts = page.kind === "folder" ? parts : parts.slice(0, -1);
  for (let i = 0; i < folderParts.length; i++) {
    const folderSlug = folderParts.slice(0, i + 1).join("/");
    const folderOut = `${folderSlug}/index.html`;
    if (folderOut === page.outPath) continue;
    if (pagesByOutPath.has(folderOut)) {
      crumbs.push({
        label: decodeURIComponent(folderSlug.split("/").pop()),
        href: relativeHref(page.outPath, folderOut),
      });
    } else {
      crumbs.push({ label: folderSlug.split("/").pop(), href: null });
    }
  }

  if (page.kind === "note" && page.outPath !== "index.html") {
    const prev = crumbs[crumbs.length - 1];
    if (prev && !prev.current && prev.label === page.title) {
      crumbs[crumbs.length - 1] = { label: page.title, current: true };
    } else {
      crumbs.push({ label: page.title, current: true });
    }
  } else if (page.kind === "folder") {
    crumbs.push({ label: page.title, current: true });
  }
  return crumbs;
}

function renderBreadcrumbs(crumbs) {
  if (!crumbs.length) return "";
  const items = crumbs
    .map((crumb, index) => {
      const isLast = index === crumbs.length - 1;
      let inner;
      if (crumb.current || isLast) {
        inner = `<span aria-current="page">${escapeHtml(crumb.label)}</span>`;
      } else if (crumb.href) {
        inner = `<a href="${crumb.href}">${escapeHtml(crumb.label)}</a>`;
      } else {
        inner = `<span>${escapeHtml(crumb.label)}</span>`;
      }
      return `<li>${inner}</li>`;
    })
    .join("");
  return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${items}</ol></nav>`;
}

function loadIcon(name) {
  const raw = fs.readFileSync(path.join(SITE_DIR, "icons", `${name}.svg`), "utf8");
  return raw
    .replace(/\sclass="[^"]*"/, "")
    .replace(/\swidth="24"/, ' width="22"')
    .replace(/\sheight="24"/, ' height="22"')
    .replace("<svg", '<svg aria-hidden="true" focusable="false"');
}

const CARD_ICONS = {
  folder: loadIcon("folder"),
  file: loadIcon("file"),
  notes: loadIcon("notes"),
  pencil: loadIcon("pencil"),
  starHalf: loadIcon("star-half"),
  star: loadIcon("star"),
  download: loadIcon("download"),
};

const MONTH_NUMBERS = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function makeDate(day, month, year) {
  const y = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { day, month, year: y };
}

function parseDateFromFilename(name) {
  const base = String(name || "").replace(/\.[a-z0-9]+$/i, "");
  const named = base.match(
    /(?:^|[^\d])(\d{1,2})\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*[\s_-]*(\d{2,4})/i,
  );
  if (named) {
    const date = makeDate(
      Number(named[1]),
      MONTH_NUMBERS[named[2].toLowerCase()],
      Number(named[3]),
    );
    if (date) return date;
  }
  const numeric = base.match(/(?:^|[^\d])(\d{1,2})-(\d{1,2})-(\d{4})(?:[^\d]|$)/);
  if (numeric) {
    const date = makeDate(Number(numeric[1]), Number(numeric[2]), Number(numeric[3]));
    if (date) return date;
  }
  const numericShort = base.match(/(?:^|[^\d])(\d{1,2})-(\d{1,2})-(\d{2})(?:[^\d]|$)/);
  if (numericShort) {
    const date = makeDate(
      Number(numericShort[1]),
      Number(numericShort[2]),
      Number(numericShort[3]),
    );
    if (date) return date;
  }
  return null;
}

function parseDateFromText(text) {
  const named = String(text || "").match(
    /(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})/i,
  );
  if (named) {
    const date = makeDate(
      Number(named[1]),
      MONTH_NUMBERS[named[2].toLowerCase()],
      Number(named[3]),
    );
    if (date) return date;
  }
  const numeric = String(text || "").match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (numeric) {
    const date = makeDate(Number(numeric[1]), Number(numeric[2]), Number(numeric[3]));
    if (date) return date;
  }
  return null;
}

function formatDateToken(date) {
  return `${date.day}${MONTH_SHORT[date.month - 1]}${String(date.year).slice(-2)}`;
}

function getClassNotesPdfInfo(page, contentHtml) {
  if (!/class\s*notes?/i.test(page.title)) return null;
  const imageSources = [...contentHtml.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)].map(
    (match) => match[1].replace(/&amp;/g, "&"),
  );
  if (!imageSources.length) return null;

  const filenames = imageSources.map((src) => {
    const raw = src.split("/").pop().split("?")[0];
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  });

  let date = null;
  for (let i = filenames.length - 1; i >= 0 && !date; i--) {
    date = parseDateFromFilename(filenames[i]);
  }
  if (!date) {
    const headings = [...page.body.matchAll(/^#{1,6}\s+(.+)$/gm)];
    for (let i = headings.length - 1; i >= 0 && !date; i--) {
      date = parseDateFromText(headings[i][1]);
    }
  }

  const codeMatch = page.title.match(/^([A-Za-z]{2,4}\s*\d{3,4})/);
  const fallbackCode = page.dir !== "." ? posix.basename(page.dir) : page.base;
  const course = (codeMatch ? codeMatch[1] : fallbackCode)
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
  const filename = date
    ? `${course} ${formatDateToken(date)}.pdf`
    : `${course} ClassNotes.pdf`;
  return { filename };
}

function iconForCard(child, folderPage) {
  if (child.kind === "folder") {
    return { icon: CARD_ICONS.folder, modifier: "folder" };
  }
  const title = String(child.title || "").toLowerCase();
  const fileName = String(child.sort || "").toLowerCase();
  const folderName = String(folderPage.base || "").toLowerCase();

  // A course note named exactly like its folder is that course's main/finals note.
  if (fileName === folderName || title === folderName) {
    return { icon: CARD_ICONS.star, modifier: "finals" };
  }
  if (/class\s*notes?/.test(title)) {
    return { icon: CARD_ICONS.notes, modifier: "notes" };
  }
  if (/assign|assigment/.test(title)) {
    return { icon: CARD_ICONS.pencil, modifier: "assignment" };
  }
  if (/\bmidterms?\b|\bmid\b/.test(title)) {
    return { icon: CARD_ICONS.starHalf, modifier: "midterm" };
  }
  if (/\bfinals?\b/.test(title)) {
    return { icon: CARD_ICONS.star, modifier: "finals" };
  }
  return { icon: CARD_ICONS.file, modifier: "file" };
}

function folderListingHtml(folderPage, allPages, pagesByOutPath) {
  const folderRel = folderPage.relNoExt;
  const children = [];

  for (const p of allPages) {
    if (p === folderPage) continue;
    if (p.kind === "note") {
      const parent = p.dir === "." ? "" : p.dir;
      if (parent === folderRel && !p.hiddenFromLists) {
        children.push({
          title: p.title,
          href: relativeHref(folderPage.outPath, p.outPath),
          kind: "note",
          sort: p.base,
        });
      }
    } else if (p.kind === "folder") {
      const parent = p.dir === "." ? "" : p.dir;
      if (parent === folderRel) {
        children.push({
          title: p.title,
          href: relativeHref(folderPage.outPath, p.outPath),
          kind: "folder",
          sort: p.base,
        });
      }
    }
  }

  children.sort((a, b) => a.sort.localeCompare(b.sort, "en", { numeric: true }));
  if (!children.length) {
    return `<p class="empty-note">Nothing here yet.</p>`;
  }
  const items = children
    .map((child) => {
      const { icon, modifier } = iconForCard(child, folderPage);
      const iconHtml = `<span class="page-icon page-icon--${modifier}" aria-hidden="true">${icon}</span>`;
      return `<li><a class="page-card" href="${child.href}">${iconHtml}<span class="page-card__title">${escapeHtml(child.title)}</span></a></li>`;
    })
    .join("");
  return `<ul class="page-list">${items}</ul>`;
}

function getOngoingTarget(pages) {
  const allSemesters =
    pages.find((p) => p.relNoExt.toLowerCase() === "all semesters") ||
    pages.find((p) => p.title.toLowerCase() === "all semesters");
  if (!allSemesters) return null;
  const explicit =
    allSemesters.frontmatter.current_semester ?? allSemesters.frontmatter.currentSemester;
  if (explicit) {
    return {
      target: String(explicit).trim(),
      year: null,
      label: null,
      rawMatch: null,
      allSemesters,
    };
  }
  let currentYear = null;
  for (const line of allSemesters.body.split(/\r?\n/)) {
    const yearHeading = line.match(/^#{1,6}\s*Year\s+(\d+)\b/i);
    if (yearHeading) {
      currentYear = Number(yearHeading[1]);
      continue;
    }
    const bold = line.match(/\*\*\s*\[\[([^\]]+)\]\]\s*\*\*/);
    if (bold) {
      const inner = bold[1].trim();
      const [beforePipe, alias] = inner.split("|");
      const [targetPart] = beforePipe.split("#");
      const target = targetPart.trim();
      return {
        target,
        year: currentYear,
        label: alias ? alias.trim() : target,
        rawMatch: bold[0],
        allSemesters,
      };
    }
  }
  return null;
}

function resolveOngoingSemester(pages, folderDirs) {
  const ongoing = getOngoingTarget(pages);
  if (!ongoing) return null;
  const clean = String(ongoing.target).trim().replace(/^\.?\//, "").replace(/\/+$/, "");
  const lower = clean.toLowerCase();
  const dirs = [...folderDirs];
  let folderDir = dirs.find((d) => d.toLowerCase() === lower) || null;

  // Prefer the folder inside the section the ongoing link sits under:
  // e.g. Year 2 → Semester 1 means the 4th semester overall (YEAR-2/Semester 4).
  if (!folderDir && ongoing.year) {
    const semMatch = clean.match(/^semester\s+(\d+)$/i);
    if (semMatch) {
      const local = Number(semMatch[1]);
      const yearDir = `YEAR-${ongoing.year}`;
      const overall = (Number(ongoing.year) - 1) * 3 + local;
      const candidates = [
        `${yearDir}/Semester ${local}`,
        `${yearDir}/Semester ${overall}`,
      ].map((c) => c.toLowerCase());
      for (const candidate of candidates) {
        folderDir = dirs.find((d) => d.toLowerCase() === candidate);
        if (folderDir) break;
      }
    }
  }
  if (!folderDir) {
    folderDir =
      dirs
        .filter((d) => posix.basename(d).toLowerCase() === lower)
        .sort((a, b) => a.split("/").length - b.split("/").length)[0] || null;
  }
  if (!folderDir) return null;
  return { ongoing, folderDir };
}

function selectCurrentSemesterIndex(pages, folderDirs, ongoingSemester) {
  if (pages.some((p) => p.outPath.toLowerCase() === "index.html")) return null;
  const resolved = ongoingSemester ?? resolveOngoingSemester(pages, folderDirs);
  if (!resolved) return null;
  const { folderDir } = resolved;

  const notes = pages.filter(
    (p) =>
      p.kind === "note" &&
      p.dir.toLowerCase() === folderDir.toLowerCase() &&
      !p.hiddenFromLists,
  );
  const finals = notes.find(
    (p) => /\bfinals?\b/i.test(p.title) || /\bfinals?\b/i.test(p.base),
  );
  const midterms = notes.find(
    (p) =>
      /\bmidterms?\b|\bmid\b/i.test(p.title) || /\bmidterms?\b|\bmid\b/i.test(p.base),
  );
  const chosen = finals || midterms || (notes.length === 1 ? notes[0] : null);
  if (!chosen) return null;
  chosen.outPath = "index.html";
  chosen.isCurrentIndex = true;
  return chosen;
}

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;}}catch(e){}})();`;

function renderDocument({ page, contentHtml, crumbs, allPages, pagesByOutPath }) {
  const classes = page.classes.join(" ");
  const isHome = page.outPath === "index.html";
  const isHomepageStyle = isHome && page.classes.includes("homepage");
  const homeHref = relativeHref(page.outPath, "index.html");
  const cssHref = `${relativeHref(page.outPath, "static/site.css")}?v=${ASSET_VERSION}`;
  const scriptHref = `${relativeHref(page.outPath, "static/theme.js")}?v=${ASSET_VERSION}`;
  const faviconHref = `${relativeHref(page.outPath, "static/favicon.svg")}?v=${ASSET_VERSION}`;
  const documentTitle = isHomepageStyle
    ? config.siteTitle
    : `${page.title} · ${config.siteTitle}`;
  const description = (page.frontmatter && page.frontmatter.description) || config.siteDescription;
  const bodyClasses = [
    classes,
    isHome ? (isHomepageStyle ? "is-homepage" : "is-index-page") : "is-note-page",
  ]
    .filter(Boolean)
    .join(" ");
  const showFolderTitle = !isHome && page.kind === "folder" && !page.classes.includes("no-title");
  const showNoteTitle =
    page.kind === "note" &&
    !isHomepageStyle &&
    !page.autoHideTitle &&
    !page.frontmatter.hideTitle &&
    !page.classes.includes("no-title");
  const titleHtml =
    showFolderTitle || showNoteTitle
      ? `<h1 class="article-title">${escapeHtml(page.title)}</h1>`
      : "";
  const pdfInfo = page.classnotesPdf;
  const pdfActionsHtml = pdfInfo
    ? `<div class="note-actions"><button type="button" class="download-pdf-button" data-download-pdf data-pdf-filename="${escapeHtml(pdfInfo.filename)}" title="Download ${escapeHtml(pdfInfo.filename)}"><span class="download-pdf-icon" aria-hidden="true">${CARD_ICONS.download}</span><span class="download-pdf-label">Download PDF</span></button><span class="download-pdf-status" role="status" aria-live="polite"></span></div>`
    : "";
  const pdfScriptHtml = pdfInfo
    ? `<script src="${relativeHref(page.outPath, "static/classnotes-download.js")}?v=${ASSET_VERSION}" defer></script>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>${escapeHtml(documentTitle)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta property="og:title" content="${escapeHtml(documentTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:type" content="website">
  <link rel="icon" href="${faviconHref}" type="image/svg+xml">
  <link rel="stylesheet" href="${cssHref}">
  <script>${THEME_INIT_SCRIPT}</script>
</head>
<body class="${escapeHtml(bodyClasses)}">
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="site-header__inner">
      <a class="home-button" href="${homeHref}" aria-label="Home — ${escapeHtml(config.siteTitle)}">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
      </a>
      <a class="site-title" href="${homeHref}">${escapeHtml(config.siteTitle)}</a>
      <button type="button" class="theme-toggle" data-theme-toggle aria-label="Switch colour theme" title="Switch colour theme">
        <svg class="icon icon-moon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
        <svg class="icon icon-sun" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      </button>
    </div>
  </header>
  <main id="main" class="site-main${isHomepageStyle ? " site-main--home" : ""}" tabindex="-1">
    ${isHome ? "" : renderBreadcrumbs(crumbs)}
    <article class="markdown ${escapeHtml(classes)}">
      ${titleHtml}
      ${pdfActionsHtml}
      ${contentHtml}
    </article>
  </main>
  <script src="${scriptHref}" defer></script>
  ${pdfScriptHtml}
</body>
</html>
`;
}

async function copyStatic() {
  const src = path.join(SITE_DIR, "static");
  const dst = path.join(OUTPUT, "static");
  await fsp.cp(src, dst, { recursive: true });
}

async function build() {
  const start = Date.now();
  const files = await walk(ROOT);
  const pages = [];
  const assets = [];
  const warnings = new Set();

  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    if (rel.toLowerCase().endsWith(".md")) {
      const raw = await fsp.readFile(abs, "utf8");
      let parsed;
      try {
        parsed = matter(raw);
      } catch (error) {
        console.warn(`⚠ Frontmatter error in ${rel}: ${error.message}`);
        parsed = { data: {}, content: raw };
      }
      const fm = parsed.data || {};
      if (!isPublished(fm)) continue;
      const relNoExt = rel.replace(/\.md$/i, "");
      const dir = posix.dirname(relNoExt);
      const base = posix.basename(relNoExt);
      const isAllSemesters = relNoExt.toLowerCase() === "all semesters";
      const classes = getClasses(fm);
      if (isAllSemesters && !classes.includes("all-semesters")) {
        classes.push("all-semesters");
      }
      const firstLine =
        parsed.content
          .split(/\r?\n/)
          .find((line) => line.trim())
          ?.trim() || "";
      const startsWithOwnHeading =
        firstLine.toLowerCase() === `# ${base}`.toLowerCase();
      const isRootIndex = relNoExt.toLowerCase() === HOMEPAGE_SLUG || relNoExt.toLowerCase() === "index";
      let outPath;
      if (isRootIndex) {
        outPath = "index.html";
      } else if (fm.permalink) {
        outPath = normalisePermalink(fm.permalink);
      } else if (base.toLowerCase() === "index") {
        outPath = dir === "." ? "index.html" : `${dir}/index.html`;
      } else {
        outPath = `${relNoExt}.html`;
      }
      pages.push({
        kind: "note",
        rel,
        relNoExt,
        dir: dir === "." ? "." : dir,
        base,
        title: "",
        frontmatter: fm,
        body: parsed.content,
        outPath,
        classes,
        autoHideTitle: isAllSemesters || startsWithOwnHeading,
        isRootIndex,
      });
    } else {
      assets.push({ rel, abs });
    }
  }

  // Titles for notes
  for (const page of pages) {
    page.title = titleFromPage(page);
  }

  // Ancestor directories that have content (used for folder pages + ongoing detection)
  const folderDirs = new Set();
  for (const page of pages) {
    const parts = page.relNoExt.split("/");
    const dirParts = parts.slice(0, -1);
    for (let i = 1; i <= dirParts.length; i++) {
      folderDirs.add(dirParts.slice(0, i).join("/"));
    }
  }

  // The semester marked as ongoing (bold wikilink in All Semesters.md) becomes the index.
  const ongoingSemester = resolveOngoingSemester(pages, folderDirs);
  selectCurrentSemesterIndex(pages, folderDirs, ongoingSemester);

  // Existing output paths (to avoid clashing folder pages)
  const usedOutPaths = new Set(pages.map((p) => p.outPath));

  const folders = [];
  for (const dir of [...folderDirs].sort()) {
    const outPath = `${dir}/index.html`;
    if (usedOutPaths.has(outPath)) continue;
    usedOutPaths.add(outPath);
    folders.push({
      kind: "folder",
      rel: null,
      relNoExt: dir,
      dir: posix.dirname(dir) === "." ? "." : posix.dirname(dir),
      base: posix.basename(dir),
      title: posix.basename(dir),
      frontmatter: {},
      body: "",
      outPath,
      classes: ["folder-page"],
      isRootIndex: false,
    });
  }

  const allPages = [...pages, ...folders];
  const pagesByOutPath = new Map(allPages.map((p) => [p.outPath, p]));

  // ---- Resolution indexes ----
  const pageByRel = new Map();
  const pageByBase = new Map();
  const pageByAlias = new Map();
  const assetByRel = new Map();
  const assetByBase = new Map();
  const folderByRel = new Map();
  const folderByBase = new Map();

  function addMulti(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  }

  for (const page of allPages) {
    pageByRel.set(page.relNoExt.toLowerCase(), page);
    addMulti(pageByBase, page.base.toLowerCase(), page);
    if (page.kind === "folder") {
      folderByRel.set(page.relNoExt.toLowerCase(), page);
      addMulti(folderByBase, page.base.toLowerCase(), page);
    }
    if (page.frontmatter) {
      const aliases = page.frontmatter.aliases ?? page.frontmatter.alias;
      const list = Array.isArray(aliases) ? aliases : aliases ? [aliases] : [];
      for (const alias of list) {
        const key = String(alias).trim().toLowerCase();
        if (key && !pageByAlias.has(key)) pageByAlias.set(key, page);
      }
    }
  }

  for (const asset of assets) {
    assetByRel.set(asset.rel.toLowerCase(), asset);
    addMulti(assetByBase, posix.basename(asset.rel).toLowerCase(), asset);
  }

  function pickFirst(list) {
    if (!list || !list.length) return null;
    return [...list].sort((a, b) => {
      const da = (a.relNoExt || a.rel || "").split("/").length;
      const db = (b.relNoExt || b.rel || "").split("/").length;
      return da - db || (a.relNoExt || a.rel || "").localeCompare(b.relNoExt || b.rel || "");
    })[0];
  }

  function resolveTarget(rawTarget, currentPage) {
    const raw = String(rawTarget || "").trim().replace(/\\/g, "/");
    if (!raw) return { kind: "page", item: currentPage };
    const clean = raw.replace(/^\.?\//, "").replace(/^\/+/, "");
    const noMd = clean.replace(/\.md$/i, "");
    const lower = clean.toLowerCase();
    const lowerNoMd = noMd.toLowerCase();
    const base = lowerNoMd.split("/").pop();
    const baseWithExt = lower.split("/").pop();
    const hasExt = Boolean(getExtension(clean));

    // 1. Notes by path, then basename
    const noteByPath = pageByRel.get(lowerNoMd);
    if (noteByPath) return { kind: "page", item: noteByPath };
    if (!hasExt) {
      const noteByBase = pickFirst(pageByBase.get(base));
      if (noteByBase) return { kind: "page", item: noteByBase };
    }

    // 2. Attachments by path, then basename
    const assetByPath = assetByRel.get(lower);
    if (assetByPath) return { kind: "asset", item: assetByPath };
    const assetByBaseHit = pickFirst(assetByBase.get(baseWithExt));
    if (assetByBaseHit) return { kind: "asset", item: assetByBaseHit };

    // 3. Aliases (e.g. [[All Semesters]] -> homepage)
    if (!hasExt) {
      const aliasPage = pageByAlias.get(lower);
      if (aliasPage) return { kind: "page", item: aliasPage };
    }

    // 4. Folders (e.g. [[Semester 3]])
    const folderByPath = folderByRel.get(lowerNoMd);
    if (folderByPath) return { kind: "folder", item: folderByPath };
    if (!hasExt) {
      const folderByBaseHit = pickFirst(folderByBase.get(base));
      if (folderByBaseHit) return { kind: "folder", item: folderByBaseHit };
    }

    return { kind: "missing", item: null };
  }

  // ---- Render pages ----
  await fsp.rm(OUTPUT, { recursive: true, force: true });
  await fsp.mkdir(OUTPUT, { recursive: true });
  await copyStatic();

  for (const page of allPages) {
    const env = {
      page,
      slugify,
      warnings,
      resolve: (target) => resolveTarget(target, page),
      hrefFor: (resolved) => {
        const item = resolved.item;
        if (resolved.kind === "asset") return relativeHref(page.outPath, item.rel);
        return relativeHref(page.outPath, item.outPath);
      },
    };

    let contentHtml;
    if (page.kind === "folder") {
      contentHtml = folderListingHtml(page, allPages, pagesByOutPath);
    } else {
      let body = page.body;
      if (
        ongoingSemester &&
        page.relNoExt.toLowerCase() === "all semesters" &&
        ongoingSemester.ongoing.rawMatch
      ) {
        const label = ongoingSemester.ongoing.label || ongoingSemester.ongoing.target;
        body = body.replace(
          ongoingSemester.ongoing.rawMatch,
          `**[[${ongoingSemester.folderDir}|${label}]]**`,
        );
      }
      contentHtml = renderMarkdown(md, body, env);
      page.classnotesPdf = getClassNotesPdfInfo(page, contentHtml);
    }
    const crumbs = breadcrumbsFor(page, pagesByOutPath);
    const html = renderDocument({
      page,
      contentHtml,
      crumbs,
      allPages,
      pagesByOutPath,
    });
    const outFile = path.join(OUTPUT, page.outPath);
    await fsp.mkdir(path.dirname(outFile), { recursive: true });
    await fsp.writeFile(outFile, html, "utf8");
  }

  // ---- 404 page ----
  {
    const notFoundPage = {
      kind: "note",
      rel: null,
      relNoExt: "404",
      dir: ".",
      base: "404",
      title: "Page not found",
      frontmatter: {},
      body: "",
      outPath: "404.html",
      classes: [],
      isRootIndex: false,
    };
    const notFoundHtml = renderDocument({
      page: notFoundPage,
      contentHtml: `<p>The page you were looking for does not exist. It may have been moved, or the link may point to a note that has not been written yet.</p><p><a href="index.html">Go to the homepage</a></p>`,
      crumbs: [],
      allPages,
      pagesByOutPath,
    });
    await fsp.writeFile(path.join(OUTPUT, "404.html"), notFoundHtml, "utf8");
  }

  // ---- Copy attachments ----
  let copied = 0;
  const queue = [...assets];
  async function worker() {
    while (queue.length) {
      const asset = queue.shift();
      const outFile = path.join(OUTPUT, asset.rel);
      await fsp.mkdir(path.dirname(outFile), { recursive: true });
      await fsp.copyFile(asset.abs, outFile);
      copied++;
    }
  }
  await Promise.all(Array.from({ length: 8 }, () => worker()));
  await fsp.writeFile(path.join(OUTPUT, ".nojekyll"), "");

  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`✓ Built ${allPages.length} pages and copied ${copied} files → ${path.relative(ROOT, OUTPUT)} (${elapsed}s)`);
  if (warnings.size) {
    console.log(`  Unresolved links (rendered as plain text, no 404s): ${[...warnings].slice(0, 20).join(", ")}${warnings.size > 20 ? " …" : ""}`);
  }
}

async function checkOutput() {
  const htmlFiles = [];
  async function collect(dir) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) await collect(abs);
      else if (entry.name.endsWith(".html")) htmlFiles.push(abs);
    }
  }
  await collect(OUTPUT);
  let checked = 0;
  const broken = [];
  for (const file of htmlFiles) {
    const html = await fsp.readFile(file, "utf8");
    const dir = path.dirname(file);
    const re = /(?:href|src)="([^"]+)"/g;
    let match;
    while ((match = re.exec(html))) {
      const url = match[1];
      if (/^(https?:|mailto:|tel:|data:|#)/.test(url)) continue;
      const clean = url.split("#")[0].split("?")[0];
      if (!clean) continue;
      const target = path.resolve(dir, decodeURIComponent(clean));
      checked++;
      if (!fs.existsSync(target)) {
        broken.push(`${path.relative(OUTPUT, file)} -> ${url}`);
      }
    }
  }
  if (broken.length) {
    for (const item of broken.slice(0, 20)) console.warn(`  ✗ Broken local link: ${item}`);
    if (broken.length > 20) console.warn(`  … and ${broken.length - 20} more`);
  } else {
    console.log(`✓ Checked ${checked} local links and assets across ${htmlFiles.length} pages: none broken.`);
  }
  return broken.length;
}

function startServer(port = 8080) {
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
    ".ttf": "font/ttf",
    ".woff2": "font/woff2",
    ".json": "application/json",
    ".txt": "text/plain; charset=utf-8",
  };
  import("node:http").then(({ default: http }) => {
    http
      .createServer(async (req, res) => {
        try {
          const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
          let filePath = path.join(OUTPUT, urlPath);
          if (!filePath.startsWith(OUTPUT)) {
            res.writeHead(403);
            return res.end("Forbidden");
          }
          let stat = await fsp.stat(filePath).catch(() => null);
          if (stat && stat.isDirectory()) {
            filePath = path.join(filePath, "index.html");
            stat = await fsp.stat(filePath).catch(() => null);
          }
          if (!stat && !path.extname(filePath)) {
            const withHtml = `${filePath}.html`;
            const htmlStat = await fsp.stat(withHtml).catch(() => null);
            if (htmlStat) {
              filePath = withHtml;
              stat = htmlStat;
            }
          }
          if (!stat) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            return res.end("Not found");
          }
          const data = await fsp.readFile(filePath);
          res.writeHead(200, {
            "Content-Type": types[path.extname(filePath).toLowerCase()] || "application/octet-stream",
            "Cache-Control": "no-store",
          });
          res.end(data);
        } catch (error) {
          res.writeHead(500);
          res.end("Server error");
        }
      })
      .listen(port, () => {
        console.log(`Serving ${path.relative(ROOT, OUTPUT)} at http://localhost:${port}/`);
      });
  });
}

async function main() {
  await build();
  if (args.has("--check")) {
    const broken = await checkOutput();
    if (broken > 0) process.exitCode = 1;
  }
  if (args.has("--serve")) {
    startServer(Number(process.env.PORT) || 8080);
  }
  if (args.has("--watch")) {
    let timer = null;
    const ignored = new Set(["public", ".git", "node_modules", ".obsidian", ".quartz-cache"]);
    try {
      fs.watch(ROOT, { recursive: true }, (eventType, filename) => {
        if (!filename) return;
        const first = String(filename).split(path.sep)[0];
        if (ignored.has(first)) return;
        clearTimeout(timer);
        timer = setTimeout(async () => {
          try {
            await build();
          } catch (error) {
            console.error(error);
          }
        }, 180);
      });
      console.log("Watching for changes…");
    } catch (error) {
      console.warn("Watch mode unavailable:", error.message);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
