# Mealplan

A Backtick extension for planning what to eat. It adds a **Mealplan** entry to the workspace sidebar and opens a day-by-day plan at `/w/<slug>/mealplan`.

A day can hold one recipe or a short note such as leftovers. Recipes are ordinary notes whose frontmatter sets `type: recipe`. The plan reads the ingredient and method headings, including translated headings such as `ingredientsHeading` and `methodHeading`, and groups method steps when the note uses level-three headings.

The page uses Backtick’s own frame, dialog, input and button components. Plans are stored for the workspace, so members share the same days. The workspace owner activates **Mealplan** under **Settings → Plugins** after an administrator installs the archive.

## Build

Use Node 22 and npm from this directory.

```sh
npm ci
npm test
```

`npm run build` writes **plugin.zip**. `npm run watch` rebuilds it while `BACKTICK_EXTENSION_DIR` points at this checkout. See [docs/getting-started.md](docs/getting-started.md) for the local loader and [docs/install-and-run.md](docs/install-and-run.md) for a normal install.
