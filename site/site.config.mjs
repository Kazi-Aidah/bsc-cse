// Site-wide settings. Edit freely — notes themselves stay in the vault root.
export default {
  siteTitle: "CSE 261D (68)",
  siteDescription:
    "A website built and maintained by Kazi Aidah Haque to make academic information easily accessible to my batch.",
  // Output folder (relative to this vault's root)
  outputDir: "public",
  // Files/folders that are never published. Dot-folders are always skipped.
  excludeDirs: ["node_modules", "public", "site", "PERSONAL", "private", "templates"],
  excludeFiles: ["README.md", "package.json", "package-lock.json", "CNAME"],
  // Optional: a note whose frontmatter says `draft: true` or `publish: false` is skipped.
  homepage: "index",
};
