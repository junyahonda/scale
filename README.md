# Scale

A phone-first recipe scaler for [scale.junyahonda.com](https://scale.junyahonda.com).
Paste recipe text (one ingredient per line works best), check the original servings,
then use the stepper to scale quantities. Original measurements are available alongside
US cup and spoon conversions to ml or approximate grams. Ingredients without a known
density stay in ml, and instructions and unmeasured ingredients are kept as written.
Scale saves the current recipe and preferences in local storage. It has no accounts,
analytics or backend for recipes.

## Importing a link

Use **Import a link** or paste a public recipe link into the text box. Scale reads
recipe details published as schema.org data. Review the link and tap **Import recipe**.
Scale asks before replacing an existing recipe, then requests the page directly from
the recipe site without loading its scripts or other page resources. Many sites block
cross-origin requests or don't publish recipe data. You can allow the optional AllOrigins
and CodeTabs proxies, or use **Paste text instead**. If you opt in to proxies, the
public link (including its query string) is sent to a proxy when direct import fails.
Do not import private or signed links. Saved recipes are not uploaded.

On Android Chrome, install **Scale** from the browser menu to send a public recipe
link to it from the Android share sheet. Shared links use the same proxy preference
and fallback as links pasted into Scale. The installed service worker handles the
share on the device rather than putting the link in a request to the site host.

## Development

Use Node.js 24 and run `node --test` from the repository root. To open the site locally,
run `python3 -m http.server 8000 --directory site` and visit http://localhost:8000.
No install or build is required.

## Deployment

GitHub Actions run the tests and publish `site/` to GitHub Pages on merges to `main`.
Pages uses the GitHub Actions source and custom domain `scale.junyahonda.com`.
