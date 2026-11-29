import { importRecipe } from './import.mjs';

self.onmessage = async ({ data: { url, allowProxy } }) => {
  self.postMessage(await importRecipe(url, { allowProxy }));
};
