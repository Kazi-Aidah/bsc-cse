# BSC-CSE site (Obsidian vault + static website)

This folder is **both** an Obsidian vault and the source for the
`https://kazi-aidah.github.io/bsc-cse/` website.

- `BSC-CSE/` (the original vault) is left untouched.
- `bsc-cse-site/` is a copy of that vault (without `PERSONAL/`) plus a small,
  dependency-light site generator in `site/`. There is no Quartz plugin system:
  markdown and wikilinks are handled by `site/markdown.mjs` and `site/build.mjs`.
- Edit the `.md` files in this folder in Obsidian as usual. Run the build and
  the styling is applied to the generated pages.

## Everyday workflow

```bash
# preview with live rebuild at http://localhost:8080
npm run dev

# build the plain HTML/CSS/JS site into public/
npm run build

# build + verify every local link/asset resolves
npm run check
```

Pushing to `v5` (or `main`) triggers `.github/workflows/deploy.yml`, which
builds `public/` and deploys it to GitHub Pages.

## Writing pages

Everything is plain Obsidian markdown:

- `[[Note]]`, `[[Note|label]]`, `[[Note#Heading]]`
- `![[image.jpg]]`, `![[file.pdf]]`
- `==highlight==`, `%%hidden comment%%`, tables, task lists, code, raw HTML
- frontmatter `title`, `aliases`, `permalink`, `draft: true`, and
  `cssclass` / `cssclasses`
- `PERSONAL/` is never published (not copied into this folder).

### Homepage

`index.md` is the homepage. Its frontmatter sets the CSS class and the
current semester shown above “All Semesters”:

```yaml
---
cssclass: homepage
aliases:
  - All Semesters
current_semester: "YEAR-1/Semester 3"
---
```

The build renders that folder's `Finals` note if one exists, otherwise its
`Midterms` note, directly on the homepage with quick links to both. Update
`current_semester` in Obsidian when a new semester starts.

The design styling is scoped to `.homepage`, so ordinary notes keep normal
markdown rendering. On the homepage:

- `# Hello!` renders in **Cause** display type and the paragraph after it is
  the subtitle.
- `***` is the divider.
- Each `[[wikilink]]` becomes a rounded semester card.
- A **bold wikilink** — `**[[Semester 1]]**` — gets the red outline and the
  `ONGOING` pill automatically (CSS `::after`).
- `aliases: [All Semesters]` makes existing `[[All Semesters]]` links across
  the vault resolve to the homepage.

### Design tokens

Colours, fonts, spacing and component styling live in
`site/static/site.css`. They come from the `Mobile Homepage` frame in
`Documents/DesignEeep/BSC-CSE.design`:

- Light/dark tokens: `bg-pri`, `bg-sec`, `bg-ter`, `bg-element`,
  `accent-blue`, `accent-red`, `accent-gold`, `txt-n`, `txt-m`, `txt-o`,
  `color-red`, `color-blue`, `color-gold`, `border-1`.
- Fonts: **Golos Text** everywhere; **Sour Gummy** is used only for the
  homepage `Hello!` heading. Both are self-hosted from `site/static/fonts/`.
- The site follows `prefers-color-scheme` and has an accessible theme toggle
  (persisted in `localStorage`), skip link, visible focus rings, breadcrumbs,
  semantic landmarks and reduced-motion support.

### Files that are not notes

`site/`, `package.json`, `README.md`, `node_modules/`, `public/`, dot-folders
and `PERSONAL/` are excluded from the generated site. Add new notes anywhere
else at the vault root as usual.

If a wikilink points at a note that does not exist yet, it is rendered as
plain text (with a tooltip saying no page exists yet) instead of a broken 404
link. Generate a folder page by having notes inside a folder; `[[Semester 3]]`
will resolve to `YEAR-1/Semester 3` while that folder name is unique.
