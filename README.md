# Sedap

A restaurant admin dashboard template built with [Hummingbird](https://hbui.dev) and [Tailwind CSS](https://tailwindcss.com). Plain HTML, powered by Vite.

## Features

- **Dashboard page** with stat cards, pie charts, an order trend, a two-year revenue chart, a customer map ([ECharts](https://echarts.apache.org)) and a scrollable customer review row.
- **Sign In and Sign Up pages** with a brand panel and a password show/hide toggle.
- **Responsive layout:** the sidebar turns into an offcanvas menu on small screens.
- **Themed the Hummingbird way:** the Sedap look comes from overriding Hummingbird's theme variables and component variables in one file, so every button, card, input and nav item picks it up.
- **Plain HTML output:** the built `dist/` folder opens straight from disk and works on any static host.

## Quick start

### Use the ready-made HTML

No install needed. Open `dist/index.html` in your browser, or upload the `dist/` folder to any static host.

### Customize and rebuild

Requires **Node.js 20.19+** and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev          # http://localhost:3000
```

| Command        | What it does                                              |
| -------------- | --------------------------------------------------------- |
| `pnpm dev`     | Start the dev server with live reload                     |
| `pnpm build`   | Build static HTML, CSS and JS into `dist/`                |
| `pnpm preview` | Serve the production build locally                        |
| `pnpm zip`     | Build, then package source + `dist/` into `release/*.zip` |
| `pnpm format`  | Format the JS, CSS, JSON and Markdown files               |

## Folder structure

```
sedap/
├── index.html                 # Dashboard page
├── signin.html                # Sign In page
├── signup.html                # Sign Up page
├── src/
│   ├── partials/              # Layouts (dashboard + auth), sidebar, topbar, logo, card menu, form parts
│   │   └── icons/             # Lucide icons as partials: {{> icons/bell}}
│   ├── data/site.json         # Brand, user, navigation, stats, charts and reviews
│   ├── css/style.css          # Tailwind + Hummingbird + the Sedap theme
│   ├── js/main.js             # Hummingbird JS, review scroller, password toggle
│   └── js/dashboard.js        # Charts and card controls
├── public/                    # Copied as-is (favicon, images)
├── build/
│   ├── html-kit.js            # Vite plugin: Handlebars partials + site data
│   ├── classic-scripts.js     # Lets dist/ open straight from disk (file://)
│   └── zip.js                 # Packages the release zip (pnpm zip)
└── vite.config.js
```

Pages are plain HTML with a few [Handlebars](https://handlebarsjs.com) tags, rendered at build time. To add a page, create an `.html` file in the project root using the layout:

```hbs
{{#> layout page="orders" title="Order List"}}
  <h2 class="mb-6 text-[2rem] font-semibold text-muted">Order List</h2>
{{/layout}}
```

Then give its `nav` item in `src/data/site.json` a `"page": "orders"` and `"href": "orders.html"`. Items without an `href` show as disabled.

## Customizing

All styling lives in `src/css/style.css`, in two layers:

1. **Theme variables** in `@theme`: brand colors (`--color-primary`, `--color-secondary`, `--color-info`, `--color-danger`, `--color-warning`; each `-lighter` shade is the color at 15%), surfaces (`--background-color-*`), text (`--text-color-*`), borders, the font and the shared input/button scale (`--input-btn-*`). Change a value here and it updates everywhere.
2. **Component variables**: one block per component (`.btn`, `.card`, `.form-control`, `.list-group`, ...) sets Hummingbird's `--btn-*`, `--card-*`, `--list-group-*` variables. For example, every button is 47px tall with 14px corners because of `.btn { --btn-height: 2.9375rem; }` and `--input-btn-border-radius: 14px`.

See [Theming](https://hbui.dev/docs/customize/theming) and [Component customization](https://hbui.dev/docs/customize/component).

- **Font:** change `--font-sans` in `src/css/style.css` and the Google Fonts link in `src/partials/head.hbs`.
- **Icons:** add any [Lucide](https://lucide.dev) SVG to `src/partials/icons/` and use it by file name.

## Credits

- [Hummingbird](https://hbui.dev), [Tailwind CSS](https://tailwindcss.com), [Vite](https://vite.dev), [Handlebars](https://handlebarsjs.com)
- [ECharts](https://echarts.apache.org) (Apache 2.0), [Lucide](https://lucide.dev) icons (ISC)
- Crafted by [ThemeWagon](https://themewagon.com)

## License

Released under the [MIT License](LICENSE).
