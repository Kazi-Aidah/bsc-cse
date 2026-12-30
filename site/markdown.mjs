import MarkdownIt from "markdown-it";

const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "svg",
  "avif",
  "bmp",
]);

export function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function slugify(value = "") {
  return String(value)
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function getExtension(target = "") {
  const clean = target.split("#")[0].split("|")[0].trim();
  const match = clean.match(/\.([a-zA-Z0-9]+)$/);
  return match ? match[1].toLowerCase() : "";
}

export function isImageTarget(target = "") {
  return IMAGE_EXTENSIONS.has(getExtension(target));
}

export function isPdfTarget(target = "") {
  return getExtension(target) === "pdf";
}

function parseWikiInner(inner = "") {
  // [[target#heading|label]]
  const pipeIndex = inner.indexOf("|");
  const beforePipe = pipeIndex === -1 ? inner : inner.slice(0, pipeIndex);
  const alias = pipeIndex === -1 ? null : inner.slice(pipeIndex + 1).trim();
  const hashIndex = beforePipe.indexOf("#");
  const target = (hashIndex === -1 ? beforePipe : beforePipe.slice(0, hashIndex)).trim();
  const heading = hashIndex === -1 ? null : beforePipe.slice(hashIndex + 1).trim();
  return { target, heading: heading || null, alias: alias || null };
}

function displayTarget(target = "") {
  const clean = target.replace(/\.md$/i, "");
  const parts = clean.split("/");
  return parts[parts.length - 1] || clean;
}

function renderWikilink(token, env, self) {
  const { target, heading, alias } = token.meta;
  const resolved = env.resolve(target);
  const label = alias || displayTarget(target);

  if (resolved.kind === "missing") {
    env.warnings.add(target || "(empty link)");
    const title = `No page named “${label}” yet`;
    return `<span class="wikilink wikilink--missing" title="${escapeHtml(title)}" aria-label="${escapeHtml(label)} (page not created yet)">${escapeHtml(label)}</span>`;
  }

  const href = env.hrefFor(resolved);
  const fragment = heading ? `#${slugify(heading)}` : "";
  const classes = ["wikilink", "internal"];
  if (resolved.kind === "asset") classes.push("file-link");
  if (resolved.kind === "folder") classes.push("folder-link");
  const title = resolved.kind === "page" || resolved.kind === "folder" ? "" : "";
  return `<a class="${classes.join(" ")}" href="${href}${fragment}"${title ? ` title="${escapeHtml(title)}"` : ""}>${escapeHtml(label)}</a>`;
}

function renderEmbed(token, env, block = false) {
  const { target, alias } = token.meta;
  const resolved = env.resolve(target);
  const label = alias || displayTarget(target);

  if (resolved.kind === "missing") {
    env.warnings.add(`embed:${target || "(empty)"}`);
    const tag = block ? "div" : "span";
    return `<${tag} class="embed embed--missing">Missing file: ${escapeHtml(label)}</${tag}>`;
  }

  if (resolved.kind === "asset") {
    const href = env.hrefFor(resolved);
    if (isImageTarget(target) || (resolved.item && isImageTarget(resolved.item.rel))) {
      const numericAlias = alias && /^\d+(x\d+)?$/.test(alias);
      const widthMatch = numericAlias ? alias.match(/^(\d+)/) : null;
      const widthAttr = widthMatch ? ` width="${widthMatch[1]}"` : "";
      const alt = !numericAlias && alias ? alias : displayTarget(target).replace(/\.(jpe?g|png|gif|webp|svg|avif|bmp)$/i, "");
      const img = `<img src="${href}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async"${widthAttr}>`;
      const figureClass = block ? "embed embed-image" : "embed embed-image embed-image--inline";
      const wrapped = `<a class="embed-image-link" href="${href}" aria-label="Open image: ${escapeHtml(alt)}">${img}</a>`;
      if (block) {
        return `<figure class="${figureClass}">${wrapped}</figure>`;
      }
      return `<span class="${figureClass}">${wrapped}</span>`;
    }

    const ext = getExtension(target).toUpperCase() || "FILE";
    const badge = `<span class="file-badge" aria-hidden="true">${escapeHtml(ext)}</span>`;
    if (isPdfTarget(target)) {
      return `<div class="embed embed-file"><a class="file-card" href="${href}">${badge}<span class="file-name">${escapeHtml(label)}</span><span class="sr-only"> (opens the PDF file)</span></a></div>`;
    }
    return `<div class="embed embed-file"><a class="file-card" href="${href}">${badge}<span class="file-name">${escapeHtml(label)}</span></a></div>`;
  }

  // Embedded notes are rendered as a clear link card (no recursive transclusion surprises).
  const href = env.hrefFor(resolved);
  return `<div class="embed embed-note"><a class="file-card" href="${href}"><span class="file-badge" aria-hidden="true">NOTE</span><span class="file-name">${escapeHtml(label)}</span></a></div>`;
}

function obsidianPlugin(md) {
  // ==highlight==
  md.inline.ruler.before("emphasis", "mark", function markRule(state, silent) {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x3d || state.src.charCodeAt(start + 1) !== 0x3d) return false;
    const end = state.src.indexOf("==", start + 2);
    if (end === -1 || end === start + 2) return false;
    const content = state.src.slice(start + 2, end);
    if (!content || /[\n]/.test(content)) return false;
    if (!silent) {
      state.push("mark_open", "mark", 1);
      const text = state.push("text", "", 0);
      text.content = content;
      state.push("mark_close", "mark", -1);
    }
    state.pos = end + 2;
    return true;
  });

  // [[wikilinks]] and inline ![[embeds]]
  md.inline.ruler.before("link", "obsidian_wikilink", function wikiRule(state, silent) {
    const start = state.pos;
    const src = state.src;
    let isEmbed = false;
    let openerLen = 0;
    if (src.startsWith("![[", start)) {
      isEmbed = true;
      openerLen = 3;
    } else if (src.startsWith("[[", start)) {
      openerLen = 2;
    } else {
      return false;
    }
    const close = src.indexOf("]]", start + openerLen);
    if (close === -1) return false;
    const inner = src.slice(start + openerLen, close);
    if (!inner.trim() || /[\n]/.test(inner)) return false;
    if (!silent) {
      const token = state.push(isEmbed ? "obsidian_embed_inline" : "obsidian_wikilink", "", 0);
      token.meta = parseWikiInner(inner);
    }
    state.pos = close + 2;
    return true;
  });

  // A whole line that is just ![[...]] becomes a block embed.
  md.block.ruler.before(
    "paragraph",
    "obsidian_embed_block",
    function embedBlockRule(state, startLine, endLine, silent) {
      const lineText = state.src
        .slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine])
        .trim();
      const match = lineText.match(/^!\[\[([^\]]+)\]\]$/);
      if (!match) return false;
      if (silent) return true;
      const token = state.push("obsidian_embed_block", "", 0);
      token.meta = parseWikiInner(match[1]);
      token.map = [startLine, startLine + 1];
      state.line = startLine + 1;
      return true;
    },
  );

  md.renderer.rules.obsidian_wikilink = (tokens, idx, options, env, self) =>
    renderWikilink(tokens[idx], env, self);
  md.renderer.rules.obsidian_embed_inline = (tokens, idx, options, env) =>
    renderEmbed(tokens[idx], env, false);
  md.renderer.rules.obsidian_embed_block = (tokens, idx, options, env) =>
    `<div class="embed-block">${renderEmbed(tokens[idx], env, true)}</div>`;

  md.renderer.rules.mark_open = () => "<mark>";
  md.renderer.rules.mark_close = () => "</mark>";

  // Heading ids for deep-linking / accessibility.
  const defaultHeadingOpen =
    md.renderer.rules.heading_open ||
    function (tokens, idx, options, env, self) {
      return self.renderToken(tokens, idx, options);
    };
  md.renderer.rules.heading_open = function (tokens, idx, options, env, self) {
    const inline = tokens[idx + 1];
    const text = inline && inline.type === "inline" ? inline.content : "";
    if (env && typeof env.slugify === "function") {
      tokens[idx].attrSet("id", env.slugify(text));
    }
    return defaultHeadingOpen(tokens, idx, options, env, self);
  };

  // Responsive tables: wrap in a horizontally scrollable region.
  md.renderer.rules.table_open = () => '<div class="table-wrap" role="region" aria-label="Table" tabindex="0"><table>';
  md.renderer.rules.table_close = () => "</table></div>";

  // Task lists (Obsidian checkboxes), rendered as disabled checkboxes.
  md.core.ruler.after("inline", "obsidian_tasks", function tasksRule(state) {
    for (let i = 0; i < state.tokens.length; i++) {
      const token = state.tokens[i];
      if (token.type !== "list_item_open") continue;
      const para = state.tokens[i + 1];
      const inline = state.tokens[i + 2];
      if (!para || para.type !== "paragraph_open" || !inline || inline.type !== "inline") continue;
      if (!inline.children || inline.children.length === 0) continue;
      const first = inline.children[0];
      if (first.type !== "text") continue;
      const match = first.content.match(/^\[([ xX])\]\s+/);
      if (!match) continue;
      const checked = match[1].toLowerCase() === "x";
      first.content = first.content.slice(match[0].length);
      const checkbox = new state.Token("html_inline", "", 0);
      checkbox.content = `<input type="checkbox" class="task-checkbox" disabled${checked ? " checked" : ""} aria-label="${checked ? "Done" : "Not done"}">`;
      inline.children.unshift(checkbox);
      token.attrJoin("class", "task-list-item");
    }
  });
}

export function createMarkdown() {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    breaks: true,
    typographer: false,
  });
  md.use(obsidianPlugin);
  return md;
}

export function renderMarkdown(md, source, env) {
  // Obsidian comments %% ... %% are hidden from the published site.
  const cleaned = String(source || "").replace(/%%[\s\S]*?%%/g, "");
  return md.render(cleaned, env);
}
