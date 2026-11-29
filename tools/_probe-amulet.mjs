import { World, setSeed } from "../.sim/world.mjs";
setSeed(3);
let offers = 0, tries = 3000;
for (let t = 0; t < tries; t++) {
  const w = new World({ debug: true });
  w.reset(true, "tulingzi");
  w.wave = 18; w.material = 100000;
  w.enterShop();
  if (w.shop.slots.some(g => g && g.id === "dujie_amulet")) offers++;
}
console.log(`渡劫护符上架率: ${offers}/${tries} = ${((offers/tries)*100).toFixed(1)}%`);

