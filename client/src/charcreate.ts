// First-login Character Creation screen — a faithful recreation of the original
// game's creator (gender, skin tone, hair + colour, eyes + colour, face, shirt +
// colour, pants + colour) with a live, rotatable, animated paperdoll preview.
// Pure DOM + canvas (runs in the boot gate, before Phaser). Resolves with the
// chosen Appearance when the user confirms.
import {
  loadManifest, getManifest, defaultAppearance, composeSheet, drawFrameTo,
  DIR_ROW, ROTATE_ORDER, WALK_STEP_OFFSETS, WALK_STEP_MS, type Appearance, type RGB, type Manifest,
} from "./paperdoll";

const STYLE = `
#pp-cc{position:fixed;inset:0;z-index:10010;display:flex;align-items:center;justify-content:center;
  font-family:"Baloo 2",system-ui,sans-serif;color:#fff;
  background:radial-gradient(120% 90% at 50% 0%,#16304d,#060c16 80%);}
#pp-cc .cc-card{width:min(760px,96vw);max-height:94vh;overflow:auto;background:rgba(10,16,28,.82);
  border:3px solid rgba(255,203,5,.5);border-radius:20px;padding:18px 20px 20px;
  box-shadow:0 18px 50px rgba(0,0,0,.55);}
#pp-cc h2{margin:0 0 12px;text-align:center;font-size:1.4rem;color:#ffcb05;text-shadow:0 2px 4px #000;}
#pp-cc .cc-main{display:flex;gap:18px;align-items:flex-start;}
#pp-cc .cc-preview{flex:none;width:230px;display:flex;flex-direction:column;align-items:center;gap:10px;}
/* The doll canvas is 192x240 (64x80 cell at 3x) — the stage must clear that or the
   sprite gets clipped top and bottom. Dark stage w/ an overhead spotlight so the
   trainer reads against the card instead of sitting on a white slab. */
#pp-cc .cc-stage{position:relative;width:216px;height:256px;display:flex;align-items:center;justify-content:center;
  background:
    radial-gradient(76% 58% at 50% 28%,rgba(255,203,5,.13),rgba(255,203,5,0) 68%),
    linear-gradient(180deg,#1b2740 0%,#121b2c 55%,#0b1220 100%);
  border:2px solid rgba(255,203,5,.38);border-radius:16px;overflow:hidden;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.07),inset 0 -28px 36px rgba(0,0,0,.45),
    0 8px 20px rgba(0,0,0,.5);}
/* Soft ground shadow under the trainer's feet. The 192x240 canvas is centred, and
   the sprite's feet land ~25px above the stage floor — so the disc is centred there. */
#pp-cc .cc-stage::after{content:"";position:absolute;left:50%;bottom:16px;transform:translateX(-50%);
  width:96px;height:18px;border-radius:50%;
  background:radial-gradient(closest-side,rgba(0,0,0,.62),rgba(0,0,0,0));}
#pp-cc canvas.cc-doll{position:relative;z-index:1;image-rendering:pixelated;
  filter:drop-shadow(0 3px 4px rgba(0,0,0,.55));}
#pp-cc .cc-rotate{display:flex;gap:10px;}
#pp-cc .cc-controls{flex:1;min-width:0;}
#pp-cc .cc-tabs{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:12px;}
#pp-cc .cc-tab{font-family:inherit;font-weight:700;font-size:.86rem;cursor:pointer;color:#cfd9e8;
  background:rgba(0,0,0,.3);border:2px solid rgba(255,203,5,.25);border-radius:10px;padding:6px 12px;}
#pp-cc .cc-tab.sel{background:#ffcb05;color:#5a3b00;border-color:#e0a800;}
#pp-cc .cc-panel{background:rgba(0,0,0,.28);border:2px solid rgba(255,255,255,.08);border-radius:12px;
  padding:14px;min-height:150px;}
#pp-cc .cc-rowlabel{font-weight:700;color:#bcd0e8;margin:0 0 7px;font-size:.92rem;}
#pp-cc .cc-stepper{display:flex;align-items:center;gap:10px;margin-bottom:14px;}
#pp-cc .cc-stepval{flex:1;text-align:center;font-weight:800;font-size:1rem;
  background:rgba(0,0,0,.35);border-radius:9px;padding:7px;border:2px solid rgba(255,203,5,.3);}
#pp-cc .cc-swatches{display:flex;flex-wrap:wrap;gap:8px;}
#pp-cc .cc-swatch{width:34px;height:34px;border-radius:50%;cursor:pointer;border:3px solid rgba(255,255,255,.25);}
#pp-cc .cc-swatch.sel{border-color:#ffcb05;box-shadow:0 0 0 2px #ffcb05;}
#pp-cc .cc-toggle{display:flex;gap:8px;margin-bottom:16px;}
#pp-cc .cc-toggle button{flex:1;}
#pp-cc .cc-slider{display:flex;align-items:center;gap:9px;margin:7px 0;}
#pp-cc .cc-slider label{width:14px;font-weight:800;color:#bcd0e8;}
#pp-cc .cc-slider input[type=range]{flex:1;accent-color:#ffcb05;}
#pp-cc .cc-colorrow{display:flex;align-items:center;gap:12px;margin-top:6px;}
#pp-cc .cc-colorprev{width:42px;height:42px;border-radius:9px;border:2px solid rgba(255,255,255,.3);flex:none;
  padding:0;cursor:pointer;background:none;-webkit-appearance:none;appearance:none;}
#pp-cc .cc-colorprev::-webkit-color-swatch-wrapper{padding:0;}
#pp-cc .cc-colorprev::-webkit-color-swatch{border:none;border-radius:7px;}
#pp-cc .cc-colorprev::-moz-color-swatch{border:none;border-radius:7px;}
#pp-cc button.cc-b{font-family:inherit;font-weight:800;cursor:pointer;border-radius:10px;
  border:2px solid rgba(255,203,5,.4);background:rgba(0,0,0,.35);color:#fff;padding:7px 12px;font-size:.9rem;}
#pp-cc button.cc-b:hover{filter:brightness(1.15);}
#pp-cc button.cc-b.on{background:#ffcb05;color:#5a3b00;border-color:#e0a800;}
#pp-cc button.cc-arrow{width:40px;font-size:1.1rem;}
#pp-cc .cc-foot{display:flex;gap:10px;align-items:center;margin-top:16px;}
#pp-cc .cc-foot .sp{flex:1;}
#pp-cc button.cc-main{font-family:inherit;font-weight:800;font-size:1.05rem;cursor:pointer;padding:12px 22px;
  border-radius:13px;border:3px solid #b81f00;background:#e3350d;color:#fff;box-shadow:0 5px 0 rgba(0,0,0,.3);}
#pp-cc button.cc-main.gold{background:#ffcb05;color:#5a3b00;border-color:#e0a800;}
#pp-cc button.cc-main:active{transform:translateY(3px);box-shadow:0 2px 0 rgba(0,0,0,.3);}
#pp-cc .cc-confirm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  background:rgba(0,0,0,.6);}
#pp-cc .cc-confirm .box{background:rgba(12,18,32,.95);border:3px solid rgba(255,203,5,.5);border-radius:18px;
  padding:26px 30px;text-align:center;width:min(360px,90vw);}
#pp-cc .cc-confirm p{margin:0 0 20px;font-weight:600;}
#pp-cc .cc-confirm .btns{display:flex;gap:12px;justify-content:center;}
/* Red & stone, like the Credit Shop and Collector Crypt windows (owner's call 2026-12-16). */
#pp-cc .cc-card{background:#cfccc6;border:4px solid #9a3b30;border-radius:10px;color:#2b2a28;padding-top:0;
  box-shadow:0 18px 50px rgba(0,0,0,.6);}
#pp-cc h2{margin:0 -20px 14px;padding:9px 12px;color:#fff;text-shadow:0 1px 1px #4a1109;
  background:linear-gradient(#b34a3d,#8f3427);border-bottom:1px solid #7e2b22;}
#pp-cc .cc-stage{background:radial-gradient(76% 58% at 50% 28%,#fbfaf7,#dcd8d0 70%,#c9c5bd);
  border:2px solid #8f8c85;box-shadow:inset 0 0 0 3px rgba(192,74,55,.35),0 2px 6px rgba(0,0,0,.25);}
#pp-cc .cc-stage::after{background:radial-gradient(closest-side,rgba(0,0,0,.3),rgba(0,0,0,0));}
#pp-cc canvas.cc-doll{filter:drop-shadow(0 3px 3px rgba(0,0,0,.3));}
#pp-cc .cc-tab{color:#3a3936;background:#eceae6;border:1px solid #8f8c85;border-radius:6px;}
#pp-cc .cc-tab.sel{background:linear-gradient(#cf5442,#a5352a);color:#fff;border-color:#7e2b22;text-shadow:0 1px 1px #5a140b;}
#pp-cc .cc-panel{background:#eceae6;border:1px solid #8f8c85;border-top:3px solid #c04a37;border-radius:6px;}
#pp-cc .cc-rowlabel,#pp-cc .cc-slider label{color:#5b5955;}
#pp-cc .cc-stepval{background:#fff;border:1px solid #8f8c85;color:#2b2a28;}
#pp-cc .cc-swatch{border-color:#8f8c85;}
#pp-cc .cc-swatch.sel{border-color:#c04a37;box-shadow:0 0 0 2px #c04a37;}
#pp-cc .cc-slider input[type=range]{accent-color:#c04a37;}
#pp-cc .cc-colorprev{border-color:#8f8c85;}
#pp-cc button.cc-b{border:1px solid #8f8c85;background:linear-gradient(#f7f5f1,#dedad3);color:#2b2a28;border-radius:6px;}
#pp-cc button.cc-b.on{background:linear-gradient(#cf5442,#a5352a);color:#fff;border-color:#7e2b22;}
#pp-cc button.cc-main{border-radius:8px;border:1px solid #7e2b22;background:linear-gradient(#cf5442,#a5352a);
  text-shadow:0 1px 1px #5a140b;box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 3px 0 #7e2b22;}
#pp-cc button.cc-main.gold{background:linear-gradient(#ffc93c,#e79a00);color:#fff;border-color:#a86c00;
  text-shadow:0 1px 1px #6b4300;box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 3px 0 #a86c00;}
#pp-cc .cc-confirm .box{background:#cfccc6;border:4px solid #9a3b30;border-radius:10px;color:#2b2a28;
  box-shadow:inset 0 6px 0 #b34a3d,0 12px 30px rgba(0,0,0,.5);}
`;

