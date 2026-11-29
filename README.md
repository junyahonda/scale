# Scale

A phone-first recipe scaler for [scale.junyahonda.com](https://scale.junyahonda.com).
Paste recipe text (one ingredient per line works best), check the original servings,
then use the stepper to scale quantities. Original measurements are available alongside
US cup and spoon conversions to ml or approximate grams. Ingredients without a known
density stay in ml, and instructions and unmeasured ingredients are kept as written.
The app makes no API calls and saves the current recipe and preferences in local storage.

## Development

Use Node.js 24 and run `node --test` from the repository root. To open the site locally,
run `python3 -m http.server 8000 --directory site` and visit http://localhost:8000.
No install or build is required.

## Deployment

GitHub Actions run the tests and publish `site/` to GitHub Pages on merges to `main`.
Pages uses the GitHub Actions source and custom domain `scale.junyahonda.com`.
