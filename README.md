# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

## NAMplifire engineering

Every user-visible NAMplifire firmware or editor change must update
[`src/amplifire/changelog.ts`](src/amplifire/changelog.ts), which supplies the landing page’s changelog,
in the same work. Follow the firmware repository's
[engineering checklist](../amplifire-nam/docs/firmware.md#editor-changelog-and-releases)
for release status, schema sync and editor builds.

The standalone NAMplifire build has two static entry points: `/` is the public
landing page and `/editor/` opens the existing editor. Run
`npx vite --config vite.namplifire.config.ts` for both during development, or
`npm run build:namplifire` to produce `dist-namplifire/`. Serve that whole directory,
including `editor/index.html`, `images/`, `assets/` and `firmware/`; no SPA rewrite
is needed. `NAMPLIFIRE_BASE=/namplifire/` builds both pages for a subdirectory.

The landing page uses its own CSS and a small feature-tour script. It does not
load the editor or connect to a pedal. Its screenshots show demo sessions;
update `public-namplifire/images/landing/` when the product visuals change.

## Vite setup

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/README.md) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type aware lint rules:

- Configure the top-level `parserOptions` property like this:

```js
export default tseslint.config({
  languageOptions: {
    // other options...
    parserOptions: {
      project: ['./tsconfig.node.json', './tsconfig.app.json'],
      tsconfigRootDir: import.meta.dirname,
    },
  },
})
```

- Replace `tseslint.configs.recommended` to `tseslint.configs.recommendedTypeChecked` or `tseslint.configs.strictTypeChecked`
- Optionally add `...tseslint.configs.stylisticTypeChecked`
- Install [eslint-plugin-react](https://github.com/jsx-eslint/eslint-plugin-react) and update the config:

```js
// eslint.config.js
import react from 'eslint-plugin-react'

export default tseslint.config({
  // Set the react version
  settings: { react: { version: '18.3' } },
  plugins: {
    // Add the react plugin
    react,
  },
  rules: {
    // other rules...
    // Enable its recommended rules
    ...react.configs.recommended.rules,
    ...react.configs['jsx-runtime'].rules,
  },
})
```