const SKIN_CSS: Record<string, string> = {
  White: "#ffd9b8", Black: "#5a3a28", Brown: "#a9714b", Pale: "#ffe6cf", Tan: "#d39a63", Yellow: "#f2cd8b",
};
const FACE_LABEL: Record<string, string> = { Goatee1: "Goatee 1", Goatee2: "Goatee 2", Blush: "Blush" };

const rand = (n: number) => Math.floor(Math.random() * n);
const randColor = (): RGB => [rand(256), rand(256), rand(256)];
const toHex = (c: RGB) => "#" + c.map((v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, "0")).join("");
const fromHex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as RGB;

export function runCharacterCreation(initialGender: "Male" | "Female" = "Male"): Promise<Appearance> {
  return new Promise(async (resolve) => {
    await loadManifest();
    const m: Manifest = getManifest();
    const a: Appearance = { ...defaultAppearance(), gender: initialGender };
    if (initialGender === "Female") { a.shirt = "Female1_Shirt"; a.pants = "Female1_Pants"; }

    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.appendChild(style);
    const root = document.createElement("div");
    root.id = "pp-cc";
    root.innerHTML = `<div class="cc-card">
      <h2>Create Your Trainer</h2>
      <div class="cc-main">
        <div class="cc-preview">
          <div class="cc-stage"><canvas class="cc-doll"></canvas></div>
          <div class="cc-rotate">
            <button class="cc-b cc-arrow" data-rot="-1">⟲</button>
            <button class="cc-b cc-arrow" data-rot="1">⟳</button>
          </div>
        </div>
        <div class="cc-controls">
          <div class="cc-tabs"></div>
          <div class="cc-panel"></div>
        </div>
      </div>
      <div class="cc-foot">
        <button class="cc-main" data-act="rand">Randomize</button>
        <span class="sp"></span>
        <button class="cc-main gold" data-act="confirm">Confirm</button>
      </div>
    </div>`;
    document.body.appendChild(root);

    const doll = root.querySelector<HTMLCanvasElement>("canvas.cc-doll")!;
    const tabsEl = root.querySelector<HTMLElement>(".cc-tabs")!;
    const panelEl = root.querySelector<HTMLElement>(".cc-panel")!;

    // --- live preview (recompose debounced; animate walk cycle) ----------
    let sheet: HTMLCanvasElement | null = null;
    let facing = 0; // index into ROTATE_ORDER
    let animFrame = 0;
    let composeToken = 0;
    async function recompose() {
      const token = ++composeToken;
      const c = await composeSheet(a);
      if (token !== composeToken) return; // a newer change superseded us
      sheet = c;
    }
    function tick() {
      if (sheet) {
        const dir = ROTATE_ORDER[facing];
        const base = DIR_ROW[dir] * 14;
        // Same two-step walk as in-game: only hands + legs move, head/body still.
        drawFrameTo(doll, sheet, base + WALK_STEP_OFFSETS[animFrame % WALK_STEP_OFFSETS.length], 3);
      }
    }
    // Same pace as the in-game walk (WALK_STEP_MS), so the preview and the world
    // character animate identically.
    const animTimer = setInterval(() => { animFrame = (animFrame + 1) % WALK_STEP_OFFSETS.length; tick(); }, WALK_STEP_MS);
    let drawTimer: ReturnType<typeof setInterval> | null = setInterval(tick, 60);
    let recomposeT: ReturnType<typeof setTimeout> | null = null;
    function changed() {
      if (recomposeT) clearTimeout(recomposeT);
      recomposeT = setTimeout(() => recompose().then(tick), 30);
    }

    // --- tabs ------------------------------------------------------------
    const TABS = ["Body", "Hair", "Eyes", "Face", "Shirt", "Pants"] as const;
    let activeTab: (typeof TABS)[number] = "Body";
    function renderTabs() {
      tabsEl.innerHTML = "";
      for (const t of TABS) {
        const b = document.createElement("button");
        b.className = "cc-tab" + (t === activeTab ? " sel" : "");
        b.textContent = t;
        b.onclick = () => { activeTab = t; renderTabs(); renderPanel(); };
        tabsEl.appendChild(b);
      }
    }

    // --- reusable control builders ---------------------------------------
    function stepper(label: string, value: string, onPrev: () => void, onNext: () => void): HTMLElement {
      const wrap = document.createElement("div");
      wrap.innerHTML = `<p class="cc-rowlabel">${label}</p>
        <div class="cc-stepper"><button class="cc-b cc-arrow" data-p>◀</button>
        <div class="cc-stepval">${value}</div>
        <button class="cc-b cc-arrow" data-n>▶</button></div>`;
      wrap.querySelector("[data-p]")!.addEventListener("click", onPrev);
      wrap.querySelector("[data-n]")!.addEventListener("click", onNext);
      return wrap;
    }
    function colorControl(label: string, get: () => RGB, set: (c: RGB) => void): HTMLElement {
      const wrap = document.createElement("div");
      const c = get();
      wrap.innerHTML = `<p class="cc-rowlabel">${label}</p>
        <div class="cc-colorrow"><input type="color" class="cc-colorprev" value="${toHex(c)}" title="Pick a colour">
        <div style="flex:1">
          ${["R", "G", "B"].map((ch, i) => `<div class="cc-slider"><label>${ch}</label>
            <input type="range" min="0" max="255" value="${c[i]}" data-ch="${i}"></div>`).join("")}
        </div>
        <button class="cc-b" data-rnd title="Random colour">🎲</button></div>`;
      const picker = wrap.querySelector<HTMLInputElement>(".cc-colorprev")!;
      const sliders = [...wrap.querySelectorAll<HTMLInputElement>("input[data-ch]")];
      // apply commits the colour + keeps the picker swatch in sync; sync also updates the sliders.
      const apply = (c: RGB) => { set(c); picker.value = toHex(c); changed(); };
      const sync = (c: RGB) => sliders.forEach((inp, i) => (inp.value = String(c[i])));
      sliders.forEach((inp) => {
        inp.oninput = () => { const cc = get().slice() as RGB; cc[+inp.dataset.ch!] = +inp.value; apply(cc); };
      });
      picker.oninput = () => { const cc = fromHex(picker.value); sync(cc); apply(cc); };
      wrap.querySelector("[data-rnd]")!.addEventListener("click", () => { const cc = randColor(); sync(cc); apply(cc); });
      return wrap;
    }

    // helpers to move within an option list and keep position on gender swap
    const hairList = () => m.hair[a.gender];
    const shirtList = () => m.shirts[a.gender];
    const pantsList = () => m.pants[a.gender];
    const faceList: (string | null)[] = [null, ...m.faces];

    function renderPanel() {
      panelEl.innerHTML = "";
      if (activeTab === "Body") {
        // gender toggle
        const tog = document.createElement("div");
        tog.className = "cc-toggle";
        tog.innerHTML = `<button class="cc-b ${a.gender === "Male" ? "on" : ""}" data-g="Male">♂ Male</button>
          <button class="cc-b ${a.gender === "Female" ? "on" : ""}" data-g="Female">♀ Female</button>`;
        tog.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) =>
          (b.onclick = () => setGender(b.dataset.g as "Male" | "Female")));
        panelEl.appendChild(tog);
        // skin swatches
        const lab = document.createElement("p");
        lab.className = "cc-rowlabel";
        lab.textContent = "Skin tone";
        panelEl.appendChild(lab);
        const sw = document.createElement("div");
        sw.className = "cc-swatches";
        for (const tone of m.skinTones) {
          const s = document.createElement("div");
          s.className = "cc-swatch" + (a.skin === tone ? " sel" : "");
          s.style.background = SKIN_CSS[tone] ?? "#ccc";
          s.title = tone;
          s.onclick = () => { a.skin = tone; renderPanel(); changed(); };
          sw.appendChild(s);
        }
        panelEl.appendChild(sw);
      } else if (activeTab === "Hair") {
        const list = hairList();
        const pos = Math.max(0, list.indexOf(a.hair));
        panelEl.appendChild(stepper("Hair style", `Style ${pos + 1} / ${list.length}`,
          () => { a.hair = list[(pos - 1 + list.length) % list.length]; renderPanel(); changed(); },
          () => { a.hair = list[(pos + 1) % list.length]; renderPanel(); changed(); }));
        panelEl.appendChild(colorControl("Hair colour", () => a.hairColor, (c) => (a.hairColor = c)));
      } else if (activeTab === "Eyes") {
        const list = m.eyes;
        const pos = Math.max(0, list.indexOf(a.eyes));
        panelEl.appendChild(stepper("Eye style", `Style ${pos + 1} / ${list.length}`,
          () => { a.eyes = list[(pos - 1 + list.length) % list.length]; renderPanel(); changed(); },
          () => { a.eyes = list[(pos + 1) % list.length]; renderPanel(); changed(); }));
        if (m.eyesWithColor.includes(a.eyes))
          panelEl.appendChild(colorControl("Eye colour", () => a.eyeColor, (c) => (a.eyeColor = c)));
      } else if (activeTab === "Face") {
        const pos = Math.max(0, faceList.indexOf(a.face));
        const label = a.face ? FACE_LABEL[a.face] : "None";
        panelEl.appendChild(stepper("Facial feature", label,
          () => { a.face = faceList[(pos - 1 + faceList.length) % faceList.length]; renderPanel(); changed(); },
          () => { a.face = faceList[(pos + 1) % faceList.length]; renderPanel(); changed(); }));
      } else if (activeTab === "Shirt") {
        const list = shirtList();
        const pos = Math.max(0, list.indexOf(a.shirt));
        panelEl.appendChild(stepper("Shirt", `Style ${pos + 1} / ${list.length}`,
          () => { a.shirt = list[(pos - 1 + list.length) % list.length]; renderPanel(); changed(); },
          () => { a.shirt = list[(pos + 1) % list.length]; renderPanel(); changed(); }));
        panelEl.appendChild(colorControl("Shirt colour", () => a.shirtColor, (c) => (a.shirtColor = c)));
      } else if (activeTab === "Pants") {
        const list = pantsList();
        const pos = Math.max(0, list.indexOf(a.pants));
        panelEl.appendChild(stepper("Pants", `Style ${pos + 1} / ${list.length}`,
          () => { a.pants = list[(pos - 1 + list.length) % list.length]; renderPanel(); changed(); },
          () => { a.pants = list[(pos + 1) % list.length]; renderPanel(); changed(); }));
        panelEl.appendChild(colorControl("Pants colour", () => a.pantsColor, (c) => (a.pantsColor = c)));
      }
    }

    function setGender(g: "Male" | "Female") {
      if (a.gender === g) return;
      // keep the same option POSITION when switching gendered lists
      const hp = Math.max(0, hairList().indexOf(a.hair));
      const sp = Math.max(0, shirtList().indexOf(a.shirt));
      const pp = Math.max(0, pantsList().indexOf(a.pants));
      a.gender = g;
      a.hair = hairList()[Math.min(hp, hairList().length - 1)];
      a.shirt = shirtList()[Math.min(sp, shirtList().length - 1)];
      a.pants = pantsList()[Math.min(pp, pantsList().length - 1)];
      renderPanel();
      changed();
    }

    function randomizeAll() {
      a.gender = Math.random() < 0.5 ? "Male" : "Female";
      a.skin = m.skinTones[rand(m.skinTones.length)];
      a.hair = hairList()[rand(hairList().length)];
      a.hairColor = randColor();
      a.eyes = m.eyes[rand(m.eyes.length)];
      a.eyeColor = randColor();
      a.face = faceList[rand(faceList.length)];
      a.shirt = shirtList()[rand(shirtList().length)];
      a.shirtColor = randColor();
      a.pants = pantsList()[rand(pantsList().length)];
      a.pantsColor = randColor();
      renderPanel();
      changed();
    }

    // --- footer + rotate -------------------------------------------------
    root.querySelectorAll<HTMLButtonElement>("[data-rot]").forEach((b) =>
      (b.onclick = () => { facing = (facing + +b.dataset.rot! + ROTATE_ORDER.length) % ROTATE_ORDER.length; tick(); }));
    root.querySelector<HTMLButtonElement>("[data-act=rand]")!.onclick = randomizeAll;

    function cleanup() {
      clearInterval(animTimer);
      if (drawTimer) clearInterval(drawTimer);
      drawTimer = null;
      root.remove();
      style.remove();
    }
    root.querySelector<HTMLButtonElement>("[data-act=confirm]")!.onclick = () => {
      const c = document.createElement("div");
      c.className = "cc-confirm";
      c.innerHTML = `<div class="box"><p>Happy with your trainer?<br>You can't change this later.</p>
        <div class="btns"><button class="cc-main gold" data-yes>Yes</button>
        <button class="cc-main" data-no>No</button></div></div>`;
      root.appendChild(c);
      c.querySelector("[data-no]")!.addEventListener("click", () => c.remove());
      c.querySelector("[data-yes]")!.addEventListener("click", () => { cleanup(); resolve(a); });
    };

    renderTabs();
    renderPanel();
    await recompose();
    tick();
  });
}
