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

### Homepage / ongoing semester

The homepage (`index.html`) is the **ongoing semester's** `Finals` note if one
exists, otherwise its `Midterms` note. Set the ongoing semester with the bold
wikilink in `All Semesters.md`, e.g.:

```markdown
**[[Semester 4]]**
```

The build resolves that semester folder, picks its `Finals` note first and
falls back to `Midterms`, and serves that note as the index page. `All
Semesters` is a separate normal page (not a grid); its bold entry gets the
`ONGOING` pill.

If a root `index.md` exists, it still takes precedence as the homepage and can
use `cssclass: homepage` for the original designed landing-page styling.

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
