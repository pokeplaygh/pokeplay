// A Pokémon's sprite file: <species><form><shiny>.png, e.g. absolhalloweenshiny.png. A form is a
// costume (the Witch's 5% Halloween form): it changes the picture and nothing else.
export const monSprite = (species: string, shiny?: boolean, form?: string): string =>
  `${String(species).toLowerCase()}${form ?? ""}${shiny ? "shiny" : ""}`;

const FORMS = ["halloween"];
/** The original did not draw every species in every form (an evolution may have none). A costume
 *  sprite that fails to load falls back to the plain one, once. */
export function installFormFallback(): void {
  document.addEventListener("error", (e) => {
    const img = e.target as HTMLImageElement | null;
    if (!img || img.tagName !== "IMG" || img.dataset.formTried) return;
    const m = /^(.*\/pokemon\/(?:front|back)\/)([a-z0-9-]+?)(shiny)?\.png$/.exec(img.getAttribute("src") ?? "");
    const form = m && FORMS.find((f) => m[2].endsWith(f));
    if (!m || !form) return;
    img.dataset.formTried = "1";
    img.src = `${m[1]}${m[2].slice(0, -form.length)}${m[3] ?? ""}.png`;
  }, true);
}
